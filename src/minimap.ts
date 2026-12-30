// The code overview: a card floating at the right of each pane.
//
// Lines are drawn into a canvas a few screens tall which is then only moved, so scrolling costs next to nothing.
// Rows are a whole number of device pixels, so they look the same at every position instead of shimmering.
import { forceParsing, syntaxTree, syntaxTreeAvailable } from '@codemirror/language'
import { EditorView, ViewPlugin } from '@codemirror/view'
import type { ViewUpdate } from '@codemirror/view'
import { highlightTree } from '@lezer/highlight'
import { anim } from './dom'
import { onSettings } from './settings'
import { TOKEN_NAMES, tokenNames } from './theme'

const COLS = 90 // px, and characters, across
const MARGIN = 8 // around the card
const PAD = 6 // inside it, and its border
/** Files up to this long are colored to the end; past it, a bit beyond what the map shows. */
const PARSE_ALL = 3_000_000
const STEP = 40_000

let palette: Record<string, string> = {}
function readPalette() {
  const css = getComputedStyle(document.documentElement)
  palette = { '': css.getPropertyValue('--text') }
  for (const n of TOKEN_NAMES) palette[n] = css.getPropertyValue(`--c-${n}`) || palette['']
}
const maps = new Set<Minimap>()
onSettings((p) => {
  if (!p.theme) return
  // main.ts applies the theme inside a view transition, which takes a moment to start
  setTimeout(() => {
    readPalette()
    maps.forEach((m) => m.repaint())
  }, 60)
})
const idle = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 300 }) : setTimeout(fn, 30))

interface Layout {
  /** CSS pixels per line. */
  row: number
  height: number
  /** First line in the window, counted from 0, with the part of it already scrolled past. */
  top: number
  seen: number
  /** How far the slider moves per line scrolled; less than `row` once the map itself has to scroll. */
  pace: number
  off: number
}

class Minimap {
  private dom = document.createElement('div')
  private inner = this.dom.appendChild(document.createElement('div'))
  private canvas = this.inner.appendChild(document.createElement('canvas'))
  private slider = this.inner.appendChild(document.createElement('div'))
  private ctx = this.canvas.getContext('2d')!
  private frame = 0
  private typing = 0
  private alive = true
  private parsing = false
  /** What the canvas holds: lines [first, last), at which scale, colored up to which position. */
  private drawn = { first: 0, last: 0, dpr: 0, colored: 0 }
  private stale = true

  constructor(private view: EditorView) {
    this.dom.className = 'minimap'
    this.dom.setAttribute('aria-hidden', 'true')
    this.slider.className = 'slider'
    view.dom.append(this.dom)
    view.scrollDOM.addEventListener('scroll', this.later, { passive: true })
    this.dom.addEventListener('pointerdown', this.grab)
    this.dom.addEventListener('wheel', this.wheel, { passive: true })
    if (!palette['']) readPalette()
    maps.add(this)
    this.later()
    this.parseAhead()
  }

  update(u: ViewUpdate) {
    if (u.docChanged) {
      // Waits for a pause in the typing
      clearTimeout(this.typing)
      this.typing = window.setTimeout(this.repaint, 50)
      this.parseAhead()
    } else if (syntaxTree(u.startState) !== syntaxTree(u.state)) {
      const { first, last, colored } = this.drawn
      if (last > first && colored < u.state.doc.line(Math.min(last, u.state.doc.lines)).to) this.stale = true
      this.parseAhead()
    }
    if (this.stale || u.geometryChanged || u.viewportChanged) this.later()
  }

  destroy() {
    this.alive = false
    maps.delete(this)
    clearTimeout(this.typing)
    cancelAnimationFrame(this.frame)
    this.view.scrollDOM.removeEventListener('scroll', this.later)
    // Switching tabs swaps minimaps too, and that should be instant; only turning it off fades
    if (document.documentElement.classList.contains('map-anim')) void anim(this.dom, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(24px)' }], 180).then(() => this.dom.remove())
    else this.dom.remove()
  }

  repaint = () => {
    this.stale = true
    this.later()
  }
  private later = () => {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0
      this.draw()
    })
  }

  /** The editor only reads a little past the window. This has it read the rest, in slices short enough to go unnoticed. */
  private parseAhead() {
    if (this.parsing) return
    const { state } = this.view
    const goal = state.doc.length <= PARSE_ALL ? state.doc.length : Math.min(state.doc.length, state.doc.line(Math.min(state.doc.lines, Math.max(1, this.drawn.last))).to)
    if (syntaxTreeAvailable(state, goal)) return
    this.parsing = true
    idle(() => {
      this.parsing = false
      if (!this.alive) return
      const at = syntaxTree(this.view.state).length
      forceParsing(this.view, Math.min(goal, this.view.state.doc.length, at + STEP), 10)
      // When a slice finishes the view updates, and update() asks for the next one
      if (syntaxTree(this.view.state).length === at) setTimeout(() => this.alive && this.parseAhead(), 30)
    })
  }

  private layout(): Layout {
    const { view } = this
    const { scrollDOM } = view
    const { doc } = view.state
    const dpr = devicePixelRatio || 1
    const row = Math.max(2, Math.round(3 * dpr)) / dpr
    const page = scrollDOM.clientHeight
    const y = scrollDOM.getBoundingClientRect().top - view.documentTop
    const lineAt = (at: number) => {
      const b = view.lineBlockAtHeight(at)
      return doc.lineAt(b.from).number - 1 + (b.height ? Math.max(0, Math.min(1, (at - b.top) / b.height)) : 0)
    }
    const end = view.lineBlockAt(doc.length).bottom
    /** The line at the top of the window once it's scrolled all the way down; 0 if the whole file fits. */
    const last = Math.max(0, lineAt(end + view.documentPadding.bottom - page))
    const top = Math.min(last, Math.max(0, lineAt(y)))
    const seen = Math.max(1, lineAt(Math.min(end, y + page)) - top)
    const total = doc.lines * row
    const height = Math.max(0, Math.min(total, page - 2 * (MARGIN + PAD)))
    // The map and the slider both run on the line at the top of the window, so they can't drift apart:
    // at the start of the file both are at the top, at the end both are at the bottom
    const pace = last ? row - (total - height) / last : row
    return { row, height, top, seen, pace, off: top * (row - pace) }
  }

  private draw() {
    if (!this.alive || !this.view.scrollDOM.clientHeight) return
    const { row, height, top, seen, pace, off } = this.layout()
    const { doc } = this.view.state
    const dpr = devicePixelRatio || 1
    this.dom.classList.toggle('none', !doc.length)
    this.inner.style.height = `${height}px`
    // Lines of different heights (wrapped ones) make `seen` vary, and rounding must not push the slider out of the card
    const tall = Math.min(height, seen * row)
    this.slider.style.height = `${tall}px`
    this.slider.style.transform = `translateY(${Math.min(height - tall, top * pace)}px)`
    const from = Math.floor(off / row)
    const to = Math.min(doc.lines, Math.ceil((off + height) / row))
    const d = this.drawn
    if (this.stale || from < d.first || to > d.last || d.dpr !== dpr) {
      const spare = to - from
      this.paint(Math.max(0, from - spare), Math.min(doc.lines, to + spare), row, dpr)
      this.stale = false
      if (doc.length > PARSE_ALL) this.parseAhead()
    }
    this.canvas.style.transform = `translateY(${Math.round((this.drawn.first * row - off) * dpr) / dpr}px)`
  }

  private paint(first: number, last: number, row: number, dpr: number) {
    const { canvas, ctx } = this
    const { state } = this.view
    const { doc } = state
    const px = Math.round(row * dpr)
    const wide = Math.round(COLS * dpr)
    canvas.width = wide // also clears it
    canvas.height = (last - first) * px
    canvas.style.height = `${(last - first) * row}px`
    const [a, b] = [doc.line(first + 1).from, doc.line(Math.max(first + 1, last)).to]
    const tree = syntaxTree(state)
    this.drawn = { first, last, dpr, colored: Math.min(tree.length, b) }
    const spans: { from: number; to: number; name: string }[] = []
    // One enormous line (minified code) isn't worth coloring
    if (b - a < 600_000) highlightTree(tree, tokenNames, (from, to, name) => spans.push({ from, to, name }), a, b)
    let s = 0
    const { tabSize } = state
    for (let n = first; n < last; n++) {
      const line = doc.line(n + 1)
      const text = line.length > COLS ? line.text.slice(0, COLS) : line.text
      const y = (n - first) * px
      let col = 0
      for (let i = 0; i < text.length && col < COLS; ) {
        const c = text.charCodeAt(i)
        if (c === 9 || c === 32) {
          col += c === 9 ? tabSize - (col % tabSize) : 1
          i++
          continue
        }
        const pos = line.from + i
        while (s < spans.length && spans[s].to <= pos) s++
        const span = spans[s] && spans[s].from <= pos ? spans[s] : null
        const stop = Math.min(text.length, (span ? span.to : (spans[s]?.from ?? Infinity)) - line.from)
        let e = i + 1
        while (e < stop && text.charCodeAt(e) !== 32 && text.charCodeAt(e) !== 9) e++
        ctx.fillStyle = palette[span?.name.split(' ')[0] ?? ''] ?? palette['']
        const x = Math.round(col * dpr)
        ctx.fillRect(x, y, Math.round((col + e - i) * dpr) - x, px - 1)
        col += e - i
        i = e
      }
    }
  }

  /** Scrolls so that this line (from 0, fractions allowed) is at the top. */
  private scrollTo(top: number) {
    const { view } = this
    const { doc } = view.state
    const at = Math.max(0, Math.min(doc.lines - 1, top))
    const block = view.lineBlockAt(doc.line(Math.floor(at) + 1).from)
    view.scrollDOM.scrollTop = block.top + view.documentPadding.top + (at % 1) * block.height
  }
  /** Click to jump there, drag to scroll. */
  private grab = (e: PointerEvent) => {
    if (e.button) return
    e.preventDefault()
    const at = (m: PointerEvent) => m.clientY - this.inner.getBoundingClientRect().top
    let { top, seen, pace, row, off } = this.layout()
    let hold = at(e) - top * pace
    if (hold < 0 || hold > seen * row) {
      this.scrollTo((at(e) + off) / row - seen / 2)
      top = this.layout().top
      hold = at(e) - top * pace
    }
    this.dom.classList.add('held')
    this.dom.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => this.scrollTo((at(m) - hold) / this.layout().pace)
    this.dom.addEventListener('pointermove', move)
    this.dom.addEventListener('lostpointercapture', () => {
      this.dom.removeEventListener('pointermove', move)
      this.dom.classList.remove('held')
    }, { once: true })
  }
  private wheel = (e: WheelEvent) => {
    if (!e.ctrlKey) this.view.scrollDOM.scrollTop += e.deltaMode ? e.deltaY * this.view.defaultLineHeight : e.deltaY
  }
}
export const minimap = [ViewPlugin.fromClass(Minimap), EditorView.editorAttributes.of({ class: 'has-map' })]
