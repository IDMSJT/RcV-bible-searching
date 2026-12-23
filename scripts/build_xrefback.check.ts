/**
 * Builds public/xrefback.json — 反向串珠: for each verse, the cross-references
 * elsewhere that point to it, which its own 串珠 don't point back to. Only a
 * third of the 串珠 run both ways: 約1:14 doesn't list 結37:27, but 結37:27's
 * 「居所」 lists 約1:14.
 *
 * A 串珠 hangs on a word, not a verse, so each entry carries that word — the
 * verse text at the marker, up to the next stop and about six characters, cut
 * between words (Intl.Segmenter, told of names and terms it would split) — and
 * a reader can see what the link is about (結37:27「居所」). Which word of
 * the verse it lands on isn't recorded anywhere; the app can only guess that
 * from the same word turning up there.
 *
 * Parsed with the app's own reader (parseRefs), like build_backrefs. A run of a
 * few verses counts for each; a long one, or one across chapters, only where it
 * starts.
 *
 * Output: { refs: { "book.ch.v": [[book, ch, v, "marker", "word", at?], …] } }, in
 * canonical order of the citing verse. `at`, the word's place in its verse, only
 * where the same characters also come earlier in it.
 *
 * Named `.check.ts` so `pnpm test` leaves it alone. Run:
 *   pnpm exec vitest run --config scripts/vitest.check.config.ts scripts/build_xrefback.check.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { parseRefs } from '../src/lib/parseRefs'
import { refsExist } from '../src/lib/lookupResults'
import type { Bible, Verse } from '../src/types/bible'

/** Longest run, in verses, that counts for every verse in it. */
const MAX_SPAN = 12
/** Where a marker's word ends. */
const STOP = /[，。；：、！？「」『』（）〔〕“”‘’《》\s—]/
const MAX_WORD = 6
/** Not left hanging at the end of a cut: 「不照埃及王的」, 「約櫃和」. */
const DANGLING = /[的和與在是把將也都又就並而所之到向從對被使以同及]$/

const segmenter = new Intl.Segmenter('zh-Hant', { granularity: 'word' })

/** Cuts a verse's words. The segmenter splits what it doesn't know (約/櫃,
 * 耶/利/哥), so no cut falls inside a marked name, a word of 名詞解釋 or 豫表, or
 * between two characters that mostly occur together in the Bible. */
function makeCutter(verses: Iterable<Verse>, terms: string[]) {
  const one = new Map<string, number>()
  const two = new Map<string, number>()
  const add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1)
  for (const { text } of verses)
    for (let i = 0; i < text.length; i++) {
      add(one, text[i])
      if (i + 1 < text.length) add(two, text.slice(i, i + 2))
    }
  const bound = (xy: string) => {
    const n = two.get(xy) ?? 0
    return n >= 3 && n / Math.min(one.get(xy[0])!, one.get(xy[1])!) >= 0.5
  }
  const cache = new Map<string, Set<number>>()
  const breaks = (v: Verse, key: string) => {
    const had = cache.get(key)
    if (had) return had
    const { text } = v
    const at = new Set<number>()
    for (const s of segmenter.segment(text)) if (!s.index || !bound(text.slice(s.index - 1, s.index + 1))) at.add(s.index)
    const keep = (s: number, e: number) => {
      for (let i = s + 1; i < e; i++) at.delete(i)
    }
    for (const t of terms) for (let i = text.indexOf(t); i >= 0; i = text.indexOf(t, i + 1)) keep(i, i + t.length)
    for (const m of v.marks ?? []) {
      if (m.k === 'add') continue
      keep(m.s, m.e)
      at.add(m.s).add(m.e)
    }
    cache.set(key, at)
    return at
  }
  return (v: Verse, key: string, from: number): string => {
    const rest = v.text.slice(from)
    const stop = rest.search(STOP)
    const run = stop < 0 ? rest : rest.slice(0, stop)
    if (run.length <= MAX_WORD) return run
    const cuts = [...breaks(v, key)].map((i) => i - from).filter((i) => i > 0 && i < run.length)
    const fits = cuts.filter((i) => i <= MAX_WORD)
    // A first word longer than the limit is kept whole.
    let word = run.slice(0, fits.length ? Math.max(...fits) : cuts.length ? Math.min(...cuts) : run.length)
    while (word.length > 2 && DANGLING.test(word) && cuts.includes(word.length - 1)) word = word.slice(0, -1)
    return word
  }
}

type XrefData = { refs: Record<string, { m: string; offsets: number[]; refs: string }[]> }

it('build xrefback', () => {
  const x = JSON.parse(readFileSync('public/crossrefs.json', 'utf-8')) as XrefData
  const bible = JSON.parse(readFileSync('public/verse.json', 'utf-8')) as Bible
  const text = new Map<string, Verse>()
  for (const b of bible.books)
    for (const c of b.chapters) for (const v of c.verses) text.set(`${b.bookNo}.${c.chapterNo}.${v.verse}`, v)
  const terms = ['glossary', 'typology'].flatMap((f) =>
    (JSON.parse(readFileSync(`public/${f}.json`, 'utf-8')) as { entries: { term: string }[] }).entries.map((e) => e.term),
  )
  // Short ones only: the long are phrases, not words.
  const cutWord = makeCutter(text.values(), terms.filter((t) => t.length >= 2 && t.length <= 4 && !t.endsWith('的')))

  // Every verse each verse's 串珠 point to, to tell a link already two-way.
  const forward = new Map<string, Set<string>>()
  const links: { from: string; m: string; word: string; at?: number; to: string }[] = []
  for (const [key, ms] of Object.entries(x.refs)) {
    const [b, c] = key.split('.').map(Number)
    const own = forward.get(key) ?? new Set<string>()
    forward.set(key, own)
    for (const m of ms) {
      const at = Math.min(...m.offsets)
      const verse = text.get(key)
      const word = verse ? cutWord(verse, key, at) : ''
      const again = !!word && verse!.text.indexOf(word) !== at
      const { refs } = parseRefs(m.refs, { book: b, chapter: c }, { kind: 'list' })
      const ok = refsExist(refs, bible)
      refs.forEach((r, i) => {
        if (!ok[i]) return
        const span = r.endChapter === r.chapter ? r.verseEnd - r.verseStart + 1 : Infinity
        const last = span <= MAX_SPAN ? r.verseEnd : r.verseStart
        for (let v = r.verseStart; v <= last; v++) {
          const to = `${r.bookNo}.${r.chapter}.${v}`
          if (to === key) continue
          own.add(to)
          links.push({ from: key, m: m.m, word, at: again ? at : undefined, to })
        }
      })
    }
  }

  type Hit = [string, string] | [string, string, number]
  const index = new Map<string, Map<string, Hit>>()
  let kept = 0
  for (const l of links) {
    if (forward.get(l.to)?.has(l.from)) continue // the verse's own 串珠 list it already
    const byFrom = index.get(l.to) ?? new Map<string, Hit>()
    if (!byFrom.has(l.from)) {
      byFrom.set(l.from, l.at == null ? [l.m, l.word] : [l.m, l.word, l.at])
      kept++
    }
    index.set(l.to, byFrom)
  }

  const canon = (k: string) => k.split('.').map(Number)
  const order = (a: number[], z: number[]) => a[0] - z[0] || a[1] - z[1] || a[2] - z[2]
  const out: Record<string, (number | string)[][]> = {}
  for (const to of [...index.keys()].sort((a, z) => order(canon(a), canon(z))))
    out[to] = [...index.get(to)!]
      .sort(([a], [z]) => order(canon(a), canon(z)))
      .map(([from, hit]) => [...canon(from), ...hit])

  writeFileSync(
    'public/xrefback.json',
    JSON.stringify({ source: '恢復本串珠，反向整理（不含原本就雙向的）；由 scripts/build_xrefback.check.ts 產生', refs: out }),
  )
  console.log(`xrefback: ${links.length} links, ${kept} not already two-way, over ${Object.keys(out).length} verses`)
})
