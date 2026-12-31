// The folder tree on the left. Folders are read as they're opened, so big projects cost nothing up front.
import { openHandle } from './actions'
import { desktop, diskFolder, pickPaths } from './disk'
import { $, anim, h, icon, toast } from './dom'
import { hasPermission } from './files'
import { setFolder } from './session'
import { set, settings } from './settings'
import { addRecent } from './store'
import { activeDoc, on } from './workspace'

let root: FileSystemDirectoryHandle | null = null
const el = $('#sidebar')

/** Skipped by search (they still show in the tree). */
const SKIP = new Set(['.git', '.hg', '.svn', 'node_modules', 'bower_components', 'dist', 'build', 'out', 'target', 'bin', 'obj', 'vendor', '.venv', 'venv', '__pycache__', '.next', '.cache', '.gradle', '.idea', '.vs'])
const MAX_FILES = 20_000

const sorted = async (dir: FileSystemDirectoryHandle) => {
  const out: FileSystemHandle[] = []
  for await (const x of (dir as any).values()) out.push(x)
  return out.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.kind === 'directory' ? -1 : 1))
}

const open = new Set<string>()
const handles = new WeakMap<Element, FileSystemFileHandle>()
async function branch(dir: FileSystemDirectoryHandle, path: string, depth: number): Promise<HTMLElement> {
  const box = h('div', { role: 'group' })
  for (const x of await sorted(dir)) {
    const full = `${path}/${x.name}`
    const row = h('button', { class: `row ${x.kind}`, style: `padding-left:${10 + depth * 14}px`, title: x.name }, h('span', { class: 'ri', html: icon(x.kind === 'file' ? 'file' : 'chevron') }), h('span', { class: 'rn' }, x.name))
    box.append(row)
    if (x.kind === 'file') {
      row.dataset.name = x.name
      handles.set(row, x as FileSystemFileHandle)
      row.addEventListener('click', () => void openHandle(x as FileSystemFileHandle))
      continue
    }
    let kids: HTMLElement | null = null
    const toggle = async (show: boolean) => {
      row.classList.toggle('open', show)
      row.setAttribute('aria-expanded', String(show))
      show ? open.add(full) : open.delete(full)
      if (show && !kids) row.after((kids = await branch(x as FileSystemDirectoryHandle, full, depth + 1)))
      if (!kids) return
      const box = kids
      box.hidden = false
      const tall = [{ height: '0px', opacity: 0 }, { height: `${box.scrollHeight}px`, opacity: 1 }]
      box.style.overflow = 'hidden'
      await anim(box, show ? tall : tall.reverse(), 160)
      box.style.overflow = ''
      box.hidden = !row.classList.contains('open')
    }
    row.addEventListener('click', () => void toggle(!row.classList.contains('open')).catch(() => toast(`Couldn't read ${x.name}.`, 'err')))
    if (open.has(full)) void toggle(true)
  }
  return box
}

async function draw(byUser = false) {
  if (!root) {
    el.replaceChildren(h('div', { class: 'side-empty' }, h('p', {}, 'Open a folder to browse its files here.'), h('button', { class: 'btn', onclick: pickFolder }, 'Open folder')))
    return
  }
  const dir = root
  const refresh = h('button', { class: 'ico', title: 'Refresh', 'aria-label': 'Refresh folder', html: icon('reload'), onclick: () => void draw(true) })
  const head = h('div', { class: 'side-head' }, h('b', {}, dir.name), refresh, h('button', { class: 'ico', title: 'Close folder', 'aria-label': 'Close folder', html: icon('close'), onclick: closeFolder }))
  if (!(await hasPermission(dir, 'read', byUser))) {
    el.replaceChildren(head, h('div', { class: 'side-empty' }, h('p', {}, 'The browser needs your OK to read this folder again.'), h('button', { class: 'btn', onclick: () => void draw(true) }, 'Allow')))
    return
  }
  try {
    const tree = await branch(dir, '', 0)
    if (root !== dir) return
    const top = el.querySelector('.side-tree')?.scrollTop ?? 0
    const box = h('div', { class: 'side-tree' }, tree)
    el.replaceChildren(head, box)
    box.scrollTop = top
    void mark()
  } catch {
    el.replaceChildren(head, h('div', { class: 'side-empty' }, h('p', {}, 'This folder can’t be read. It may have been moved.')))
  }
}
/** Highlights the file being edited. */
async function mark() {
  const doc = activeDoc()
  for (const r of el.querySelectorAll<HTMLElement>('.row.file')) {
    const on = r.dataset.name === doc?.name && (!doc?.handle || (await handles.get(r)!.isSameEntry(doc.handle).catch(() => false)))
    if (doc !== activeDoc()) return // the next one is already at it
    r.classList.toggle('on', on)
  }
}
on('status', () => settings.sidebar && void mark())

export async function openFolder(dir: FileSystemDirectoryHandle) {
  root = dir
  index = null
  open.clear()
  setFolder(dir)
  void addRecent(dir)
  set({ sidebar: true })
  await draw(true)
}
export async function pickFolder() {
  try {
    if (!desktop) return await openFolder(await (window as any).showDirectoryPicker())
    const [path] = await pickPaths('folder')
    if (path) await openFolder(diskFolder(path))
  } catch (e) {
    if ((e as Error).name !== 'AbortError') toast(`Couldn't open the folder: ${(e as Error).message}`, 'err')
  }
}
export function closeFolder() {
  root = index = null
  setFolder(null)
  set({ sidebar: false })
  void draw()
}
export function toggle() {
  set({ sidebar: !settings.sidebar })
  if (settings.sidebar) void draw(true)
}
/** Brings back the folder from the last session. */
export function start(dir: FileSystemDirectoryHandle | null) {
  root ??= dir // one may have been opened already
  if (settings.sidebar) void draw()
}

// ------------------------------------------------------------------- files for the search panel
interface Found { path: string; handle: FileSystemFileHandle }
let index: { at: number; files: Promise<Found[]> } | null = null
export function folderFiles(): Promise<Found[]> {
  if (!root) return Promise.resolve([])
  if (!index || Date.now() - index.at > 30_000) index = { at: Date.now(), files: walk(root).catch(() => []) }
  return index.files
}
async function walk(dir: FileSystemDirectoryHandle): Promise<Found[]> {
  const out: Found[] = []
  if (!(await hasPermission(dir, 'read'))) return out
  // Breadth first, so if a folder is too big it's the deepest files that are left out
  let level: [FileSystemDirectoryHandle, string][] = [[dir, '']]
  while (level.length && out.length < MAX_FILES) {
    const next: typeof level = []
    await Promise.all(level.map(async ([d, path]) => {
      try {
        for await (const x of (d as any).values() as AsyncIterable<FileSystemHandle>)
          if (x.kind === 'file') out.push({ path: path + x.name, handle: x as FileSystemFileHandle })
          else if (!SKIP.has(x.name)) next.push([x as FileSystemDirectoryHandle, `${path}${x.name}/`])
      } catch { /* a folder we may not read */ }
    }))
    level = next
  }
  return out.slice(0, MAX_FILES)
}

// Drag the edge to resize
$('#side-edge').addEventListener('pointerdown', (e) => {
  e.preventDefault()
  const from = settings.sidebarWidth - e.clientX
  const move = (m: PointerEvent) => {
    settings.sidebarWidth = Math.max(140, Math.min(innerWidth * 0.6, from + m.clientX))
    document.documentElement.style.setProperty('--side', `${settings.sidebarWidth}px`)
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    document.body.classList.remove('resizing')
    set({})
  }
  document.body.classList.add('resizing')
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up, { once: true })
})
