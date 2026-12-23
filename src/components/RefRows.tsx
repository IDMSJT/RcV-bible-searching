import { type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { useSheetFlag, useSheetSet } from '@/lib/sheetState'
import { MORE_BTN_CLS } from '@/lib/chrome'
import { cn } from '@/lib/utils'
import { excerptStart } from '@/lib/words'

// How much of the text before the hit an excerpt keeps — as the search
// results do (LookupPanel's EXCERPT_LEAD).
const LEAD = 8

/** `text` with [at, at+len) marked the way a search hit is. */
function marked(text: string, at: number, len: number): ReactNode {
  if (at < 0 || len <= 0) return text
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-sm bg-highlight/30 text-primary">{text.slice(at, at + len)}</mark>
      {text.slice(at + len)}
    </>
  )
}

export type RefRowData = {
  key: string
  /** The reference, on the left. */
  label: string
  /** Where the reference goes: a chapter, with `hl` lit (`v` or `v:n`). */
  link: { bookNo: number; chapterNo: number; hl: string }
  onNavigate?: () => void
  /** The text on the right, and the part of it to mark (-1 for none). */
  text: string
  at: number
  len: number
  /** Folded, show the text from its start rather than from just before the mark. */
  fromStart?: boolean
}

/**
 * Rows laid out like the keyword search results, for the drawer's 反向註解 and
 * 反向串珠: the reference on the left, centred on one line of text on the right
 * that starts just before the marked hit (or, `fromStart`, at its own start). A tap opens a row to the whole text;
 * the reference goes to it.
 */
export function RefRows({
  rows,
  max,
  unit,
  storeKey,
}: {
  rows: RefRowData[]
  /** Rows shown before 「還有 N …」. */
  max: number
  /** 「處」 or 「則」. */
  unit: string
  /** Where to remember the rows opened and 「還有」 pressed, for the way back. */
  storeKey?: string
}) {
  const [all, setAll] = useSheetFlag(storeKey && `${storeKey}/all`)
  const [open, setOpen] = useSheetSet(storeKey && `${storeKey}/open`)
  const shown = all ? rows : rows.slice(0, max)
  return (
    <div className="font-serif text-[0.9375em] leading-relaxed">
      <div className="grid grid-cols-[auto_1fr]">
        {shown.map((r) => {
          const isOpen = open.has(r.key)
          const start = isOpen || r.fromStart ? 0 : excerptStart(r.text, r.at, LEAD)
          const text = start > 0 ? `…${r.text.slice(start)}` : r.text
          const at = start > 0 ? r.at - start + 1 : r.at
          return (
            <div
              key={r.key}
              role="button"
              tabIndex={0}
              aria-expanded={isOpen}
              onClick={() =>
                setOpen((prev) => {
                  const next = new Set(prev)
                  if (next.has(r.key)) next.delete(r.key)
                  else next.add(r.key)
                  return next
                })
              }
              className={cn(
                'col-span-2 grid cursor-pointer grid-cols-subgrid gap-x-4 border-b border-border/60 py-2.5 last:border-b-0',
                isOpen ? 'items-start' : 'items-center',
              )}
            >
              <Link
                to="/$bookNo/$chapterNo"
                params={{ bookNo: r.link.bookNo, chapterNo: r.link.chapterNo }}
                search={{ hl: r.link.hl }}
                onClick={(e) => {
                  e.stopPropagation()
                  r.onNavigate?.()
                }}
                className={cn(
                  'inline-flex items-center whitespace-nowrap font-sans text-[0.8em] tabular-nums text-primary hover:underline',
                  // Opened: level with the text's first line, as in the search results.
                  isOpen && 'h-[calc(1em/0.8*1.625)]',
                )}
              >
                {r.label}
              </Link>
              <p className={cn('min-w-0 text-foreground/90', !isOpen && 'truncate')}>{marked(text, at, r.len)}</p>
            </div>
          )
        })}
      </div>
      {rows.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className={MORE_BTN_CLS}
        >
          還有 {rows.length - shown.length} {unit}
        </button>
      )}
    </div>
  )
}
