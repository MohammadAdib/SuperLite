// Small DOM helpers shared by the whole app.

type Attrs = Record<string, any>
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null | false | undefined)[]) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'class') el.className = v
    else if (k === 'html') el.innerHTML = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const c of kids) if (c != null && c !== false) el.append(c)
  return el
}
export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T

/** Icons that stand for a kind of search result. */
export const GLYPH = {
  file: '<path d="M6 3.5h8l4.5 4.5v12.5H6zM14 3.5V8h4.5"/>',
  command: '<path d="M13 3 5 13.5h6L10.5 21 19 10.5h-6z"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
}
const ICON = {
  ...GLYPH,
  close: '<path d="M7 7l10 10M17 7 7 17"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  splitRight: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M12 4.5v15"/>',
  splitDown: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 12h17"/>',
  layout: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M12 4.5v15M3.5 12h17"/>',
  folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  reload: '<path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4.5h-4.5"/>',
}
export const icon = (n: keyof typeof ICON) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
export const calm = matchMedia('(prefers-reduced-motion: reduce)')
export const EASE = 'cubic-bezier(.2,.8,.2,1)'
/** Runs a Web Animation, or skips straight to its end when the user asked for less motion. */
export function anim(el: Element, frames: Keyframe[], ms = 200, easing = EASE): Promise<unknown> {
  if (calm.matches || document.hidden) return Promise.resolve()
  return el.animate(frames, { duration: ms, easing }).finished.catch(() => {})
}

// ------------------------------------------------------------------- toasts
interface Action { label: string; run?: () => void; primary?: boolean }
/** Shows a message. With actions it stays until one is picked; the returned function removes it. */
export function toast(text: string, kind: '' | 'ok' | 'err' = '', actions: Action[] = []) {
  const el = h('div', { class: `toast ${kind} ${actions.length ? 'ask' : ''}`, role: kind === 'err' ? 'alert' : 'status' }, h('span', {}, text))
  el.addEventListener('mousedown', (e) => e.preventDefault()) // clicking a button leaves the focus in the editor
  let gone = false
  const drop = () => {
    if (gone) return
    gone = true
    el.style.pointerEvents = 'none'
    // Its room closes up as it fades, so the ones above glide down
    void anim(el, [{ opacity: 1, height: `${el.offsetHeight}px` }, { opacity: 0, height: '0px', padding: '0 14px', marginTop: '-8px' }], 200).then(() => el.remove())
  }
  for (const a of actions)
    el.append(h('button', { class: `btn ${a.primary ? 'primary' : 'ghost'}`, onclick: () => (drop(), a.run?.()) }, a.label))
  $('#toasts').append(el)
  if (!actions.length) setTimeout(drop, kind === 'err' ? 6000 : 2600)
  return drop
}

// ------------------------------------------------------------------- dialogs
let openDialog: (() => void) | null = null
export const dialogOpen = () => !!openDialog
/** A modal box. Resolves with the picked button's value, or null if it's closed with the X, Escape or a click outside. */
export function ask<T extends string>(title: string, body: string | Node, buttons: { label: string; value: T; primary?: boolean }[] = []): Promise<T | null> {
  openDialog?.()
  const back = document.activeElement as HTMLElement | null
  return new Promise((resolve) => {
    const done = (v: T | null) => {
      openDialog = null
      window.removeEventListener('keydown', key, true)
      modal.classList.add('going')
      void anim(box, [{ transform: 'none' }, { transform: 'translateY(6px) scale(.98)' }], 130)
      void anim(modal, [{ opacity: 1 }, { opacity: 0 }], 130).then(() => modal.remove())
      back?.focus?.({ preventScroll: true })
      resolve(v)
    }
    const row = h('div', { class: 'row-btns' })
    for (const b of buttons) row.append(h('button', { class: `btn ${b.primary ? 'primary' : ''}`, onclick: () => done(b.value) }, b.label))
    const x = h('button', { class: 'ico', title: 'Close (Esc)', 'aria-label': 'Close', html: icon('close'), onclick: () => done(null) })
    // Only the middle scrolls; the title and buttons stay put
    const middle = h('div', { class: 'box-body', tabindex: '-1' }, typeof body === 'string' ? h('p', {}, body) : body)
    const box = h('div', { class: 'box', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'box-head' }, h('h3', {}, title), x), middle, buttons.length ? row : null)
    const modal = h('div', { class: 'modal', onpointerdown: (e: Event) => e.target === modal && done(null) }, box)
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') done(null)
      else if (e.key === 'Tab') {
        const all = [...box.querySelectorAll<HTMLElement>('button, a[href]')]
        const at = all.indexOf(document.activeElement as HTMLElement)
        all[(at + (e.shiftKey ? all.length - 1 : 1)) % all.length]?.focus()
      } else if ((e.key === 'Enter' || e.key === ' ') && box.contains(document.activeElement)) return
      else if (!/^(Arrow|Page|Home|End)/.test(e.key)) return e.stopPropagation()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', key, true)
    openDialog = () => done(null)
    document.body.append(modal)
    void anim(modal, [{ opacity: 0 }, { opacity: 1 }], 160)
    void anim(box, [{ opacity: 0, transform: 'translateY(8px) scale(.98)' }, { opacity: 1, transform: 'none' }], 160)
    ;(row.querySelector<HTMLElement>('.primary') ?? middle).focus()
  })
}
