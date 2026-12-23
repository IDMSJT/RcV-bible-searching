import type { Glossary } from '@/data/loadBible'
import { usesTerm } from '@/lib/words'
import type { Verse } from '@/types/bible'

type Entry = Glossary['entries'][number]

/** An explanation that holds in one place only — 「這裏的家表徵撒但的國」, 「在此
 * 指…」. A search lists these after the rest (the builders order them so); a
 * verse's drawer leaves them out, where a note from another verse saying 「這裏」
 * would read as being about the verse in front of the reader. Same words as
 * HERE_ONLY in scripts/build_typology.py. */
export const HERE_ONLY = /這裏|那裏|在此|此處|本節|這節|本章|這章|在這/

/** Also only for its own place, though it doesn't say 這裏: what the word refers
 * to there (「一切，指父賜給子的一切遺民」「首領，指撒但」「是指…」), a sentence
 * that opens by pointing (「這日子乃是基督復活的日子」), or one about the verse's
 * grammar (「因為，指明8節是解釋前節所說的」, caught by the first). Fine in a
 * search, where the reader asked for the word; wrong in a drawer, where it's
 * set beside a verse it may not be about. */
const POINTS_HERE = /^(?:[^，。]{1,8}，)?(?:乃|就|是|乃是|就是)?指(?!著)|^(?:這|此(?!名)|那)/

/** Or it leans on another passage: 「如在太四10…」「原文同加四1…」「是指2節的…」. */
const LEANS = /如在[^，。]{0,2}[一二三四五六七八九十]|原文同|同字|這對付|也是[一二三四五六七八九十]+\d|之設立|(?<![\d～、（])\d+節/

/** 「X是指…」 usually explains the word (身體, 恩賜); of these it's whoever is
 * meant in that place. */
const MEANT_THERE = /^(?:偏離|大城|可憎之物|嬰孩|哀哭)是指/

const REF_PARENS = /（[^（）]*\d[^（）]*）/g
const onlyThere = (text: string) =>
  HERE_ONLY.test(text) || POINTS_HERE.test(text) || MEANT_THERE.test(text) || LEANS.test(text.replace(REF_PARENS, ''))

/** A word in more verses than this is everyday language (兒子, 起來, 榮耀), and
 * an explanation of it is almost always about one passage — 「兒子是基督」 is
 * true where it was written, not in the 1,900 other verses with 兒子. For such a
 * word a drawer keeps only what the word itself means (MEANING). */
export const COMMON_IN = 150

/** An explanation of the word itself, not of what it stands for somewhere:
 * 「意，與神較力者」「原文意，…」「希伯來文，…」「“耶和華”的意思是…」. */
const MEANING = /^(?:原文|希伯來文|希臘文|亞蘭文)?(?:字根)?意(?!指)|意即|意思是|^(?:原文|希伯來文|希臘文|亞蘭文)[，,]/

/** Shown even when a longer term has them inside: 耶穌基督, 耶和華的使者. */
const OWN_MEANING = new Set(['耶穌', '耶和華'])

/** Names the New Testament gives to others too (猶大 the betrayer, 約瑟 Mary's
 * husband, 雅各 the apostle): the verses there that mean the Old Testament one,
 * whom the 豫表 is about. What the name means holds for them all. */
const OLD_TESTAMENT_ONE: Record<string, Set<string>> = {
  猶大: new Set('40.1.2 40.1.3 42.3.33 42.3.34 58.7.14 58.8.8 66.5.5 66.7.5'.split(' ')),
  約瑟: new Set('43.4.5 44.7.9 44.7.13 44.7.14 44.7.18 58.11.21 58.11.22 66.7.8'.split(' ')),
  雅各: new Set(
    (
      '40.1.2 40.8.11 40.22.32 41.12.26 42.1.33 42.3.34 42.13.28 42.20.37 43.4.5 43.4.6 43.4.12 44.3.13 44.7.8 ' +
      '44.7.12 44.7.14 44.7.15 44.7.32 44.7.46 45.9.13 45.11.26 58.11.9 58.11.20 58.11.21'
    ).split(' '),
  ),
}

/** Whether `term` is a name the verse gives to someone else than its 豫表 is about. */
export function isNamesake(term: string, at: [number, number, number]): boolean {
  return at[0] >= 40 && !!OLD_TESTAMENT_ONE[term] && !OLD_TESTAMENT_ONE[term].has(at.join('.'))
}

/**
 * The 名詞解釋 / 豫表 entries for a verse's drawer: words of two characters or
 * more that the verse uses, with only the explanations that hold anywhere, and
 * not the ones from this verse's own notes (those are in the list above them).
 * Longer words first — 逾越節的羊羔 before 羊羔 — and a word the verse only has
 * inside a longer one shown is left out (綿羊 in 公綿羊).
 */
export function entriesForVerse(
  entries: Entry[],
  verse: Pick<Verse, 'text' | 'marks'>,
  [b, c, v]: [number, number, number],
  /** How many verses use a word — given, common words keep only MEANING. */
  versesWith?: (term: string) => number,
): Entry[] {
  const found = entries
    // Not a word ending 的 (耶和華的, 神的): a phrase cut short, not a term.
    .filter((e) => e.term.length >= 2 && !e.term.endsWith('的') && usesTerm(verse, e.term))
    .map((e) => ({
      ...e,
      defs: e.defs.filter(
        (d) =>
          !d.here &&
          !onlyThere(d.text) &&
          d.refs.some((r) => r[0] !== b || r[1] !== c || r[2] !== v) &&
          (!versesWith || MEANING.test(d.text) || versesWith(e.term) <= COMMON_IN),
      ),
    }))
    .filter((e) => e.defs.length > 0)
    .sort((x, y) => y.term.length - x.term.length)
  // Each one shown is blanked out of the text, the length kept for the marks.
  let rest = verse.text
  return found.filter((e) => {
    if (!OWN_MEANING.has(e.term) && !usesTerm({ text: rest, marks: verse.marks }, e.term)) return false
    rest = rest.replaceAll(e.term, '＿'.repeat(e.term.length))
    return true
  })
}
