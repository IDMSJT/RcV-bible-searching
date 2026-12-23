import { parseRefs } from '@/lib/parseRefs'

/** A footnote: book, chapter, verse, note number. */
export type NoteRef = [number, number, number, number]

/** A sentence that only points elsewhere — 「見太一1註1。」「13～17節，見太二二
 * 15～22註。」 — with nothing of its own to say. */
const POINTER = /^(?:[\d上下～、，節]+，?)?(?:參)?見(?!證|神)[^。]{0,60}。?$/
export const isPointer = (text: string) => POINTER.test(text.trim())

type Citing = { text: string; at: number; len: number; fromStart?: boolean }

function citing(text: string, at: number, len: number): Citing {
  let depth = 0
  let open = 0
  for (let i = 0; i < at; i++) {
    if (/[（(]/.test(text[i])) {
      if (depth++ === 0) open = i
    } else if (/[）)]/.test(text[i]) && depth > 0) depth--
  }
  return depth > 0 && open > 0 ? { text, at, len, fromStart: true } : { text, at, len }
}

/** The sentence of a note that cites `target` (book, chapter, verse): found by
 * parsing the note the way its links are, so it's the sentence the reader will
 * see the citation in. Falls back to the note's first sentence. With where in
 * it the citation is (`at` -1 when it isn't), to mark, and whether a one-line
 * excerpt should keep the sentence's start (`fromStart`): the citation is in
 * brackets, so what the note says about it comes before. */
export function citingSentence(
  text: string,
  at: NoteRef,
  target: [number, number, number],
): Citing {
  const { segments } = parseRefs(text, { book: at[0], chapter: at[1] })
  let offset = 0
  let hit = -1
  let hitLen = 0
  for (const s of segments) {
    const cites = s.refs?.some(
      (r) =>
        r.bookNo === target[0] &&
        r.chapter <= target[1] &&
        r.endChapter >= target[1] &&
        (r.chapter !== r.endChapter || (r.verseStart <= target[2] && r.verseEnd >= target[2])),
    )
    if (cites) {
      hit = offset
      hitLen = s.text.length
      break
    }
    offset += s.text.length
  }
  // Sentences end at a 「。」 or a line break (the items of a list) outside brackets: a citation is often bracketed with
  // a full stop of its own — 「…亞伯拉罕的後裔，（太一1，二二45。）…」 — and the
  // sentence wanted is the one around the brackets, not what's inside them.
  //
  // A bracket that opens a sentence belongs to the one before it, which it
  // follows (「…永遠的生命。（參約一1，4。）因此，…」): trimmed off the start,
  // unless it's the citation itself, when that sentence and its bracket are
  // the ones to show.
  const sentence = (prevStart: number, start: number, end: number) => {
    const raw = text.slice(start, end)
    const trimmed = trimLead(raw)
    const lead = raw.length - trimmed.length
    if (hit >= start && hit < start + lead) {
      const back = text.slice(prevStart, start + lead).replace(/\s+$/, '')
      const backTrimmed = trimLead(back)
      return citing(backTrimmed, hit - prevStart - (back.length - backTrimmed.length), hitLen)
    }
    const pos = hit < 0 ? -1 : hit - start - lead
    return pos >= 0 && pos < trimmed.length ? citing(trimmed, pos, hitLen) : citing(trimmed, -1, 0)
  }
  let prevStart = 0
  let start = 0
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '（' || ch === '(') depth++
    else if ((ch === '）' || ch === ')') && depth > 0) depth--
    else if ((ch === '。' || ch === '\n') && depth === 0) {
      // A closing quote after the full stop belongs to the sentence it closes.
      let e = i + 1
      while (/[”」』]/.test(text[e] ?? '')) e++
      if (!text.slice(start, e).trim()) {
        start = e
        continue
      }
      if (i >= Math.max(hit, 0)) return sentence(prevStart, start, ch === '\n' ? i : e)
      prevStart = start
      start = e
    }
  }
  return sentence(prevStart, start, text.length)
}

/** A sentence as it reads on its own: without what the one before left at its
 * start — a stray closing bracket, or a bracketed list of references that
 * belongs to the last sentence (「（參約四22。）主耶穌是…」). */
function trimLead(sentence: string): string {
  return sentence.replace(/^[）)\s]+/, '').replace(/^(?:[（(][^（）()]*[）)]\s*)+/, '')
}
