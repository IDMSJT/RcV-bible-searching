import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Drawer } from '@base-ui/react/drawer'
import { NoteCard, CrossRefCard, renderMarkedText } from '@/lib/renderVerse'
import { BackrefCards } from '@/components/BackrefCards'
import { TermCards } from '@/components/GlossaryCards'
import { InlineTip } from '@/components/Tips'
import { useBible, useGlossary, useTypology } from '@/data/loadBible'
import type { Bible } from '@/types/bible'
import { entriesForVerse } from '@/lib/termCards'
import {
  formatVerseRef,
  formatCitation,
  DEFAULT_CITE_FORMAT,
  DEFAULT_CITE_POSITION,
  DEFAULT_CITE_TEMPLATE,
  type CiteFormat,
  type CitePosition,
} from '@/lib/cite'
import { ACTION_BAR_CLS, ACTION_BAR_BTN, ACTION_BAR_BTN_PRIMARY, ACTION_BAR_BTN_GHOST, LINKED_TINT_CLS, PICKED_TINT_CLS } from '@/lib/chrome'
import { useIsTouch } from '@/lib/useIsTouch'
import { useLocalStorage } from '@/lib/useLocalStorage'
import { useLongPress } from '@/lib/useLongPress'
import { displayText } from '@/lib/zhScript'
import { trackCopy } from '@/lib/analytics'
import { cn } from '@/lib/utils'
import type { Annotation, CrossRef, Verse } from '@/types/bible'

/** Which verse the drawer shows, and the card to bring into view — `n3` for
 * footnote 3, `rb` for cross-reference b. */
export type VerseSheet = { verse: number; focus?: string }

// Same header as the app's other sheets (see ChangelogDrawer).
const HEADER_CLS =
  'relative flex h-[var(--header-h)] shrink-0 items-center justify-center border-b border-border bg-muted/80 px-4 md:h-11'

/** How many verses use `term`, counted once per word and kept. */
const verseCounts = new Map<string, number>()
function versesWith(bible: Bible, term: string): number {
  let n = verseCounts.get(term)
  if (n == null) {
    n = 0
    for (const book of bible.books)
      for (const ch of book.chapters) for (const v of ch.verses) if (v.text.includes(term)) n++
    verseCounts.set(term, n)
  }
  return n
}

/** 名詞解釋 and 豫表 for the words a verse uses, as notes elsewhere explain them
 * — 嗎哪 in 出16:15, from the notes on 約6 and 啟2 as much as this verse's own.
 * See entriesForVerse for which. */
function VerseTerms({
  kind,
  verseText,
  at,
}: {
  kind: 'glossary' | 'typology'
  verseText: string
  at: [number, number, number]
}) {
  const wanted = verseText.length > 0
  const glossary = useGlossary(wanted && kind === 'glossary')
  const typology = useTypology(wanted && kind === 'typology')
  const { data: bible } = useBible()
  const data = kind === 'glossary' ? glossary.data : typology.data
  const [b, c, v] = at
  const entries = useMemo(
    () =>
      data
        ? entriesForVerse(
            data.entries,
            verseText,
            [b, c, v],
            // Common words keep only their meaning — for 名詞解釋. A 豫表 of an
            // everyday thing (金, 油, 門) holds wherever the thing appears.
            kind === 'glossary' && bible ? (t) => versesWith(bible, t) : undefined,
          )
        : [],
    [data, verseText, b, c, v, kind, bible],
  )
  return <TermCards entries={entries} kind={kind} />
}

/** A row of the drawer's list: a rule under it, none under the last or along
 * a tinted row's edges; picked rows in the selection blue, a linked-to note
 * in the jump gold, both edge to edge and clipped short of the rules. */
function rowCls(isPicked: boolean, isLinked: boolean): string {
  return cn(
    'border-b border-border/60 last:border-b-0 [&:has(+[data-picked])]:border-b-transparent',
    isPicked && ['border-b-transparent', PICKED_TINT_CLS, '[clip-path:inset(2px_-100vmax)]'],
    !isPicked &&
      isLinked && ['border-b-transparent', LINKED_TINT_CLS, '[clip-path:inset(2px_-100vmax)]'],
  )
}

/** A verse's notes and cross-references in one list, in the order their markers
 * sit in the verse — the order the eye met them. At one spot, footnotes before
 * cross-references, each in its own sequence (「12a」 reads 1, 2, a). */
type Item = { key: string; at: number; note?: Annotation; ref?: CrossRef }
function listItems(notes: Annotation[], refs: CrossRef[]): Item[] {
  const items: Item[] = [
    ...notes.map((n) => ({ key: `n${n.n}`, at: Math.min(...n.offsets), note: n })),
    ...refs.map((r) => ({ key: `r${r.m}`, at: Math.min(...r.offsets), ref: r })),
  ]
  return items.sort(
    (a, b) =>
      a.at - b.at ||
      Number(!a.note) - Number(!b.note) ||
      (a.note && b.note ? a.note.n - b.note.n : a.ref!.m.localeCompare(b.ref!.m)),
  )
}

/**
 * A verse's footnotes and cross-references together — what tapping a verse
 * opens. A bottom sheet on the phone, a centred card on the desktop.
 *
 * Its rows can be picked for copying the way verses are on the page: hold one
 * to start, tap to add or drop, and the picking ends by itself once nothing is
 * picked.
 */
export function VerseNotesDrawer({
  sheet,
  onSheetChange,
  bookNo,
  chapterNo,
  verseData,
  verseEn,
  notes,
  refs,
  highlighted,
  onClearHighlight,
}: {
  sheet: VerseSheet | null
  onSheetChange: (sheet: VerseSheet | null) => void
  bookNo: number
  chapterNo: number
  /** The verse itself, shown at the top as it reads on the page. */
  verseData?: Verse
  /** Its English, when 顯示英文 is on — under the Chinese, as on the page. */
  verseEn?: string
  notes: Annotation[]
  refs: CrossRef[]
  /** Notes a link pointed at (`verse:n`), tinted gold as on the page. */
  highlighted: Set<string>
  /** Drops the link's highlight (the ✕ on the gold bar), as on the page. */
  onClearHighlight: () => void
}) {
  const [citeFormat] = useLocalStorage<CiteFormat>('rcv/cite-format', DEFAULT_CITE_FORMAT)
  const [citePosition] = useLocalStorage<CitePosition>('rcv/cite-position', DEFAULT_CITE_POSITION)
  const [citeTemplate] = useLocalStorage('rcv/cite-template', DEFAULT_CITE_TEMPLATE)
  const isTouch = useIsTouch()
  const listRef = useRef<HTMLDivElement | null>(null)

  // The sheet keeps showing its last verse while it slides away, rather than
  // emptying out under the reader's eyes.
  const [shown, setShown] = useState(sheet)
  if (sheet && sheet !== shown) setShown(sheet)
  const verse = shown?.verse ?? 0
  const items = listItems(notes, refs)

  // Picked cards, keyed like `focus`. Dropped whenever the drawer opens on
  // something new.
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [pickedFor, setPickedFor] = useState(sheet)
  if (sheet !== pickedFor) {
    setPickedFor(sheet)
    if (sheet?.verse !== pickedFor?.verse) setPicked(new Set())
  }
  const picking = picked.size > 0
  const toggle = (key: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const bindHold = useLongPress<string>((key) => {
    if (!picked.has(key)) toggle(key)
  })

  // Bring the card the reader asked for into view once the sheet has it.
  // Where the list was scrolled, per verse, for the way back: a link out of the
  // drawer and the back button find it open (the URL keeps ?sheet=) at the
  // same place. Putting the drawer away forgets it, so opening the verse again
  // starts at the top.
  const scrollKey = sheet ? `rcv/sheet-scroll/${bookNo}/${chapterNo}/${sheet.verse}` : null
  const saveScroll = (top: number) => {
    if (!scrollKey) return
    try {
      sessionStorage.setItem(scrollKey, String(Math.round(top)))
    } catch {
      /* storage unavailable */
    }
  }
  const close = () => {
    if (scrollKey)
      try {
        sessionStorage.removeItem(scrollKey)
      } catch {
        /* storage unavailable */
      }
    onSheetChange(null)
  }

  // On opening: back where it was, if it was scrolled; else the card asked for
  // into view. The list keeps growing for a moment after it opens (名詞解釋,
  // 被引用 arrive on their own clock), so the restore is tried again until it
  // holds — unless the reader has started scrolling.
  const focus = sheet?.focus
  useEffect(() => {
    if (!scrollKey) return
    let saved: number | null = null
    try {
      const raw = sessionStorage.getItem(scrollKey)
      saved = raw == null ? null : Number(raw)
    } catch {
      /* storage unavailable */
    }
    const list = listRef.current
    if (saved != null && saved > 0 && list) {
      let touched = false
      const stop = () => (touched = true)
      list.addEventListener('pointerdown', stop, { once: true })
      list.addEventListener('wheel', stop, { once: true })
      const timers = [0, 150, 400, 800].map((ms) =>
        window.setTimeout(() => {
          if (!touched && list.scrollTop < saved) list.scrollTop = saved
        }, ms),
      )
      return () => {
        timers.forEach(clearTimeout)
        list.removeEventListener('pointerdown', stop)
        list.removeEventListener('wheel', stop)
      }
    }
    if (!focus) return
    const id = requestAnimationFrame(() => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-card="${focus}"]`)
      el?.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(id)
  }, [scrollKey, focus])

  const label = formatVerseRef(bookNo, chapterNo, verse, citeFormat)
  // Notes a link pointed at. With nothing picked, the bar offers these — the
  // gold counterpart of the picks, as the page's own highlight bar is.
  const linked = items.filter((it) => it.note && highlighted.has(`${verse}:${it.note.n}`))
  const barKeys = picking ? picked : new Set(linked.map((it) => it.key))
  const barText = () => {
    const lines = items
      .filter((it) => barKeys.has(it.key))
      .map((it) =>
        it.note
          ? formatCitation(`${label}註${it.note.n}`, it.note.text, citePosition, ['『', '』'], '', citeTemplate)
          : formatCitation(`${label}串${it.ref!.m}`, it.ref!.refs, citePosition, ['『', '』'], '', citeTemplate),
      )
    return displayText(lines.join('\n'))
  }
  const copy = async () => {
    const text = barText()
    if (!text) return
    trackCopy(picking ? 'chapter' : 'chapter_highlight', 'copy', barKeys.size)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      /* clipboard denied */
    }
    setPicked(new Set())
  }
  const share = async () => {
    const text = barText()
    if (!text) return
    trackCopy(picking ? 'chapter' : 'chapter_highlight', 'share', barKeys.size)
    try {
      if (navigator.share) await navigator.share({ text })
      else await navigator.clipboard.writeText(text)
      setPicked(new Set())
    } catch {
      /* share sheet dismissed — keep the picks */
    }
  }

  return (
    // Base UI's drawer (trying it here before the app's other sheets leave
    // vaul). 'trap-focus' keeps focus in the sheet without locking the page —
    // the backdrop is what keeps taps off it — so there is nothing to release
    // when it closes, and the phone's swipe back from the edge still works.
    <Drawer.Root
      open={sheet != null}
      onOpenChange={(o, details) => {
        if (o) return
        // The bottom nav stays tappable over the sheet (it sits above it), and
        // a tap there opens another panel — settings, the catalog — on top.
        // That isn't putting this one away: it stays, to come back to.
        if (details.reason === 'outside-press' && (details.event.target as Element | null)?.closest?.('nav')) {
          details.cancel()
          return
        }
        close()
      }}
      modal="trap-focus"
      swipeDirection="down"
    >
      <Drawer.Portal>
        {/* Catches taps outside the sheet, so they only put it away and never
          * reach the page behind (the bottom nav sits above it and still works).
          * Not once the sheet is on its way out: the page is free at once. */}
        <Drawer.Backdrop className="fixed inset-0 z-50 bg-black/10 data-ending-style:pointer-events-none opacity-[calc(1-var(--drawer-swipe-progress,0))] transition-opacity duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:duration-0 data-starting-style:opacity-0 data-ending-style:opacity-0" />
        <Drawer.Viewport className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center">
          <Drawer.Popup
            initialFocus={false}
            finalFocus={false}
            className={cn(
              'pointer-events-auto flex w-full flex-col border-t border-border bg-popover text-sm text-popover-foreground outline-none',
              // On the phone one fixed height, up to just under the app's header
              // (the page keeps its top padding for the notch, hence the inset).
              'h-[calc(100dvh-env(safe-area-inset-top)-var(--header-h))]',
              // Follows the finger while swiped; slides in and out on vaul's
              // curve, the way out as quick as the swipe that sent it.
              '[transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)]',
              'data-swiping:select-none data-starting-style:[transform:translateY(100%)] data-ending-style:[transform:translateY(100%)] data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)]',
              'md:mb-6 md:h-auto md:max-h-[80dvh] md:max-w-lg md:border md:shadow-xl md:data-starting-style:[transform:translateY(calc(100%+1.5rem))] md:data-ending-style:[transform:translateY(calc(100%+1.5rem))]',
            )}
          >
            <Drawer.Content className="flex min-h-0 flex-1 flex-col">
        <Drawer.Title className="sr-only">{label} 註解與串珠</Drawer.Title>
        <div className={HEADER_CLS}>
          <span className="font-sans text-sm font-medium tabular-nums text-primary">{label}</span>
          <Drawer.Close
            aria-label="關閉"
            // Off to the side, so the title stays centred on the sheet.
            className="absolute right-3 hidden size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:inline-flex"
          >
            <X className="size-4" />
          </Drawer.Close>
        </div>
        <div
          ref={listRef}
          onScroll={(e) => saveScroll(e.currentTarget.scrollTop)}
          className={cn(
            // The reader's chosen size, as the cards had under the verse —
            // not the sheet's own small UI text.
            'min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[length:var(--reading-fs,1rem)]',
            // On the phone a hold picks a card, so it mustn't also start the
            // system's text selection or its menu.
            isTouch && 'select-none [-webkit-touch-callout:none]',
            barKeys.size === 0 && 'pb-[calc(var(--nav-h)+0.75rem)] md:pb-3',
          )}
        >
          {/* The verse as it reads on the page — its number in the same column,
            * the same type, and its 註 / 串 markers, which here bring that row
            * into view. */}
          {verseData && (
            // Ruled off from the notes below, across the list's padding.
            // Selectable, to copy part of it: the sheet and, on the phone,
            // the list (for holding notes) both turn selection off, so the verse
            // turns it back on — and keeps the sheet from taking a drag through
            // the text as a pull to close.
            <div
              data-base-ui-swipe-ignore
              className="-mx-4 mb-1 grid grid-cols-[minmax(1.3125em,auto)_1fr] gap-x-2 border-b border-border px-4 pb-2.5 font-serif select-text [-webkit-touch-callout:default]"
            >
              <span className="text-right font-sans text-[0.75em] leading-[2.333] tabular-nums text-muted-foreground select-none">
                {verseData.verse === 0 ? '' : verseData.verse}
              </span>
              <p className="font-normal leading-[1.75] text-scripture">
                {renderMarkedText(verseData.text, verseData.marks, notes, refs, (at) => {
                  if (at.notes.length > 0) onSheetChange({ verse, focus: `n${at.notes[0]}` })
                  else if (at.refs.length > 0) onSheetChange({ verse, focus: `r${at.refs[0]}` })
                })}
              </p>
              {verseEn && (
                <p className="col-start-2 mt-0.5 font-sans text-[0.9375em] leading-[1.625] text-muted-foreground">{verseEn}</p>
              )}
            </div>
          )}
          {/* 16px all round: the list's own px-4 at the sides, mt-4 off the verse's
            * rule, and mb-3.5 below — a picked row's tint starts 2px inside its
            * edge (rowCls), so that's 16px to the tint too. */}
          <InlineTip id="drawer-hold" ready={items.length > 0} className="mt-4 mb-3.5">
            長按一則註解可以選取，選好幾則後一起複製或分享
          </InlineTip>
          {items.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground">這節沒有註解或串珠</p>
          ) : (
            // A list, not cards: a rule between rows, and a picked or linked-to
            // row tinted edge to edge (the rules beside a tinted row go, as in
            // the search results). Each row in a <ul> of its own, so the hold
            // can sit on it without anything but <li> inside a <ul>.
            <div className="font-sans font-light leading-relaxed">
              {items.map((it) => {
                const isPicked = picked.has(it.key)
                const isLinked = !!it.note && highlighted.has(`${verse}:${it.note.n}`)
                return (
                  <ul
                    key={it.key}
                    data-card={it.key}
                    data-picked={isPicked || isLinked || undefined}
                    className={rowCls(isPicked, isLinked)}
                    {...bindHold(it.key)}
                  >
                    {it.note ? (
                      <NoteCard
                        note={it.note}
                        verse={verse}
                        bookNo={bookNo}
                        chapterNo={chapterNo}
                        highlighted={isLinked}
                        selected={isPicked}
                        plain
                        onSelect={picking ? () => toggle(it.key) : undefined}
                      />
                    ) : (
                      <CrossRefCard
                        crossRef={it.ref!}
                        verse={verse}
                        bookNo={bookNo}
                        chapterNo={chapterNo}
                        selected={isPicked}
                        plain
                        onSelect={picking ? () => toggle(it.key) : undefined}
                      />
                    )}
                  </ul>
                )
              })}
            </div>
          )}
          {/* What else the notes say about this verse: what the words it uses
            * mean and typify, from notes elsewhere, and the notes elsewhere that
            * cite it. A link out of here doesn't put the drawer away: the page it
            * leaves keeps ?sheet=, so coming back finds it open. */}
          {sheet && (
            <>
              <VerseTerms
                kind="glossary"
                verseText={verseData?.text ?? ''}
                at={[bookNo, chapterNo, verse]}
              />
              <VerseTerms
                kind="typology"
                verseText={verseData?.text ?? ''}
                at={[bookNo, chapterNo, verse]}
              />
              <BackrefCards targets={[[bookNo, chapterNo, verse]]} />
            </>
          )}
        </div>
        {barKeys.size > 0 && (
          // The bar's own row is its usual height, with the bottom nav's height
          // added under it on the phone (the nav sits over the sheet's foot).
          <div className={cn(ACTION_BAR_CLS, 'h-[calc(3.25rem+var(--nav-h))] shrink-0 gap-2 pb-[var(--nav-h)] md:h-13 md:pb-0')}>
            <span className="flex items-center gap-2 text-muted-foreground">
              <span
                aria-hidden
                className={cn(
                  'size-3 shrink-0 rounded-sm',
                  picking ? 'bg-blue-500/14 dark:bg-blue-400/18' : 'bg-highlight/25',
                )}
              />
              {picking ? `已選 ${picked.size} 則` : `已標示 ${linked.length} 則`}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button type="button" onClick={share} className={ACTION_BAR_BTN}>
                分享
              </button>
              <button type="button" onClick={copy} className={ACTION_BAR_BTN_PRIMARY}>
                複製
              </button>
              <button
                type="button"
                onClick={() => (picking ? setPicked(new Set()) : onClearHighlight())}
                aria-label={picking ? '取消選擇' : '移除標示'}
                className={ACTION_BAR_BTN_GHOST}
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
        )}
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
}
