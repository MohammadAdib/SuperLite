// Pop-up menus: the menu bar, right-click menus and the pickers in the status bar.
import { anim, h, icon } from './dom'

export type Item =
  | '-'
  | { label: string; key?: string; note?: string; run?: () => void; checked?: boolean; disabled?: boolean; sub?: () => Item[] | Promise<Item[]> }

interface Level { el: HTMLElement; items: Item[]; rows: (HTMLElement | null)[]; at: number; from?: HTMLElement }
let levels: Level[] = []
let onClose: (() => void) | null = null
let onSide: ((by: 1 | -1) => void) | null = null

function fade(el: HTMLElement) {
  el.classList.add('going')
  void anim(el, [{ opacity: 1 }, { opacity: 0 }], 90).then(() => el.remove())
}

export const menuOpen = () => levels.length > 0
export function closeMenu() {
  levels.forEach((l) => fade(l.el))
  levels = []
  window.removeEventListener('keydown', onKey, true)
  window.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('blur', closeMenu)
  onClose?.()
  onClose = onSide = null
}
const outside = (e: Event) => (e.target as HTMLElement).closest?.('.menu, .menubar') || closeMenu()

function trim(depth: number) {
  while (levels.length > depth) fade(levels.pop()!.el)
}
function pick(depth: number, i: number) {
  const l = levels[depth]
  l.rows[l.at]?.classList.remove('on')
  l.at = i
  l.rows[i]?.classList.add('on')
  l.rows[i]?.scrollIntoView({ block: 'nearest' })
}
async function openSub(depth: number, i: number, focus = false) {
  const item = levels[depth].items[i]
  if (item === '-' || !item.sub || levels[depth + 1]?.from === levels[depth].rows[i]) return
  const row = levels[depth].rows[i]!
  const items = await item.sub()
  if (levels[depth]?.rows[i] !== row || levels[depth].at !== i) return // moved on meanwhile
  trim(depth + 1)
  const r = row.getBoundingClientRect()
  level(items, r.right - 2, r.top - 6, r, row)
  if (focus) step(1)
}
function choose(depth: number, i: number) {
  const item = levels[depth].items[i]
  if (!item || item === '-' || item.disabled) return
  if (item.sub) return void openSub(depth, i, true)
  closeMenu()
  item.run?.()
}
function step(by: number) {
  const l = levels.at(-1)!
  let i = l.at
  for (let n = 0; n < l.items.length; n++) {
    i = (i + by + l.items.length) % l.items.length
    const item = l.items[i]
    if (item !== '-' && !item.disabled) return pick(levels.length - 1, i)
  }
}

function level(items: Item[], x: number, y: number, beside?: DOMRect, from?: HTMLElement) {
  const depth = levels.length
  let hover = 0
  const rows = items.map((it, i) =>
    it === '-'
      ? null
      : h(
          'div',
          {
            class: `mi ${it.disabled ? 'off' : ''}`,
            role: it.checked == null ? 'menuitem' : 'menuitemcheckbox',
            'aria-checked': it.checked == null ? null : String(it.checked),
            onpointerenter: () => {
              pick(depth, i)
              clearTimeout(hover)
              // Leaving a submenu open for a beat makes the diagonal move into it forgiving
              hover = window.setTimeout(() => {
                if (levels[depth]?.at !== i) return
                if (levels[depth + 1]?.from !== rows[i]) trim(depth + 1)
                void openSub(depth, i)
              }, 90)
            },
            onclick: () => choose(depth, i),
          },
          h('span', { class: 'mk', html: it.checked ? icon('check') : '' }),
          h('span', { class: 'ml' }, it.label),
          it.sub ? h('span', { class: 'mm', html: icon('chevron') }) : it.note ? h('span', { class: 'mn' }, it.note) : h('kbd', {}, it.key ?? ''),
        ),
  )
  const el = h('div', { class: 'menu', role: 'menu', onmousedown: (e: Event) => e.preventDefault(), oncontextmenu: (e: Event) => e.preventDefault() }, ...rows.map((r) => r ?? h('hr')))
  document.body.append(el)
  levels.push({ el, items, rows, at: -1, from })
  const { width, height } = el.getBoundingClientRect()
  const left = x + width > innerWidth - 6 ? (beside ? beside.left - width + 2 : innerWidth - width - 6) : x
  el.style.left = `${Math.max(6, left)}px`
  el.style.top = `${Math.max(6, Math.min(y, innerHeight - height - 6))}px`
}

function onKey(e: KeyboardEvent) {
  const depth = levels.length - 1
  const l = levels[depth]
  if (e.key === 'ArrowDown') step(1)
  else if (e.key === 'ArrowUp') step(-1)
  else if (e.key === 'ArrowRight') {
    const it = l.items[l.at]
    if (it && it !== '-' && it.sub) void openSub(depth, l.at, true)
    else onSide?.(1)
  } else if (e.key === 'ArrowLeft') depth ? trim(depth) : onSide?.(-1)
  else if (e.key === 'Enter' || e.key === ' ') choose(depth, l.at)
  else if (e.key === 'Escape') depth ? trim(depth) : closeMenu()
  else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    // Typing a letter goes to the next item starting with it
    for (let n = 1; n <= l.items.length; n++) {
      const i = (l.at + n) % l.items.length
      const it = l.items[i]
      if (it !== '-' && !it.disabled && it.label.toLowerCase().startsWith(e.key.toLowerCase())) {
        pick(depth, i)
        break
      }
    }
  } else if (e.key === 'Tab') closeMenu()
  else return
  e.preventDefault()
  e.stopPropagation()
}

/** Opens a menu at a point, or against a rectangle (below it, or above when there's no room). */
export function openMenu(items: Item[], at: { x: number; y: number } | DOMRect, opts: { onClose?: () => void; onSide?: (by: 1 | -1) => void; right?: boolean } = {}) {
  if (menuOpen()) closeMenu()
  if ('bottom' in at) {
    level(items, at.left, at.bottom + 2)
    const { el } = levels[0]
    const { width, height } = el.getBoundingClientRect()
    if (at.bottom + height + 8 > innerHeight && at.top > height) el.style.top = `${at.top - height - 4}px`
    if (opts.right) el.style.left = `${Math.max(6, at.right - width)}px`
  } else level(items, at.x, at.y)
  onClose = opts.onClose ?? null
  onSide = opts.onSide ?? null
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('blur', closeMenu)
}
