// Installs the service worker and tells the user about new versions. Nothing reloads by itself, ever:
// a new version waits until the user says so, or until every SuperLite window has been closed.
import { desktop } from './disk'
import { toast } from './dom'
import { flush } from './session'
import { pwa } from './commands'

const HOUR = 3_600_000

let hide: (() => void) | null = null
let accepted = false
const watched = new WeakSet<ServiceWorker>()

function prompt(text: string, apply: () => void, label = 'Reload') {
  hide?.()
  hide = toast(`${text} Your tabs and unsaved text will still be here.`, 'ok', [{ label, primary: true, run: () => void flush().then(apply) }, { label: 'Later' }])
}

/** Follows a new version from download to takeover. */
function follow(w: ServiceWorker | null, reg: ServiceWorkerRegistration) {
  if (!w || watched.has(w)) return
  watched.add(w)
  // Nothing was installed before this one, so it isn't an update
  if (!reg.active) return
  const step = () => {
    if (w.state === 'installed') offer(w)
    else if (w.state === 'activated') {
      if (accepted) location.reload()
      // Another window took the update. This one keeps running until its user is ready.
      else prompt('SuperLite was updated in another window. Reload to use the new version here too.', () => location.reload())
    }
  }
  w.addEventListener('statechange', step)
  step()
}
const offer = (w: ServiceWorker) =>
  prompt('A new version of SuperLite is ready.', () => {
    accepted = true
    w.postMessage('activate') // it then takes over, and `follow` reloads the page
  })

/** The desktop app updates from GitHub Releases. An update that's put off is installed when the app closes. */
function startDesktopUpdates() {
  desktop!.onUpdate(({ state, version, url }) => {
    if (state === 'ready') prompt(`SuperLite ${version} is ready.`, () => desktop!.restartToUpdate(), 'Restart and update')
    else toast(`SuperLite ${version} is out.`, 'ok', [{ label: 'Download', primary: true, run: () => window.open(url) }, { label: 'Later' }])
  })
  pwa.check = async () => {
    const found = await desktop!.checkForUpdates()
    if (found === 'latest') toast('You have the latest version.', 'ok')
    else if (found === 'failed') toast('Couldn’t look for updates. Check your connection and try again.')
    else toast('Getting the new version…', 'ok')
  }
}

export async function startUpdates() {
  if (desktop) return startDesktopUpdates()
  const sw = navigator.serviceWorker
  if (!sw || import.meta.env.DEV) return
  const reg = await sw.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: 'none' })
  follow(reg.waiting ?? reg.installing, reg)
  reg.addEventListener('updatefound', () => follow(reg.installing, reg))

  // An editor can stay open for weeks, so look again now and then
  let last = Date.now()
  const check = () => {
    last = Date.now()
    return reg.update().then(() => {}, () => {})
  }
  setInterval(() => void check(), 6 * HOUR)
  document.addEventListener('visibilitychange', () => !document.hidden && Date.now() - last > HOUR && void check())
  pwa.check = async () => {
    if (!navigator.onLine) return void toast('You’re offline. SuperLite works, but can’t look for updates.')
    await check()
    if (reg.waiting) offer(reg.waiting)
    else if (!reg.installing) toast('You have the latest version.', 'ok')
  }
}
