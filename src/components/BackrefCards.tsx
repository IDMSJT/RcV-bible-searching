import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { BOOK_ABBREV } from '@/data/abbrev'
import { useAnnotations, useBackrefs } from '@/data/loadBible'
import { parseRefs } from '@/lib/parseRefs'
import { trackBackrefOpen } from '@/lib/analytics'

// Rows shown before 「還有 N 則」: a well-known verse (約3:16) is cited by dozens.
const MAX_ROWS = 5

// Same look as a result row's reference and the glossary card's links.
const LABEL_CLS = 'font-sans text-[0.8em] tabular-nums text-primary'

type NoteRef = [number, number, number, number]
const label = ([b, c, v, n]: NoteRef) => `${BOOK_ABBREV[b] ?? ''}${c}:${v}${n ? `註${n}` : ''}`

/** The sentence of a note that cites `target` (book, chapter, verse): found by
 * parsing the note the way its links are, so it's the sentence the reader will
 * see the citation in. Falls back to the note's first sentence. */
function citingSentence(text: string, at: NoteRef, target: [number, number, number]): string {
  const { segments } = parseRefs(text, { book: at[0], chapter: at[1] })
  let offset = 0
  let hit = -1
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
      break
    }
    offset += s.text.length
  }
  // Sentences end at a 「。」 outside brackets: a citation is often bracketed with
  // a full stop of its own — 「…亞伯拉罕的後裔，（太一1，二二45。）…」 — and the
  // sentence wanted is the one around the brackets, not what's inside them.
  let start = 0
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '（' || ch === '(') depth++
    else if ((ch === '）' || ch === ')') && depth > 0) depth--
    else if (ch === '。' && depth === 0) {
      if (i >= Math.max(hit, 0)) return text.slice(start, i + 1).replace(/^[）)\s]+/, '')
      start = i + 1
    }
  }
  return text.slice(start).replace(/^[）)\s]+/, '')
}

/**
 * 「被引用」 under 經節 results and in a verse's drawer: the footnotes elsewhere that cite the verses
 * looked up, each with the sentence the citation sits in and a link to the note.
 * What a later passage says about this one, in the 恢復本's own words — nothing
 * here that the notes don't say.
 */
export function BackrefCards({
  targets,
  onNavigate,
}: {
  /** The verses whose citers to list, as [bookNo, chapter, verse]. */
  targets: [number, number, number][]
  onNavigate?: () => void
}) {
  const wanted = targets.length > 0
  const { data: backrefs } = useBackrefs(wanted)
  const { data: annotations } = useAnnotations(wanted)
  const [all, setAll] = useState(false)

  // One row per citing note: the first verse it cites, of those looked up.
  const items = useMemo(() => {
    if (!backrefs) return []
    const seen = new Set<string>()
    const out: { from: NoteRef; target: [number, number, number] }[] = []
    for (const t of targets) {
      for (const from of backrefs.refs[t.join('.')] ?? []) {
        const k = from.join('.')
        if (seen.has(k)) continue
        // A note on one of the looked-up verses citing another of them is
        // already in front of the reader.
        if (targets.some(([b, c, v]) => b === from[0] && c === from[1] && v === from[2])) continue
        seen.add(k)
        out.push({ from, target: t })
      }
    }
    return out
  }, [backrefs, targets])

  if (!annotations || items.length === 0) return null
  const shown = all ? items : items.slice(0, MAX_ROWS)
  const many = targets.length > 1
  const queryLabel = targets.length === 1 ? label([...targets[0], 0]) : `${targets.length} 節`
  return (
    <section className="mt-3 mb-2 rounded-md bg-muted/40 px-3 py-2 font-serif text-[length:calc(var(--reading-fs,1rem)*0.9375)] leading-relaxed">
      <h3 className={`${LABEL_CLS} font-semibold`}>
        被引用
        <span className="ml-1.5 font-normal text-muted-foreground">{items.length} 則註解</span>
      </h3>
      <ul className="mt-1 space-y-1.5">
        {shown.map(({ from, target }) => {
          const [b, c, v, n] = from
          const note = annotations.notes[`${b}.${c}.${v}`]?.find((x) => x.n === n)
          if (!note) return null
          return (
            <li key={from.join('.')} className="flow-root text-foreground/90">
              <Link
                to="/$bookNo/$chapterNo"
                params={{ bookNo: b, chapterNo: c }}
                search={{ hl: `${v}:${n}` }}
                onClick={() => {
                  trackBackrefOpen(queryLabel, from)
                  onNavigate?.()
                }}
                className={`mr-1.5 whitespace-nowrap ${LABEL_CLS} hover:text-primary/80`}
              >
                {label(from)}
              </Link>
              {citingSentence(note.text, from, target)}
              {many && (
                <span className="ml-1.5 whitespace-nowrap font-sans text-[0.8em] text-muted-foreground">
                  → {label([...target, 0])}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {items.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-1 font-sans text-xs text-muted-foreground hover:text-foreground"
        >
          還有 {items.length - shown.length} 則
        </button>
      )}
    </section>
  )
}
