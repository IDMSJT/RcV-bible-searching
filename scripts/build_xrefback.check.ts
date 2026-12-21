/**
 * Builds public/xrefback.json — 反向串珠: for each verse, the cross-references
 * elsewhere that point to it, which its own 串珠 don't point back to. Only a
 * third of the 串珠 run both ways: 約1:14 doesn't list 結37:27, but 結37:27's
 * 「居所」 lists 約1:14.
 *
 * A 串珠 hangs on a word, not a verse, so each entry carries that word — the
 * verse text at the marker, up to the next stop and at most six characters —
 * and a reader can see what the link is about (結37:27「居所」). Which word of
 * the verse it lands on isn't recorded anywhere; the app can only guess that
 * from the same word turning up there.
 *
 * Parsed with the app's own reader (parseRefs), like build_backrefs. A run of a
 * few verses counts for each; a long one, or one across chapters, only where it
 * starts.
 *
 * Output: { refs: { "book.ch.v": [[book, ch, v, "marker", "word"], …] } }, in
 * canonical order of the citing verse.
 *
 * Named `.check.ts` so `pnpm test` leaves it alone. Run:
 *   pnpm exec vitest run --config scripts/vitest.check.config.ts scripts/build_xrefback.check.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { parseRefs } from '../src/lib/parseRefs'
import { refsExist } from '../src/lib/lookupResults'
import type { Bible } from '../src/types/bible'

/** Longest run, in verses, that counts for every verse in it. */
const MAX_SPAN = 12
/** Where a marker's word ends. */
const STOP = /[，。；：、！？「」『』（）〔〕“”‘’《》\s—]/
const MAX_WORD = 6

type XrefData = { refs: Record<string, { m: string; offsets: number[]; refs: string }[]> }

it('build xrefback', () => {
  const x = JSON.parse(readFileSync('public/crossrefs.json', 'utf-8')) as XrefData
  const bible = JSON.parse(readFileSync('public/verse.json', 'utf-8')) as Bible
  const text = new Map<string, string>()
  for (const b of bible.books)
    for (const c of b.chapters) for (const v of c.verses) text.set(`${b.bookNo}.${c.chapterNo}.${v.verse}`, v.text)

  // Every verse each verse's 串珠 point to, to tell a link already two-way.
  const forward = new Map<string, Set<string>>()
  const links: { from: string; m: string; word: string; to: string }[] = []
  for (const [key, ms] of Object.entries(x.refs)) {
    const [b, c] = key.split('.').map(Number)
    const own = forward.get(key) ?? new Set<string>()
    forward.set(key, own)
    for (const m of ms) {
      const at = Math.min(...m.offsets)
      const rest = (text.get(key) ?? '').slice(at)
      const cut = rest.search(STOP)
      const word = (cut < 0 ? rest : rest.slice(0, cut)).slice(0, MAX_WORD)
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
          links.push({ from: key, m: m.m, word, to })
        }
      })
    }
  }

  const index = new Map<string, Map<string, [string, string]>>()
  let kept = 0
  for (const l of links) {
    if (forward.get(l.to)?.has(l.from)) continue // the verse's own 串珠 list it already
    const byFrom = index.get(l.to) ?? new Map<string, [string, string]>()
    if (!byFrom.has(l.from)) {
      byFrom.set(l.from, [l.m, l.word])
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
      .map(([from, [m, word]]) => [...canon(from), m, word])

  writeFileSync(
    'public/xrefback.json',
    JSON.stringify({ source: '恢復本串珠，反向整理（不含原本就雙向的）；由 scripts/build_xrefback.check.ts 產生', refs: out }),
  )
  console.log(`xrefback: ${links.length} links, ${kept} not already two-way, over ${Object.keys(out).length} verses`)
})
