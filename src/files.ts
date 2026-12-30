// Reading and writing files without changing anything the user didn't: encoding, byte order mark and
// line endings are detected on open and put back on save.

import { desktop, diskFile, pathOf, pickPaths } from './disk'

export type Eol = '\n' | '\r\n' | '\r'
export const EOLS: Record<Eol, string> = { '\n': 'LF', '\r\n': 'CRLF', '\r': 'CR' }
export const ENCODINGS = { utf8: 'UTF-8', utf8bom: 'UTF-8 with BOM', utf16le: 'UTF-16 LE', utf16be: 'UTF-16 BE', latin: 'Western (Windows 1252)' } as const
export type Encoding = keyof typeof ENCODINGS
const LABEL: Record<Encoding, string> = { utf8: 'utf-8', utf8bom: 'utf-8', utf16le: 'utf-16le', utf16be: 'utf-16be', latin: 'windows-1252' }

/** File System Access API (Chrome, Edge). Elsewhere files open through an <input> and save as downloads. */
export const canPick = !!desktop || 'showOpenFilePicker' in window
export const canPickFolder = !!desktop || 'showDirectoryPicker' in window

export class BinaryFile extends Error {}

function guess(b: Uint8Array, force: boolean): Encoding {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return 'utf8bom'
  if (b[0] === 0xff && b[1] === 0xfe) return 'utf16le'
  if (b[0] === 0xfe && b[1] === 0xff) return 'utf16be'
  // No BOM. Zero bytes in every other position mean UTF-16; anywhere else they mean it isn't text.
  const n = Math.min(b.length, 8192)
  let even = 0
  let odd = 0
  for (let i = 0; i < n; i++) if (!b[i]) i % 2 ? odd++ : even++
  if (!even && !odd) return 'utf8'
  if (!even && odd > n / 5) return 'utf16le'
  if (!odd && even > n / 5) return 'utf16be'
  if (force) return 'utf8'
  throw new BinaryFile()
}

/** Throws BinaryFile if it doesn't look like text, unless `force`d. */
export function decode(bytes: ArrayBuffer, as?: Encoding, force = false): { text: string; enc: Encoding } {
  const enc = as ?? guess(new Uint8Array(bytes), force)
  if (enc === 'utf8' && !as) {
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), enc }
    } catch {
      return { text: new TextDecoder(LABEL.latin).decode(bytes), enc: 'latin' }
    }
  }
  return { text: new TextDecoder(LABEL[enc]).decode(bytes), enc }
}

let latin: Map<string, number> | null = null
/** Null if the text has characters the encoding can't hold. */
export function encode(text: string, enc: Encoding): Blob | null {
  if (enc === 'utf8') return new Blob([text])
  if (enc === 'utf8bom') return new Blob(['\ufeff', text])
  if (enc === 'latin') {
    latin ??= new Map([...new TextDecoder(LABEL.latin).decode(Uint8Array.from({ length: 256 }, (_, i) => i))].map((c, i) => [c, i]))
    const out = new Uint8Array(text.length)
    for (let i = 0; i < text.length; i++) {
      const c = latin.get(text[i])
      if (c == null) return null
      out[i] = c
    }
    return new Blob([out])
  }
  const view = new DataView(new ArrayBuffer(text.length * 2 + 2))
  const little = enc === 'utf16le'
  view.setUint16(0, 0xfeff, little)
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2 + 2, text.charCodeAt(i), little)
  return new Blob([view.buffer])
}

/** The line ending most of the file uses. */
export function detectEol(text: string): Eol {
  let crlf = 0
  let lf = 0
  let cr = 0
  const head = text.slice(0, 200_000)
  for (const m of head.matchAll(/\r\n|\n|\r/g)) m[0] === '\r\n' ? crlf++ : m[0] === '\n' ? lf++ : cr++
  if (!crlf && !lf && !cr) return '\n'
  return crlf >= lf && crlf >= cr ? '\r\n' : lf >= cr ? '\n' : '\r'
}

export interface Indent { tabs: boolean; size: number }
/** Tabs or spaces, and how many, from the most common step between lines. Null if nothing is indented. */
export function detectIndent(text: string): Indent | null {
  const steps = new Map<number, number>()
  let tabs = 0
  let spaces = 0
  let last = 0
  for (const line of text.slice(0, 60_000).split(/\r\n?|\n/)) {
    const ws = /^[ \t]*/.exec(line)![0]
    if (ws.length === line.length) continue
    if (/^\s*\*/.test(line)) continue // the " * " of a block comment
    if (ws[0] === '\t') tabs++
    else {
      if (ws) spaces++
      const step = Math.abs(ws.length - last)
      if (step > 1 && step <= 8) steps.set(step, (steps.get(step) ?? 0) + 1)
      last = ws.length
    }
  }
  if (!tabs && !spaces) return null
  if (tabs > spaces) return { tabs: true, size: 4 }
  const best = [...steps].sort((a, b) => b[1] - a[1])[0]
  return best ? { tabs: false, size: best[0] } : null
}

export async function hasPermission(h: FileSystemHandle, mode: 'read' | 'readwrite', askUser = false): Promise<boolean> {
  const x = h as any
  if (!x.queryPermission) return true
  if ((await x.queryPermission({ mode })) === 'granted') return true
  // Asking needs a recent click or key press; without one it throws.
  return askUser && (await x.requestPermission({ mode }).catch(() => 'denied')) === 'granted'
}

export interface Picked { file: File; handle: FileSystemFileHandle | null }

export async function pickFiles(): Promise<Picked[]> {
  if (canPick) {
    try {
      const hs: FileSystemFileHandle[] = desktop ? (await pickPaths('files')).map(diskFile) : await (window as any).showOpenFilePicker({ multiple: true })
      return Promise.all(hs.map(async (handle) => ({ file: await handle.getFile(), handle })))
    } catch (e) {
      if ((e as Error).name === 'AbortError') return []
      throw e
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.onchange = () => resolve([...(input.files ?? [])].map((file) => ({ file, handle: null })))
    input.oncancel = () => resolve([])
    input.click()
  })
}

/** `old` is the file being saved under a new name; the desktop app's dialog starts in its folder. */
export async function pickSave(name: string, old: FileSystemFileHandle | null): Promise<FileSystemFileHandle | null> {
  if (desktop) {
    const [path] = await pickPaths('save', pathOf(old) ?? name)
    return path ? diskFile(path) : null
  }
  try {
    return await (window as any).showSaveFilePicker({ suggestedName: name })
  } catch (e) {
    if ((e as Error).name === 'AbortError') return null
    throw e
  }
}

export async function write(handle: FileSystemFileHandle, data: Blob): Promise<File> {
  const w = await (handle as any).createWritable()
  try {
    await w.write(data)
    await w.close() // the file on disk is only replaced here, so a failure leaves the old one whole
  } catch (e) {
    await w.abort?.().catch(() => {})
    throw e
  }
  return handle.getFile()
}

export function download(name: string, data: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

export const sizeOf = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`)
