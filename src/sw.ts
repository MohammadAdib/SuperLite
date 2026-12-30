// The service worker. It keeps one complete copy of the app per version and serves only from it, so the app opens
// without the network. It is written by hand rather than generated for one reason: static routes, which let the
// browser read the cached files directly instead of starting this worker first. That is most of a warm launch.

interface Router { addRoutes?: (routes: unknown[]) => Promise<void> }
interface Life extends Event { waitUntil(p: Promise<unknown>): void }
interface Fetch extends Life { request: Request; respondWith(r: Promise<Response>): void }
const sw = self as unknown as {
  clients: { claim(): Promise<void> }
  skipWaiting(): Promise<void>
  addEventListener(type: 'install' | 'activate', fn: (e: Life & Router) => void): void
  addEventListener(type: 'fetch', fn: (e: Fetch) => void): void
  addEventListener(type: 'message', fn: (e: MessageEvent) => void): void
}
// Filled in by the build. (The placeholder may only appear once.)
const files: { url: string; revision: string | null }[] = (self as any).__WB_MANIFEST
const base = new URL('./', location.href)

let hash = 5381
for (const c of JSON.stringify(files)) hash = ((hash * 33) ^ c.charCodeAt(0)) >>> 0
const PREFIX = 'superlite-'
const CACHE = PREFIX + hash.toString(36)

/** The page is stored as the folder's own address, which is what the browser asks for. */
const address = (url: string) => new URL(url === 'index.html' ? './' : url, base).href

async function fill() {
  const cache = await caches.open(CACHE)
  await Promise.all(
    files.map(async ({ url, revision }) => {
      const to = address(url)
      if (!revision) {
        // The name includes a hash of the contents, so a copy from an older version is just as good
        const have = await caches.match(to)
        if (have) return cache.put(to, have)
      }
      const res = await fetch(revision ? `${to}?v=${revision}` : to, { cache: 'reload' })
      if (!res.ok) throw new Error(`${res.status} for ${url}`)
      await cache.put(to, res)
    }),
  )
}

sw.addEventListener('install', (e) => {
  e.waitUntil(fill())
  const { pathname } = base
  const from = { cacheName: CACHE }
  // Anything not covered here, or browsers without static routes, goes through the fetch handler below
  const routes = [
    { condition: { urlPattern: { pathname: `${pathname}assets/*` } }, source: from },
    { condition: { requestMode: 'navigate', urlPattern: { pathname, search: '' } }, source: from },
  ]
  try {
    if (e.addRoutes) e.waitUntil(e.addRoutes(routes).catch(() => {}))
  } catch { /* unsupported condition */ }
})

sw.addEventListener('activate', (e) => {
  const tidy = async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k)
    await sw.clients.claim() // so even the very first visit keeps working if the connection drops
  }
  e.waitUntil(tidy())
})

// Sent by the page once the user agrees to update (update.ts). Until then a new version waits.
sw.addEventListener('message', (e) => e.data === 'activate' && void sw.skipWaiting())

sw.addEventListener('fetch', (e) => {
  const { request } = e
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return
  const key = request.mode === 'navigate' ? base.href : url.origin + url.pathname
  e.respondWith(
    caches.open(CACHE).then(async (c) => (await c.match(key)) ?? fetch(request)),
  )
})
