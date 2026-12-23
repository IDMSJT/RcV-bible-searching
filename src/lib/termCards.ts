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
const POINTS_HERE = /^(?:[^，。]{1,8}，)?(?:乃|就|是|乃是|就是)?指(?!著)|^(?:這|此|那)/

/** A word in more verses than this is everyday language (兒子, 起來, 榮耀), and
 * an explanation of it is almost always about one passage — 「兒子是基督」 is
 * true where it was written, not in the 1,900 other verses with 兒子. For such a
 * word a drawer keeps only what the word itself means (MEANING). */
export const COMMON_IN = 150

/** An explanation of the word itself, not of what it stands for somewhere:
 * 「意，與神較力者」「原文意，…」「希伯來文，…」「“耶和華”的意思是…」. */
const MEANING = /^(?:原文|希伯來文|希臘文|亞蘭文)?(?:字根)?意|意即|意思是|^(?:原文|希伯來文|希臘文|亞蘭文)[，,]/

/**
 * The 名詞解釋 / 豫表 entries for a verse's drawer: words of two characters or
 * more that the verse uses, with only the explanations that hold anywhere, and
 * not the ones from this verse's own notes (those are in the list above them).
 * Longer words first — 逾越節的羊羔 before 羊羔.
 */
export function entriesForVerse(
  entries: Entry[],
  verse: Pick<Verse, 'text' | 'marks'>,
  [b, c, v]: [number, number, number],
  /** How many verses use a word — given, common words keep only MEANING. */
  versesWith?: (term: string) => number,
): Entry[] {
  return entries
    // Not a word ending 的 (耶和華的, 神的): a phrase cut short, not a term.
    .filter((e) => e.term.length >= 2 && !e.term.endsWith('的') && usesTerm(verse, e.term))
    .map((e) => ({
      ...e,
      defs: e.defs.filter(
        (d) =>
          !HERE_ONLY.test(d.text) &&
          !POINTS_HERE.test(d.text) &&
          d.refs.some((r) => r[0] !== b || r[1] !== c || r[2] !== v) &&
          (!versesWith || MEANING.test(d.text) || versesWith(e.term) <= COMMON_IN),
      ),
    }))
    .filter((e) => e.defs.length > 0)
    .sort((x, y) => y.term.length - x.term.length)
}
