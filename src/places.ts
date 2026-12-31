// Telling files with the same name apart by the folders they're in.
import { desktop, pathOf } from './disk'

export interface Placed {
  name: string
  /** The folders it's in, outermost first. Browsers only tell for files in the folder that's open. */
  folders?: string[] | null
}
/** The same from a path, which only the desktop app has. */
export function foldersOf(handle: FileSystemHandle | null | undefined) {
  const path = pathOf(handle)
  return path == null ? null : path.split(/[\\/]+/).filter(Boolean).slice(0, -1)
}

const slash = desktop?.platform === 'win32' ? '\\' : '/'
/** For each file that shares its name with another, as much of the end of its folder as sets it apart. */
export function tellApart(files: Placed[]): string[] {
  const named = new Map<string, Placed[]>()
  for (const f of files) {
    const name = f.name.toLowerCase()
    named.get(name)?.push(f) ?? named.set(name, [f])
  }
  const end = (f: Placed, n: number) => f.folders?.slice(-n).join('/').toLowerCase()
  return files.map((f) => {
    const twins = named.get(f.name.toLowerCase())!.filter((x) => x !== f)
    if (!twins.length || !f.folders) return ''
    let n = 1
    while (n < f.folders.length && twins.some((x) => end(x, n) === end(f, n))) n++
    return f.folders.slice(-n).join(slash) || slash
  })
}
