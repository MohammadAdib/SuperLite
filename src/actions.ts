// Opening, saving and keeping up with files on disk.
import { desktop, dropped } from './disk'
import { ask, toast } from './dom'
import { BinaryFile, ENCODINGS, canPick, decode, detectEol, download, encode, hasPermission, pickFiles, pickSave, write } from './files'
import type { Encoding, Eol, Picked } from './files'
import { PLAIN, detect, extFor, loadLang, sniff } from './languages'
import * as store from './store'
import { Doc, activate, activeDoc, allDocs, emit, hooks, makePage, newFile, openDoc, previewBeside, refreshDoc, removePane, replaceText, roomForTwo, setLang, tabsOf } from './workspace'
import type { Pane, Tab } from './workspace'
import { openedFolder, storedText } from './session'

const why = (e: unknown) => (e as Error)?.message || String(e)
const head = (doc: Doc) => doc.state.sliceDoc(0, 4000)

async function sameFile(handle: FileSystemFileHandle | null) {
  if (handle) for (const d of allDocs()) if (d.handle && d.name === handle.name && (await d.handle.isSameEntry(handle).catch(() => false))) return d
  return null
}

async function read({ file, handle }: Picked, force: boolean, anyway: () => void): Promise<Doc | null> {
  try {
    const { text, enc } = decode(await file.arrayBuffer(), undefined, force)
    const doc = new Doc({ name: file.name, handle, enc, mtime: file.lastModified })
    doc.setText(text)
    doc.lang = detect(file.name, head(doc))
    return doc
  } catch (e) {
    if (e instanceof BinaryFile) toast(`${file.name} doesn't look like text. Saving it from here could damage it.`, '', [{ label: 'Open anyway', run: anyway }])
    else toast(`Couldn't open ${file.name}: ${why(e)}`, 'err')
    return null
  }
}

/** Puts a file on the recent list, with the folder it's in if a browser can tell. */
async function remember(handle: FileSystemFileHandle, doc: Doc) {
  const folder = desktop ? null : openedFolder()
  const at = await folder?.resolve(handle).catch(() => null)
  if (at) {
    doc.folders = [folder!.name, ...at.slice(0, -1)]
    emit('session')
  }
  await store.addRecent(handle, doc.folders)
}

/** `alone` is false for one of several files being opened together. */
export async function openPicked(files: Picked[], pane?: Pane, index?: number, force = false, alone = files.length === 1) {
  for (const f of files) {
    const doc = (await sameFile(f.handle)) ?? (await read(f, force, () => void openPicked([f], undefined, undefined, true)))
    if (!doc) continue
    // Give the highlighter a moment to arrive so the text doesn't flash uncolored
    const colors = setLang(doc, doc.lang)
    // Markdown with nothing else open gets its preview next to it
    const page = alone && doc.lang.id === 'md' && roomForTwo() ? makePage(doc).catch(() => null) : null
    await Promise.race([Promise.all([colors, page]), new Promise((r) => setTimeout(r, 120))])
    const tab: Tab = openDoc(doc, pane, index)
    if (page) await previewBeside(tab, page)
    if (index != null) index++
    if (f.handle) void remember(f.handle, doc)
  }
  if (pane && !pane.tabs.length) removePane(pane) // dropped on an edge, but nothing could be opened
}
export async function open() {
  try {
    await openPicked(await pickFiles())
  } catch (e) {
    toast(`Couldn't open: ${why(e)}`, 'err')
  }
}
export async function openHandle(handle: FileSystemFileHandle, alone = true) {
  try {
    if (!(await hasPermission(handle, 'read', true))) return
    await openPicked([{ file: await handle.getFile(), handle }], undefined, undefined, false, alone)
  } catch (e) {
    toast((e as Error).name === 'NotFoundError' ? `${handle.name} isn't there any more.` : `Couldn't open ${handle.name}: ${why(e)}`, 'err')
  }
}

// ------------------------------------------------------------------- saving
export function suggestName(doc: Doc) {
  if (doc.name) return doc.name
  // Typed rather than pasted text hasn't had its language looked at yet
  const lang = doc.lang === PLAIN ? sniff(head(doc)) : doc.lang
  if (doc.firstLine.startsWith('#!')) return `script${lang === PLAIN ? '' : extFor(lang)}`
  const base = doc.firstLine.replace(/[\\/:*?"<>|#\x00-\x1f]+/g, ' ').trim().replace(/[. ]+$/, '') || 'untitled'
  return base + (lang === PLAIN ? '.txt' : extFor(lang))
}
const saving = new Set<Doc>()
const recheck = new Set<Doc>()

export async function save(doc = activeDoc(), as = false): Promise<boolean> {
  if (!doc || saving.has(doc)) return false
  if (!doc.loaded) await activate(tabsOf(doc)[0])
  if (!doc.loaded) return false
  saving.add(doc)
  try {
    let handle = doc.handle
    const elsewhere = as || !handle
    if (canPick && elsewhere) {
      handle = await pickSave(suggestName(doc), handle)
      if (!handle) return false
    }
    if (handle && !elsewhere) {
      if (!(await hasPermission(handle, 'readwrite', true))) {
        toast(`The browser didn't get permission to save ${doc.name}.`, 'err')
        return false
      }
      const now = await handle.getFile().catch(() => null)
      if (now && doc.mtime && now.lastModified !== doc.mtime) {
        const pick = await ask('Replace the newer version?', `${doc.name} has changed on disk since you opened it. Saving replaces those changes with yours.`, [
          { label: 'Replace', value: 'go', primary: true },
        ])
        if (pick !== 'go') return false
      }
    }
    const text = doc.state.doc
    const raw = text.sliceString(0, text.length, doc.eol)
    let data = encode(raw, doc.enc)
    if (!data) {
      const pick = await ask('Save as UTF-8?', `${doc.title} now has characters that ${ENCODINGS[doc.enc]} can't store.`, [
        { label: 'Save as UTF-8', value: 'go', primary: true },
      ])
      if (pick !== 'go') return false
      doc.enc = 'utf8'
      data = encode(raw, 'utf8')!
    }
    if (handle) {
      const file = await write(handle, data)
      // Another size means another program has already written to it again. That's a change to pick up, not this save.
      doc.mtime = file.size === data.size ? file.lastModified : -1
      doc.handle = handle
      doc.name = handle.name
    } else {
      doc.name = suggestName(doc)
      download(doc.name, data)
    }
    doc.saved = text
    doc.restyled = false
    refreshDoc(doc)
    if (elsewhere) {
      const lang = detect(doc.name, head(doc))
      if (!doc.langPinned && lang !== PLAIN && lang !== doc.lang) void setLang(doc, lang)
      doc.folders = null
      if (handle) void remember(handle, doc)
    }
    return true
  } catch (e) {
    if ((e as Error).name === 'NotFoundError' && !as) {
      toast(`${doc.name} isn't there any more. Pick where to save it.`, 'err')
      saving.delete(doc)
      return save(doc, true)
    }
    toast(`Couldn't save ${doc.title}: ${why(e)}`, 'err')
    return false
  } finally {
    saving.delete(doc)
    if (recheck.delete(doc)) void checkDisk([doc])
  }
}
export async function saveAll() {
  for (const d of allDocs()) if (d.dirty && !(await save(d))) return
}

hooks.closing = async (doc) => {
  const pick = await ask(`Save changes to ${doc.title}?`, 'Your changes will be lost if you don’t save them.', [
    { label: 'Save', value: 'save', primary: true },
    { label: 'Don’t save', value: 'drop' },
  ])
  return pick === 'save' ? save(doc) : pick === 'drop'
}

// ------------------------------------------------------------------- changes made by other programs
async function reload(doc: Doc, file: File, enc?: Encoding) {
  const got = decode(await file.arrayBuffer(), enc, true)
  const eol = detectEol(got.text)
  replaceText(doc, got.text)
  Object.assign(doc, { enc: got.enc, eol, saved: doc.state.doc, restyled: false, mtime: file.lastModified })
  refreshDoc(doc)
}

const told = new Map<Doc, number>()
export async function checkDisk(docs = allDocs()) {
  for (const doc of docs) {
    if (saving.has(doc)) recheck.add(doc)
    if (!doc.handle || !doc.loaded || saving.has(doc) || !(await hasPermission(doc.handle, 'read').catch(() => false))) continue
    let file: File
    try {
      file = await doc.handle.getFile()
    } catch (e) {
      if ((e as Error).name === 'NotFoundError' && doc.saved) {
        doc.saved = null // so closing it asks first
        refreshDoc(doc)
        toast(`${doc.name} was moved or deleted. Your copy is still here.`)
      }
      continue
    }
    if (file.lastModified === doc.mtime || told.get(doc) === file.lastModified) continue
    if (!doc.dirty) await reload(doc, file).catch(() => {})
    else {
      told.set(doc, file.lastModified)
      toast(`${doc.name} changed on disk, and you have unsaved changes.`, '', [
        { label: 'Use the one on disk', run: () => void reload(doc, file).catch((e) => toast(why(e), 'err')) },
        { label: 'Keep mine', primary: true },
      ])
    }
  }
}

export async function revert(enc?: Encoding) {
  const doc = activeDoc()
  if (!doc?.handle) return void toast('This file hasn’t been saved yet, so there’s nothing to go back to.')
  try {
    if (!(await hasPermission(doc.handle, 'read', true))) return
    await reload(doc, await doc.handle.getFile(), enc)
  } catch (e) {
    toast(`Couldn't read ${doc.name}: ${why(e)}`, 'err')
  }
}
export function setEol(eol: Eol) {
  const doc = activeDoc()
  if (!doc || doc.eol === eol) return
  Object.assign(doc, { eol, restyled: true })
  refreshDoc(doc)
}
export async function saveWith(enc: Encoding) {
  const doc = activeDoc()
  if (!doc) return
  const was = doc.enc
  doc.enc = enc
  if (!(await save(doc))) doc.enc = was
  emit('status')
}

/** Text for a tab from the last session: the copy we kept, or the file itself. */
hooks.loadText = async (doc, byUser) => {
  void loadLang(doc.lang).catch(() => {})
  const kept = await storedText(doc.id)
  if (kept != null) {
    if (!doc.dirty) queueMicrotask(() => setTimeout(() => void checkDisk([doc]), 300))
    return kept
  }
  if (!doc.handle) return ''
  try {
    if (!(await hasPermission(doc.handle, 'read', byUser))) return null
    const file = await doc.handle.getFile()
    doc.mtime = file.lastModified
    return decode(await file.arrayBuffer(), doc.enc).text
  } catch (e) {
    toast(`Couldn't read ${doc.name}: ${why(e)}`, 'err')
    return null
  }
}

/** Files dropped from outside. Handles, which allow saving back, can only be asked for during the event. */
export async function openDropped(data: DataTransfer, pane: Pane, index?: number, openFolder?: (h: FileSystemDirectoryHandle) => void) {
  const items = [...data.items].filter((i) => i.kind === 'file')
  const files = items.map((i) => i.getAsFile())
  const handles = await Promise.all(desktop ? files.map((f) => f && dropped(f).catch(() => null)) : items.map((i) => (i as any).getAsFileSystemHandle?.().catch(() => null) as Promise<FileSystemHandle | null> | undefined))
  const picked: Picked[] = []
  for (let i = 0; i < items.length; i++) {
    const handle = handles[i] ?? null
    if (handle?.kind === 'directory') openFolder?.(handle as FileSystemDirectoryHandle)
    else if (files[i]) picked.push({ file: files[i]!, handle: handle as FileSystemFileHandle | null })
  }
  await openPicked(picked, pane, index)
  if (!allDocs().length) newFile()
}
