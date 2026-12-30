// Dragging tabs (to reorder them, into other panes, or onto a pane's edge to split it) and dropping files.
import { EASE, anim, calm, h } from './dom'
import { activate, addPane, allPanes, blank, moveTab, place, splitView } from './workspace'
import type { Pane, Rect, Side, Tab } from './workspace'

type Target = { pane: Pane; index: number } | { pane: Pane; side: Side | 'center' }

const hint = h('div', { class: 'drop-hint' })
document.body.append(hint)
const box = (el: Element): Rect => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
}
const inside = (r: Rect, x: number, y: number, pad = 0) => x >= r.x && x < r.x + r.w && y >= r.y - pad && y < r.y + r.h + pad

/**
 * What a drop at this point would do: a slot in a tab strip, a side of a pane, or its middle.
 * `left` is the dragged tab's own left edge, which picks the slot it covers best.
 */
function targetAt(x: number, y: number, held?: Tab, left = x): Target | null {
  for (const pane of allPanes()) {
    if (inside(box(pane.strip), x, y, 6)) {
      const others = pane.tabs.filter((t) => t !== held)
      // Counted from widths, not positions, so tabs still sliding don't make the slot flicker
      const at = left - box(pane.tabsEl).x + pane.tabsEl.scrollLeft
      let edge = 0
      let index = 0
      for (const t of others) {
        if (at < edge + t.el.offsetWidth / 2) break
        edge += t.el.offsetWidth
        index++
      }
      return { pane, index }
    }
  }
  for (const pane of allPanes()) {
    const r = box(pane.body)
    if (!inside(r, x, y)) continue
    const fx = (x - r.x) / r.w
    const fy = (y - r.y) / r.h
    const sides: [number, Side][] = [[fx, 'left'], [1 - fx, 'right'], [fy, 'up'], [1 - fy, 'down']]
    const [d, side] = sides.sort((a, b) => a[0] - b[0])[0]
    return { pane, side: d < 0.28 && pane.tabs.length ? side : 'center' }
  }
  return null
}

let hinted = false
function showHint(t: Target | null) {
  if (!t || 'index' in t) {
    hint.classList.remove('show')
    hinted = false
    return
  }
  const r = box(t.pane.body)
  const half: Rect =
    t.side === 'left' ? { ...r, w: r.w / 2 } : t.side === 'right' ? { ...r, x: r.x + r.w / 2, w: r.w / 2 } : t.side === 'up' ? { ...r, h: r.h / 2 } : t.side === 'down' ? { ...r, y: r.y + r.h / 2, h: r.h / 2 } : r
  const put = (q: Rect) => Object.assign(hint.style, { left: `${q.x + 6}px`, top: `${q.y + 6}px`, width: `${q.w - 12}px`, height: `${q.h - 12}px` })
  if (!hinted) {
    // Grows out of the edge being pointed at, then glides from zone to zone
    hint.style.transition = 'none'
    put({ x: half.x + half.w * 0.1, y: half.y + half.h * 0.1, w: half.w * 0.8, h: half.h * 0.8 })
    void hint.offsetWidth
    hint.style.transition = ''
    hinted = true
  }
  put(half)
  hint.classList.add('show')
}

/** Runs `change`, then slides every tab from where it was to where it ended up. */
function slide(panes: Iterable<Pane>, skip: HTMLElement, change: () => void) {
  const els = [...new Set(panes)].flatMap((p) => [...p.tabsEl.children, p.tabsEl.nextElementSibling!] as HTMLElement[]).filter((el) => el !== skip)
  const before = els.map((el) => el.getBoundingClientRect().left)
  change()
  if (calm.matches) return
  els.forEach((el, i) => {
    el.getAnimations().forEach((a) => a.id === 'slide' && a.cancel())
    const dx = before[i] - el.getBoundingClientRect().left
    if (Math.abs(dx) > 0.5) el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 180, easing: EASE, id: 'slide' })
  })
}

export function startTabDrag(down: PointerEvent, tab: Tab) {
  void activate(tab)
  const touch = down.pointerType === 'touch'
  const { el } = tab
  const home = { pane: tab.pane, next: el.nextSibling }
  const start = box(el)
  const grab = { x: down.clientX - start.x, y: down.clientY - start.y }
  let ghost: HTMLElement | null = null
  let target: Target | null = null
  let shownIn: Pane | null = tab.pane
  let last = { x: down.clientX, y: down.clientY }
  let scroller = 0
  // On touch, sliding a finger scrolls the strip; holding still first picks the tab up
  let armed = !touch
  const hold = touch ? setTimeout(() => ((armed = true), begin()), 260) : 0

  const begin = () => {
    if (ghost) return
    ghost = el.cloneNode(true) as HTMLElement
    ghost.classList.add('flying')
    ghost.style.width = `${start.w}px`
    ghost.style.height = `${start.h}px`
    document.body.append(ghost)
    document.body.classList.add('dragging')
    el.classList.add('held')
    const tick = () => {
      autoscroll()
      scroller = requestAnimationFrame(tick)
    }
    tick()
    move(last.x, last.y)
  }
  /** Holding a tab at the end of an overflowing strip scrolls it. */
  const autoscroll = () => {
    if (!target || !('index' in target)) return
    const strip = target.pane.tabsEl
    const r = box(strip)
    const by = last.x < r.x + 24 ? -8 : last.x > r.x + r.w - 24 ? 8 : 0
    if (!by || strip.scrollWidth <= strip.clientWidth) return
    const was = strip.scrollLeft
    strip.scrollLeft += by
    if (strip.scrollLeft !== was) move(last.x, last.y)
  }
  const move = (x: number, y: number) => {
    last = { x, y }
    if (!ghost) return
    target = targetAt(x, y, tab, x - grab.x)
    const inStrip = target && 'index' in target
    const top = inStrip ? box(target!.pane.tabsEl).y : y - grab.y
    ghost.style.translate = `${x - grab.x}px ${top}px`
    ghost.classList.toggle('floating', !inStrip)
    showHint(target)
    const pane = inStrip ? target!.pane : null
    const before = pane ? (pane.tabs.filter((t) => t !== tab)[(target as { index: number }).index]?.el ?? null) : null
    if (pane === shownIn && (!pane || el.nextSibling === before)) return
    slide([...(shownIn ? [shownIn] : []), ...(pane ? [pane] : [])], el, () => {
      el.classList.toggle('away', !pane)
      if (pane) pane.tabsEl.insertBefore(el, before)
    })
    shownIn = pane
  }

  const finish = (drop: boolean) => {
    clearTimeout(hold)
    cancelAnimationFrame(scroller)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('touchmove', onTouch)
    if (!ghost) return
    const g = ghost
    showHint(null)
    document.body.classList.remove('dragging')
    const from = box(g)
    const t = drop ? target : null
    if (!t || ('side' in t && t.side === 'center' && t.pane === tab.pane)) slide([home.pane, ...(shownIn ? [shownIn] : [])], el, () => (el.classList.remove('away'), home.pane.tabsEl.insertBefore(el, home.next)))
    else {
      el.classList.remove('away')
      if ('index' in t) moveTab(tab, t.pane, t.index)
      else if (t.side === 'center') moveTab(tab, t.pane, t.pane.tabs.length)
      else splitView(t.side, t.pane, tab)
    }
    // The ghost flies to wherever the tab ended up
    const goal = el.isConnected ? { ...box(el) } : from
    if (t && 'side' in t && t.side !== 'center') {
      const p = tab.pane.rect!
      const a = box(document.getElementById('panes')!)
      Object.assign(goal, { x: a.x + p.x, y: a.y + p.y })
    }
    g.classList.remove('floating')
    void anim(g, [{ translate: `${from.x}px ${from.y}px` }, { translate: `${goal.x}px ${goal.y}px`, width: `${goal.w}px` }], 200).then(() => {
      g.remove()
      el.classList.remove('held')
    })
  }

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return
    if (!ghost && armed && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 5) begin()
    move(e.clientX, e.clientY)
  }
  const onUp = (e: PointerEvent) => e.pointerId === down.pointerId && finish(true)
  const onCancel = () => finish(false)
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !ghost) return
    e.preventDefault()
    e.stopPropagation()
    finish(false)
  }
  const onTouch = (e: TouchEvent) => ghost && e.preventDefault()
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('touchmove', onTouch, { passive: false })
}

/** Files dragged in from outside use the same targets: drop on an edge to open beside what's there. */
export function acceptFiles(open: (data: DataTransfer, pane: Pane, index?: number) => void) {
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  let target: Target | null = null
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer!.dropEffect = 'copy'
    target = targetAt(e.clientX, e.clientY)
    showHint(target && 'index' in target ? { pane: target.pane, side: 'center' } : target)
  }, true)
  window.addEventListener('dragleave', (e) => !e.relatedTarget && showHint(null), true)
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    e.stopPropagation()
    showHint(null)
    const t = target ?? { pane: allPanes()[0], side: 'center' as const }
    if ('index' in t) return open(e.dataTransfer!, t.pane, t.index)
    if (t.side === 'center') return open(e.dataTransfer!, t.pane)
    const pane = addPane(t.pane, t.side)
    blank(pane)
    place(true)
    open(e.dataTransfer!, pane, 0)
  }, true)
}
