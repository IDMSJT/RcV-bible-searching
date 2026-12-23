import { describe, expect, it } from 'vitest'
import { entriesForVerse, isNamesake } from '@/lib/termCards'

type Ref = [number, number, number, number]
const entry = (term: string, text: string, here?: boolean) => ({ term, defs: [{ text, refs: [[1, 1, 1, 1] as Ref], here }] })
const shown = (text: string, entries: ReturnType<typeof entry>[], versesWith?: () => number) =>
  entriesForVerse(entries, { text }, [2, 2, 2], versesWith).map((e) => e.term)

describe('entriesForVerse', () => {
  it('leaves out a word only found inside a longer one shown', () => {
    const es = [entry('綿羊', '綿羊表徵善人。'), entry('公綿羊', '公綿羊表徵基督。')]
    expect(shown('獻上公綿羊', es)).toEqual(['公綿羊'])
    expect(shown('獻上公綿羊和綿羊', es)).toEqual(['公綿羊', '綿羊'])
  })
  it('keeps 耶穌 beside 耶穌基督', () => {
    expect(shown('耶穌基督', [entry('耶穌', '意，耶和華救主。'), entry('耶穌基督', '意，受膏者。')])).toEqual(['耶穌基督', '耶穌'])
  })
  it('leaves out explanations for their own place', () => {
    expect(shown('大城', [entry('大城', '大城是指聖城。')])).toEqual([])
    expect(shown('事奉', [entry('事奉', '如在太四10，敬拜。')])).toEqual([])
    expect(shown('石頭', [entry('石頭', '石頭表徵基督。', true)])).toEqual([])
    expect(shown('該隱', [entry('該隱', '此名意，得著。')])).toEqual(['該隱'])
    expect(shown('身體', [entry('身體', '身體是指召會。（1節。）')])).toEqual(['身體'])
  })
  it('does not take 意指 for what a common word means', () => {
    expect(shown('喜樂', [entry('喜樂', '意指使徒樂於流血。')], () => 999)).toEqual([])
    expect(shown('喜樂', [entry('喜樂', '原文意，歡欣。')], () => 999)).toEqual(['喜樂'])
  })
})

it('isNamesake', () => {
  expect(isNamesake('約瑟', [40, 1, 16])).toBe(true)
  expect(isNamesake('約瑟', [44, 7, 9])).toBe(false)
  expect(isNamesake('約瑟', [1, 37, 3])).toBe(false)
})
