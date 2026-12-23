import type { Verse } from '@/types/bible'

// The browser's own word breaker. It knows everyday Chinese, not the Bible's
// names (耶/利/哥, 約/櫃), so it's only asked where a cut may fall, never what
// is a word. Missing in old browsers: cuts then fall where they fall.
let segmenter: Intl.Segmenter | null | undefined
function wordSegmenter(): Intl.Segmenter | null {
  if (segmenter === undefined)
    segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh-Hant', { granularity: 'word' }) : null
  return segmenter
}

// Read ahead of the cut, for the breaker to find its feet before it matters.
const RUN_UP = 6
// The least lead-in worth having; less than this, better cut mid-word.
const MIN_LEAD = 3
const PUNCT = /[\s，。；：、！？「」『』（）〔〕“”‘’《》—─…]/

/** Where a one-line excerpt starts, to have its hit (at `at`) near its front:
 * at most `lead` characters before, at the start of a word, not on a stop. 0
 * when nothing needs cutting. */
export function excerptStart(text: string, at: number, lead: number): number {
  const from = at - lead
  if (from <= 0) return 0
  const seg = wordSegmenter()
  if (!seg) return from
  const base = Math.max(0, from - RUN_UP)
  for (const s of seg.segment(text.slice(base, at))) {
    const i = base + s.index
    if (i > at - MIN_LEAD) break
    if (i >= from && !PUNCT.test(s.segment[0])) return i
  }
  return from
}

// A name mark that takes in more than the name (耶和華說), and full names whose
// bearer is the term's.
const NAME_TAIL = /^[說的阿]$/
const SAME_PERSON = new Set(['西門彼得', '本丟彼拉多'])

// Everyday words with a term inside that they don't mean. By hand: the word
// breaker would also part 以色列 from 以色列人.
const INSIDE: Record<string, string[]> = {
  審判: ['審判官'],
  有神: ['沒有神'],
  石榴: ['番石榴'],
  頭上: ['肩頭上', '石頭上'],
  紅色: ['朱紅色'],
  撒冷: ['耶路撒冷'], // a few aren't marked as names
}

/** 十日 in 初十日, 四十 in 四十五: part of another number. */
function inNumber(text: string, a: number, z: number): boolean {
  return (
    (/[一二三四五六七八九十]/.test(text[a]) && /[一二三四五六七八九十百千初]/.test(text[a - 1] ?? '')) ||
    (/[一二三四五六七八九十百千]/.test(text[z - 1]) && /[一二三四五六七八九十百千萬]/.test(text[z] ?? ''))
  )
}

/** Whether a verse uses `term` as a word: not only as a piece of a longer name
 * — 亞伯 in 亞伯拉罕, 撒冷 in 耶路撒冷, told by the text's own name marks — nor of
 * a longer word or number. */
export function usesTerm({ text, marks }: Pick<Verse, 'text' | 'marks'>, term: string): boolean {
  for (let a = text.indexOf(term); a >= 0; a = text.indexOf(term, a + 1)) {
    const z = a + term.length
    if (inNumber(text, a, z)) continue
    if (INSIDE[term]?.some((w) => text.startsWith(w, a - w.indexOf(term)))) continue
    const inName = marks?.some((m) => {
      if (m.k === 'add' || !((m.s < a && a < m.e) || (m.s < z && z < m.e))) return false
      const name = text.slice(m.s, m.e)
      return !SAME_PERSON.has(name) && !(name.startsWith(term) && NAME_TAIL.test(name.slice(term.length)))
    })
    if (!inName) return true
  }
  return false
}
