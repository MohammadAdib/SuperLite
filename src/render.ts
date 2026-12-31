// Shows Markdown as a page, in place of its text. Loaded the first time something is rendered.
import type { LanguageSupport } from '@codemirror/language'
import type { Text } from '@codemirror/state'
import { highlightCode } from '@lezer/highlight'
import DOMPurify from 'dompurify'
import { Marked } from 'marked'
import { openHandle } from './actions'
import { desktop, diskFile, pathOf } from './disk'
import { calm, h, toast } from './dom'
import { hasPermission } from './files'
import { langNamed, loadLang } from './languages'
import { openedFolder } from './session'
import { highlight } from './theme'
import { activeTab, setRendered } from './workspace'
import type { Doc, Scroll } from './workspace'

// ------------------------------------------------------------------- Markdown to HTML
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const pre = (code: string, lang = '') => `<pre data-lang="${esc(lang.trim().split(/[\s{,]/)[0])}"><code>${code}</code></pre>\n`
const marked = new Marked({ gfm: true, renderer: { code: ({ text, lang, escaped }) => pre(escaped ? text : esc(text), lang) } })

/** Every block gets the number of the line it comes from, so the page and the text can scroll to the same place. */
function toHtml(src: string) {
  let out = ''
  let at = 0
  let line = 1
  const to = (pos: number) => {
    for (; at < pos; at++) if (src.charCodeAt(at) === 10) line++
  }
  const tag = (html: string) => html.replace(/^\s*<([a-z][a-z0-9]*)/i, `<$1 data-line="${line}"`)
  const front = /^---\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(src)
  if (front) {
    out = tag(pre(esc(front[1]), 'yaml'))
    to(front[0].length)
  }
  for (const token of marked.lexer(src.slice(at))) {
    const raw = token.raw.trim()
    const start = raw ? src.indexOf(raw.split('\n', 1)[0], at) : -1
    if (start >= 0) to(start)
    const html = marked.parser([token])
    out += start >= 0 ? tag(html) : html
    if (start >= 0) to(Math.min(src.length, start + raw.length))
  }
  return out
}

// ------------------------------------------------------------------- made safe
// The file can hold any HTML, and may not be yours. What's left after this can't run code, look like part of the app,
// or answer to its scripts and styles; anchors keep their names in data-id.
const purify = DOMPurify(window)
const FETCHED = ['src', 'srcset', 'poster']
purify.addHook('beforeSanitizeAttributes', (el) => {
  const id = el.getAttribute?.('id') || el.getAttribute?.('name')
  if (id) el.setAttribute('data-id', id)
})
purify.addHook('afterSanitizeAttributes', (el) => {
  // Set aside until it's known where they really are (see Page.picture)
  for (const name of FETCHED) {
    const url = el.getAttribute(name)
    if (url == null) continue
    el.removeAttribute(name)
    el.setAttribute(`data-${name}`, url)
  }
  if (el.tagName === 'A') {
    const href = el.getAttribute('href') ?? ''
    if (href.startsWith('//')) el.setAttribute('href', `https:${href}`)
    if (OUTSIDE.test(href)) {
      el.setAttribute('target', '_blank')
      el.setAttribute('rel', 'noopener noreferrer')
    }
  }
  if (el.tagName === 'INPUT') el.getAttribute('type') === 'checkbox' ? el.setAttribute('disabled', '') : el.remove()
})
const OUTSIDE = /^([a-z][a-z0-9+.-]*:|\/\/)/i
const clean = (html: string) =>
  purify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'button', 'select', 'textarea', 'dialog', 'audio'],
    FORBID_ATTR: ['style', 'class', 'id', 'name', 'tabindex', 'popover', 'contenteditable', 'autofocus', 'accesskey', 'slot', 'part'],
    ALLOW_DATA_ATTR: false,
    ADD_ATTR: ['data-line', 'data-lang', 'data-id', ...FETCHED.map((n) => `data-${n}`)],
    RETURN_DOM_FRAGMENT: true,
  })

// ------------------------------------------------------------------- files next to it
/**
 * The file a relative link or picture points at. The desktop app can look next to the document; in a browser that
 * takes having its folder open in the side bar.
 */
async function neighbor(doc: Doc, ref: string, page = false): Promise<FileSystemFileHandle | null> {
  let path = ref.split(/[?#]/)[0]
  try {
    path = decodeURIComponent(path)
  } catch { /* a % that's really part of the name */ }
  const here = desktop && pathOf(doc.handle)
  let from: string[]
  let find: (p: string[]) => Promise<FileSystemFileHandle | null>
  if (here) {
    const sep = here.includes('\\') ? '\\' : '/'
    from = here.split(sep).slice(0, -1)
    find = async (p) => {
      const r = await desktop!.stat(p.join(sep))
      return 'ok' in r && r.ok.kind === 'file' ? diskFile(p.join(sep)) : null
    }
  } else {
    const folder = openedFolder()
    const at = folder && doc.handle && (await hasPermission(folder, 'read')) ? await folder.resolve(doc.handle).catch(() => null) : null
    if (!at) return null
    from = at.slice(0, -1)
    find = async (p) => {
      try {
        let dir = folder!
        for (const name of p.slice(0, -1)) dir = await dir.getDirectoryHandle(name)
        return await dir.getFileHandle(p.at(-1)!)
      } catch {
        return null
      }
    }
  }
  // "/docs/x.png" starts at the top of the project, which is some folder above
  for (let base = from; ; base = base.slice(0, -1)) {
    const p = [...base]
    for (const part of path.split(/[\\/]/)) if (part === '..') p.pop()
    else if (part && part !== '.') p.push(part)
    // A link to a folder shows its README, as on GitHub
    const got = p.length ? ((await find(p)) ?? (page ? await find([...p, 'README.md']) : null)) : null
    if (got || !path.startsWith('/') || !base.length) return got
  }
}

// ------------------------------------------------------------------- the page
const all = (n: Node, sel: string) => (n instanceof Element ? [...(n.matches(sel) ? [n] : []), ...n.querySelectorAll(sel)] : []) as HTMLElement[]
const ALERT = /^\s*\[!(note|tip|important|warning|caution)\][ \t]*\n?/i

export class Page {
  el = h('div', { class: 'page', tabindex: '0', role: 'document', 'aria-label': 'Markdown preview' })
  /** Where the page was when it matched this place in the text, so switching back and forth doesn't drift. */
  mark: { top: number; scroll: Scroll } | null = null
  private body = this.el.appendChild(h('article'))
  private shown: Text | null = null
  private nodes: ChildNode[] = []
  private keys: string[] = []
  private anchors = new Map<string, HTMLElement>()
  private pictures = new Map<string, Promise<string | null>>()
  /** Pictures on disk and colored code that aren't in place yet. */
  private coming: Promise<unknown>[] = []
  private timer = 0
  private cost = 0
  /** The line to stay on while pictures are still arriving above it. */
  private goal: number | null = null

  constructor(private doc: Doc) {
    this.el.addEventListener('click', (e) => this.click(e))
    this.el.addEventListener('auxclick', (e) => this.click(e))
    this.el.addEventListener('load', () => this.goal != null && this.scrollTo(this.goal), true)
    for (const e of ['wheel', 'pointerdown', 'keydown']) this.el.addEventListener(e, () => (this.goal = null), { passive: true })
    this.el.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() !== 'a' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return
      e.preventDefault()
      this.selectAll()
    })
  }
  selectAll() {
    getSelection()?.selectAllChildren(this.body)
  }
  dispose() {
    clearTimeout(this.timer)
    for (const p of this.pictures.values()) void p.then((url) => url && URL.revokeObjectURL(url))
    this.pictures.clear()
  }

  /** Draws the page and gives what belongs to it a moment to arrive, so it doesn't pop in afterwards. */
  whole() {
    this.update()
    return Promise.race([Promise.allSettled(this.coming), new Promise((r) => setTimeout(r, 100))])
  }
  /** The text is being edited in another pane. */
  later() {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.update(), Math.min(800, 40 + this.cost * 4))
  }
  update() {
    clearTimeout(this.timer)
    const text = this.doc.state.doc
    if (text === this.shown) return
    const began = performance.now()
    this.shown = text
    const next = [...clean(toHtml(text.toString()))!.childNodes]
    const keys = next.map((n) => (n instanceof Element ? n.outerHTML.replace(/ data-line="\d+"/g, '') : `${n.textContent}`))
    // Only what changed is replaced, so pictures don't blink and the page doesn't jump
    const { nodes: old, keys: was } = this
    const most = Math.min(keys.length, was.length)
    let a = 0
    while (a < most && keys[a] === was[a]) a++
    let z = 0
    while (z < most - a && keys[keys.length - 1 - z] === was[was.length - 1 - z]) z++
    const fresh = next.slice(a, next.length - z)
    const tail = old.slice(old.length - z)
    for (const n of old.slice(a, old.length - z)) n.remove()
    const box = document.createDocumentFragment()
    box.append(...fresh)
    this.body.insertBefore(box, tail[0] ?? null)
    this.nodes = [...old.slice(0, a), ...fresh, ...tail]
    this.coming = []
    this.keys = keys
    next.forEach((n, i) => {
      const mine = this.nodes[i]
      if (n === mine) return
      const lines = all(n, '[data-line]')
      all(mine, '[data-line]').forEach((el, j) => lines[j] && (el.dataset.line = lines[j].dataset.line))
    })
    for (const n of fresh) this.enrich(n)
    this.name()
    this.cost = performance.now() - began
  }

  private name() {
    this.anchors.clear()
    for (const el of all(this.body, '[data-id]')) if (!this.anchors.has(el.dataset.id!)) this.anchors.set(el.dataset.id!, el)
    // The names GitHub gives headings
    const used = new Map<string, number>()
    for (const el of all(this.body, 'h1, h2, h3, h4, h5, h6')) {
      const slug = el.textContent!.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-')
      const n = used.get(slug) ?? 0
      used.set(slug, n + 1)
      const id = n ? `${slug}-${n}` : slug
      if (!this.anchors.has(id)) this.anchors.set(id, el)
    }
  }

  private enrich(n: ChildNode) {
    for (const el of all(n, 'pre[data-lang]')) this.coming.push(color(el))
    for (const el of all(n, 'blockquote')) {
      const p = el.querySelector(':scope > p')
      const first = p?.firstChild
      const kind = first instanceof globalThis.Text ? ALERT.exec(first.data) : null
      if (!p || !first || !kind) continue
      first.nodeValue = first.nodeValue!.slice(kind[0].length)
      if (!p.textContent!.trim() && !p.children.length) p.remove()
      el.dataset.alert = kind[1].toLowerCase()
      el.prepend(h('b', {}, kind[1][0].toUpperCase() + kind[1].slice(1).toLowerCase()))
    }
    for (const el of all(n, 'picture')) {
      const img = el.querySelector('img')
      const light = getComputedStyle(document.documentElement).colorScheme === 'light'
      const pick = [...el.querySelectorAll('source')].find((s) => {
        const mode = /prefers-color-scheme:\s*(dark|light)/i.exec(s.media)
        return mode ? (mode[1].toLowerCase() === 'light') === light : !s.media || matchMedia(s.media).matches
      })
      if (img && pick?.dataset.srcset) img.dataset.src = pick.dataset.srcset.trim().split(/[\s,]/)[0]
      el.querySelectorAll('source').forEach((s) => s.remove())
    }
    for (const el of all(n, 'img')) this.coming.push(this.picture(el as HTMLImageElement))
    for (const el of all(n, 'video') as HTMLVideoElement[]) {
      const src = el.dataset.src ?? el.querySelector('source')?.dataset.src ?? ''
      el.controls = true
      if (/^https:/i.test(src)) el.src = src
    }
  }

  private async picture(img: HTMLImageElement) {
    const src = img.dataset.src ?? img.dataset.srcset?.trim().split(/[\s,]/)[0] ?? ''
    const lost = () => {
      const note = h('span', { class: 'lost', title: src }, img.alt || src.split(/[?#]/)[0].split('/').pop() || 'picture')
      const at = this.nodes.indexOf(img)
      if (at >= 0) this.nodes[at] = note
      img.replaceWith(note)
    }
    img.addEventListener('error', lost, { once: true })
    img.decoding = 'async'
    if (/^data:image\//i.test(src)) img.src = src
    else if (/^(https?:)?\/\//i.test(src)) {
      img.referrerPolicy = 'no-referrer'
      img.src = src.replace(/^(https?:)?\/\//i, 'https://').replace(/^(https:\/\/github\.com\/[^/]+\/[^/]+)\/blob\//, '$1/raw/')
    } else {
      const url = src && !OUTSIDE.test(src) ? await this.local(src) : null
      if (!url) return lost()
      const there = new Promise((r) => ['load', 'error'].forEach((e) => img.addEventListener(e, r, { once: true })))
      img.src = url
      await there
    }
  }
  private local(src: string) {
    let p = this.pictures.get(src)
    if (!p) {
      p = neighbor(this.doc, src)
        .then((f) => f?.getFile())
        .then(async (f) => (f ? URL.createObjectURL(new Blob([await f.arrayBuffer()], { type: /\.svg$/i.test(f.name) ? 'image/svg+xml' : '' })) : null))
        .catch(() => null)
      this.pictures.set(src, p)
      void p.then((url) => url || this.pictures.delete(src)) // its folder may be opened later
    }
    return p
  }

  // ----------------------------------------------------------------- links
  private click(e: MouseEvent) {
    const a = (e.target as Element).closest?.('a')
    const href = a?.getAttribute('href')
    if (!href || OUTSIDE.test(href)) return
    e.preventDefault()
    if (e.button > 1) return
    const [path, hash = ''] = href.split('#')
    if (path) void this.follow(path, hash)
    else this.jump(hash)
  }
  jump(hash: string) {
    let name = hash
    try {
      name = decodeURIComponent(hash)
    } catch { /* as written, then */ }
    name = name.replace(/^user-content-/, '')
    const to = this.anchors.get(name) ?? this.anchors.get(name.toLowerCase())
    const behavior = calm.matches ? 'auto' : 'smooth'
    if (to) to.scrollIntoView({ block: 'start', behavior })
    else if (!name || name === 'top') this.el.scrollTo({ top: 0, behavior })
  }
  private async follow(path: string, hash: string) {
    const file = await neighbor(this.doc, path, true)
    if (!file)
      return void toast(desktop || openedFolder() ? `${path} isn't there.` : 'To follow links between files, open the folder they’re in first.', 'err')
    await openHandle(file)
    const tab = activeTab()
    if (tab?.doc.name !== file.name || tab.doc.lang.id !== 'md') return
    await setRendered(tab, true)
    if (hash) tab.page?.jump(hash)
  }

  // ----------------------------------------------------------------- scrolling in step with the text
  /** Lines and how far down the page they start, in order. */
  private stops() {
    const zero = this.el.getBoundingClientRect().top - this.el.scrollTop
    const out = [{ line: 1, y: 0 }]
    for (const el of all(this.body, '[data-line]')) {
      const line = +el.dataset.line!
      const y = el.getBoundingClientRect().top - zero
      if (line > out.at(-1)!.line && y > out.at(-1)!.y) out.push({ line, y })
    }
    out.push({ line: this.doc.state.doc.lines + 1, y: Math.max(this.el.scrollHeight, out.at(-1)!.y + 1) })
    return out
  }
  /** The line at the top of the window, with how much of it is already past. */
  get line() {
    const y = this.el.scrollTop
    if (y < 1) return 1
    const stops = this.stops()
    const i = Math.max(1, stops.findIndex((s) => s.y > y))
    const [a, b] = [stops[i - 1], stops[i]]
    return a.line + ((y - a.y) / (b.y - a.y)) * (b.line - a.line)
  }
  goTo(line: number) {
    this.goal = line
    this.scrollTo(line)
  }
  private scrollTo(line: number) {
    if (line <= 1) return void (this.el.scrollTop = 0)
    const stops = this.stops()
    const i = Math.max(1, stops.findIndex((s) => s.line > line))
    const [a, b] = [stops[i - 1], stops[i]]
    this.el.scrollTop = a.y + ((line - a.line) / (b.line - a.line)) * (b.y - a.y)
  }
}

/** Colors a code block the way the editor does. */
async function color(el: HTMLElement) {
  const lang = langNamed(el.dataset.lang!)
  const code = el.firstElementChild
  const text = code?.textContent ?? ''
  if (!lang || !code || text.length > 100_000) return
  const support = (await loadLang(lang).catch(() => null)) as LanguageSupport | null
  if (!support?.language) return
  const out = document.createDocumentFragment()
  highlightCode(text, support.language.parser.parse(text), highlight, (s, cls) => out.append(cls ? h('span', { class: cls }, s) : s), () => out.append('\n'))
  code.replaceChildren(out)
}
