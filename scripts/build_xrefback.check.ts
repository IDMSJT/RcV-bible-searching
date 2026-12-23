/**
 * Builds public/xrefback.json — 反向串珠: for each verse, the cross-references
 * elsewhere that point to it, which its own 串珠 don't point back to. Only a
 * third of the 串珠 run both ways: 約1:14 doesn't list 結37:27, but 結37:27's
 * 「居所」 lists 約1:14.
 *
 * A 串珠 hangs on a word, not a verse, so each entry carries that word — the
 * verse text at the marker, up to the next stop, or when that's more than eight
 * characters, up to a word that makes a good end within six (makeCutter) — and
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
const STOP = /[，。；：、！？「」『』（）〔〕“”‘’《》\s—─]/
/** A stretch up to this long is kept whole; a longer one is cut within MAX_WORD. */
const MAX_WHOLE = 8
const MAX_WORD = 6

const segmenter = new Intl.Segmenter('zh-Hant', { granularity: 'word' })

/** Cuts a verse's words. The segmenter splits what it doesn't know (約/櫃,
 * 耶/利/哥), so no cut falls inside a marked name, a word of 名詞解釋 or 豫表, or
 * between two characters that mostly occur together in the Bible.
 *
 * Where to cut a long stretch is learned from the text too: best after a word
 * that often ends a phrase (裏, 了, 人; never 把, 使, 在) and before one that often
 * starts one (不, 必, 我; never 的, 中). */
function makeCutter(verses: Iterable<Verse>, terms: string[]) {
  const all = [...verses]
  const count = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1)
  const one = new Map<string, number>()
  const two = new Map<string, number>()
  const whole = new Set(terms)
  for (const { text, marks } of all) {
    for (let i = 0; i < text.length; i++) {
      count(one, text[i])
      if (i + 1 < text.length) count(two, text.slice(i, i + 2))
    }
    // The 詩篇 titles have names but no marks.
    for (const m of marks ?? []) if (m.k !== 'add' && m.e - m.s > 2) whole.add(text.slice(m.s, m.e))
  }
  const bound = (xy: string) => {
    const n = two.get(xy) ?? 0
    return !xy.includes('的') && n >= 3 && n / Math.min(one.get(xy[0])!, one.get(xy[1])!) >= 0.5
  }
  /** Every place a verse may be cut, its two ends included. */
  const breaks = ({ text, marks }: Verse) => {
    const at = new Set([text.length])
    for (const s of segmenter.segment(text)) if (!s.index || !bound(text.slice(s.index - 1, s.index + 1))) at.add(s.index)
    const keep = (s: number, e: number) => {
      for (let i = s + 1; i < e; i++) at.delete(i)
    }
    for (const t of whole) for (let i = text.indexOf(t); i >= 0; i = text.indexOf(t, i + 1)) keep(i, i + t.length)
    for (const m of marks ?? []) {
      if (m.k === 'add') continue
      const e = /[人王]/.test(text[m.e] ?? '') ? m.e + 1 : m.e // 非利士人, 亞述王
      keep(m.s, e)
      at.add(e)
      if (/[一二兩三四五六七八九十]/.test(text[m.s - 1] ?? '')) at.delete(m.s) // 二基路伯
      else at.add(m.s)
    }
    return [...at].sort((a, z) => a - z)
  }

  // How often a word comes right before a stop (`end`) or right after one
  // (`start`); a rare word leans on its last / first character.
  const cuts = new Map(all.map((v) => [v, breaks(v)]))
  const seen = new Map<string, number>()
  const hits = new Map<string, number>()
  const keys = (side: 'end' | 'start', w: string) => [`${side} ${w}`, `${side} char ${side === 'end' ? w.at(-1) : w[0]}`]
  for (const [{ text }, at] of cuts)
    for (let i = 0; i + 1 < at.length; i++) {
      const w = text.slice(at[i], at[i + 1])
      if (STOP.test(w)) continue
      for (const side of ['end', 'start'] as const) {
        const next = side === 'end' ? text[at[i + 1]] : text[at[i] - 1]
        for (const k of keys(side, w)) {
          count(seen, k)
          if (!next || STOP.test(next)) count(hits, k)
        }
      }
    }
  const rate = (side: 'end' | 'start', w: string) => {
    const [word, char] = keys(side, w).map((k) => [hits.get(k) ?? 0, seen.get(k) ?? 0])
    return (word[0] + (5 * (char[0] + 0.5)) / (char[1] + 3)) / (word[1] + 5)
  }

  return (v: Verse, from: number): string => {
    const rest = v.text.slice(from)
    const stop = rest.search(STOP)
    const run = stop < 0 ? rest : rest.slice(0, stop)
    if (run.length <= MAX_WHOLE) return run
    const at = [0, ...cuts.get(v)!.map((i) => i - from).filter((i) => i > 0 && i < run.length), run.length]
    let word = run
    let best = 0
    // One character says too little (約, 你): only when there's no other cut.
    const longer = at.some((i) => i >= 2 && i <= MAX_WORD && i < run.length)
    // A first word longer than the limit is kept whole.
    for (let i = 1; i < at.length - 1 && (i === 1 || at[i] <= MAX_WORD); i++) {
      if (longer && at[i] < 2) continue
      const score = rate('end', run.slice(at[i - 1], at[i])) * rate('start', run.slice(at[i], at[i + 1])) * at[i] ** 1.4
      if (score > best) [word, best] = [run.slice(0, at[i]), score]
    }
    return word.length > 2 ? word.replace(/的$/, '') : word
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
  const cutWord = makeCutter(text.values(), terms.filter((t) => t.length >= 2 && t.length <= 4 && !/^作|[的作]$/.test(t)))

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
      const word = verse ? cutWord(verse, at) : ''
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
