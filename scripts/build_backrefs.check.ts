/**
 * Builds public/backrefs.json — for each verse, the footnotes elsewhere that
 * cite it. 「誰引用了這一節」: reading 創22, the notes in 來11 that speak of it.
 *
 * Each note is parsed with the same reader the app uses to link its citations
 * (parseRefs, seeded with the note's own book and chapter so 「十八20」 inside a
 * 太1 note is 太18:20), so what the index says a note cites is exactly what the
 * note's links open.
 *
 * A run of a few verses (創二二1～14) counts for each verse in it; a long one, or
 * one across chapters, only for where it starts — a note citing 「創十二～二五」
 * is about Abraham's life, not about every verse of it. A note citing its own
 * verse is left out, and so is a note that does nothing but point elsewhere.
 *
 * Output: { refs: { "book.ch.v": [[book, ch, v, note], …] } }, citing notes in
 * canonical order.
 *
 * Named `.check.ts` so `pnpm test` leaves it alone. Run:
 *   pnpm exec vitest run --config scripts/vitest.check.config.ts scripts/build_backrefs.check.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { parseRefs } from '../src/lib/parseRefs'
import { refsExist } from '../src/lib/lookupResults'
import type { AnnotationData, Bible } from '../src/types/bible'

/** Longest run, in verses, that counts for every verse in it. */
const MAX_SPAN = 12

/** A note that only points elsewhere — 「見太一1註1。」「見太一1註1四段。」 — says
 * nothing of its own about the verse; the note it points to is where that is. */
const POINTER_ONLY = /^見[^。]{0,28}。?$/

it('build backrefs', () => {
  const an = JSON.parse(readFileSync('public/annotations.json', 'utf-8')) as AnnotationData
  const bible = JSON.parse(readFileSync('public/verse.json', 'utf-8')) as Bible

  const index = new Map<string, Set<string>>()
  let notes = 0
  let cites = 0
  for (const [key, ns] of Object.entries(an.notes)) {
    const [b, c, v] = key.split('.').map(Number)
    for (const n of ns) {
      notes++
      if (POINTER_ONLY.test(n.text.trim())) continue
      const { refs } = parseRefs(n.text, { book: b, chapter: c })
      const ok = refsExist(refs, bible)
      refs.forEach((r, i) => {
        if (!ok[i]) return
        const span = r.endChapter === r.chapter ? r.verseEnd - r.verseStart + 1 : Infinity
        const last = span <= MAX_SPAN ? r.verseEnd : r.verseStart
        for (let verse = r.verseStart; verse <= last; verse++) {
          if (r.bookNo === b && r.chapter === c && verse === v) continue
          const target = `${r.bookNo}.${r.chapter}.${verse}`
          const from = `${b}.${c}.${v}.${n.n}`
          const set = index.get(target) ?? new Set<string>()
          if (!set.has(from)) cites++
          set.add(from)
          index.set(target, set)
        }
      })
    }
  }

  const canon = (k: string) => k.split('.').map(Number)
  const order = (a: number[], z: number[]) => a[0] - z[0] || a[1] - z[1] || a[2] - z[2] || (a[3] ?? 0) - (z[3] ?? 0)
  const out: Record<string, number[][]> = {}
  for (const target of [...index.keys()].sort((a, z) => order(canon(a), canon(z))))
    out[target] = [...index.get(target)!].map(canon).sort(order)

  writeFileSync(
    'public/backrefs.json',
    JSON.stringify({ source: '恢復本註解中的引經，反向整理；由 scripts/build_backrefs.check.ts 產生', refs: out }),
  )
  console.log(`backrefs: ${notes} notes, ${cites} citations, ${Object.keys(out).length} verses cited`)
})
