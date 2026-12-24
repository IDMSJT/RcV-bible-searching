import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Stands in for the recogniser's worker, which needs a real browser.
class FakeWorker extends EventTarget {
  static made: FakeWorker[] = []
  terminate = vi.fn()
  postMessage = vi.fn()
  constructor() {
    super()
    FakeWorker.made.push(this)
  }
  say(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
}

beforeEach(() => {
  FakeWorker.made = []
  vi.resetModules()
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => vi.unstubAllGlobals())

it.each([
  ['the worker script does not load', (w: FakeWorker) => w.dispatchEvent(new Event('error'))],
  ['the recogniser does not start', (w: FakeWorker) => w.say({ type: 'failed', message: 'x' })],
])('says so when %s, and starts over when asked again', async (_, fail) => {
  const { prepareOcr } = await import('./scanPhoto')
  const first = vi.fn()
  const p = prepareOcr(first)
  fail(FakeWorker.made[0])
  await expect(p).rejects.toThrow()
  expect(first).toHaveBeenLastCalledWith({ phase: 'failed' })
  expect(FakeWorker.made[0].terminate).toHaveBeenCalled()

  const second = vi.fn()
  const again = prepareOcr(second)
  expect(FakeWorker.made).toHaveLength(2)
  FakeWorker.made[1].say({ type: 'ready' })
  await again
  expect(second).toHaveBeenLastCalledWith({ phase: 'ready' })
})
