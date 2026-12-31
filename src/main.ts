import './style.css'
import { checkDisk, openDropped, openHandle, openPicked, open as openFiles } from './actions'
import { MENUS, eolName, exec, installed, item, keyOf, layouts, lineEndings, pwa, reopenWith, stale } from './commands'
import { desktop, diskFile, diskFolder, pathOf } from './disk'
import type { DiskPath } from './disk'
import { $, calm, dialogOpen, h, toast } from './dom'
import { acceptFiles } from './drag'
import { setMinimap } from './editor'
import { ENCODINGS, canPickFolder } from './files'
import { langById, loadLang } from './languages'
import { closeMenu, menuOpen, openMenu } from './menu'
import type { Item } from './menu'
import * as session from './session'
import { onSettings, settings } from './settings'
import { tellApart } from './places'
import { recents } from './store'
import { activate, activeDoc, activePane, activeTab, allPanes, allTabs, applyPrefs, build, closeTab, closeTabs, hooks, moveTab, newFile, on, setIndent, splitView } from './workspace'
import type { Tab } from './workspace'

const root = document.documentElement
const idle = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 200))
const remember = (k: string, v: string) => {
  try {
    localStorage.setItem(`superlite.${k}`, v)
  } catch { /* storage blocked */ }
}

// ------------------------------------------------------------------- preferences
function look() {
  root.className = root.className.replace(/\btheme-\w+/, `theme-${settings.theme}`)
  root.style.setProperty('--size', `${settings.fontSize}px`)
  root.style.setProperty('--side', `${settings.sidebarWidth}px`)
  root.classList.toggle('side', settings.sidebar && canPickFolder)
  $<HTMLMetaElement>('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--bar').trim()
  // The desktop app's window buttons are drawn by the system, over our top bar
  const css = getComputedStyle(root)
  desktop?.look({ ink: css.getPropertyValue('--muted').trim(), back: css.getPropertyValue('--bar').trim() })
}
const loadMinimap = () => import('./minimap').then((m) => setMinimap(m.minimap), stale)
onSettings((p) => {
  // A new theme cross-fades in one go, minimaps and all
  const fade = (document as any).startViewTransition
  if (p.theme && fade && !calm.matches) fade.call(document, look)
  else look()
  if ('minimap' in p) {
    root.classList.add('map-anim')
    setTimeout(() => root.classList.remove('map-anim'), 400)
  }
  if ('minimap' in p || 'wrap' in p) void (settings.minimap ? loadMinimap() : Promise.resolve()).then(applyPrefs)
  if ('fontSize' in p) allPanes().forEach((x) => x.view.requestMeasure())
})

// ------------------------------------------------------------------- menu bar
const bar = $('.menubar')
const heads = [...bar.querySelectorAll<HTMLElement>('button')]
/** On narrow windows only the logo shows, and holds every menu. */
const menuFor = (i: number): Item[] => (i ? MENUS[i - 1][1]() : MENUS.map(([label, items]) => ({ label, sub: items })))
function openHead(i: number) {
  const el = heads[i]
  const shown = heads.map((_, n) => n).filter((n) => heads[n].offsetWidth)
  openMenu(menuFor(i), el.getBoundingClientRect(), {
    onClose: () => el.classList.remove('on'),
    onSide: (by) => openHead(shown[(shown.indexOf(i) + by + shown.length) % shown.length]),
  })
  el.classList.add('on')
}
heads.forEach((el, i) => {
  el.addEventListener('mousedown', (e) => e.preventDefault())
  el.addEventListener('click', () => (el.classList.contains('on') ? closeMenu() : openHead(i)))
  el.addEventListener('pointerenter', () => menuOpen() && bar.querySelector('.on') && !el.classList.contains('on') && openHead(i))
})
document.querySelectorAll<HTMLElement>('[data-cmd]').forEach((el) => {
  el.addEventListener('mousedown', (e) => e.preventDefault())
  el.addEventListener('click', () => void exec(el.dataset.cmd!))
})
$('.search kbd').textContent = keyOf('goto')
$('#layout').addEventListener('mousedown', (e) => e.preventDefault())
$('#layout').addEventListener('click', (e) => openMenu(layouts(), (e.currentTarget as HTMLElement).getBoundingClientRect(), { right: true }))

hooks.tabMenu = (tab: Tab, e) => {
  const { pane } = tab
  const at = pane.tabs.indexOf(tab)
  const others = allPanes().filter((p) => p !== pane)
  const path = pathOf(tab.doc.handle)
  void activate(tab)
  openMenu(
    [
      { label: 'Close', key: '', run: () => void closeTab(tab) },
      { label: 'Close Others', disabled: pane.tabs.length < 2, run: () => void closeTabs(pane.tabs.filter((t) => t !== tab)) },
      { label: 'Close to the Right', disabled: at === pane.tabs.length - 1, run: () => void closeTabs(pane.tabs.slice(at + 1)) },
      '-',
      { label: 'Split Right', run: () => splitView('right', pane, tab) },
      { label: 'Split Down', run: () => splitView('down', pane, tab) },
      ...others.map((p): Item => ({ label: `Move to Pane ${allPanes().indexOf(p) + 1}`, run: () => moveTab(tab, p, p.tabs.length) })),
      '-',
      item('save'),
      item('saveAs'),
      { label: 'Copy File Name', disabled: !tab.doc.name, run: () => void navigator.clipboard.writeText(tab.doc.name) },
      ...(path ? [{ label: 'Copy Path', run: () => void navigator.clipboard.writeText(path) }, { label: desktop!.platform === 'darwin' ? 'Reveal in Finder' : 'Show in Folder', run: () => desktop!.reveal(path) }] : []),
    ],
    { x: e.clientX, y: e.clientY },
  )
}
hooks.failedLang = (l) => l.id !== 'text' && stale()

// ------------------------------------------------------------------- status bar
const [pos, indent, enc, eol, lang] = ['#s-pos', '#s-indent', '#s-enc', '#s-eol', '#s-lang'].map((s) => $(s))
const put = (el: HTMLElement, text: string) => el.textContent !== text && (el.textContent = text)
let queued = 0
/** The desktop app was started with a file: no start screen while it's on its way. */
let launching = location.search.startsWith('?open')
function status() {
  queued ||= requestAnimationFrame(() => {
    queued = 0
    const pane = activePane()
    const doc = activeDoc()
    document.title = doc && !(doc.empty && allTabs().length === 1) ? `${doc.dirty ? '• ' : ''}${doc.title} - SuperLite` : 'SuperLite'
    const home = !launching && allTabs().length === 1 && !!doc?.empty
    root.classList.toggle('home', home)
    remember('busy', home ? '' : '1')
    if (!doc || !pane.shown) return [pos, indent, enc, eol, lang].forEach((el) => put(el, ''))
    const { selection, doc: text } = pane.view.state
    const { main, ranges } = selection
    const line = text.lineAt(main.head)
    const chars = ranges.reduce((n, r) => n + r.to - r.from, 0)
    const lines = text.lineAt(main.to).number - text.lineAt(main.from).number + 1
    put(pos, ranges.length > 1 ? `${ranges.length} selections${chars ? `, ${chars.toLocaleString()} characters` : ''}` : chars ? `${lines > 1 ? `${lines.toLocaleString()} lines, ` : ''}${chars.toLocaleString()} characters selected` : `Line ${line.number.toLocaleString()}, Column ${(main.head - line.from + 1).toLocaleString()}`)
    put(indent, doc.indent.tabs ? `Tabs: ${doc.indent.size}` : `Spaces: ${doc.indent.size}`)
    put(enc, ENCODINGS[doc.enc])
    put(eol, eolName(doc.eol))
    put(lang, doc.lang.name)
    remember('langs', [...new Set(allPanes().map((p) => p.active?.doc.lang.id))].join(' '))
  })
}
on('status', status)
on('layout', status)
const drop = (el: HTMLElement, items: () => Item[]) => {
  el.addEventListener('mousedown', (e) => e.preventDefault())
  el.addEventListener('click', () => openMenu(items(), el.getBoundingClientRect(), { right: true }))
}
drop(indent, () => {
  const doc = activeDoc()!
  const to = (tabs: boolean, size: number): Item => ({ label: tabs ? `Tabs, ${size} wide` : `${size} Spaces`, checked: doc.indent.tabs === tabs && doc.indent.size === size, run: () => setIndent(doc, { tabs, size }) })
  return [to(false, 2), to(false, 4), to(false, 8), '-', to(true, 2), to(true, 4), to(true, 8)]
})
drop(enc, () => [{ label: 'Reopen with Encoding', sub: reopenWith }, ...(MENUS[0][1]().filter((x) => x !== '-' && x.label === 'Save with Encoding'))])
drop(eol, lineEndings)
pos.addEventListener('click', () => void exec('line'))
lang.addEventListener('click', () => void exec('language'))

// ------------------------------------------------------------------- start screen
$('#hero').addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('[data-action=open]')) void openFiles()
})
async function drawRecents() {
  const files = (await recents()).filter((r) => r.handle.kind === 'file').slice(0, 6)
  root.classList.toggle('has-recent', files.length > 0)
  const where = tellApart(files)
  $('#recent').replaceChildren(...files.map((r, i) => h('button', { class: 'chip', title: `Open ${pathOf(r.handle) ?? r.name}`, onclick: () => void openHandle(r.handle as FileSystemFileHandle) }, r.name, where[i] ? h('span', {}, where[i]) : null)))
}
on('layout', () => void drawRecents())

// ------------------------------------------------------------------- files from outside
acceptFiles((data, pane, index) => void openDropped(data, pane, index, (dir) => void import('./sidebar').then((m) => m.openFolder(dir), stale)))
window.addEventListener('focus', () => void checkDisk())

// Whatever last had the focus, typing goes to the editor
window.addEventListener('keydown', () => {
  if (document.activeElement === document.body && !dialogOpen() && !menuOpen()) activePane()?.focus()
}, true)

// Browsers have a menu for this, but the desktop app has to bring its own
if (desktop)
  window.addEventListener('contextmenu', (e) => {
    const at = (e.target as HTMLElement).closest('.cm-content, .page')
    if (e.defaultPrevented || !at) return // text fields get the system's menu
    e.preventDefault()
    if (at.classList.contains('page')) return openMenu([item('copy'), item('selectAll'), '-', item('render'), '-', item('symbol'), item('palette')], { x: e.clientX, y: e.clientY })
    openMenu([item('cut'), item('copy'), item('paste'), '-', item('selectAll'), '-', item('find'), item('replace'), '-', item('symbol'), item('palette')], { x: e.clientX, y: e.clientY })
  })

/** Files and folders handed to the desktop app by the system. */
async function openPaths(paths: DiskPath[]) {
  for (const { path, kind } of paths)
    if (kind === 'file') await openHandle(diskFile(path), paths.length === 1)
    else await import('./sidebar').then((m) => m.openFolder(diskFolder(path)), stale)
}

// ------------------------------------------------------------------- install
const installBtn = $('#install')
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  pwa.install = () => (e as unknown as { prompt: () => void }).prompt()
  installBtn.hidden = installed()
})
window.addEventListener('appinstalled', () => {
  pwa.install = null
  installBtn.hidden = true
})

// ------------------------------------------------------------------- start
look()
// The highlighters needed first load alongside the session instead of after it
try {
  for (const id of (localStorage.getItem('superlite.langs') ?? '').split(' ')) if (id) void loadLang(langById(id)).catch(() => {})
} catch { /* storage blocked */ }
const map = settings.minimap ? import('./minimap').then((m) => setMinimap(m.minimap)).catch(() => {}) : null

const launched = desktop?.ready()

void session.restore().then(async (last) => {
  if (map) await map
  await build(last.tree, last.docs, last.active)
  const paths = (await launched) ?? []
  if (paths.length) {
    if (!activeTab()) newFile()
    await openPaths(paths)
  }
  launching = false
  root.classList.remove('booting')
  activePane().focus()
  status()
  performance.mark('ready')
  session.start()
  if (!activeTab()) newFile()
  desktop?.onOpen((more) => void openPaths(more))
  desktop?.onClosing(session.flush)

  // Installed app: "Open with SuperLite" and files dropped on its icon
  ;(window as any).launchQueue?.setConsumer(async ({ files }: { files?: FileSystemFileHandle[] }) => {
    if (!files?.length) return
    try {
      await openPicked(await Promise.all(files.map(async (handle) => ({ file: await handle.getFile(), handle }))))
    } catch (e) {
      toast(`Couldn't open that: ${(e as Error).message}`, 'err')
    }
  })
  idle(() => {
    void drawRecents()
    void checkDisk()
    void import('./update').then((m) => m.startUpdates()).catch(() => {})
    if (canPickFolder && (settings.sidebar || last.folder) && !paths.some((p) => p.kind === 'directory')) void import('./sidebar').then((m) => m.start(last.folder), stale)
    // Asks the browser not to clear unsaved text when it needs space. Chrome decides by itself; Firefox would ask.
    if ('userAgentData' in navigator) void navigator.storage?.persist?.()
  })
}).catch((e) => {
  root.classList.remove('booting')
  toast(`SuperLite couldn't start: ${e?.message ?? e}`, 'err', [{ label: 'Reload', primary: true, run: () => location.reload() }])
})
