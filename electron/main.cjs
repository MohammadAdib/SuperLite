// SuperLite desktop app: the same web build, served from inside the app (works offline), with real file paths,
// "Open with", the top bar as the window's title bar, and updates from GitHub Releases.
'use strict'

const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, screen, shell } = require('electron')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

/** Vite's `base` for the web build (vite.config.ts). */
const BASE = '/SuperLite/'
const ORIGIN = 'app://superlite'
const WEB = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'dist')
const RELEASES = 'https://github.com/MohammadAdib/SuperLite/releases'
/** Unsigned macOS builds can't replace themselves (Squirrel.Mac checks the signature); they link to the release instead. */
const MAC_SIGNED = false
/** Height of the page's top bar (--bar-h in src/style.css), which is also the window's title bar. */
const BAR = 36
const mac = process.platform === 'darwin'

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
])
// Launch speed: Chromium starts its helper processes one at a time, and where security software checks each new
// process every one costs a few hundred ms. The network service only serves the bundled page and the update check
// here, so it runs inside this process instead of getting its own.
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2')

/** Automated check (scripts/smoke.mjs): a folder to report to. */
const smoke = process.env.SUPERLITE_SMOKE
/** Tests keep their own settings, and their windows don't take the focus from whatever you're doing. */
const testing = process.env.SUPERLITE_DATA
if (testing) {
  app.setPath('userData', path.resolve(testing))
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion') // they still draw behind other windows
}

// ------------------------------------------------------------------ files on the command line, one instance
/** Files and folders named on a command line. */
function targets(argv, cwd) {
  const out = []
  for (const a of argv) {
    if (a.startsWith('-')) continue
    const p = path.resolve(cwd, a)
    const st = fs.statSync(p, { throwIfNoEntry: false })
    if (st) out.push({ path: p, kind: st.isDirectory() ? 'directory' : 'file' })
  }
  return out
}
const args = targets(process.argv.slice(app.isPackaged ? 1 : 2), process.cwd())

/** Each window: whether its page is listening yet, and what it should open once it is. */
const windows = new Map()
/** The window used last. Files opened from the system go there. */
let current = null
/** Files that arrive before there's a window (macOS sends them early). */
const early = [...args]

if (!app.requestSingleInstanceLock({ args })) {
  app.quit()
} else {
  app.on('second-instance', (_e, _argv, _cwd, sent) => {
    if (!current) return void createWindow(sent?.args)
    openPaths(sent?.args ?? [])
    if (current.isMinimized()) current.restore()
    current.focus()
  })
  app.on('open-file', (e, p) => {
    e.preventDefault()
    openPaths(targets([p], '/'))
  })
  app.whenReady().then(start)
}
app.on('window-all-closed', () => app.quit())

function openPaths(paths) {
  if (!paths.length) return
  const state = windows.get(current)
  if (!state) early.push(...paths)
  else if (state.ready) current.webContents.send('desktop:open', paths)
  else state.paths.push(...paths)
}

function start() {
  protocol.handle('app', serveWeb)
  // The page has its own menus and shortcuts. macOS still needs the standard ones for Quit, Hide and text fields.
  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
  createWindow(early.splice(0))
  app.on('activate', () => windows.size || createWindow())
  if (!testing) setTimeout(() => void checkForUpdates(), 5000) // keeps it off the launch path
}

/** Serves the web build: app://superlite/SuperLite/... → <resources>/web/... */
async function serveWeb(req) {
  let rel = decodeURIComponent(new URL(req.url).pathname)
  rel = rel.startsWith(BASE) ? rel.slice(BASE.length) : rel.replace(/^\/+/, '')
  const file = path.resolve(WEB, rel || 'index.html')
  if (!file.startsWith(WEB + path.sep)) return new Response('Forbidden', { status: 403 })
  try {
    if (path.basename(file) !== 'index.html') return await net.fetch(pathToFileURL(file).toString())
    const html = await fs.promises.readFile(file, 'utf8')
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy(html) } })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
/** The page can read and write files, so it may only run the code it was built with. */
function policy(html) {
  // The browser sees every line ending as \n, whichever kind the file was checked out with
  const inline = [...html.replace(/\r\n?/g, '\n').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
  return `default-src 'self'; script-src 'self' ${inline.join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src https:; object-src 'none'; base-uri 'none'; form-action 'none'`
}

// ------------------------------------------------------------------ windows
const stateFile = () => path.join(app.getPath('userData'), 'window.json')
/** Size, place and colors of the last window. The colors are kept so the next one opens in the right theme. */
let saved = null
function remembered() {
  try {
    saved ??= JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
  } catch {
    saved ??= {}
  }
  return saved
}
function remember(patch) {
  Object.assign(remembered(), patch)
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(saved))
  } catch {}
}
/** The last place, unless it was on a screen that's no longer there. */
function place({ x, y, width = 1280, height = 820 }) {
  const visible = screen.getAllDisplays().some(({ workArea: a }) => x < a.x + a.width - 80 && x + width > a.x + 80 && y >= a.y - 10 && y < a.y + a.height - BAR)
  return visible ? { x, y, width, height } : { width, height }
}
const overlay = (ink) => ({ color: '#00000000', symbolColor: ink ?? '#a9b1c6', height: BAR })

function createWindow(paths = [], from = null) {
  const last = remembered()
  const near = from?.getNormalBounds()
  const win = new BrowserWindow({
    ...place(near ? { ...near, x: near.x + 28, y: near.y + 28 } : last),
    minWidth: 420,
    minHeight: 300,
    title: 'SuperLite',
    backgroundColor: last.back ?? '#0a0b10',
    show: false,
    // No system title bar: the page's top bar takes its place, and the system draws its own buttons over the end of
    // it, with Windows' snap layouts (src/style.css .own-bar)
    titleBarStyle: 'hidden',
    titleBarOverlay: mac ? { height: BAR } : overlay(last.ink),
    ...(mac && { trafficLightPosition: { x: 13, y: 11 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false },
  })
  const state = { ready: false, paths: [...paths], closing: false }
  windows.set(win, state)
  current = win
  // Shown right away, in the theme's color, rather than after the page's first paint
  if (last.maximized && !near) win.maximize()
  if (testing) win.showInactive()
  else win.show()

  win.on('focus', () => (current = win))
  // The window goes away at once; the page then has a moment to finish storing unsaved text
  win.on('close', (e) => {
    if (!near || windows.size === 1) remember({ ...win.getNormalBounds(), maximized: win.isMaximized() })
    if (state.closing || !state.ready) return
    e.preventDefault()
    state.closing = true
    win.hide()
    win.webContents.send('desktop:closing')
    setTimeout(() => win.isDestroyed() || win.destroy(), 4000)
  })
  win.on('closed', () => {
    windows.delete(win)
    if (current === win) current = [...windows.keys()].at(-1) ?? null
  })

  const wc = win.webContents
  wc.on('did-start-loading', () => (state.ready = false))
  // Links leave the app; the app itself never navigates away
  const outside = (url) => /^(https?|mailto):/i.test(url) && shell.openExternal(url)
  wc.setWindowOpenHandler(({ url }) => (outside(url), { action: 'deny' }))
  wc.on('will-navigate', (e, url) => {
    if (url.startsWith(ORIGIN + BASE)) return
    e.preventDefault()
    outside(url)
  })
  // Text fields. The editor has a menu of its own, and then this event doesn't fire.
  wc.on('context-menu', (_e, p) => {
    if (p.isEditable) Menu.buildFromTemplate([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }]).popup({ window: win })
  })
  // The session is stored as you go, so after a crash the page can simply start again
  let crashed = 0
  wc.on('render-process-gone', (_e, { reason }) => {
    if (reason === 'clean-exit' || state.closing || Date.now() - crashed < 10_000) return
    crashed = Date.now()
    wc.reload()
  })
  // `?open` keeps the start screen from showing before the file does
  void win.loadURL(`${ORIGIN}${BASE}${paths.length ? '?open' : ''}`)
  return win
}

// ------------------------------------------------------------------ what the page can ask for (preload.cjs)
const sender = (e) => (e.senderFrame?.url.startsWith(ORIGIN + BASE) ? BrowserWindow.fromWebContents(e.sender) : null)
const on = (name, fn) => ipcMain.on(`desktop:${name}`, (e, ...a) => {
  const win = sender(e)
  if (win) fn(win, ...a)
})
/** Failures are sent back as data, so the page can tell "not found" from "no permission". */
const handle = (name, fn) => ipcMain.handle(`desktop:${name}`, async (e, ...a) => {
  const win = sender(e)
  if (!win) return { error: 'EPERM', message: 'Not allowed' }
  try {
    return { ok: (await fn(win, ...a)) ?? null }
  } catch (err) {
    return { error: err.code ?? 'UNKNOWN', message: err.message }
  }
})

ipcMain.handle('desktop:ready', (e) => {
  const state = windows.get(sender(e))
  if (!state) return []
  state.ready = true
  return state.paths.splice(0)
})
on('closed', (win) => windows.get(win)?.closing && win.destroy())
on('new-window', (win) => createWindow([], win))
on('look', (win, { ink, back }) => {
  if (!mac) win.setTitleBarOverlay(overlay(ink))
  win.setBackgroundColor(back)
  if (ink !== remembered().ink || back !== remembered().back) remember({ ink, back })
})
on('reveal', (_win, p) => shell.showItemInFolder(p))

handle('pick', async (win, what, near) => {
  if (what === 'save') {
    const defaultPath = near && !path.isAbsolute(near) ? path.join(remembered().folder ?? app.getPath('documents'), near) : near
    const { filePath } = await dialog.showSaveDialog(win, { defaultPath })
    if (filePath) remember({ folder: path.dirname(filePath) })
    return filePath ? [filePath] : []
  }
  const { filePaths } = await dialog.showOpenDialog(win, { properties: what === 'folder' ? ['openDirectory', 'createDirectory'] : ['openFile', 'multiSelections', 'showHiddenFiles'] })
  return filePaths
})
handle('stat', async (_win, p) => {
  const st = await fs.promises.stat(p)
  return { kind: st.isDirectory() ? 'directory' : 'file', size: st.size, mtime: Math.trunc(st.mtimeMs) }
})
handle('read', (_win, p) => fs.promises.readFile(p))
handle('write', async (_win, p, data) => {
  // An existing file is written over rather than replaced, which keeps its permissions, attributes and links
  const file = await fs.promises.open(p, 'r+').catch((err) => {
    if (err.code === 'ENOENT') return fs.promises.open(p, 'w')
    throw err
  })
  try {
    await file.writeFile(data)
    await file.truncate(data.byteLength)
    await file.sync()
  } finally {
    await file.close()
  }
})
handle('list', async (_win, p) => {
  const all = await fs.promises.readdir(p, { withFileTypes: true })
  const kinds = await Promise.all(all.map(async (d) => {
    const st = d.isSymbolicLink() ? await fs.promises.stat(path.join(p, d.name)).catch(() => null) : d
    return st?.isDirectory() ? 'directory' : st?.isFile() ? 'file' : null
  }))
  return all.flatMap((d, i) => (kinds[i] ? [{ name: d.name, kind: kinds[i] }] : []))
})

// ------------------------------------------------------------------ updates
let news = null // the last thing there was to say, for windows that open later
let updater = null
/**
 * Looks for a new release and downloads it in the background. The page then asks whether to restart and update now;
 * an update that's put off installs when the app is closed.
 */
async function checkForUpdates() {
  // Only an AppImage can replace itself on Linux
  if (!app.isPackaged || (process.platform === 'linux' && !process.env.APPIMAGE)) return 'latest'
  if (!updater) {
    updater = require('electron-updater').autoUpdater
    const canInstall = !mac || MAC_SIGNED
    updater.autoDownload = canInstall
    updater.autoInstallOnAppQuit = canInstall
    const tell = (n) => {
      news = n
      for (const w of windows.keys()) w.webContents.send('desktop:update', n)
    }
    updater.on('update-available', ({ version }) => canInstall || tell({ state: 'available', version, url: `${RELEASES}/tag/v${version}` }))
    updater.on('update-downloaded', ({ version }) => tell({ state: 'ready', version }))
    updater.on('error', (err) => console.warn('update check failed:', err?.message ?? err))
    setInterval(() => void checkForUpdates(), 6 * 3_600_000).unref() // an editor can stay open for weeks
  }
  try {
    return (await updater.checkForUpdates())?.isUpdateAvailable ? 'found' : 'latest'
  } catch {
    return 'failed'
  }
}
handle('check-for-updates', async (win) => {
  const found = await checkForUpdates()
  if (found === 'found' && news) win.webContents.send('desktop:update', news)
  return found
})
on('want-updates', (win) => news && win.webContents.send('desktop:update', news))
// Not silent, so the installer's progress shows while the window is gone; it opens the app again when it's done
on('restart-to-update', () => updater?.quitAndInstall(false, true))

if (smoke) require('./smoke.cjs')({ app, windows, out: path.resolve(smoke) })
