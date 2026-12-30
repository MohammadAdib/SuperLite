// The find and replace bar at the bottom of a pane.
import { SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel, replaceAll, replaceNext, search, searchPanelOpen, selectMatches, setSearchQuery } from '@codemirror/search'
import type { EditorState } from '@codemirror/state'
import type { EditorView, Panel, ViewUpdate } from '@codemirror/view'
import { anim, h, icon } from './dom'

const COUNT_LIMIT = 9999
/** "3 of 41" for the current query, giving up politely on huge files. */
function count(state: EditorState, q: SearchQuery): string {
  if (!q.search) return ''
  if (!q.valid) return 'Invalid pattern'
  const { from, to } = state.selection.main
  const stop = performance.now() + 40
  let n = 0
  let at = 0
  const it = q.getCursor(state) as Iterator<{ from: number; to: number }>
  for (let r = it.next(); !r.done; r = it.next()) {
    n++
    if (r.value.from === from && r.value.to === to) at = n
    if (n >= COUNT_LIMIT || (n % 200 === 0 && performance.now() > stop)) return `${n.toLocaleString()}+ matches`
  }
  return n ? (at ? `${at} of ${n.toLocaleString()}` : `${n.toLocaleString()} match${n > 1 ? 'es' : ''}`) : 'No matches'
}

let showReplace = false
/** Kept between panes and files, like the text in Sublime's find bar. */
const opts = { caseSensitive: false, wholeWord: false, regexp: false }

function create(view: EditorView): Panel {
  const input = (label: string) => h('input', { type: 'text', placeholder: label, 'aria-label': label, spellcheck: 'false', autocomplete: 'off', 'main-field': label === 'Find' }) as HTMLInputElement
  const find = input('Find')
  const repl = input('Replace')
  const info = h('span', { class: 'find-info', 'aria-live': 'polite' })

  const commit = () => {
    const q = new SearchQuery({ search: find.value, replace: repl.value, literal: !opts.regexp, ...opts })
    if (!q.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(q) })
    recount()
  }
  let timer = 0
  const recount = () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      const q = getSearchQuery(view.state)
      info.textContent = count(view.state, q)
      dom.classList.toggle('none', !!q.search && info.textContent.startsWith('No') )
    }, 30)
  }
  const toggle = (key: keyof typeof opts, text: string, title: string) => {
    const b = h('button', { class: 'tog', title, 'aria-label': title, 'aria-pressed': String(opts[key]), onclick: () => {
      opts[key] = !opts[key]
      b.setAttribute('aria-pressed', String(opts[key]))
      commit()
      find.focus()
    } }, text)
    return b
  }
  const act = (label: string, title: string, run: (v: EditorView) => boolean, html?: string) =>
    h('button', { class: html ? 'btn icon' : 'btn', title, 'aria-label': title, html, onclick: () => (commit(), run(view), recount()) }, html ? null : label)

  const dom = h(
    'div',
    {
      class: 'find',
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          closeFind(view)
        } else if (e.key === 'Enter' && e.target === find) {
          commit()
          if (e.altKey) {
            selectMatches(view)
            view.focus()
          } else (e.shiftKey ? findPrevious : findNext)(view)
          recount()
        } else if (e.key === 'Enter' && e.target === repl) {
          commit()
          ;(e.ctrlKey || e.metaKey || e.altKey ? replaceAll : replaceNext)(view)
          recount()
        } else return
        e.preventDefault()
        e.stopPropagation()
      },
    },
    h('div', { class: 'find-row' },
      h('div', { class: 'field' }, find, info, toggle('caseSensitive', 'Aa', 'Match case'), toggle('wholeWord', 'W', 'Whole word'), toggle('regexp', '.*', 'Regular expression')),
      act('', 'Previous match (Shift+Enter)', findPrevious, icon('up')),
      act('', 'Next match (Enter)', findNext, icon('down')),
      act('Find All', 'Put a cursor on every match (Alt+Enter)', (v) => (selectMatches(v), v.focus(), true)),
      h('button', { class: 'btn icon ghost', title: 'Close (Esc)', 'aria-label': 'Close find', html: icon('close'), onclick: () => closeFind(view) }),
    ),
    h('div', { class: 'find-row repl' },
      h('div', { class: 'field' }, repl),
      act('Replace', 'Replace this match (Enter)', replaceNext),
      act('Replace All', 'Replace every match (Ctrl+Enter)', replaceAll),
    ),
  )
  find.addEventListener('input', commit)
  repl.addEventListener('input', commit)
  const pull = () => {
    const q = getSearchQuery(view.state)
    if (find.value !== q.search) find.value = q.search
    if (repl.value !== q.replace) repl.value = q.replace
  }
  dom.classList.toggle('with-repl', showReplace)
  return {
    dom,
    mount() {
      pull()
      find.select()
      recount()
    },
    update(u: ViewUpdate) {
      if (u.transactions.some((t) => t.effects.some((e) => e.is(setSearchQuery)))) {
        pull()
        recount()
      } else if (u.docChanged || u.selectionSet) recount()
    },
    destroy: () => clearTimeout(timer),
  }
}

export const findPanel = search({ createPanel: create, literal: true })

const bar = (view: EditorView) => view.dom.querySelector<HTMLElement>('.find')
/** Grows or shrinks the bar between two heights; the text above makes room as it goes. */
const slide = (el: HTMLElement, from: number, to: number) => {
  el.getAnimations().forEach((a) => a.cancel())
  return anim(el, [{ height: `${from}px`, opacity: from ? 1 : 0 }, { height: `${to}px`, opacity: to ? 1 : 0 }], 160)
}

export function openFind(view: EditorView, replace: boolean, text?: string) {
  const was = bar(view)?.offsetHeight ?? 0
  showReplace = replace || (showReplace && searchPanelOpen(view.state))
  bar(view)?.classList.remove('going')
  openSearchPanel(view)
  const el = bar(view)
  if (!el) return false
  el.classList.toggle('with-repl', showReplace)
  if (el.offsetHeight !== was) void slide(el, was, el.offsetHeight)
  if (text != null) {
    view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: text, literal: !opts.regexp, ...opts })) })
    findNext(view)
  }
  const field = el.querySelector<HTMLInputElement>(replace && getSearchQuery(view.state).search ? '.repl input' : 'input')
  field?.focus()
  field?.select()
  return true
}
export function closeFind(view: EditorView) {
  const el = bar(view)
  if (!el || el.classList.contains('going')) return false
  el.classList.add('going')
  view.focus()
  const { state } = view
  void slide(el, el.offsetHeight, 0).then(() => {
    // Unless it was opened again, or another tab took over, on the way
    if (el.classList.contains('going') && bar(view) === el) closeSearchPanel(view)
    else if (view.state !== state) el.classList.remove('going')
  })
  return true
}
