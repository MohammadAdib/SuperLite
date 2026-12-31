// The search panel (Ctrl+P): open and recent files, the open folder, every command, and the names defined in the
// current file, all at once. A prefix narrows it: > commands, @ symbols, : line.
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { highlightTree } from '@lezer/highlight'
import { openHandle } from './actions'
import { commands, keyOf } from './commands'
import { GLYPH, anim, h, icon } from './dom'
import { openFind } from './find'
import { LANGS } from './languages'
import { folderFiles } from './sidebar'
import { foldersOf, tellApart } from './places'
import { recents } from './store'
import { symbolTags } from './theme'
import { activate, activeDoc, activePane, allPanes, setLang, textPane } from './workspace'

interface Row {
  text: string
  note?: string
  /** A symbol's kind, or which icon to show. */
  mark?: string
  /** Heading it goes under while nothing has been typed. */
  group?: string
  /** Other words people might look for it by. */
  also?: string
  /** Settles near-ties between kinds of results. */
  boost?: number
  run: () => void
  /** Shows where it leads while it's only highlighted. */
  peek?: () => void
}

interface Hit {
  score: number
  hits: number[]
  /** Matched as typed or word by word, rather than on scattered letters. */
  words?: boolean
}
/** The query as typed ranks first, then its words in any order, then its letters in order ("spr" finds Split Right). */
function match(q: string, text: string, also = ''): Hit | null {
  if (!q) return { score: 0, hits: [] }
  const low = text.toLowerCase()
  const base = low.lastIndexOf('/') + 1
  const at = low.indexOf(q, base) >= 0 ? low.indexOf(q, base) : low.indexOf(q)
  if (at >= 0) {
    const starts = at === base || /[^a-z0-9]/.test(low[at - 1] ?? ' ')
    return { score: 1000 + (starts ? 300 : 0) + (at === base ? 100 : 0) + (at >= base ? 200 : 0) - text.length, words: true, hits: Array.from({ length: q.length }, (_, i) => at + i) }
  }
  const words = q.split(/\s+/)
  if (also && words.every((w) => low.includes(w) || ` ${also}`.includes(` ${w}`)))
    return { score: 900 - text.length, words: true, hits: words.flatMap((w) => (low.includes(w) ? Array.from({ length: w.length }, (_, i) => low.indexOf(w) + i) : [])) }
  if (words.length > 1 && words.every((w) => low.includes(w))) return { score: 700 - text.length, words: true, hits: words.flatMap((w) => Array.from({ length: w.length }, (_, i) => low.indexOf(w) + i)) }
  const hits: number[] = []
  let score = 0
  let from = 0
  for (const c of q) {
    if (c === ' ') continue
    const i = low.indexOf(c, from)
    if (i < 0) return null
    const boundary = i === 0 || /[^a-z0-9]/.test(low[i - 1]) || (text[i] !== low[i] && text[i - 1] === low[i - 1])
    score += (i === from && hits.length ? 12 : 0) + (boundary ? 10 : 0) - Math.min(8, i - from)
    hits.push(i)
    from = i + 1
  }
  return score > q.length * 3 ? { score: score - text.length / 10, hits } : null // scattered letters aren't a match
}

/** `last` always shows, below the matches. */
interface Result { q: string; rows: Row[]; last?: Row }
let close: (() => void) | null = null

function panel(placeholder: string, value: string, rowsFor: (input: string) => Result | Promise<Result>) {
  close?.()
  const pane = activePane()
  const top = pane.view.scrollSnapshot()
  const pageTop = pane.page?.el.scrollTop
  let peeked = false
  let shown: Row[] = []
  let items: HTMLElement[] = []
  let at = 0
  let turn = 0
  const input = h('input', { type: 'text', placeholder, 'aria-label': placeholder, spellcheck: 'false', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list' }) as HTMLInputElement
  const list = h('div', { class: 'plist', id: 'palette-list', role: 'listbox' })
  const box = h('div', { class: 'palette', role: 'dialog', 'aria-label': placeholder }, input, list)
  const select = (i: number, peek = true) => {
    items[at]?.classList.remove('on')
    at = i
    const el = items[at]
    el?.classList.add('on')
    el?.scrollIntoView({ block: 'nearest' })
    if (peek && shown[at]?.peek) {
      peeked = true
      shown[at].peek!()
    }
  }
  const draw = async (typed: boolean) => {
    const mine = ++turn
    const { q, rows, last } = await rowsFor(input.value)
    if (mine !== turn) return
    const low = q.trim().toLowerCase()
    let found = rows.flatMap((r) => {
      const m = match(low, r.text, r.also)
      return m ? [{ r, m, score: m.score + (r.boost ?? 0) }] : []
    })
    // Loose matches are only a fallback; next to real ones they look like mistakes
    if (low && found.some((f) => f.m.words)) found = found.filter((f) => f.m.words)
    if (low) found.sort((a, b) => b.score - a.score)
    const top: { r: Row; m: Hit }[] = found.slice(0, 200)
    if (last) top.push({ r: last, m: { score: 0, hits: [] } })
    shown = top.map((f) => f.r)
    items = top.map(({ r, m }, i) => {
      const text = h('span', { class: 'pt' })
      const hits = new Set(m.hits)
      for (let c = 0; c < r.text.length; ) {
        const on = hits.has(c)
        let e = c
        while (e < r.text.length && hits.has(e) === on) e++
        text.append(on ? h('b', {}, r.text.slice(c, e)) : r.text.slice(c, e))
        c = e
      }
      const mark = r.mark && (r.mark in GLYPH ? h('i', { class: 'glyph', html: icon(r.mark as keyof typeof GLYPH) }) : h('i', { class: `sym ${r.mark}` }, r.mark[0].toUpperCase()))
      return h('div', { class: 'prow', role: 'option', onpointermove: () => at !== i && select(i, false), onclick: () => pick(i) }, mark, text, r.note ? h('span', { class: 'pn' }, r.note) : null)
    })
    // Headings only while browsing; once something is typed the best match simply comes first
    list.replaceChildren(...items.flatMap((el, i) => (!low && shown[i].group && shown[i].group !== shown[i - 1]?.group ? [h('div', { class: 'phead' }, shown[i].group!), el] : [el])))
    if (!shown.length && q) list.append(h('div', { class: 'pnone' }, 'No matches'))
    select(0, typed)
  }
  const done = (keep: boolean) => {
    close = null
    window.removeEventListener('pointerdown', outside, true)
    box.classList.add('going')
    void anim(box, [{ opacity: 1, transform: 'translate(-50%, 0)' }, { opacity: 0, transform: 'translate(-50%, -8px)' }], 110).then(() => box.remove())
    if (!keep && peeked) {
      pane.view.dispatch({ effects: top })
      if (pageTop != null) pane.page?.el.scrollTo(0, pageTop)
    }
    activePane().focus()
  }
  const pick = (i: number) => {
    const row = shown[i]
    if (!row) return
    done(true)
    row.run()
  }
  const outside = (e: Event) => box.contains(e.target as globalThis.Node) || done(false)
  input.addEventListener('input', () => void draw(true))
  input.addEventListener('keydown', (e) => {
    const n = shown.length
    if (e.key === 'ArrowDown') n && select((at + 1) % n)
    else if (e.key === 'ArrowUp') n && select((at + n - 1) % n)
    else if (e.key === 'PageDown') n && select(Math.min(n - 1, at + 10))
    else if (e.key === 'PageUp') n && select(Math.max(0, at - 10))
    else if (e.key === 'Enter') pick(at)
    else if (e.key === 'Escape') done(false)
    else return
    e.preventDefault()
    e.stopPropagation()
  })
  window.addEventListener('pointerdown', outside, true)
  close = () => done(false)
  document.body.append(box)
  input.value = value
  input.focus()
  void anim(box, [{ opacity: 0, transform: 'translate(-50%, -8px)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], 130)
  void draw(false)
}

const goto = (from: number, to = from) => {
  const { view } = activePane()
  view.dispatch({ selection: EditorSelection.range(from, to), effects: EditorView.scrollIntoView(from, { y: 'center' }), userEvent: 'select' })
  turnPage(from)
}
const look = (pos: number) => {
  activePane().view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
  turnPage(pos)
}
const turnPage = (pos: number) => {
  const { page, view } = activePane()
  page?.goTo(view.state.doc.lineAt(pos).number)
}

function symbols(budget: number): Row[] {
  const { state } = activePane().view
  const tree = ensureSyntaxTree(state, state.doc.length, budget)
  const rows: Row[] = []
  if (!tree) return rows
  let end = -1
  highlightTree(tree, symbolTags, (from, to, kind) => {
    const line = state.doc.lineAt(from)
    if (kind === 'heading') {
      if (line.from < end) return // a heading comes in several pieces
      end = line.to
      const text = line.text.replace(/^#+\s*|\s*#+\s*$/g, '')
      if (text) rows.push({ text, mark: kind, note: `${line.number}`, run: () => goto(line.from, line.to), peek: () => look(from) })
    } else rows.push({ text: state.sliceDoc(from, to), mark: kind, note: `${line.number}`, run: () => goto(from, to), peek: () => look(from) })
  })
  return rows
}

function line(q: string): Row[] {
  const { doc } = activePane().view.state
  const m = /^(\d+)(?::(\d+))?/.exec(q)
  if (!m) return [{ text: `Type a line number from 1 to ${doc.lines.toLocaleString()}`, run: () => {} }]
  const l = doc.line(Math.max(1, Math.min(doc.lines, +m[1])))
  const pos = Math.min(l.to, l.from + Math.max(0, +(m[2] ?? 1) - 1))
  return [{ text: `Go to line ${l.number.toLocaleString()}`, note: l.text.trim().slice(0, 80), run: () => goto(pos), peek: () => look(pos) }]
}

async function files(): Promise<Row[]> {
  const panes = allPanes()
  const tabs = [activePane(), ...panes.filter((x) => x !== activePane())].flatMap((p) => [...p.recent, ...p.tabs.filter((x) => !p.recent.includes(x))])
  const docs = [...new Set(tabs.map((t) => t.doc))]
  const [inFolder, list] = await Promise.all([folderFiles(), recents()])
  const recent: typeof list = []
  for (const r of list) {
    if (r.handle.kind !== 'file') continue
    let isOpen = false
    for (const d of docs) isOpen ||= d.name === r.name && (!d.handle || (await r.handle.isSameEntry(d.handle).catch(() => false)))
    if (!isOpen) recent.push(r)
  }
  const places = tellApart([...docs.map((d) => ({ name: d.title, folders: foldersOf(d.handle) ?? d.folders })), ...recent])
  // Typing the folder finds it too
  const row = (text: string, where: string, more: string) => ({ text, mark: 'file', note: [where, more].filter(Boolean).join(' · '), also: where.toLowerCase().replace(/[\\/]/g, ' ') })
  const rows = tabs.map((t): Row => ({ ...row(t.doc.title, places[docs.indexOf(t.doc)], panes.length > 1 ? `pane ${panes.indexOf(t.pane) + 1}` : ''), group: 'Open files', boost: 60, run: () => void activate(t) }))
  // The file you're in goes last, so Enter flips back to the previous one
  if (rows.length > 1) rows.push(rows.shift()!)
  recent.forEach((r, i) => rows.push({ ...row(r.name, places[docs.length + i], 'recent'), group: 'Recent files', boost: 30, run: () => void openHandle(r.handle as FileSystemFileHandle) }))
  for (const f of inFolder) rows.push({ text: f.path, mark: 'file', run: () => void openHandle(f.handle) })
  return rows
}

const cmd = (id: string): Row => ({ text: commands[id].title.replace('…', ''), also: commands[id].also, mark: 'command', group: 'Commands', note: keyOf(id), boost: COMMON.includes(id) ? 55 : 50, run: () => void commands[id].run() })
const cmds = () => Object.keys(commands).filter((id) => !commands[id].hidden?.()).map(cmd)
/** What the panel suggests before anything is typed. */
const COMMON = ['find', 'replace', 'open', 'new', 'splitRight', 'layout.grid', 'symbol', 'line', 'shortcuts']

export function openPalette(prefix = '') {
  let fileRows: Promise<Row[]> | null = null
  let names: Row[] | null = null
  panel('Search files, commands and symbols', prefix, async (text) => {
    const q = text.slice(1)
    if (text[0] === '>') return { q, rows: cmds() }
    if (text[0] === '@') return { q, rows: symbols(400) }
    if (text[0] === ':') return { q: '', rows: line(q) }
    const all = await (fileRows ??= files())
    if (!text.trim()) return { q: '', rows: [...all.filter((r) => r.group === 'Open files').slice(0, 7), ...all.filter((r) => r.group === 'Recent files').slice(0, 4), ...COMMON.map(cmd)] }
    if (/^\d+(:\d*)?$/.test(text)) return { q: '', rows: line(text) }
    names ??= symbols(50).map((r) => ({ ...r, boost: 20 }))
    const term = text.trim()
    return { q: text, rows: [...all, ...cmds(), ...names], last: { text: `Find \u201c${term}\u201d in this file`, mark: 'search', run: () => openFind(textPane().view, false, term) } }
  })
}

export function pickLanguage() {
  const doc = activeDoc()
  if (!doc) return
  const rows = LANGS.map((l): Row => ({ text: l.name, note: l === doc.lang ? 'current' : l.match.split(' ').filter((m) => m[0] !== '=').slice(0, 4).map((m) => `.${m}`).join(' '), run: () => void setLang(doc, l, true) }))
  panel('Set the language of this file', '', (q) => ({ q, rows }))
}
