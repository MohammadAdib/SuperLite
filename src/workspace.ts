// Documents, tabs and panes.
//
//   Doc   a file's text, with its undo history. One per file, however many tabs show it.
//   Tab   a view of a Doc: its own cursors and scroll position.
//   Pane  a strip of tabs and one editor. Panes sit in a tree of rows and columns (Split).
import { history, isolateHistory, redo, redoSelection, undo, undoSelection } from '@codemirror/commands'
import { Annotation, EditorSelection, EditorState, Transaction } from '@codemirror/state'
import type { ChangeDesc, ChangeSet, Extension, StateCommand, Text, TransactionSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { pathOf } from './disk'
import { anim, h, icon, isMac } from './dom'
import { startTabDrag } from './drag'
import { extensions, indentExt, indentSlot, langExt, langSlot, prefExt, prefSlot } from './editor'
import { detectEol, detectIndent } from './files'
import type { Encoding, Eol, Indent } from './files'
import { PLAIN, detect, loadLang } from './languages'
import type { Lang } from './languages'
import { foldersOf, tellApart } from './places'
import type { Page } from './render'
import { settings } from './settings'

// ------------------------------------------------------------------- events
type Topic = 'status' | 'session' | 'layout'
const listeners: Record<Topic, (() => void)[]> = { status: [], session: [], layout: [] }
export const on = (t: Topic, fn: () => void) => void listeners[t].push(fn)
export const emit = (t: Topic) => listeners[t].forEach((f) => f())

/** Things only main.ts knows how to do, handed over to keep the imports one-way. */
export const hooks = {
  tabMenu: (_tab: Tab, _e: MouseEvent) => {},
  loadText: async (_doc: Doc, _byUser: boolean): Promise<string | null> => null,
  closing: async (_doc: Doc): Promise<boolean> => true,
  failedLang: (_l: Lang) => {},
}

// ------------------------------------------------------------------- documents
const docExtensions: Extension = [history(), EditorState.allowMultipleSelections.of(true)]
/** The change came from another view of the same document. */
const synced = Annotation.define<boolean>()
/** The change is an undo or redo, which the document's history already knows about. */
const replayed = Annotation.define<boolean>()

export class Doc {
  id: string = crypto.randomUUID()
  name = ''
  handle: FileSystemFileHandle | null = null
  /** The folders it's in, when its handle doesn't say. */
  folders: string[] | null = null
  /** Which folder it's in, while another file with the same name is open. */
  where = ''
  enc: Encoding = 'utf8'
  eol: Eol = '\n'
  indent: Indent = { tabs: settings.useTabs, size: settings.tabSize }
  lang: Lang = PLAIN
  /** The user picked the language, so renaming or pasting doesn't change it. */
  langPinned = false
  langExt: Extension = []
  /** Last modified time of the file when it was read or written. */
  mtime = 0
  /** False for tabs restored from the last session that haven't been looked at yet. */
  loaded = true
  dirty = false
  /** What is on disk. Null when that isn't known, which counts as unsaved. */
  saved: Text | null = null
  /** The encoding or line endings were changed since the last save. */
  restyled = false
  /** Headless state holding the text and the undo history shared by every tab on this document. */
  state = EditorState.create({ extensions: docExtensions })
  /** First line, shown as the title until the document has a name. */
  firstLine = ''
  /** What session.ts last wrote for this document. */
  stored: Text | null = null

  constructor(init: Partial<Doc> = {}) {
    this.saved = this.state.doc
    Object.assign(this, init)
  }
  get title() {
    return this.name || this.firstLine || 'untitled'
  }
  get empty() {
    return this.loaded && !this.name && !this.state.doc.length
  }
  /** Fills a new document. `saved` says the text is the same as on disk. */
  setText(text: string, saved = true) {
    this.eol = detectEol(text)
    this.indent = detectIndent(text) ?? this.indent
    this.state = EditorState.create({ doc: text, extensions: docExtensions })
    this.saved = saved ? this.state.doc : null
    this.loaded = true
    this.dirty = !saved
    this.nameFromText()
  }
  nameFromText() {
    if (this.name) return false
    let first = ''
    for (let n = 1; n <= Math.min(this.state.doc.lines, 10) && !first; n++) first = this.state.doc.line(n).text.trim().slice(0, 40)
    const changed = first !== this.firstLine
    this.firstLine = first
    return changed
  }
}

export const allDocs = () => [...new Set(allTabs().map((t) => t.doc))]
export const tabsOf = (doc: Doc) => allTabs().filter((t) => t.doc === doc)

on('session', () => {
  const docs = allDocs().filter((d) => d.name)
  const where = tellApart(docs.map((d) => ({ name: d.name, folders: foldersOf(d.handle) ?? d.folders })))
  const panes = new Set<Pane>()
  docs.forEach((d, i) => {
    if (d.where === where[i]) return
    d.where = where[i]
    for (const t of tabsOf(d)) {
      drawTab(t)
      panes.add(t.pane)
    }
  })
  for (const p of panes) if (p.active) follow(p.active)
})

export function refreshDoc(doc: Doc) {
  doc.dirty = doc.restyled || !doc.saved || doc.saved.length !== doc.state.doc.length || !doc.saved.eq(doc.state.doc)
  // An untitled tab with nothing in it has nothing to lose
  if (doc.empty) doc.dirty = false
  for (const t of tabsOf(doc)) {
    drawTab(t)
    if (t.page && t.pane.page === t.page) t.page.later()
  }
  emit('status')
  emit('session')
}

/** Changes a document from outside its editors: reloading from disk, converting. Can be undone. */
export function edit(doc: Doc, spec: { changes: ChangeSet | { from: number; to: number; insert: string } }) {
  const tr = doc.state.update({ ...spec, annotations: [isolateHistory.of('full')] })
  doc.state = tr.state
  for (const t of tabsOf(doc)) push(t, tr.changes)
}

/** Replaces the text, touching only what differs so cursors and scroll positions stay put. */
export function replaceText(doc: Doc, text: string) {
  const next = doc.state.toText(text)
  const a = doc.state.doc.toString()
  const b = next.toString()
  if (a === b) return
  let from = 0
  let end = Math.min(a.length, b.length)
  while (from < end && a[from] === b[from]) from++
  let tail = 0
  end -= from
  while (tail < end && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  edit(doc, { changes: { from, to: a.length - tail, insert: b.slice(from, b.length - tail) } })
}

export function setLang(doc: Doc, lang: Lang, pinned = doc.langPinned): Promise<void> {
  doc.lang = lang
  doc.langPinned = pinned
  for (const t of tabsOf(doc)) {
    drawTab(t)
    if (t.pane.shown === t && t.rendered) void ready(t).then(() => paint(t.pane, true))
  }
  emit('status')
  emit('session')
  return loadLang(lang).then(
    (support) => {
      if (doc.lang !== lang) return
      doc.langExt = langExt(lang, support)
      for (const t of tabsOf(doc)) send(t, { effects: langSlot.reconfigure(doc.langExt) })
    },
    () => hooks.failedLang(lang),
  )
}
export function setIndent(doc: Doc, indent: Indent) {
  doc.indent = indent
  for (const t of tabsOf(doc)) send(t, { effects: indentSlot.reconfigure(indentExt(indent)) })
  emit('status')
  emit('session')
}
/** Applies changed preferences (word wrap, minimap) to every open tab. */
export function applyPrefs() {
  for (const t of allTabs()) send(t, { effects: prefSlot.reconfigure(prefExt()) })
}

// ------------------------------------------------------------------- tabs
export interface Scroll { pos: number; off: number; left: number }
export class Tab {
  id: string = crypto.randomUUID()
  pane!: Pane
  state: EditorState | null = null
  scroll: Scroll = { pos: 0, off: 0, left: 0 }
  /** Restored cursors, used when the state is first created. */
  sel: [number, number][] | null = null
  /** Shown as a page instead of text, if it's Markdown. */
  rendered = false
  page: Page | null = null
  el: HTMLElement
  private label = h('span', { class: 'label' })
  private where = h('span', { class: 'where' })
  private shut = h('button', { class: 'x', tabindex: '-1', 'aria-label': 'Close tab', html: icon('close') + '<i></i>', onclick: () => void closeTab(this) }) as HTMLButtonElement
  private pill = h('button', { class: 'pill', tabindex: '-1', onclick: () => void setRendered(this, !this.rendered) }, 'Preview')
  constructor(public doc: Doc) {
    this.el = h(
      'div',
      // Swallowing mousedown keeps the focus in the editor
      { class: 'tab', role: 'tab', onmousedown: (e: Event) => e.preventDefault() },
      this.label,
      this.where,
      this.pill,
      this.shut,
    )
    this.el.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.x, .pill')) return
      if (e.button === 0) startTabDrag(e, this)
      else if (e.button === 1) e.preventDefault()
    })
    this.el.addEventListener('auxclick', (e) => e.button === 1 && void closeTab(this))
    this.el.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      hooks.tabMenu(this, e)
    })
    drawTab(this)
  }
  draw(active: boolean) {
    const { doc } = this
    if (this.label.textContent !== doc.title) this.label.textContent = doc.title
    this.el.title = pathOf(doc.handle) || doc.name || 'Not saved to a file yet'
    if (doc.where) {
      this.where.textContent = doc.where
      this.where.style.setProperty('--least', `${Math.min(8, doc.where.length + 1)}`)
    }
    this.el.classList.toggle('twin', !!doc.where)
    this.el.classList.toggle('dirty', doc.dirty)
    // Untitled and empty: there's nothing to close yet
    this.shut.disabled = !doc.name && !doc.dirty
    this.el.classList.toggle('active', active)
    this.el.setAttribute('aria-selected', String(active))
    this.el.classList.toggle('md', doc.lang.id === 'md')
    this.pill.setAttribute('aria-pressed', String(this.rendered))
    this.pill.title = `${this.rendered ? 'Back to the text' : 'Preview as a page'} (${isMac ? '⌥R' : 'Alt+R'})`
  }
  get asPage() {
    return this.rendered && this.doc.lang.id === 'md'
  }
}
function drawTab(t: Tab) {
  t.draw(t.pane?.active === t)
}

/** Sends a transaction to a tab whether or not it is on screen. */
function send(tab: Tab, spec: TransactionSpec) {
  if (tab.pane.shown === tab) tab.pane.view.dispatch(spec)
  else if (tab.state) tab.state = tab.state.update(spec).state
}
function push(tab: Tab, changes: ChangeSet) {
  moveScroll(tab, changes)
  send(tab, { changes, annotations: [synced.of(true), Transaction.addToHistory.of(false)] })
}
const moveScroll = (tab: Tab, changes: ChangeDesc) => void (tab.pane.shown !== tab && tab.state && (tab.scroll.pos = changes.mapPos(tab.scroll.pos)))

// ------------------------------------------------------------------- panes
export type Side = 'left' | 'right' | 'up' | 'down'
export interface Rect { x: number; y: number; w: number; h: number }
export interface Split { dir: 'row' | 'col'; kids: Node[]; sizes: number[] }
type Node = Pane | Split

const area = document.getElementById('panes')!

export class Pane {
  tabs: Tab[] = []
  active: Tab | null = null
  /** The tab whose state is in the editor. Trails `active` while a restored file is being read. */
  shown: Tab | null = null
  /** Tabs in the order they were last used, newest first. */
  recent: Tab[] = []
  /** The page over the editor, when the file is shown as one. */
  page: Page | null = null
  /** Counts the switches between text and page, so only the last one tidies up. */
  turn = 0
  rect: Rect | null = null
  /** Side a new pane slides in from. */
  enter: Side = 'right'
  tabsEl = h('div', { class: 'tabs', role: 'tablist' })
  body = h('div', { class: 'body' })
  blank = h('div', { class: 'blank' })
  strip = h(
    'div',
    { class: 'strip', ondblclick: (e: MouseEvent) => (e.target as HTMLElement).closest('.tab, button') || newFile(this) },
    this.tabsEl,
    h('button', { class: 'ico', title: 'New tab', 'aria-label': 'New tab', html: icon('plus'), onclick: () => newFile(this) }),
    h('span', { class: 'gap' }),
    h('button', { class: 'ico split', title: 'Split right (Shift-click: down)', 'aria-label': 'Split pane', html: icon('splitRight'), onclick: (e: MouseEvent) => splitView(e.shiftKey ? 'down' : 'right', this) }),
    h('button', { class: 'ico shut', title: 'Close pane (its tabs move next door)', 'aria-label': 'Close pane', html: icon('close'), onclick: () => mergePane(this) }),
  )
  el = h('section', { class: 'pane', 'aria-label': 'Editor pane' }, this.strip, this.body)
  view: EditorView

  constructor() {
    this.view = new EditorView({
      parent: this.body,
      state: EditorState.create(),
      dispatchTransactions: (trs, view) => {
        view.update(trs)
        this.changed(trs)
      },
    })
    this.body.append(this.blank)
    this.el.addEventListener('pointerdown', () => focusPane(this, false), true)
    this.el.addEventListener('focusin', () => focusPane(this, false))
    this.tabsEl.addEventListener('wheel', (e) => {
      if (e.deltaX || e.ctrlKey) return
      this.tabsEl.scrollLeft += e.deltaY
      e.preventDefault()
    }, { passive: false })
    area.append(this.el)
  }
  focus() {
    this.page ? this.page.el.focus({ preventScroll: true }) : this.view.focus()
  }

  private changed(trs: readonly Transaction[]) {
    const tab = this.shown
    if (!tab) return
    const { doc } = tab
    let typed = false
    let moved = false
    for (const tr of trs) {
      if (tr.selection) moved = true
      if (tr.annotation(synced) || (!tr.docChanged && !tr.selection)) continue
      if (!tr.annotation(replayed)) {
        // Record it in the document's history, with the cursors this view had before the change
        const before = tr.startState.selection
        if (!doc.state.selection.eq(before)) doc.state = doc.state.update({ selection: before, annotations: Transaction.addToHistory.of(false) }).state
        const event = tr.annotation(Transaction.userEvent)
        const iso = tr.annotation(isolateHistory)
        const keep = tr.annotation(Transaction.addToHistory)
        doc.state = doc.state.update({
          changes: tr.changes,
          selection: tr.newSelection,
          annotations: [...(event ? [Transaction.userEvent.of(event)] : []), ...(iso ? [isolateHistory.of(iso)] : []), ...(keep != null ? [Transaction.addToHistory.of(keep)] : [])],
        }).state
      }
      if (!tr.docChanged) continue
      typed = true
      for (const t of tabsOf(doc)) if (t !== tab) push(t, tr.changes)
      // Code pasted into a new tab: work out what it is
      if (!doc.name && !doc.langPinned && doc.lang === PLAIN && tr.isUserEvent('input.paste')) {
        const lang = detect('', doc.state.sliceDoc(0, 4000))
        if (lang !== PLAIN) void setLang(doc, lang)
      }
    }
    if (typed) {
      doc.nameFromText()
      refreshDoc(doc)
    } else if (moved) {
      emit('status')
      emit('session')
    }
  }
}

const isPane = (n: Node): n is Pane => n instanceof Pane
let root: Node
let current: Pane

export function allPanes(n: Node = root): Pane[] {
  return n ? (isPane(n) ? [n] : n.kids.flatMap(allPanes)) : []
}
export const allTabs = () => allPanes().flatMap((p) => p.tabs)
export const activePane = () => current
export const activeTab = () => current?.active ?? null
export const activeDoc = () => current?.active?.doc ?? null
export const tree = () => root

// ------------------------------------------------------------------- undo
// The history lives in the document, so undo works the same in every pane that shows it.
const fromHistory = (cmd: StateCommand) => () => {
  const tab = current.shown
  if (!tab) return false
  return cmd({
    state: tab.doc.state,
    dispatch: (tr) => {
      tab.doc.state = tr.state
      const annotations = [replayed.of(true), Transaction.addToHistory.of(false)]
      tab.pane.view.dispatch({ changes: tr.changes, selection: tr.newSelection, annotations, scrollIntoView: true })
    },
  })
}
export const undoDoc = fromHistory(undo)
export const redoDoc = fromHistory(redo)
export const undoCursor = fromHistory(undoSelection)
export const redoCursor = fromHistory(redoSelection)

// ------------------------------------------------------------------- showing a tab
function stash(pane: Pane) {
  const tab = pane.shown
  if (!tab) return
  const { view } = pane
  tab.state = view.state
  tab.scroll = readScroll(pane) ?? tab.scroll
  pane.shown = null
}
export function readScroll(pane: Pane): Scroll | null {
  const { view, page, shown } = pane
  if (page && shown?.page === page) {
    // The place in the text that matches the page
    const { scrollTop: top } = page.el
    if (page.mark && Math.abs(page.mark.top - top) < 2) return page.mark.scroll
    const text = shown.doc.state.doc
    const line = page.line
    const scroll: Scroll = { pos: text.line(Math.min(text.lines, Math.floor(line))).from, off: Math.round((line % 1) * view.defaultLineHeight), left: 0 }
    page.mark = { top, scroll }
    return scroll
  }
  if (!pane.shown || !view.scrollDOM.clientHeight) return null
  const { scrollTop, scrollLeft } = view.scrollDOM
  if (!scrollTop) return { pos: 0, off: 0, left: scrollLeft }
  const y = view.scrollDOM.getBoundingClientRect().top - view.documentTop
  const line = view.lineBlockAtHeight(y)
  return { pos: line.from, off: Math.round(y - line.top), left: scrollLeft }
}

function createState(tab: Tab) {
  const { doc } = tab
  const max = doc.state.doc.length
  const sel = tab.sel?.length ? EditorSelection.create(tab.sel.map(([a, b]) => EditorSelection.range(Math.min(a, max), Math.min(b, max)))) : undefined
  tab.sel = null
  return EditorState.create({ doc: doc.state.doc, selection: sel, extensions: extensions(doc.langExt, doc.indent) })
}

async function show(pane: Pane, byUser: boolean) {
  const tab = pane.active
  if (pane.shown === tab && tab) return
  stash(pane)
  if (!tab) return blank(pane)
  const { doc } = tab
  if (!doc.loaded) {
    const text = await hooks.loadText(doc, byUser)
    if (text == null) return void (pane.active === tab && blank(pane, doc))
    if (!doc.loaded) {
      const { dirty, eol, indent } = doc
      doc.setText(text, !dirty)
      Object.assign(doc, { eol, indent, stored: doc.state.doc })
      await setLang(doc, doc.lang)
      emit('status')
    }
  }
  await ready(tab)
  if (pane.active !== tab || pane.shown === tab) return
  tab.state ??= createState(tab)
  pane.el.classList.remove('empty')
  pane.view.setState(tab.state)
  pane.shown = tab
  const { scrollDOM } = pane.view
  scrollDOM.scrollTop = 0
  scrollDOM.scrollLeft = tab.scroll.left
  if (tab.scroll.pos || tab.scroll.off) scrollText(pane, tab.scroll)
  paint(pane)
  if (byUser) void anim(pane.page?.el ?? scrollDOM, [{ opacity: 0.35 }, { opacity: 1 }], 120)
  // So the first preview doesn't have to wait for it
  if (doc.lang.id === 'md' && !tab.page) setTimeout(() => void import('./render').catch(() => {}), 400)
  if (pane === current && (byUser || document.activeElement === document.body)) pane.focus()
  emit('status')
}

/** The end of one line and the start of the next are the same place, and scrolling to a place lands a few pixels off it. */
const alike = ({ view }: Pane, a: Scroll, b: Scroll) => {
  const top = (s: Scroll) => view.lineBlockAt(Math.min(s.pos, view.state.doc.length)).top + s.off
  return Math.abs(top(a) - top(b)) < 5
}
const scrollText = ({ view }: Pane, { pos, off }: Scroll) =>
  view.dispatch({ effects: EditorView.scrollIntoView(Math.min(pos, view.state.doc.length), { y: 'start', yMargin: -off }) })

// ------------------------------------------------------------------- Markdown as a page
/** Loads what a tab needs to be shown as a page. */
async function ready(tab: Tab) {
  if (!tab.asPage || tab.page) return
  try {
    const { Page } = await import('./render')
    tab.page ??= new Page(tab.doc)
  } catch {
    tab.rendered = false
    drawTab(tab)
    hooks.failedLang(tab.doc.lang)
  }
}
/** The page of a document that's about to be shown as one, drawn ahead so it appears whole. */
export async function makePage(doc: Doc) {
  const { Page } = await import('./render')
  const page = new Page(doc)
  await page.whole()
  return page
}

/** Puts the page over the editor, or takes it away. */
function paint(pane: Pane, fade = false) {
  const tab = pane.shown
  const next = tab?.asPage ? tab.page : null
  const old = pane.page
  if (!fade) {
    // Another tab: its page may still have been on its way out
    pane.turn++
    pane.body.classList.remove('swapping')
    for (const el of pane.body.querySelectorAll(':scope > .page')) if (el !== next?.el) el.remove()
  }
  if (old === next) return
  const scroll = tab && old && old === tab.page ? readScroll(pane) : null
  pane.page = next
  pane.body.classList.toggle('as-page', !!next)
  if (old && fade) void crossfade(pane, old, false)
  if (tab && scroll) {
    if (!alike(pane, scroll, tab.scroll)) scrollText(pane, scroll)
    tab.scroll = scroll
  }
  if (!tab || !next) return
  if (fade) void crossfade(pane, next, true)
  else {
    for (const a of next.el.getAnimations({ subtree: true })) a.cancel()
    next.el.inert = false
    pane.body.append(next.el)
  }
  next.update()
  if (next.mark && alike(pane, next.mark.scroll, tab.scroll)) next.el.scrollTop = next.mark.top
  else {
    const line = tab.doc.state.doc.lineAt(Math.min(tab.scroll.pos, tab.doc.state.doc.length))
    next.goTo(line.number + Math.min(0.99, Math.max(0, tab.scroll.off) / pane.view.defaultLineHeight))
    next.mark = { top: next.el.scrollTop, scroll: tab.scroll }
  }
}
/**
 * Fades a page in over the text, or off it. It's the only thing that moves: whatever is under it, minimap and all, comes
 * and goes with it. Turning around halfway carries on from there. The pill keeps the same time (--swap in style.css).
 */
async function crossfade(pane: Pane, { el }: Page, on: boolean) {
  const { body } = pane
  const from = el.parentNode === body ? +getComputedStyle(el).opacity : 0
  const to = on ? 1 : 0
  for (const a of el.getAnimations({ subtree: true })) a.cancel()
  if (el.parentNode !== body) body.append(el)
  el.inert = !on
  body.classList.add('swapping')
  const turn = ++pane.turn
  const ms = 180 * Math.abs(to - from)
  const ease = 'cubic-bezier(.4,0,.2,1)'
  await Promise.all([
    anim(el, [{ opacity: from }, { opacity: to }], ms, ease),
    anim(el.firstElementChild!, [{ translate: `0 ${(1 - from) * 6}px` }, { translate: `0 ${(1 - to) * 6}px` }], ms, ease),
  ])
  if (turn !== pane.turn) return
  body.classList.remove('swapping')
  if (!on) el.remove()
}
/** Switches a tab between its text and the page it makes. */
export async function setRendered(tab: Tab, on: boolean) {
  const { pane } = tab
  tab.rendered = on
  if (on) {
    // The page is drawn first, so that it and the pill light up together. If that takes a while, the pill goes ahead.
    const slow = setTimeout(() => drawTab(tab), 150)
    await ready(tab)
    await tab.page?.whole()
    clearTimeout(slow)
    if (!tab.rendered) return
  }
  drawTab(tab)
  if (pane.active !== tab || pane !== current) await activate(tab)
  if (pane.shown === tab) {
    // From here on the page and the text are matched up from where the text is now
    if (tab.asPage && !pane.page) tab.scroll = readScroll(pane) ?? tab.scroll
    paint(pane, true)
    pane.focus()
  }
  emit('session')
}
/** The current pane, back on its text if it was showing a page: for commands that work on text. */
export function textPane() {
  if (current.page && current.shown) void setRendered(current.shown, false)
  return current
}

/** What a pane shows without a tab, or with one the browser won't let us read yet. */
export function blank(pane: Pane, locked?: Doc) {
  pane.el.classList.add('empty')
  paint(pane)
  pane.blank.replaceChildren(
    ...(locked
      ? [h('p', {}, `${locked.name} needs your OK to be read again.`), h('button', { class: 'btn primary', onclick: () => void show(pane, true) }, 'Reopen')]
      : [h('p', {}, 'Drag a tab here'), h('button', { class: 'btn', onclick: () => newFile(pane) }, 'New file')]),
  )
  emit('status')
}

export function focusPane(pane: Pane, focus = true) {
  if (pane !== current) {
    current?.el.classList.remove('current')
    current = pane
    pane.el.classList.add('current')
    emit('status')
    emit('session')
  }
  if (focus) pane.focus()
}

/** Scrolls a full tab strip just enough to show this tab. */
function reveal(tab: Tab) {
  const strip = tab.pane.tabsEl
  const [t, s] = [tab.el.getBoundingClientRect(), strip.getBoundingClientRect()]
  strip.scrollLeft += t.left < s.left ? t.left - s.left : Math.max(0, t.right - s.right)
}

export function activate(tab: Tab, focus = true): Promise<void> {
  const { pane } = tab
  const was = pane.active
  pane.active = tab
  pane.recent = [tab, ...pane.recent.filter((t) => t !== tab)]
  if (was && was !== tab) drawTab(was)
  drawTab(tab)
  reveal(tab)
  if (focus) focusPane(pane, false)
  const done = show(pane, focus)
  if (focus && pane.shown === tab) pane.focus()
  emit('session')
  return done
}

// ------------------------------------------------------------------- opening and closing tabs
export function addTab(doc: Doc, pane = current, index = pane.active ? pane.tabs.indexOf(pane.active) + 1 : pane.tabs.length, animate = true) {
  const tab = new Tab(doc)
  insert(tab, pane, index)
  if (animate) {
    const w = tab.el.offsetWidth
    void anim(tab.el, [{ maxWidth: '0px', minWidth: '0px', opacity: 0 }, { maxWidth: `${w}px`, minWidth: `${Math.min(w, 60)}px`, opacity: 1 }], 180)
  }
  if (animate) follow(tab) // it starts out with no width
  return tab
}
/** Keeps the active tab of a full strip in view while tabs change size. */
function follow(tab: Tab) {
  let frames = 0
  const step = () => {
    if (!tab.el.isConnected || tab.pane.active !== tab) return
    reveal(tab)
    // The animations may only start a frame or two from now
    if (++frames < 5 || (frames < 200 && tab.pane.tabsEl.getAnimations({ subtree: true }).length)) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}
function insert(tab: Tab, pane: Pane, index: number) {
  tab.pane = pane
  pane.tabs.splice(index, 0, tab)
  pane.tabsEl.insertBefore(tab.el, pane.tabs[index + 1]?.el ?? null)
  drawTab(tab)
}
function remove(tab: Tab) {
  const { pane } = tab
  if (pane.shown === tab) stash(pane)
  const at = pane.tabs.indexOf(tab)
  pane.tabs.splice(at, 1)
  pane.recent = pane.recent.filter((t) => t !== tab)
  if (pane.active === tab) pane.active = null
  return at
}

export function newFile(pane = current) {
  const tab = addTab(new Doc(), pane, pane.tabs.length)
  void activate(tab)
  return tab
}

/** Shows a document: in a tab it already has, in place of an untouched empty one, or in a new one. */
export function openDoc(doc: Doc, pane = current, index?: number): Tab {
  const have = pane.tabs.find((t) => t.doc === doc) ?? (index == null ? tabsOf(doc)[0] : undefined)
  if (have) {
    void activate(have)
    return have
  }
  const spare = pane.tabs.length === 1 && pane.tabs[0].doc.empty && tabsOf(pane.tabs[0].doc).length === 1 ? pane.tabs[0] : null
  const tab = addTab(doc, pane, index, !spare)
  void activate(tab)
  if (spare) {
    remove(spare)
    spare.el.remove()
  }
  return tab
}

const closed: { doc: Doc; pane: Pane; index: number }[] = []
export async function closeTab(tab: Tab): Promise<boolean> {
  const { doc, pane } = tab
  if (tabsOf(doc).length === 1) {
    if (doc.dirty) {
      await activate(tab)
      if (!(await hooks.closing(doc))) return false
    }
    if (!pane.tabs.includes(tab)) return true // closed another way while the question was up
    if (!doc.empty && doc.loaded) closed.push({ doc, pane, index: pane.tabs.indexOf(tab) })
    if (closed.length > 20) closed.shift()
  }
  const wasActive = pane.active === tab
  const at = remove(tab)
  tab.page?.dispose()
  const { el } = tab
  el.classList.add('going')
  const w = el.offsetWidth
  void anim(el, [{ maxWidth: `${w}px`, minWidth: `${Math.min(w, 60)}px`, opacity: 1 }, { maxWidth: '0px', minWidth: '0px', padding: '0', opacity: 0 }], 150).then(() => el.remove())
  if (!pane.tabs.length) {
    if (allPanes().length > 1) removePane(pane)
    else {
      el.remove()
      newFile(pane)
    }
  } else if (wasActive) await activate(pane.tabs[Math.min(at, pane.tabs.length - 1)], pane === current)
  emit('session')
  emit('status')
  return true
}
export async function closeTabs(tabs: Tab[]) {
  for (const t of tabs) if (!(await closeTab(t))) return false
  return true
}
export function reopenClosed() {
  const last = closed.pop()
  if (!last) return
  const pane = allPanes().includes(last.pane) ? last.pane : current
  openDoc(last.doc, pane, Math.min(last.index, pane.tabs.length))
}

/** Moves a tab within its pane or to another one. */
export function moveTab(tab: Tab, pane: Pane, index: number) {
  const from = tab.pane
  if (from === pane) {
    pane.tabs.splice(pane.tabs.indexOf(tab), 1)
    pane.tabs.splice(index, 0, tab)
    pane.tabsEl.insertBefore(tab.el, pane.tabs[index + 1]?.el ?? null)
    return emit('session')
  }
  const twin = pane.tabs.find((t) => t.doc === tab.doc)
  const at = remove(tab)
  if (twin) tab.el.remove()
  else insert(tab, pane, Math.max(0, Math.min(index, pane.tabs.length)))
  if (!from.tabs.length) removePane(from)
  else if (!from.active) void activate(from.tabs[Math.min(at, from.tabs.length - 1)], false)
  void activate(twin ?? tab)
}

// ------------------------------------------------------------------- splitting
const parentOf = (n: Node, from: Node = root): Split | null => {
  if (isPane(from)) return null
  if (from.kids.includes(n)) return from
  for (const k of from.kids) {
    const p = parentOf(n, k)
    if (p) return p
  }
  return null
}
function swap(old: Node, next: Node) {
  const p = parentOf(old)
  if (p) p.kids[p.kids.indexOf(old)] = next
  else root = next
}

export function addPane(beside: Pane, side: Side): Pane {
  const pane = new Pane()
  pane.enter = side
  const dir = side === 'left' || side === 'right' ? 'row' : 'col'
  const first = side === 'left' || side === 'up'
  const p = parentOf(beside)
  if (p?.dir === dir) {
    const i = p.kids.indexOf(beside)
    p.sizes[i] /= 2
    p.kids.splice(first ? i : i + 1, 0, pane)
    p.sizes.splice(i, 0, p.sizes[i])
  } else swap(beside, { dir, kids: first ? [pane, beside] : [beside, pane], sizes: [0.5, 0.5] })
  return pane
}

/** Splits a pane and puts a tab in the new half: the given one, or a second view of the current file. */
export function splitView(side: Side = 'right', pane = current, tab?: Tab) {
  const src = tab ?? pane.active
  const fresh = addPane(pane, side)
  if (tab && !(tab.pane === pane && pane.tabs.length === 1)) {
    const from = tab.pane
    const at = remove(tab)
    insert(tab, fresh, 0)
    if (!from.tabs.length) dropPane(from)
    else if (!from.active) void activate(from.tabs[Math.min(at, from.tabs.length - 1)], false)
    place(true)
    void activate(tab)
  } else {
    place(true)
    if (src) {
      stashScroll(src)
      const copy = addTab(src.doc, fresh, 0, false)
      copy.scroll = { ...src.scroll }
      copy.rendered = src.rendered
      copy.sel = src.state ? src.state.selection.ranges.map((r) => [r.anchor, r.head]) : null
      void activate(copy)
    } else newFile(fresh)
  }
  emit('layout')
  return fresh
}
/** Nothing else is open, and the window has room for two halves. */
export const roomForTwo = () => allPanes().length === 1 && allDocs().every((d) => d.empty) && area.clientWidth >= 700
/** Text on the left, the page it makes on the right. */
export async function previewBeside(tab: Tab, making: Promise<Page | null>) {
  const page = await making
  const { pane, doc } = tab
  if (pane.shown !== tab || allPanes().length > 1 || tabsOf(doc).length > 1 || doc.lang.id !== 'md') return page?.dispose()
  const copy = addTab(doc, addPane(pane, 'right'), 0, false)
  copy.rendered = true
  copy.page = page
  void activate(copy, false)
  place(!document.documentElement.classList.contains('booting'))
  emit('layout')
}
function stashScroll(tab: Tab) {
  if (tab.pane.shown !== tab) return
  tab.scroll = readScroll(tab.pane) ?? tab.scroll
  tab.state = tab.pane.view.state
}

const leaving = new Set<Pane>()
/** Takes a pane out of the tree, giving its room to a neighbor. */
function dropPane(pane: Pane) {
  const p = parentOf(pane)!
  const i = p.kids.indexOf(pane)
  const to = i ? i - 1 : 1
  p.sizes[to] += p.sizes[i]
  p.kids.splice(i, 1)
  p.sizes.splice(i, 1)
  pane.enter = p.dir === 'row' ? (i ? 'right' : 'left') : i ? 'down' : 'up'
  if (p.kids.length === 1) {
    const [only] = p.kids
    swap(p, only)
    // A row directly inside a row (or column in column) reads as one
    const up = !isPane(only) && parentOf(only)
    if (up && !isPane(only) && up.dir === only.dir) {
      const at = up.kids.indexOf(only)
      up.kids.splice(at, 1, ...only.kids)
      up.sizes.splice(at, 1, ...only.sizes.map((s) => s * up.sizes[at]))
    }
  }
  leaving.add(pane)
  pane.el.classList.add('going')
  if (current === pane) focusPane(allPanes()[0], false)
}
export function removePane(pane: Pane) {
  const p = parentOf(pane)
  const next = p && p.kids[p.kids.indexOf(pane) ? p.kids.indexOf(pane) - 1 : 1]
  const focused = current === pane
  dropPane(pane)
  if (focused && next) focusPane(allPanes(next)[0])
  place(true)
  emit('layout')
}
/** Closes a pane but keeps its tabs, moving them next door. */
export function mergePane(pane = current) {
  const p = parentOf(pane)
  if (!p) return
  const i = p.kids.indexOf(pane)
  const to = allPanes(p.kids[i ? i - 1 : 1])[0]
  const { active } = pane
  for (const t of [...pane.tabs]) {
    remove(t)
    if (to.tabs.some((x) => x.doc === t.doc)) t.el.remove()
    else insert(t, to, to.tabs.length)
  }
  removePane(pane)
  const show = active && to.tabs.find((t) => t.doc === active.doc)
  if (show) void activate(show)
}

export const LAYOUTS = { single: 'Single', cols2: '2 Columns', cols3: '3 Columns', rows2: '2 Rows', grid: 'Grid: 4 Panes' } as const
export type Layout = keyof typeof LAYOUTS
const even = (dir: 'row' | 'col', kids: Node[]): Split => ({ dir, kids, sizes: kids.map(() => 1 / kids.length) })

/** Rearranges into a preset, keeping the panes there are. New ones take over tabs waiting behind others. */
export function setLayout(name: Layout) {
  const want = { single: 1, cols2: 2, cols3: 3, rows2: 2, grid: 4 }[name]
  const panes = allPanes()
  while (panes.length > want) {
    const extra = panes.pop()!
    const to = panes.at(-1)!
    for (const t of [...extra.tabs]) {
      remove(t)
      if (to.tabs.some((x) => x.doc === t.doc)) t.el.remove()
      else insert(t, to, to.tabs.length)
    }
    extra.enter = name === 'rows2' ? 'down' : 'right'
    leaving.add(extra)
    extra.el.classList.add('going')
    if (current === extra) focusPane(to, false)
  }
  const fresh: Pane[] = []
  while (panes.length < want) {
    const p = new Pane()
    p.enter = name === 'rows2' || (name === 'grid' && panes.length > 1) ? 'down' : 'right'
    fresh.push(p)
    panes.push(p)
  }
  root = want === 1 ? panes[0] : name === 'rows2' ? even('col', panes) : name === 'grid' ? even('col', [even('row', panes.slice(0, 2)), even('row', panes.slice(2))]) : even('row', panes)
  for (const p of fresh) {
    const donor = panes.filter((x) => x.tabs.length > 1).sort((a, b) => b.tabs.length - a.tabs.length)[0]
    if (!donor) {
      blank(p)
      continue
    }
    const at = donor.tabs.indexOf(donor.active!)
    const tab = donor.tabs[at + 1] ?? donor.tabs[at - 1]
    remove(tab)
    insert(tab, p, 0)
    void activate(tab, false)
  }
  for (const p of panes) if (!p.active && p.tabs.length) void activate(p.tabs[0], false)
  place(true)
  focusPane(current)
  emit('layout')
  emit('session')
}

// ------------------------------------------------------------------- geometry
const GAP = 1
export const MIN = 120
interface Divider { split: Split; i: number; rect: Rect; total: number; el: HTMLElement }
let dividers: Divider[] = []

function measure(n: Node, r: Rect, out: Map<Pane, Rect>) {
  if (isPane(n)) return void out.set(n, r)
  const row = n.dir === 'row'
  const total = (row ? r.w : r.h) - GAP * (n.kids.length - 1)
  const end = row ? r.x + r.w : r.y + r.h
  let at = row ? r.x : r.y
  n.kids.forEach((k, i) => {
    const size = i === n.kids.length - 1 ? end - at : Math.round(total * n.sizes[i])
    measure(k, row ? { ...r, x: at, w: size } : { ...r, y: at, h: size }, out)
    at += size
    if (i === n.kids.length - 1) return
    dividers.push({ split: n, i, total, rect: row ? { x: at, y: r.y, w: GAP, h: r.h } : { x: r.x, y: at, w: r.w, h: GAP }, el: h('div', { class: `divider ${n.dir}`, role: 'separator' }) })
    at += GAP
  })
}

/** A sliver at the edge a pane enters from or leaves to. */
const edge = (r: Rect, side: Side): Rect =>
  side === 'right' ? { ...r, x: r.x + r.w, w: 0 } : side === 'left' ? { ...r, w: 0 } : side === 'down' ? { ...r, y: r.y + r.h, h: 0 } : { ...r, h: 0 }
const css = (r: Rect) => ({ left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` })

/**
 * Puts every pane where the tree says. Animated, the frames slide while each editor inside is laid out
 * once at the larger of its two sizes, so nothing reflows on the way however big the files are.
 */
export function place(animate = false) {
  const out = new Map<Pane, Rect>()
  dividers.forEach((d) => d.el.remove())
  dividers = []
  measure(root, { x: 0, y: 0, w: area.clientWidth, h: area.clientHeight }, out)
  const go = (pane: Pane, to: Rect, from: Rect | null, then?: () => void) => {
    const { el, body } = pane
    const now = el.getAnimations().length ? visual(el) : from
    el.getAnimations().forEach((a) => a.cancel())
    pane.rect = to
    Object.assign(el.style, css(to))
    const still = !now || (now.x === to.x && now.y === to.y && now.w === to.w && now.h === to.h)
    if (!animate || still) {
      body.style.width = body.style.height = ''
      return then?.()
    }
    const strip = pane.strip.offsetHeight
    body.style.width = `${Math.max(now.w, to.w)}px`
    body.style.height = `${Math.max(now.h, to.h) - strip}px`
    void anim(el, [css(now), css(to)], 240).then(() => {
      if (then) return then()
      if (pane.rect !== to) return // another move took over
      body.style.width = body.style.height = ''
    })
  }
  for (const [pane, r] of out) go(pane, r, pane.rect ?? edge(r, pane.enter))
  for (const pane of leaving) {
    leaving.delete(pane)
    go(pane, edge(pane.rect!, pane.enter), pane.rect, () => {
      pane.view.destroy()
      pane.el.remove()
    })
  }
  for (const d of dividers) {
    const { x, y } = d.rect
    Object.assign(d.el.style, d.split.dir === 'row' ? { left: `${x}px`, top: `${y}px`, height: `${d.rect.h}px` } : { left: `${x}px`, top: `${y}px`, width: `${d.rect.w}px` })
    area.append(d.el)
  }
  area.classList.toggle('many', out.size > 1)
}
function visual(el: HTMLElement): Rect {
  const a = area.getBoundingClientRect()
  const r = el.getBoundingClientRect()
  return { x: r.x - a.x, y: r.y - a.y, w: r.width, h: r.height }
}

// Dragging a divider resizes; where dividers meet, one drag moves them all.
area.addEventListener('pointerdown', (e) => {
  if (e.button || !(e.target as HTMLElement).classList.contains('divider')) return
  e.preventDefault()
  const held = near(e).map((d) => ({ split: d.split, i: d.i, total: d.total, sizes: [...d.split.sizes] }))
  const both = new Set(held.map((d) => d.split.dir)).size > 1
  document.body.classList.add('resizing')
  document.body.style.cursor = both ? 'move' : held[0].split.dir === 'row' ? 'col-resize' : 'row-resize'
  let frame = 0
  const move = (m: PointerEvent) => {
    for (const d of held) {
      const by = (d.split.dir === 'row' ? m.clientX - e.clientX : m.clientY - e.clientY) / d.total
      const pair = d.sizes[d.i] + d.sizes[d.i + 1]
      const min = Math.min(MIN / d.total, pair / 2)
      let a = Math.max(min, Math.min(pair - min, d.sizes[d.i] + by))
      if (Math.abs(a - pair / 2) * d.total < 6) a = pair / 2 // settles on an even split
      d.split.sizes[d.i] = a
      d.split.sizes[d.i + 1] = pair - a
    }
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => place())
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    document.body.classList.remove('resizing')
    document.body.style.cursor = ''
    emit('session')
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
})
const near = (e: MouseEvent) => {
  const a = area.getBoundingClientRect()
  const [x, y] = [e.clientX - a.x, e.clientY - a.y]
  return dividers.filter(({ rect: r }) => x >= r.x - 5 && x <= r.x + r.w + 5 && y >= r.y - 5 && y <= r.y + r.h + 5)
}
area.addEventListener('pointermove', (e) => {
  const el = e.target as HTMLElement
  if (el.classList.contains('divider')) el.classList.toggle('cross', new Set(near(e).map((d) => d.split.dir)).size > 1)
})
area.addEventListener('dblclick', (e) => {
  const d = dividers.find((x) => x.el === e.target)
  if (!d) return
  d.split.sizes = d.split.sizes.map(() => 1 / d.split.sizes.length)
  place(true)
  emit('session')
})
new ResizeObserver(() => root && place()).observe(area)

// ------------------------------------------------------------------- saving and restoring the arrangement
export interface SavedTab { doc: string; sel: [number, number][]; scroll: Scroll; rendered?: boolean }
export type SavedNode = { tabs: SavedTab[]; active: number } | { dir: 'row' | 'col'; sizes: number[]; kids: SavedNode[] }

export function saveTree(n: Node = root): SavedNode {
  if (!isPane(n)) return { dir: n.dir, sizes: n.sizes, kids: n.kids.map((k) => saveTree(k)) }
  const tabs = n.tabs.map((t): SavedTab => {
    const st = n.shown === t ? n.view.state : t.state
    return { doc: t.doc.id, sel: st ? st.selection.ranges.slice(0, 500).map((r) => [r.anchor, r.head]) : (t.sel ?? []), scroll: (n.shown === t && readScroll(n)) || t.scroll, rendered: t.rendered }
  })
  return { tabs, active: n.tabs.indexOf(n.active!) }
}

/** Builds the panes at startup, from the last session or with one empty file. Resolves once they show text. */
export function build(saved: SavedNode | null, docs: Map<string, Doc>, active: number): Promise<unknown> {
  const shows: (() => Promise<void>)[] = []
  const make = (n: SavedNode): Node => {
    if ('kids' in n) return { dir: n.dir, sizes: n.sizes, kids: n.kids.map(make) }
    const pane = new Pane()
    for (const s of n.tabs) {
      const doc = docs.get(s.doc)
      if (!doc) continue
      const tab = new Tab(doc)
      tab.sel = s.sel
      tab.scroll = s.scroll
      tab.rendered = !!s.rendered
      insert(tab, pane, pane.tabs.length)
    }
    const tab = pane.tabs[n.active] ?? pane.tabs[0]
    shows.push(async () => (tab ? activate(tab, false) : blank(pane)))
    return pane
  }
  root = make(saved ?? { tabs: [], active: 0 })
  const panes = allPanes()
  current = panes[active] ?? panes[0]
  current.el.classList.add('current')
  place()
  if (panes.length === 1 && !current.tabs.length) {
    insert(new Tab(new Doc()), current, 0)
    return activate(current.tabs[0], false)
  }
  return Promise.all(shows.map((f) => f()))
}
