/**
 * Loading and holding the data files, a part (a book) at a time. No React in
 * here: loadBible.ts makes the hooks.
 */

/** Waits before trying a failed fetch again. */
const RETRY_MS = [1000, 3000, 9000]
/** Background fetches at a time: leaves the connection to the reader. */
const FILL_AT_ONCE = 4

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false

/** Fetch JSON, taking over the <head> script's fetch of it if there is one,
 * and trying again a few times when it fails. Offline it fails at once —
 * what's kept on the device has already been asked for by then. */
async function fetchJson<T>(url: string, low: boolean): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      const early = window.__preload?.[url]
      if (early) delete window.__preload![url]
      const r = await (early ?? fetch(url, { priority: low ? 'low' : 'auto' }))
      if (!r.ok) throw new Error(`${url} ${r.status}`)
      return (await r.json()) as T
    } catch (e) {
      if (tries >= RETRY_MS.length || offline()) throw e
      await sleep(RETRY_MS[tries])
    }
  }
}

export interface BookStore<T> {
  /** Every part, in order. */
  all: readonly number[]
  url(part: number): string
  /** Start loading whichever of these aren't here or on their way. */
  ensure(parts: readonly number[]): void
  ready(parts: readonly number[]): boolean
  error(parts: readonly number[]): string | null
  /** The parts as one object of the file's own shape. Only once ready. A single
   * part, or all of them, is the same object every time. */
  view(parts: readonly number[]): T
  subscribe(fn: () => void): () => void
  /** Load everything not here yet, a few at a time, behind what's asked for. */
  fill(): Promise<void>
}

export function createBookStore<T>({
  parts: all,
  url,
  merge,
  low = false,
}: {
  parts: readonly number[]
  url: (part: number) => string
  merge: (parts: T[]) => T
  /** Gives way to the others: what's shown around the text, not the text. */
  low?: boolean
}): BookStore<T> {
  const loaded = new Map<number, T>()
  const pending = new Map<number, Promise<void>>()
  const failed = new Map<number, string>()
  const listeners = new Set<() => void>()
  let whole: T | null = null
  const changed = () => listeners.forEach((fn) => fn())

  const load = (part: number, lowPriority: boolean): Promise<void> => {
    if (loaded.has(part)) return Promise.resolve()
    const going = pending.get(part)
    if (going) return going
    if (failed.delete(part)) changed()
    const p = fetchJson<T>(url(part), lowPriority)
      .then(
        (d) => void loaded.set(part, d),
        (e) => void failed.set(part, String(e)),
      )
      .then(() => {
        // Gone either way, so that a later ask after a failure starts afresh.
        pending.delete(part)
        changed()
      })
    pending.set(part, p)
    return p
  }

  // Back online, or back in front: ask again for what failed.
  if (typeof window !== 'undefined') {
    const again = () => {
      if (!offline() && document.visibilityState !== 'hidden') for (const part of [...failed.keys()]) void load(part, low)
    }
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
  }

  return {
    all,
    url,
    ensure: (parts) => parts.forEach((p) => void load(p, low)),
    ready: (parts) => parts.every((p) => loaded.has(p)),
    error: (parts) => {
      for (const p of parts) if (failed.has(p)) return failed.get(p)!
      return null
    },
    view: (parts) => {
      if (parts.length === 1) return loaded.get(parts[0])!
      if (whole) return whole
      const v = merge(parts.map((p) => loaded.get(p)!))
      if (parts.length === all.length) whole = v
      return v
    },
    subscribe: (fn) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    fill: () => eachOf(all, FILL_AT_ONCE, (p) => load(p, true)),
  }
}

/** Run `fn` over the items, `width` at a time. */
export async function eachOf<I>(items: readonly I[], width: number, fn: (item: I) => Promise<void>): Promise<void> {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: width }, async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) await fn(i)
    }),
  )
}

/** Cache Storage the service worker answers data requests from (vite.config.ts). */
const CACHE = 'bible-data-v2'
/** What versions before it used. */
const OLD_CACHE = 'bible-data'

/**
 * Put these addresses on the device, for reading offline, without holding them
 * in memory — and drop what isn't among `known`, the data of older versions.
 * Straight into the cache rather than through the service worker, which isn't
 * in charge of the page yet on a first visit.
 */
export async function keepOnDevice(urls: readonly string[], known: ReadonlySet<string>): Promise<void> {
  if (!('caches' in window)) return
  const cache = await caches.open(CACHE)
  const kept = new Set<string>()
  for (const req of await cache.keys()) {
    const u = new URL(req.url)
    const addr = u.pathname + u.search
    if (known.has(addr)) kept.add(addr)
    else await cache.delete(req)
  }
  let missed = false
  await eachOf(
    urls.filter((u) => !kept.has(u)),
    FILL_AT_ONCE,
    async (u) => {
      try {
        const r = await fetch(u, { priority: 'low' })
        if (r.ok) await cache.put(u, r)
        else missed = true
      } catch {
        missed = true // offline or out of room: next time
      }
    },
  )
  if (!missed) await caches.delete(OLD_CACHE)
}
