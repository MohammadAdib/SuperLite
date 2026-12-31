// Keeps the window as it was: panes, tabs, cursors and unsaved text come back on the next launch.
import type { Text } from '@codemirror/state'
import { pathOf, thaw } from './disk'
import { toast } from './dom'
import type { Encoding, Eol, Indent } from './files'
import { langById } from './languages'
import { tx } from './store'
import { Doc, activePane, addTab, allDocs, allPanes, on, saveTree } from './workspace'
import type { SavedNode } from './workspace'

interface SavedDoc { id: string; name: string; handle: FileSystemFileHandle | null; enc: Encoding; eol: Eol; indent: Indent; lang: string; pinned: boolean; mtime: number; dirty: boolean; restyled: boolean; firstLine: string; folders?: string[] | null }
interface SavedWindow { tree: SavedNode; active: number; docs: SavedDoc[]; folder: FileSystemDirectoryHandle | null }

/** Saved files above this aren't copied; they are read from disk again. Unsaved text is always kept. */
const COPY_LIMIT = 8 * 1024 * 1024

let id = 'main'
let folder: FileSystemDirectoryHandle | null = null
export const hasFolder = () => !!folder
export const openedFolder = () => folder
export const setFolder = (h: FileSystemDirectoryHandle | null) => {
  folder = h
  schedule()
}

/**
 * Each window saves under its own name and holds a lock on it while open. The first window is "main";
 * extra ones get a random name, and any unsaved text they leave behind moves to main (see adopt).
 */
let release = () => {}
async function claim() {
  if (!navigator.locks) return
  const hold = (name: string, options: LockOptions) =>
    new Promise<boolean>((res) => {
      navigator.locks.request(`superlite:${name}`, options, (lock) => {
        res(!!lock)
        return lock ? new Promise<void>((done) => (release = done)) : undefined
      }).catch(() => res(false))
    })
  const mine = sessionStorage.getItem('superlite.window') ?? 'main'
  // A moment's grace: on reload, the page being replaced may not have let go yet
  if (await hold(mine, { signal: AbortSignal.timeout(250) })) id = mine
  else await hold((id = crypto.randomUUID()), {})
  sessionStorage.setItem('superlite.window', id)
}

const known = new Set<string>()
function revive(d: SavedDoc): Doc {
  known.add(d.id)
  const { lang, pinned, ...rest } = d
  return new Doc({ ...rest, handle: thaw(d.handle), lang: langById(lang), langPinned: pinned, loaded: false, saved: null })
}

// A closing page can disappear before the database has finished, so whatever isn't confirmed by then also goes to
// localStorage, which is written on the spot. The next launch folds it back into the database.
const rescueKey = (window: string) => `superlite.rescue.${window}`
interface Rescue { win: SavedWindow; text: Record<string, string> }

async function load(window: string): Promise<SavedWindow | undefined> {
  const win = await tx<SavedWindow | undefined>(['windows'], 'readonly', (s) => s('windows').get(window)).catch(() => undefined)
  const raw = localStorage.getItem(rescueKey(window))
  if (!raw) return win
  const late: Rescue = JSON.parse(raw)
  // A browser's file handles can't be written as text, so they come from the database
  if (!pathOf(late.win.folder)) late.win.folder = win?.folder ?? null
  for (const d of late.win.docs) if (!pathOf(d.handle)) d.handle = win?.docs.find((x) => x.id === d.id)?.handle ?? null
  await tx(['windows', 'text'], 'readwrite', (s) => {
    s('windows').put(late.win, window)
    for (const [doc, text] of Object.entries(late.text)) s('text').put(text, doc)
  })
  localStorage.removeItem(rescueKey(window))
  return late.win
}

export async function restore() {
  await claim().catch(() => {})
  const win = await load(id).catch(() => undefined)
  folder = thaw(win?.folder ?? null)
  return { tree: win?.tree ?? null, active: win?.active ?? 0, folder, docs: new Map((win?.docs ?? []).map((d) => [d.id, revive(d)])) }
}
export const storedText = (docId: string) => tx<string | undefined>(['text'], 'readonly', (s) => s('text').get(docId)).catch(() => undefined)

let timer = 0
let ready = false
/** Counts changes; `safe` is the count as of the last confirmed save. */
let changes = 0
let safe = 0
/** Text of each document as last confirmed in the database. */
const confirmed = new WeakMap<Doc, Text>()
let warned = false
export function schedule() {
  if (!ready) return
  changes++
  if (timer) return
  // Big documents are copied less often
  const size = allDocs().reduce((n, d) => (d.loaded && d.stored !== d.state.doc ? n + d.state.doc.length : n), 0)
  timer = window.setTimeout(() => void flush(), Math.min(20_000, 300 + size / 5000))
}
const snapshot = (docs: Doc[]): SavedWindow => ({
  tree: saveTree(),
  active: allPanes().indexOf(activePane()),
  folder,
  docs: docs.map((d) => ({ id: d.id, name: d.name, handle: d.handle, enc: d.enc, eol: d.eol, indent: d.indent, lang: d.lang.id, pinned: d.langPinned, mtime: d.mtime, dirty: d.dirty, restyled: d.restyled, firstLine: d.firstLine, folders: d.folders })),
})
export function flush(): Promise<void> {
  clearTimeout(timer)
  timer = 0
  if (!ready) return Promise.resolve()
  const docs = allDocs()
  const win = snapshot(docs)
  const upTo = changes
  const stale = docs.filter((d) => d.loaded && d.stored !== d.state.doc)
  const before = new Map(stale.map((d) => [d, d.stored]))
  const gone = [...known].filter((k) => !docs.some((d) => d.id === k))
  return tx(['windows', 'text'], 'readwrite', (s) => {
    s('windows').put(win, id)
    for (const d of stale) {
      if (d.dirty || !d.handle || d.state.doc.length < COPY_LIMIT) s('text').put(d.state.doc.toString(), d.id)
      else s('text').delete(d.id)
      d.stored = d.state.doc
      known.add(d.id)
    }
    for (const k of gone) s('text').delete(k)
  }).then(
    () => {
      gone.forEach((k) => known.delete(k))
      for (const d of stale) if (d.stored) confirmed.set(d, d.stored)
      safe = Math.max(safe, upTo)
      if (safe === changes) localStorage.removeItem(rescueKey(id))
    },
    (e) => {
      before.forEach((v, d) => (d.stored = v))
      if (!warned) toast(`Unsaved text can't be kept for next time: ${e?.message ?? 'storage is unavailable'}`, 'err')
      warned = true
    },
  )
}

/** Unsaved text from extra windows that have since been closed joins the main window. */
async function adopt() {
  if (id !== 'main' || !navigator.locks) return
  const keys = await tx<IDBValidKey[]>(['windows'], 'readonly', (s) => s('windows').getAllKeys())
  const { held = [] } = await navigator.locks.query()
  for (const key of keys as string[]) {
    if (key === id || held.some((l) => l.name === `superlite:${key}`)) continue
    const win = await load(key)
    for (const d of win?.docs ?? []) {
      const doc = revive(d) // the clean ones are now "known" but not open, so the next flush clears them out
      if (d.dirty) addTab(doc, activePane(), activePane().tabs.length)
    }
    await flush()
    await tx(['windows'], 'readwrite', (s) => void s('windows').delete(key))
  }
}

/** The page may be about to go away. */
function leave() {
  if (ready && safe !== changes) {
    const docs = allDocs()
    const text: Rescue['text'] = {}
    for (const d of docs) if (d.loaded && confirmed.get(d) !== d.state.doc && (d.dirty || !d.handle)) text[d.id] = d.state.doc.toString()
    try {
      localStorage.setItem(rescueKey(id), JSON.stringify({ win: snapshot(docs), text } satisfies Rescue))
    } catch { /* too big for localStorage; the database write below usually makes it */ }
  }
  void flush()
}

export function start() {
  ready = true
  on('session', schedule)
  document.addEventListener('visibilitychange', () => document.hidden && leave())
  window.addEventListener('pagehide', () => {
    leave()
    release() // so a window opened right after this one closes finds "main" free
  })
  // Brought back by the browser's Back button after letting go of its name: start over from what was saved
  window.addEventListener('pageshow', (e) => e.persisted && location.reload())
  adopt().catch(() => {})
}
