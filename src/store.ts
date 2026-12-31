// Everything kept between launches lives in one IndexedDB database:
//   windows  the arrangement of tabs and panes, one record per window (session.ts)
//   text     the text of open documents, including unsaved changes, by document id
//   recent   recently opened files (their handles, never their contents)

import { thaw } from './disk'
import { foldersOf } from './places'
import type { Placed } from './places'

type Store = 'windows' | 'text' | 'recent'
let db: IDBDatabase | null = null
const opening = new Promise<IDBDatabase>((res, rej) => {
  const req = indexedDB.open('superlite', 1)
  req.onupgradeneeded = () => {
    for (const s of ['windows', 'text', 'recent']) req.result.createObjectStore(s)
  }
  req.onsuccess = () => {
    db = req.result
    db.onversionchange = () => db?.close()
    res(db)
  }
  req.onerror = () => rej(req.error)
})
opening.catch(() => {})

/** Once the database is open the transaction starts before this returns, so it still runs as the page closes. */
export function tx<T>(stores: Store[], mode: IDBTransactionMode, fn: (s: (n: Store) => IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const run = (d: IDBDatabase) =>
    new Promise<T>((res, rej) => {
      const t = d.transaction(stores, mode)
      const req = fn((n) => t.objectStore(n))
      // Don't wait for the requests to report back: if the page is closing, it won't be there to hear them,
      // and a transaction that hasn't been told to commit is thrown away
      if (mode === 'readwrite') t.commit?.()
      t.oncomplete = () => res(req ? req.result : (undefined as T))
      t.onerror = t.onabort = () => rej(t.error)
    })
  return db ? run(db) : opening.then(run)
}

// ------------------------------------------------------------------- recent files
export interface Recent extends Placed { handle: FileSystemHandle; at: number }
const MAX_RECENT = 20
/** Set while there are recent files, so index.html leaves room for them before the first paint. */
const HINT = 'superlite.recent'

export async function recents(): Promise<Recent[]> {
  const all = await tx<Recent[]>(['recent'], 'readonly', (s) => s('recent').getAll()).catch(() => [])
  return all.map((r) => ({ ...r, handle: thaw(r.handle), folders: foldersOf(r.handle) ?? r.folders })).sort((a, b) => b.at - a.at)
}
export async function addRecent(handle: FileSystemHandle, folders: string[] | null = null) {
  const all = await recents()
  const now: Recent = { name: handle.name, handle, at: Date.now(), folders }
  const keep = [now]
  for (const r of all)
    if (r.name !== handle.name || r.handle.kind !== handle.kind || !(await r.handle.isSameEntry(handle).catch(() => false))) keep.push(r)
    else now.folders ??= r.folders
  await saveRecents(keep.slice(0, MAX_RECENT)).catch(() => {})
}
export async function saveRecents(list: Recent[]) {
  localStorage.setItem(HINT, list.some((r) => r.handle.kind === 'file') ? '1' : '')
  await tx(['recent'], 'readwrite', (s) => {
    s('recent').clear()
    list.forEach((r, i) => s('recent').put(r, i))
  })
}
