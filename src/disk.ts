// The desktop app (electron/). There, files are opened by path instead of through the browser's file handles.
// DiskFile and DiskFolder offer the part of the browser's API the rest of the code uses, so it doesn't need to know.

type Result<T> = Promise<{ ok: T } | { error: string; message: string }>
type Kind = 'file' | 'directory'
export interface DiskPath { path: string; kind: Kind }
export type UpdateNews = { state: 'ready' | 'available'; version: string; url?: string }

/** Offered by electron/preload.cjs. */
interface Desktop {
  platform: string
  pathFor: (file: File) => string
  pick: (what: 'files' | 'folder' | 'save', near?: string) => Result<string[]>
  stat: (path: string) => Result<{ kind: Kind; size: number; mtime: number }>
  read: (path: string) => Result<Uint8Array<ArrayBuffer>>
  write: (path: string, data: Uint8Array) => Result<null>
  list: (path: string) => Result<{ name: string; kind: Kind }[]>
  reveal: (path: string) => void
  newWindow: () => void
  look: (colors: { ink: string; back: string }) => void
  /** Resolves with what the app was started with. Anything opened later goes to `onOpen`. */
  ready: () => Promise<DiskPath[]>
  onOpen: (cb: (paths: DiskPath[]) => void) => void
  onClosing: (cb: () => Promise<unknown>) => void
  onUpdate: (cb: (news: UpdateNews) => void) => void
  checkForUpdates: () => Promise<'latest' | 'found' | 'failed'>
  restartToUpdate: () => void
}
export const desktop = (window as { desktop?: Desktop }).desktop

const REASONS: Record<string, string> = {
  EACCES: 'you don’t have permission to change or read it',
  EPERM: 'it’s read-only or protected',
  EROFS: 'the disk is read-only',
  EBUSY: 'another program is using it',
  ENOSPC: 'the disk is full',
}
async function ask<T>(result: Result<T>): Promise<T> {
  const r = await result
  if ('ok' in r) return r.ok
  const e = new Error(REASONS[r.error] ?? r.message)
  if (r.error === 'ENOENT' || r.error === 'ENOTDIR') e.name = 'NotFoundError' // as the browser's handles do
  throw e
}

const base = (path: string) => /[^\\/]+(?=[\\/]*$)/.exec(path)?.[0] ?? path
/** Windows and macOS treat "A.txt" and "a.txt" as the same file. */
const same = (a: string, b: string) => (desktop!.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase())

class Entry {
  readonly name: string
  constructor(readonly kind: Kind, readonly path: string) {
    this.name = base(path)
  }
  async isSameEntry(other: Entry) {
    return other.kind === this.kind && same(other.path, this.path)
  }
}

class DiskFile extends Entry {
  /** Like a File, but the contents are only read when asked for. */
  async getFile() {
    const { size, mtime } = await ask(desktop!.stat(this.path))
    const arrayBuffer = async () => {
      const b = await ask(desktop!.read(this.path))
      return b.byteLength === b.buffer.byteLength ? b.buffer : b.slice().buffer
    }
    return { name: this.name, size, lastModified: mtime, arrayBuffer } as File
  }
  async createWritable() {
    let data: Blob
    return {
      write: async (b: Blob) => void (data = b),
      close: async () => void (await ask(desktop!.write(this.path, new Uint8Array(await data.arrayBuffer())))),
    }
  }
}

class DiskFolder extends Entry {
  async *values() {
    const sep = this.path.includes('\\') ? '\\' : '/'
    const at = this.path.endsWith(sep) ? this.path : this.path + sep
    for (const { name, kind } of await ask(desktop!.list(this.path))) yield kind === 'file' ? new DiskFile('file', at + name) : new DiskFolder('directory', at + name)
  }
}

export const diskFile = (path: string) => new DiskFile('file', path) as unknown as FileSystemFileHandle
export const diskFolder = (path: string) => new DiskFolder('directory', path) as unknown as FileSystemDirectoryHandle
export const pathOf = (h: FileSystemHandle | null | undefined) => (h as Partial<Entry> | null | undefined)?.path

/** Stored handles come back from the database as plain data; this makes them work again. */
export function thaw<T extends FileSystemHandle | null | undefined>(h: T): T {
  const path = pathOf(h)
  return path == null ? h : ((h!.kind === 'file' ? diskFile(path) : diskFolder(path)) as unknown as T)
}

export const pickPaths = (what: 'files' | 'folder' | 'save', near?: string) => ask(desktop!.pick(what, near))
/** What a dropped file is on disk. Null if it didn't come from there. */
export async function dropped(file: File): Promise<FileSystemHandle | null> {
  const path = desktop!.pathFor(file)
  if (!path) return null
  return (await ask(desktop!.stat(path))).kind === 'file' ? diskFile(path) : diskFolder(path)
}
