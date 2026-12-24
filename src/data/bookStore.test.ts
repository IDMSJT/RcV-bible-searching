import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBookStore } from './bookStore'
import { splitBooks } from '../../vite/bibleData'

type Part = { refs: Record<string, number> }
const make = () =>
  createBookStore<Part>({
    parts: [1, 2, 3],
    url: (p) => `/${p}`,
    merge: (ps) => ({ refs: Object.assign({}, ...ps.map((p) => p.refs)) }),
  })

const fetchMock = vi.fn<(url: string) => Promise<Response>>()
const ok = (url: string) => Promise.resolve(new Response(JSON.stringify({ refs: { [url]: 1 } })))

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('window', { addEventListener: () => {} })
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' })
  fetchMock.mockReset().mockImplementation(ok)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('createBookStore', () => {
  it('loads only what is asked for, once', async () => {
    const s = make()
    s.ensure([2])
    s.ensure([2])
    await vi.runAllTimersAsync()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(s.ready([2])).toBe(true)
    expect(s.ready([1, 2])).toBe(false)
    expect(s.view([2])).toBe(s.view([2]))
  })

  it('merges, and keeps the whole', async () => {
    const s = make()
    await s.fill()
    expect(s.view([1, 3]).refs).toEqual({ '/1': 1, '/3': 1 })
    expect(s.view(s.all)).toBe(s.view(s.all))
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('tries again by itself', async () => {
    fetchMock.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(new Response('', { status: 503 }))
    const s = make()
    s.ensure([1])
    await vi.runAllTimersAsync()
    expect(s.ready([1])).toBe(true)
    expect(s.error([1])).toBeNull()
  })

  it('says so when it gives up, and starts afresh when asked again', async () => {
    fetchMock.mockRejectedValue(new Error('down'))
    const s = make()
    s.ensure([1])
    await vi.runAllTimersAsync()
    expect(s.error([1])).toContain('down')
    fetchMock.mockImplementation(ok)
    s.ensure([1])
    expect(s.error([1])).toBeNull()
    await vi.runAllTimersAsync()
    expect(s.ready([1])).toBe(true)
  })
})

describe('splitBooks', () => {
  it('puts each verse key in its own book, keeping the rest of the file', () => {
    const parts = splitBooks('crossrefs', { source: 's', refs: { '1.1.1': 'a', '66.22.21': 'b' } })
    expect(parts).toHaveLength(66)
    expect(JSON.parse(parts[0])).toEqual({ source: 's', refs: { '1.1.1': 'a' } })
    expect(JSON.parse(parts[65])).toEqual({ source: 's', refs: { '66.22.21': 'b' } })
    expect(JSON.parse(parts[1])).toEqual({ source: 's', refs: {} })
  })
})
