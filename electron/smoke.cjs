// Automated check of a packaged build, started by scripts/smoke.mjs. Opens the file it's given, types into it, saves,
// and reports what it saw, with a screenshot.
'use strict'

const fs = require('node:fs')
const path = require('node:path')

module.exports = ({ app, windows, out }) => {
  fs.mkdirSync(out, { recursive: true })
  const report = { errors: [] }
  // Milliseconds since the process was created
  const born = process.getCreationTime() ?? Date.now()
  const since = (t = Date.now()) => Math.round(t - born)
  const launch = (report.launch = { main: since() })
  app.on('browser-window-created', (_e, w) => {
    launch.window = since()
    w.once('show', () => (launch.shown = since()))
  })
  const finish = (code) => {
    fs.writeFileSync(path.join(out, 'smoke.json'), JSON.stringify(report, null, 2))
    app.exit(code)
  }
  setTimeout(() => (report.errors.push('timed out'), finish(1)), 60_000)
  app.on('web-contents-created', (_e, wc) => {
    wc.on('console-message', (e) => e.level === 'error' && report.errors.push(e.message))
    wc.on('did-fail-load', (_ev, code, desc, url) => report.errors.push(`${desc} (${code}) ${url}`))
    wc.on('render-process-gone', (_ev, d) => report.errors.push(`page stopped: ${d.reason}`))
  })
  app.whenReady().then(async () => {
    launch.appReady = since()
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    while (!windows.size) await wait(20)
    const [win] = windows.keys()
    const wc = win.webContents
    const look = () => wc.executeJavaScript(`(() => {
      const free = navigator.windowControlsOverlay?.getTitlebarAreaRect()
      const last = document.querySelector('#layout').getBoundingClientRect(), first = document.querySelector('.logo').getBoundingClientRect()
      return {
        tab: document.querySelector('.tab.active .label')?.textContent,
        text: document.querySelector('.cm-content')?.innerText,
        colors: new Set([...document.querySelectorAll('.cm-line span')].map((s) => getComputedStyle(s).color)).size,
        unsaved: !!document.querySelector('.tab.dirty'),
        toasts: [...document.querySelectorAll('.toast')].map((t) => t.innerText),
        width: innerWidth,
        titleBar: free && { x: free.x, width: free.width, height: free.height },
        barFits: !!free?.width && first.left >= free.x && last.right <= free.x + free.width,
        barDrags: getComputedStyle(document.querySelector('.bar')).getPropertyValue('-webkit-app-region') === 'drag',
        theme: document.documentElement.className,
      }
    })()`)
    try {
      win.setSize(1200, 780)
      for (;;) {
        report.page = await look().catch(() => null)
        if (report.page?.colors > 2) break
        await wait(50)
      }
      // Having the file isn't enough: it has to be on the screen, which can take a build machine without a GPU a while
      const page = await wc.executeJavaScript(`(async () => {
        while (!performance.getEntriesByName('first-contentful-paint').length) await new Promise((r) => setTimeout(r, 20))
        const at = (e) => e && performance.timeOrigin + e.startTime
        const nav = performance.getEntriesByType('navigation')[0]
        return { requested: performance.timeOrigin, html: performance.timeOrigin + nav.responseEnd, painted: at(performance.getEntriesByName('first-contentful-paint')[0]), ready: at(performance.getEntriesByName('ready')[0]) }
      })()`)
      for (const [k, t] of Object.entries(page)) if (t) launch[k] = since(t)
      wc.focus()
      wc.sendInputEvent({ type: 'char', keyCode: '#' })
      await wait(300)
      const mod = process.platform === 'darwin' ? 'meta' : 'control'
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'S', modifiers: [mod] })
      await wait(1000)
      report.page = await look()
      // Fails if it's asked for between frames
      let shot = null
      for (let i = 0; !shot; i++) shot = await wc.capturePage().catch((err) => (i < 20 ? wait(250) : Promise.reject(err)))
      fs.writeFileSync(path.join(out, 'smoke.png'), shot.toPNG())
      // From here on it has settings of its own, as it does for anyone who has used it before
      const before = report.page.theme
      await wc.executeJavaScript(`document.querySelector('#mode').click()`)
      await wait(700)
      wc.reload()
      for (;;) {
        await wait(100)
        report.again = await look().catch(() => null)
        if (report.again?.tab && report.again.theme !== before && !report.again.theme.includes('booting')) break
      }
      finish(report.errors.length ? 1 : 0)
    } catch (err) {
      report.errors.push(String(err))
      finish(1)
    }
  })
}
