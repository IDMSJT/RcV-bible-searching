import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { BOOK_ABBREV } from '@/data/abbrev'
import { useAnnotations, useBackrefs } from '@/data/loadBible'
import { citingSentence, isPointer, type NoteRef } from '@/lib/citingSentence'
import { trackBackrefOpen } from '@/lib/analytics'
import { RefRows } from '@/components/RefRows'
import { MORE_BTN_CLS } from '@/lib/chrome'
import { cn } from '@/lib/utils'

// Rows shown before 「還有 N 則」: a well-known verse (約3:16) is cited by dozens.
const MAX_ROWS = 5

// Same look as a result row's reference and the glossary card's links.
const LABEL_CLS = 'font-sans text-[0.8em] tabular-nums text-primary'

const label = ([b, c, v, n]: NoteRef) => `${BOOK_ABBREV[b] ?? ''}${c}:${v}${n ? `註${n}` : ''}`

/**
 * 「被引用」 under 經節 results and in a verse's drawer: the footnotes elsewhere that cite the verses
 * looked up, each with the sentence the citation sits in and a link to the note.
 * What a later passage says about this one, in the 恢復本's own words — nothing
 * here that the notes don't say.
 */
export function BackrefCards({
  targets,
  onNavigate,
  plain,
  storeKey,
}: {
  /** The verses whose citers to list, as [bookNo, chapter, verse]. */
  targets: [number, number, number][]
  onNavigate?: () => void
  /** Just the rows, ruled like a list — a verse's drawer gives the heading. */
  plain?: boolean
  /** Where the drawer's rows remember what's open, for the way back. */
  storeKey?: string
}) {
  const { data: backrefs } = useBackrefs(targets.map(([b]) => b))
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
  const { data: annotations } = useAnnotations(items.map(({ from }) => from[0]))

  if (!annotations || items.length === 0) return null
  const queryLabel = targets.length === 1 ? label([...targets[0], 0]) : `${targets.length} 節`
  if (plain) {
    // In a verse's drawer: rows like 反向串珠's, the citation marked.
    const rows = items.flatMap(({ from, target }) => {
      const [b, c, v, n] = from
      const note = annotations.notes[`${b}.${c}.${v}`]?.find((x) => x.n === n)
      if (!note) return []
      const hit = citingSentence(note.text, from, target)
      return [
        {
          key: from.join('.'),
          label: label(from),
          link: { bookNo: b, chapterNo: c, hl: `${v}:${n}` },
          onNavigate: () => {
            trackBackrefOpen(queryLabel, from)
            onNavigate?.()
          },
          ...hit,
        },
      ]
    })
    // 「見太五3註1。」 says nothing itself: after the ones that do.
    rows.sort((x, y) => Number(isPointer(x.text)) - Number(isPointer(y.text)))
    return <RefRows rows={rows} max={MAX_ROWS} unit="則" storeKey={storeKey} />
  }
  const shown = all ? items : items.slice(0, MAX_ROWS)
  const many = targets.length > 1
  const Wrap = plain ? 'div' : 'section'
  return (
    <Wrap
      className={
        plain
          ? 'font-serif leading-relaxed'
          : 'mt-3 mb-2 rounded-md bg-muted/40 px-3 py-2 font-serif text-[length:calc(var(--reading-fs,1rem)*0.9375)] leading-relaxed'
      }
    >
      {!plain && (
        <h3 className={`${LABEL_CLS} font-semibold`}>
          反向引用
          <span className="ml-1.5 font-normal text-muted-foreground">{items.length} 則註解</span>
        </h3>
      )}
      <ul className={plain ? 'divide-y divide-border/60' : 'mt-1 space-y-1.5'}>
        {shown.map(({ from, target }) => {
          const [b, c, v, n] = from
          const note = annotations.notes[`${b}.${c}.${v}`]?.find((x) => x.n === n)
          if (!note) return null
          return (
            <li key={from.join('.')} className={cn('flow-root text-foreground/90', plain && 'py-2')}>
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
              {citingSentence(note.text, from, target).text}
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
          className={cn(MORE_BTN_CLS, 'mt-0.5')}
        >
          還有 {items.length - shown.length} 則
        </button>
      )}
    </Wrap>
  )
}
