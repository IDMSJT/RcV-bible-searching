import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link } from '@tanstack/react-router'
import { BOOK_BY_NO } from '@/data/canon'
import { useOutline } from '@/data/loadBible'
import { OutlineLabel } from '@/components/OutlineLabel'
import { RefBody, type Open } from '@/lib/renderVerse'
import { ScrollBody } from '@/components/ScrollBody'
import { REVEAL_GAP, revealInScroll } from '@/lib/revealInScroll'
import { INTRO_ID } from '@/lib/outlineRail'
import { useIsTouch } from '@/lib/useIsTouch'
import { cn } from '@/lib/utils'
import type { BookOutline } from '@/types/bible'

/** The book-outline body as a carousel panel (own vertical scroll). Mirrors the
 * chapter panel's shell so the pager can render either interchangeably. `oe`
 * (chapter.verse.segment) jumps to + highlights the entry a chapter heading
 * linked from — the reverse of each entry's own ?oh= link into the chapter. */
export function OutlineView({
  bookNo,
  active = false,
  oe,
  onScrubApi,
}: {
  bookNo: number
  active?: boolean
  oe?: string
  /** Hands the pager the function that jumps to a rail stop: an entry's index,
   * INTRO_ID for the top, or null when the finger lifts. */
  onScrubApi?: (scrub: ((id: number | null) => void) | null) => void
}) {
  const { data: outline } = useOutline(bookNo)
  const book = outline?.books.find((b) => b.bookNo === bookNo)
  const entries = book?.outline ?? []
  const panelRef = useRef<HTMLDivElement>(null)
  const targetRef = useRef<HTMLElement | null>(null)

  // `oe` is the entry's index in the book outline (so an entry sharing an anchor
  // with another still resolves to exactly the one that was clicked).
  const targetIdx = oe != null && /^\d+$/.test(oe) ? Number(oe) : -1
  const isJump = active && targetIdx >= 0 && targetIdx < entries.length
  // With `?oe=`, jump to the linked entry. ScrollBody is paused for that view,
  // so nothing restores over the jump and the reading position underneath is
  // left as it was. entries.length re-runs it once the data lands.
  useLayoutEffect(() => {
    if (!isJump) return
    const raf = requestAnimationFrame(() => {
      if (targetRef.current) revealInScroll(targetRef.current, { align: 'top', behavior: 'instant' })
    })
    return () => cancelAnimationFrame(raf)
  }, [bookNo, entries.length, isJump])

  // The entry the 經節軌 is held over, tinted so the bubble and the page agree.
  const isTouch = useIsTouch()
  const [scrubbing, setScrubbing] = useState<number | null>(null)
  // Sticky once the rail has been used (it only exists on touch, where the hover
  // fade is moot anyway), so the tint also vanishes without a fade.
  const [scrubbedOnce, setScrubbedOnce] = useState(false)
  const scrubTo = useCallback((id: number | null) => {
    // flushSync: the tint and the scroll land in the same frame while dragging.
    flushSync(() => {
      setScrubbing(id)
      setScrubbedOnce(true)
    })
    const panel = panelRef.current
    if (id == null || !panel) return
    if (id === INTRO_ID) {
      panel.scrollTop = 0
      return
    }
    const el = panel.querySelector<HTMLElement>(`[data-oi="${id}"]`)
    if (!el) return
    panel.scrollTop +=
      el.getBoundingClientRect().top - panel.getBoundingClientRect().top - REVEAL_GAP
  }, [])
  useEffect(() => {
    if (!active) return
    onScrubApi?.(scrubTo)
    return () => {
      onScrubApi?.(null)
      setScrubbing(null)
    }
  }, [active, onScrubApi, scrubTo])

  return (
    <ScrollBody
      ref={panelRef}
      // Its own book, not the URL's — a carousel neighbour is mounted under the
      // middle panel's pathname, so it names its own key.
      restoreKey={`/${bookNo}`}
      paused={isJump}
      restoreOnly={!active}
      className="h-full overscroll-y-contain [overflow-anchor:none]"
    >
      {/* The entries line up with the same headings shown inside a chapter,
        * where they sit in the reading grid's second column — so the padding is
        * that column's offset spelled out: the article's own px, the verse
        * number column (1.3125em of the reading size) and the grid's gap-x-2.
        * Written as the formula rather than the 2.8125rem it comes to at the
        * default size, since the middle term scales with --reading-fs and a
        * constant would drift out of line the moment the reader changed it.
        * Only the left edge takes the offset; the right keeps the article's own px,
        * or the lines would wrap earlier here than in the chapter. */}
      <article
        className={cn(
          'mx-auto max-w-3xl pl-[calc(1rem+1.3125*var(--reading-fs,1rem)+0.5rem)] pr-4 py-6 md:pl-[calc(2rem+1.3125*var(--reading-fs,1rem)+0.5rem)] md:pr-8 md:py-10',
          // Clear of the verse rail, as in the chapter.
          isTouch && 'pr-6',
        )}
      >
        <BookIntro book={book} bookNo={bookNo} />
        <div className="flex flex-col gap-y-2.5 font-sans text-[length:calc(var(--reading-fs,1rem)*0.875)]">
          {entries.map((e, i) => (
            <Link
              key={i}
              data-oi={i}
              ref={
                i === targetIdx
                  ? (el: HTMLElement | null) => {
                      targetRef.current = el
                    }
                  : undefined
              }
              to="/$bookNo/$chapterNo"
              params={{ bookNo, chapterNo: e.anchor.chapter }}
              search={e.anchor.verse ? { oh: String(i) } : {}}
              style={{ paddingLeft: `${(e.level - 1) * 0.5}rem` }}
              className="group block pr-2 text-muted-foreground transition-colors hover:text-foreground"
            >
              <OutlineLabel
                entry={e}
                highlight={i === targetIdx}
                scrubbed={i === scrubbing}
                instant={scrubbedOnce}
              />
            </Link>
          ))}
        </div>
      </article>
    </ScrollBody>
  )
}

/** The book's own introduction, above its outline: what the book is, then who
 * wrote it, when, where and to whom — as many of those as the book carries, in
 * its own order. The subject leads the same list rather than standing apart,
 * since it reads as one more thing the book states about itself.
 *
 * Laid out as two columns so a line that wraps carries on under its own text
 * rather than back at the label. Half the books mix two- and four-character
 * labels (著者 beside 盡職時間), so the short ones are spread to the column's
 * width the way a printed table does it, and every colon falls on one line.
 *
 * The citations read like a footnote's, so the body goes through RefBody. Its
 * context is seeded with chapter 1 for a book that has only one, since 「（1。）」
 * in Philemon's introduction means its first verse and there is no chapter for
 * a bare number to inherit.
 */
function BookIntro({ book, bookNo }: { book?: BookOutline; bookNo: number }) {
  const rows = [
    ...(book?.topic ? [{ label: '主題', text: book.topic }] : []),
    ...(book?.intro ?? []),
  ]
  const topicRow = book?.topic ? 0 : -1
  const chapterNo = BOOK_BY_NO.get(bookNo)?.chapterCount === 1 ? 1 : null
  // One open reference for the whole introduction rather than one per line: it
  // reads as a single block, and two sets of verses under different lines of it
  // would be two answers to one question.
  const [open, setOpen] = useState<{ row: number; at: Open } | null>(null)
  if (rows.length === 0) return null
  return (
    <section className="mb-4 grid grid-cols-[auto_1fr] gap-y-1 border-b border-border pb-4 font-sans text-[length:calc(var(--reading-fs,1rem)*0.875)] leading-relaxed text-muted-foreground">
      {rows.map((r, i) => (
        <Fragment key={i}>
          {/* The colon sits outside the spread, so a two-character label in a
            * four-character column has its own characters pushed apart with the
            * colon still against the last of them, rather than adrift too. */}
          <span className="flex font-medium text-foreground">
            <span className="flex-1 text-justify [text-align-last:justify]">{r.label}</span>：
          </span>
          {/* The subject is what the book is; the rest is who wrote it and
            * when. It carries the weight of a heading even though it sits in
            * the same list. */}
          <div className={cn('min-w-0', i === topicRow && 'font-medium text-foreground')}>
            <RefBody
              paragraphs={[r.text]}
              bookNo={bookNo}
              chapterNo={chapterNo}
              // Only where another line follows: under the last one the
              // section's own rule already closes the introduction off, and a
              // second beside it reads as a mistake.
              continuous={i < rows.length - 1}
              open={open?.row === i ? open.at : null}
              // An index, so the first citation on a line is 0 — testing it for
              // truth would refuse to open exactly that one.
              onOpen={(at) => setOpen(at == null ? null : { row: i, at })}
            />
          </div>
        </Fragment>
      ))}
    </section>
  )
}
