// Every command, its shortcut and its place in the menus. The menu bar, the command palette, the shortcut list
// and the keyboard all read from here.
import { addCursorAbove, addCursorBelow, copyLineDown, cursorMatchingBracket, deleteLine, deleteTrailingWhitespace, indentLess, indentMore, insertBlankLine, moveLineDown, moveLineUp, selectAll, selectLine, selectMatchingBracket, selectParentSyntax, toggleBlockComment, toggleComment, toggleTabFocusMode } from '@codemirror/commands'
import { foldAll, foldCode, unfoldAll, unfoldCode } from '@codemirror/language'
import { findNext, findPrevious, selectNextOccurrence, selectSelectionMatches } from '@codemirror/search'
import { EditorSelection } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { open, openHandle, revert, save, saveAll, saveWith, setEol } from './actions'
import { desktop } from './disk'
import { ask, dialogOpen, h, isMac, toast } from './dom'
import { ENCODINGS, EOLS, canPickFolder, hasPermission } from './files'
import type { Encoding, Eol } from './files'
import { openFind } from './find'
import { menuOpen } from './menu'
import type { Item } from './menu'
import { hasFolder } from './session'
import { LIGHT, DEFAULTS, THEMES, set, settings } from './settings'
import type { Theme } from './settings'
import { tellApart } from './places'
import { recents, saveRecents } from './store'
import * as ws from './workspace'

export interface Command {
  title: string
  /** Other words to find it by in the search panel. */
  also?: string
  /** In order of preference. "app:" ones only reach us in the installed app; browser tabs keep them. */
  keys?: string[]
  run: () => unknown
  /** Works on the text, so its shortcut only counts while typing in an editor. */
  text?: boolean
  checked?: () => boolean
  hidden?: () => boolean
}

const url = import.meta.env.BASE_URL
export const installed = () => !!desktop || matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)').matches || (navigator as any).standalone === true

/** Filled in by main.ts. */
export const pwa: { install: (() => void) | null; check: (() => Promise<void>) | null } = { install: null, check: null }

const palette = (prefix = '') => import('./palette').then((m) => m.openPalette(prefix), stale)
const sidebar = () => import('./sidebar')
/** A chunk that won't load means this window is older than what's installed, or there's no connection. */
export const stale = () =>
  void toast('That part of SuperLite couldn’t be loaded. It may have been updated in another window.', 'err', [{ label: 'Reload', primary: true, run: () => location.reload() }, { label: 'Later' }])

const cm = (cmd: (v: EditorView) => boolean) => () => {
  if (!ws.activePane().shown) return
  const pane = ws.textPane()
  cmd(pane.view)
  pane.view.focus()
}
const mapText = (fn: (s: string) => string) =>
  cm((v) => {
    const word = v.state.selection.ranges.map((r) => (r.empty ? (v.state.wordAt(r.head) ?? r) : r))
    v.dispatch({ changes: word.map((r) => ({ from: r.from, to: r.to, insert: fn(v.state.sliceDoc(r.from, r.to)) })), userEvent: 'input' })
    return true
  })
/** Sorts the selected lines, or the whole file. */
const sortLines = cm((v) => {
  const { doc, selection } = v.state
  const r = selection.main.empty ? { from: 0, to: doc.length } : selection.main
  const from = doc.lineAt(r.from).from
  let end = doc.lineAt(r.to)
  if (r.to === end.from && end.number > 1 && r.to > r.from) end = doc.line(end.number - 1)
  const lines = doc.sliceString(from, end.to).split('\n')
  v.dispatch({ changes: { from, to: end.to, insert: lines.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join('\n') }, userEvent: 'input' })
  return true
})
const joinLines = cm((v) => {
  const { doc } = v.state
  const seen = new Set<number>()
  const changes = []
  for (const r of v.state.selection.ranges) {
    const last = Math.max(doc.lineAt(r.to).number - 1, doc.lineAt(r.from).number)
    for (let n = doc.lineAt(r.from).number; n <= last && n < doc.lines; n++) {
      if (seen.has(n)) continue
      seen.add(n)
      const [a, b] = [doc.line(n), doc.line(n + 1)]
      const text = b.text.trimStart()
      changes.push({ from: a.from + a.text.trimEnd().length, to: b.to - text.length, insert: text && a.text.trim() ? ' ' : '' })
    }
  }
  v.dispatch({ changes, userEvent: 'delete' })
  return true
})
const splitLines = cm((v) => {
  const { doc, selection } = v.state
  const out = selection.ranges.flatMap((r) => {
    const parts = []
    for (let pos = r.from; pos <= r.to; ) {
      const line = doc.lineAt(pos)
      if (pos !== r.to || r.empty || pos !== line.from) parts.push(EditorSelection.range(pos, Math.min(line.to, r.to)))
      pos = line.to + 1
    }
    return parts
  })
  v.dispatch({ selection: EditorSelection.create(out), userEvent: 'select' })
  return true
})
const singleCursor = cm((v) => (v.dispatch({ selection: v.state.selection.asSingle(), userEvent: 'select' }), true))
const nextOccurrence = cm((v) => selectNextOccurrence(v))
const allOccurrences = cm((v) => {
  if (v.state.selection.main.empty) selectNextOccurrence(v)
  return selectSelectionMatches(v)
})
const clip = (what: 'cut' | 'copy') => {
  const run = cm(() => document.execCommand(what))
  return () => (what === 'copy' && ws.activePane().page ? document.execCommand('copy') : run())
}
const selectText = cm(selectAll)
const paste = async () => {
  const text = await navigator.clipboard.readText().catch(() => null)
  if (text == null) return toast(`The browser blocked that. Press ${label('Mod-v')} instead.`)
  cm((v) => {
    v.dispatch(v.state.replaceSelection(v.state.toText(text)), { userEvent: 'input.paste', scrollIntoView: true })
    return true
  })()
}

const cycle = (by: number) => () => {
  const { tabs, active } = ws.activePane()
  if (tabs.length > 1) void ws.activate(tabs[(tabs.indexOf(active!) + by + tabs.length) % tabs.length])
}
const shiftTab = (by: number) => () => {
  const pane = ws.activePane()
  const to = pane.tabs.indexOf(pane.active!) + by
  if (pane.active && to >= 0 && to < pane.tabs.length) ws.moveTab(pane.active, pane, to)
}
const nthPane = (n: number) => () => ws.allPanes()[n] && ws.focusPane(ws.allPanes()[n])
const toPane = (n: number) => () => {
  const to = ws.allPanes()[n]
  const tab = ws.activeTab()
  if (to && tab && to !== tab.pane) ws.moveTab(tab, to, to.tabs.length)
}
const zoom = (by: number) => () => set({ fontSize: by ? Math.max(8, Math.min(40, settings.fontSize + by)) : DEFAULTS.fontSize })

const isMd = () => ws.activeDoc()?.lang.id === 'md'

const C: Record<string, Command> = {
  new: { title: 'New File', also: 'tab create', keys: ['app:Mod-n', 'Alt-n', 'app:Mod-t'], run: () => ws.newFile() },
  open: { title: 'Open File…', also: 'load browse', keys: ['Mod-o'], run: open },
  openFolder: { title: 'Open Folder…', also: 'project directory', keys: ['Mod-Shift-o'], run: () => sidebar().then((m) => m.pickFolder(), stale), hidden: () => !canPickFolder },
  closeFolder: { title: 'Close Folder', run: () => sidebar().then((m) => m.closeFolder(), stale), hidden: () => !hasFolder() },
  save: { title: 'Save', keys: ['Mod-s'], run: () => save() },
  saveAs: { title: 'Save As…', also: 'rename export', keys: ['Mod-Shift-s'], run: () => save(undefined, true) },
  saveAll: { title: 'Save All', keys: ['Mod-Alt-s'], run: saveAll },
  newWindow: { title: 'New Window', keys: ['app:Mod-Shift-n', 'Alt-Shift-n'], run: () => desktop ? desktop.newWindow() : window.open(url, '_blank', installed() ? `width=${outerWidth},height=${outerHeight}` : '') },
  close: { title: 'Close File', also: 'tab', keys: ['app:Mod-w', 'Alt-w'], run: () => ws.activeTab() && ws.closeTab(ws.activeTab()!) },
  reopen: { title: 'Reopen Closed File', also: 'tab undo close', keys: ['app:Mod-Shift-t', 'Alt-Shift-t'], run: ws.reopenClosed },
  revert: { title: 'Revert File', also: 'reload discard', run: () => revert() },
  closeAll: { title: 'Close All Files', also: 'tabs', run: () => ws.closeTabs(ws.allTabs()) },

  undo: { title: 'Undo', keys: ['Mod-z'], run: cm(ws.undoDoc), text: true },
  redo: { title: 'Redo', keys: isMac ? ['Mod-Shift-z'] : ['Mod-y', 'Mod-Shift-z'], run: cm(ws.redoDoc), text: true },
  cut: { title: 'Cut', run: clip('cut') },
  copy: { title: 'Copy', run: clip('copy') },
  paste: { title: 'Paste', run: paste },
  comment: { title: 'Toggle Comment', also: 'uncomment', keys: ['Mod-/'], run: cm(toggleComment), text: true },
  blockComment: { title: 'Toggle Block Comment', keys: ['Mod-Shift-/'], run: cm(toggleBlockComment), text: true },
  indent: { title: 'Indent', keys: ['Mod-]'], run: cm(indentMore), text: true },
  outdent: { title: 'Unindent', keys: ['Mod-['], run: cm(indentLess), text: true },
  lineUp: { title: 'Move Line Up', keys: ['Mod-Shift-ArrowUp', 'Alt-ArrowUp'], run: cm(moveLineUp), text: true },
  lineDown: { title: 'Move Line Down', keys: ['Mod-Shift-ArrowDown', 'Alt-ArrowDown'], run: cm(moveLineDown), text: true },
  duplicate: { title: 'Duplicate Line', also: 'copy', keys: ['Mod-Shift-d'], run: cm(copyLineDown), text: true },
  deleteLine: { title: 'Delete Line', also: 'remove', keys: ['Mod-Shift-k'], run: cm(deleteLine), text: true },
  join: { title: 'Join Lines', keys: ['Mod-j'], run: joinLines, text: true },
  lineAfter: { title: 'Insert Line After', keys: ['Mod-Enter'], run: cm(insertBlankLine), text: true },
  upper: { title: 'Upper Case', also: 'uppercase capital', keys: ['Mod-k Mod-u'], run: mapText((s) => s.toUpperCase()), text: true },
  lower: { title: 'Lower Case', also: 'lowercase', keys: ['Mod-k Mod-l'], run: mapText((s) => s.toLowerCase()), text: true },
  sort: { title: 'Sort Lines', also: 'order alphabetical', keys: ['F9'], run: sortLines, text: true },
  trim: { title: 'Trim Trailing Spaces', also: 'whitespace clean', run: cm(deleteTrailingWhitespace) },

  selectAll: { title: 'Select All', keys: ['Mod-a'], run: () => (ws.activePane().page ? ws.activePane().page!.selectAll() : selectText()), text: true },
  selectLine: { title: 'Expand Selection to Line', keys: ['Mod-l'], run: cm(selectLine), text: true },
  selectScope: { title: 'Expand Selection to Scope', keys: ['Mod-Shift-a'], run: cm(selectParentSyntax), text: true },
  selectBrackets: { title: 'Expand Selection to Brackets', keys: ['Mod-Shift-m'], run: cm(selectMatchingBracket), text: true },
  nextMatch: { title: 'Add Next Occurrence', also: 'multiple cursors multi select', keys: ['Mod-d'], run: nextOccurrence, text: true },
  allMatches: { title: 'Select All Occurrences', also: 'multiple cursors multi', keys: ['Alt-F3'], run: allOccurrences, text: true },
  splitLines: { title: 'Split Selection into Lines', also: 'multiple cursors multi', keys: ['Mod-Shift-l'], run: splitLines, text: true },
  cursorUp: { title: 'Add Cursor Above', also: 'multiple cursors multi', keys: ['Mod-Alt-ArrowUp'], run: cm(addCursorAbove), text: true },
  cursorDown: { title: 'Add Cursor Below', also: 'multiple cursors multi', keys: ['Mod-Alt-ArrowDown'], run: cm(addCursorBelow), text: true },
  undoCursor: { title: 'Undo Last Selection', keys: ['Mod-u'], run: cm(ws.undoCursor), text: true },
  redoCursor: { title: 'Redo Last Selection', keys: ['Mod-Shift-u'], run: cm(ws.redoCursor), text: true },
  single: { title: 'Single Selection', run: singleCursor },

  find: { title: 'Find…', also: 'search text', keys: ['Mod-f'], run: () => ws.activePane().shown && openFind(ws.textPane().view, false) },
  replace: { title: 'Replace…', also: 'search substitute change', keys: ['Mod-r', isMac ? 'Mod-Alt-f' : 'Mod-h'], run: () => ws.activePane().shown && openFind(ws.textPane().view, true) },
  findNext: { title: 'Find Next', keys: ['F3'], run: cm(findNext) },
  findPrev: { title: 'Find Previous', keys: ['Shift-F3'], run: cm(findPrevious) },

  sidebar: { title: 'Side Bar', also: 'files explorer tree folder panel', keys: ['Mod-b'], run: () => sidebar().then((m) => m.toggle(), stale), checked: () => settings.sidebar, hidden: () => !canPickFolder },
  minimap: { title: 'Minimap', also: 'overview scroll map', run: () => set({ minimap: !settings.minimap }), checked: () => settings.minimap },
  wrap: { title: 'Word Wrap', also: 'line soft long', keys: ['Alt-z'], run: () => set({ wrap: !settings.wrap }), checked: () => settings.wrap },
  render: { title: 'Preview Markdown', also: 'render view as page md html readme', keys: ['Alt-r'], run: () => isMd() && ws.setRendered(ws.activeTab()!, !ws.activeTab()!.rendered), checked: () => !!ws.activeTab()?.asPage, hidden: () => !isMd() },
  splitRight: { title: 'Split Right', also: 'pane side by side vertical view', keys: ['Mod-\\'], run: () => ws.splitView('right') },
  splitDown: { title: 'Split Down', also: 'pane horizontal view', keys: ['Mod-Shift-\\'], run: () => ws.splitView('down') },
  unsplit: { title: 'Close Pane', also: 'merge remove split', keys: ['Mod-Alt-w'], run: () => ws.mergePane() },
  ...Object.fromEntries(
    (Object.keys(ws.LAYOUTS) as ws.Layout[]).map((k, i) => [`layout.${k}`, { title: `Layout: ${ws.LAYOUTS[k].replace(':', ',')}`, also: 'split panes quadrants columns rows view', keys: [`Alt-Shift-${[1, 2, 3, 8, 5][i]}`], run: () => ws.setLayout(k) }]),
  ),
  bigger: { title: 'Larger Text', also: 'zoom in font size increase', keys: ['Mod-='], run: zoom(1) },
  smaller: { title: 'Smaller Text', also: 'zoom out font size decrease', keys: ['Mod--'], run: zoom(-1) },
  resetSize: { title: 'Reset Text Size', also: 'zoom font', keys: ['Mod-0'], run: zoom(0) },
  mode: { title: 'Switch Light/Dark', also: 'theme color scheme mode appearance night day', run: () => set({ theme: settings.theme === LIGHT ? settings.dark : LIGHT }) },
  ...Object.fromEntries((Object.keys(THEMES) as Theme[]).map((t) => [`theme.${t}`, { title: `Theme: ${THEMES[t]}`, also: `color scheme ${t === 'daylight' ? 'light' : 'dark'} mode appearance`, run: () => set({ theme: t }), checked: () => settings.theme === t }])),
  fold: { title: 'Fold', also: 'collapse', keys: ['Mod-Shift-['], run: cm(foldCode), text: true },
  unfold: { title: 'Unfold', also: 'expand', keys: ['Mod-Shift-]'], run: cm(unfoldCode), text: true },
  foldAll: { title: 'Fold All', also: 'collapse', run: cm(foldAll) },
  unfoldAll: { title: 'Unfold All', also: 'expand', run: cm(unfoldAll) },
  tabFocus: { title: 'Toggle Tab Key Moving Focus', run: cm(toggleTabFocusMode) },

  goto: { title: 'Search Everything…', keys: ['Mod-p'], run: () => palette() },
  symbol: { title: 'Go to Symbol…', also: 'function class method heading outline', keys: ['Mod-Shift-r'], run: () => palette('@') },
  line: { title: 'Go to Line…', also: 'number jump', keys: ['Mod-g'], run: () => palette(':') },
  bracket: { title: 'Go to Matching Bracket', also: 'jump', keys: ['Mod-m'], run: cm(cursorMatchingBracket), text: true },
  nextTab: { title: 'Next File', also: 'tab switch', keys: ['app:Ctrl-Tab', 'Alt-PageDown', 'app:Mod-PageDown'], run: cycle(1) },
  prevTab: { title: 'Previous File', also: 'tab switch', keys: ['app:Ctrl-Shift-Tab', 'Alt-PageUp', 'app:Mod-PageUp'], run: cycle(-1) },
  tabRight: { title: 'Move File Right', keys: ['Alt-Shift-PageDown'], run: shiftTab(1) },
  tabLeft: { title: 'Move File Left', keys: ['Alt-Shift-PageUp'], run: shiftTab(-1) },
  nextPane: { title: 'Next Pane', also: 'focus switch', keys: ['F6'], run: () => nthPane((ws.allPanes().indexOf(ws.activePane()) + 1) % ws.allPanes().length)() },

  palette: { title: 'All Commands…', keys: ['Mod-Shift-p', 'F1'], run: () => palette('>') },
  language: { title: 'Set Language…', also: 'syntax highlighting mode type color', run: () => import('./palette').then((m) => m.pickLanguage(), stale) },
  shortcuts: { title: 'Keyboard Shortcuts', also: 'keys keyboard help hotkeys bindings', run: () => showKeys() },
  install: { title: 'Install SuperLite…', also: 'app desktop pwa download', run: () => pwa.install?.(), hidden: () => !pwa.install },
  update: { title: 'Check for Updates', also: 'version upgrade', run: () => pwa.check?.(), hidden: () => !pwa.check },
  github: { title: 'SuperLite on GitHub', also: 'source code bug report issue about', run: () => window.open('https://github.com/MohammadAdib/SuperLite', '_blank', 'noopener') },
}
for (let n = 1; n <= 9; n++)
  C[`tab${n}`] = { title: `Go to File ${n}`, keys: [isMac ? `Ctrl-${n}` : `Alt-${n}`], run: () => ws.activePane().tabs[n - 1] && ws.activate(ws.activePane().tabs[n - 1]), hidden: () => true }
for (let n = 1; n <= 4; n++) {
  C[`pane${n}`] = { title: `Go to Pane ${n}`, keys: [`app:Mod-${n}`], run: nthPane(n - 1), hidden: () => ws.allPanes().length < n || n > ws.allPanes().length }
  C[`toPane${n}`] = { title: `Move File to Pane ${n}`, keys: [`Mod-Shift-${n}`], run: toPane(n - 1), hidden: () => ws.allPanes().length < n }
}
export const commands = C
export const exec = (id: string) => C[id].run()

// ------------------------------------------------------------------- shortcuts
const MAC: Record<string, string> = { Mod: '⌘', Shift: '⇧', Alt: '⌥', Ctrl: '⌃' }
const NAMES: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', PageUp: 'PgUp', PageDown: 'PgDn' }
/** "Mod-Shift-p" as it's written on this system's keyboard. */
export const label = (key: string) =>
  key
    .split(' ')
    .map((k) => {
      const parts = k.split(/-(?=.)/)
      return isMac ? parts.map((p) => MAC[p] ?? NAMES[p] ?? p.toUpperCase()).join('') : parts.map((p) => (p === 'Mod' ? 'Ctrl' : (NAMES[p] ?? (p.length === 1 ? p.toUpperCase() : p)))).join('+')
    })
    .join(' ')
/** The shortcut to show: the first that works in this window. */
export function keyOf(id: string) {
  const app = installed()
  const k = C[id].keys?.find((x) => app || !x.startsWith('app:'))
  return k ? label(k.replace('app:', '')) : ''
}

const bound = new Map<string, Command>()
for (const c of Object.values(C)) for (const k of c.keys ?? []) bound.set(k.replace('app:', '').toLowerCase(), c)
const prefixes = new Set([...bound.keys()].filter((k) => k.includes(' ')).map((k) => k.split(' ')[0]))
const CODES: Record<string, string> = { BracketLeft: '[', BracketRight: ']', Backslash: '\\', Slash: '/', Equal: '=', Minus: '-' }

let chord = ''
window.addEventListener('keydown', (e) => {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return
  if (dialogOpen() || menuOpen() || e.isComposing || e.getModifierState('AltGraph')) return
  const mods = `${(isMac ? e.metaKey : e.ctrlKey) ? 'mod-' : ''}${isMac && e.ctrlKey ? 'ctrl-' : ''}${e.altKey ? 'alt-' : ''}${e.shiftKey ? 'shift-' : ''}`
  // By character first, then by position, which covers shifted digits, Option on Mac and non-Latin layouts
  const code = /^(?:Key|Digit)(.)$/.exec(e.code)?.[1] ?? CODES[e.code]
  let hit: Command | undefined
  for (const key of [e.key, code]) {
    if (!key) continue
    const k = (mods + key).toLowerCase()
    if (!chord && prefixes.has(k)) {
      chord = k
      setTimeout(() => (chord = ''), 1500)
      return e.preventDefault()
    }
    hit ??= bound.get(chord ? `${chord} ${k}` : k) ?? (mods.startsWith('mod-') && !isMac ? bound.get(k.replace('mod-', 'ctrl-')) : undefined)
  }
  if (chord) {
    chord = ''
    e.preventDefault()
  }
  if (!hit) return
  if (hit.text && !(e.target as HTMLElement).closest?.('.cm-content')) return
  e.preventDefault()
  e.stopPropagation()
  if (e.repeat && !hit.text && !hit.title.startsWith('Find') && !hit.title.endsWith('File')) return
  void hit.run()
}, true)

// ------------------------------------------------------------------- menus
type Entry = string | { label: string; sub: () => Item[] | Promise<Item[]> }
export const item = (id: string, name = C[id].title): Item => ({ label: name, key: keyOf(id), run: () => void C[id].run(), checked: C[id].checked?.() })
const expand = (list: Entry[]): Item[] => {
  const out: Item[] = []
  for (const x of list) {
    if (typeof x !== 'string') out.push(x)
    else if (x === '-') out.length && out.at(-1) !== '-' && out.push(x)
    else if (!C[x].hidden?.()) out.push(item(x))
  }
  return out
}

const openRecent = async (): Promise<Item[]> => {
  const list = await recents()
  if (!list.length) return [{ label: 'Nothing yet', disabled: true }]
  const label = (r: (typeof list)[0]) => (r.handle.kind === 'directory' ? `${r.name}/` : r.name)
  const where = tellApart(list.map((r) => ({ name: label(r), folders: r.folders })))
  const go = (h: FileSystemHandle) => (h.kind === 'file' ? openHandle(h as FileSystemFileHandle) : sidebar().then((m) => m.openFolder(h as FileSystemDirectoryHandle), stale))
  return [
    { label: 'Reopen Closed File', key: keyOf('reopen'), run: ws.reopenClosed },
    '-',
    ...list.map((r, i): Item => ({ label: label(r), note: where[i], run: () => void hasPermission(r.handle, 'read', true).then((ok) => (ok ? go(r.handle) : undefined)) })),
    '-',
    { label: 'Clear List', run: () => void saveRecents([]).then(() => ws.emit('layout')) },
  ]
}
export const encodings = (run: (e: Encoding) => void) => (): Item[] =>
  (Object.keys(ENCODINGS) as Encoding[]).map((e) => ({ label: ENCODINGS[e], checked: ws.activeDoc()?.enc === e, run: () => run(e) }))
export const reopenWith = encodings((e) => {
  const doc = ws.activeDoc()
  if (doc?.dirty) void ask(`Read ${doc.title} again?`, 'Reopening with another encoding replaces your unsaved changes.', [{ label: 'Reopen', value: 'go', primary: true }]).then((r) => r === 'go' && revert(e))
  else void revert(e)
})
export const lineEndings = (): Item[] => [
  { label: 'Windows (CRLF)', checked: ws.activeDoc()?.eol === '\r\n', run: () => setEol('\r\n') },
  { label: 'Unix, macOS (LF)', checked: ws.activeDoc()?.eol === '\n', run: () => setEol('\n') },
]
export const eolName = (e: Eol) => EOLS[e]
const ids = (start: string, names: Record<string, string>) => (): Item[] => Object.keys(names).map((k) => item(`${start}.${k}`, names[k]))
export const layouts = ids('layout', ws.LAYOUTS)

const splits = (): Item[] => [item('splitRight', 'Right'), item('splitDown', 'Down'), '-', ...layouts()]

export const MENUS: [string, () => Item[]][] = [
  ['File', () => expand(['new', 'open', 'openFolder', { label: 'Open Recent', sub: openRecent }, { label: 'Reopen with Encoding', sub: reopenWith }, '-', { label: 'Split View', sub: splits }, '-', 'save', { label: 'Save with Encoding', sub: encodings((e) => void saveWith(e)) }, 'saveAs', 'saveAll', '-', 'newWindow', '-', 'close', 'reopen', 'revert', 'closeAll', 'closeFolder'])],
  ['Edit', () => expand(['undo', 'redo', '-', 'cut', 'copy', 'paste', '-', 'comment', 'blockComment', 'indent', 'outdent', '-', 'lineUp', 'lineDown', 'duplicate', 'deleteLine', 'join', '-', 'upper', 'lower', 'sort', 'trim', { label: 'Line Endings', sub: lineEndings }])],
  ['Selection', () => expand(['selectAll', 'selectLine', 'selectScope', 'selectBrackets', '-', 'nextMatch', 'allMatches', 'splitLines', 'cursorUp', 'cursorDown', 'single', '-', 'undoCursor', 'redoCursor'])],
  ['Find', () => expand(['find', 'findNext', 'findPrev', '-', 'replace'])],
  ['View', () => expand(['splitRight', 'splitDown', 'unsplit', { label: 'Layout', sub: layouts }, '-', 'sidebar', 'minimap', 'wrap', 'render', '-', { label: 'Theme', sub: ids('theme', THEMES) }, 'mode', '-', 'bigger', 'smaller', 'resetSize', '-', 'fold', 'unfold', 'foldAll', 'unfoldAll'])],
  ['Goto', () => expand(['goto', 'symbol', 'line', 'bracket', '-', 'nextTab', 'prevTab', 'tabRight', 'tabLeft', '-', 'nextPane'])],
  ['Help', () => expand(['palette', 'shortcuts', '-', 'install', 'update', 'github'])],
]

function showKeys() {
  const mouse: [string, string][] = [
    ['Drag a tab', 'Reorder, or move to another pane'],
    ['Drag a tab to an edge', 'Split the pane'],
    ['Double-click a divider', 'Even out the panes'],
    [`${label('Mod-x').slice(0, -1).replace(/\+$/, '')}+click`, 'Add a cursor'],
    ['Alt+drag', 'Select a column'],
    ['Middle-click a tab', 'Close it'],
  ]
  const list = Object.entries(C).filter(([id, c]) => c.keys && !c.hidden?.() && keyOf(id))
  const row = (k: string, what: string) => h('div', {}, h('span', {}, what), h('kbd', {}, k))
  void ask('Keyboard shortcuts', h('div', { class: 'keys' }, ...mouse.map(([k, w]) => row(k, w)), ...list.map(([id, c]) => row(keyOf(id), c.title.replace('…', '')))))
}
