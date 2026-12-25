import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown, ChevronLeft, ChevronRight, ListTree, X } from 'lucide-react'
import { Drawer, DrawerClose, DrawerContent, DrawerTitle } from '@/components/ui/drawer'
import { NoteCard, CrossRefCard, renderMarkedText } from '@/lib/renderVerse'
import { BackrefCards } from '@/components/BackrefCards'
import { XrefBackCard } from '@/components/XrefBackCard'
import { TermCards } from '@/components/GlossaryCards'
import { InlineTip } from '@/components/Tips'
import { OutlineLabel } from '@/components/OutlineLabel'
import { displayMarker } from '@/lib/chinese'
import { useBackrefs, useBible, useGlossary, useOutline, useTypology, useXrefBack } from '@/data/loadBible'
import type { Bible } from '@/types/bible'
import { entriesForVerse, isNamesake } from '@/lib/termCards'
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
import { COMMIT_MS, useCarousel } from '@/lib/useCarousel'
import { useLocalStorage } from '@/lib/useLocalStorage'
import { useLongPress } from '@/lib/useLongPress'
import { SHEET_PREFIX, forgetSheet, markerFocus, readSheet, sheetPrefix, useSheetFlag, useSheetSet, writeSheet } from '@/lib/sheetState'
import { displayText } from '@/lib/zhScript'
import { trackCopy } from '@/lib/analytics'
import { cn } from '@/lib/utils'
import { usesTerm } from '@/lib/words'
import type { Annotation, CrossRef, OutlineEntry, Verse } from '@/types/bible'

/** Which verse the drawer shows, and the card to bring into view — `n3` for
 * footnote 3, `rb` for cross-reference b. */
export type VerseSheet = { verse: number; focus?: string }

// On the sheet's own ground, not a grey bar: the app's header is just above it,
// and two grey bars read as one stacked on the other.
const HEADER_CLS = 'grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-1'
// The reading page's prev / next chapter arrows.
const ARROW_CLS =
  'inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:text-muted-foreground/40'

/** How many verses use `term`, counted once per word and kept. */
const verseCounts = new Map<string, number>()
function versesWith(bible: Bible, term: string): number {
  let n = verseCounts.get(term)
  if (n == null) {
    n = 0
    for (const book of bible.books)
      for (const ch of book.chapters) for (const v of ch.verses) if (usesTerm(v, term)) n++
    verseCounts.set(term, n)
  }
  return n
}

/** 名詞解釋 and 豫表 for the words a verse uses, as notes elsewhere explain them
 * — 嗎哪 in 出16:15, from the notes on 約6 and 啟2 as much as this verse's own.
 * See entriesForVerse for which. */
function useVerseTerms(kind: 'glossary' | 'typology', verse: Verse | undefined, [b, c, v]: [number, number, number]) {
  const wanted = !!verse?.text
  const glossary = useGlossary(wanted && kind === 'glossary')
  const typology = useTypology(wanted && kind === 'typology')
  // Only 名詞解釋 counts how common a word is, over the whole Bible.
  const { data: bible, error: bibleError } = useBible(wanted && kind === 'glossary' ? 'all' : null)
  const data = kind === 'glossary' ? glossary.data : typology.data
  return useMemo(
    () =>
      // Not before the count can be made, or common words show and then go.
      data && verse && (kind === 'typology' || bible || bibleError)
        ? entriesForVerse(
            kind === 'typology' ? data.entries.filter((e) => !isNamesake(e.term, [b, c, v])) : data.entries,
            verse,
            [b, c, v],
            // Common words keep only their meaning — for 名詞解釋. A 豫表 of an
            // everyday thing (金, 油, 門) holds wherever the thing appears.
            kind === 'glossary' && bible ? (t) => versesWith(bible, t) : undefined,
          )
        : [],
    [data, verse, b, c, v, kind, bible, bibleError],
  )
}

/** Where a verse stands in its book's 綱目: the headings above it, outermost
 * first — the last heading at or before it, and that one's parents. Each with
 * its index in the book's outline, to link to it there. */
function outlinePath(entries: OutlineEntry[], chapter: number, verse: number): { entry: OutlineEntry; idx: number }[] {
  let stack: { entry: OutlineEntry; idx: number }[] = []
  entries.forEach((entry, idx) => {
    const a = entry.anchor
    if (a.chapter > chapter || (a.chapter === chapter && (a.verse ?? 1) > verse)) return
    stack = [...stack.slice(0, entry.level - 1), { entry, idx }]
  })
  return stack
}

/** Where the verse stands in the 綱目, on one line: scrolled sideways when it's
 * longer than the sheet, starting at its end (the nearest heading, which is the
 * one a reader wants), and faded at whichever edge has more beyond it. */
// The 綱目 line's icons. Solid, not see-through: a translucent icon's strokes
// darken where they cross. Lifted a touch: centred on the line box they sat
// about 1px under the CJK text's middle (Safari; a little less in Chrome).
const OUTLINE_ICON_CLS = 'relative -top-[0.07em] size-[1.1em] shrink-0 text-muted-foreground'

function OutlinePathLine({
  path,
  storeKey,
}: {
  path: { entry: OutlineEntry; idx: number }[]
  /** Where to remember whether it's open, for the way back. */
  storeKey?: string
}) {
  const ref = useRef<HTMLElement | null>(null)
  // A tap opens the line into the outline it is, a heading a row, indented by
  // level; each row goes to its heading on the outline page.
  const [open, setOpenNow] = useSheetFlag(storeKey)
  // Opening and closing grow and shrink the box to its new height, what's
  // below moving with it. No fade: the new rows starting from nothing read as
  // a blink. Not by a
  // view transition: tried, and the block below, a picture taken whole rather
  // than as the sheet cuts it off, slid over the bottom bar.
  //
  // A tap mid-way turns it round from where it is: the height it's at now (the
  // running animation's), then that animation dropped so the new content's own
  // height can be measured, then on from one to the other.
  const boxRef = useRef<HTMLDivElement | null>(null)
  const animRef = useRef<Animation | null>(null)
  const setOpen = (next: boolean) => {
    const box = boxRef.current
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (!box || still) return setOpenNow(next)
    const from = box.getBoundingClientRect().height
    animRef.current?.cancel()
    flushSync(() => setOpenNow(next))
    const to = box.getBoundingClientRect().height
    const easing = 'cubic-bezier(0.32, 0.72, 0, 1)'
    animRef.current = box.animate([{ height: `${from}px`, overflow: 'hidden' }, { height: `${to}px`, overflow: 'hidden' }], {
      duration: 280,
      easing,
    })
  }
  const last = path[path.length - 1]?.idx
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.scrollLeft = el.scrollWidth
  }, [last, open])
  return (
    <div ref={boxRef}>
      {open ? (
      // Opened: the headings a row each, indented by level, the outermost on
      // the line the closed one was on, between the same two icons — so only
      // what's under it seems to unfold.
      // Nothing in it to follow: a tap anywhere folds it back up.
      <ol
        aria-label="綱目位置"
        onClick={() => setOpen(false)}
        className="cursor-pointer space-y-1.5 select-none font-sans text-[0.75em] leading-normal text-muted-foreground">
        {path.map(({ entry, idx }, i) => (
          <li key={idx} className="flex items-start gap-1.5">
            {i === 0 ? (
              <span aria-hidden className="flex h-[1.5em] shrink-0 items-center">
                <ListTree className={OUTLINE_ICON_CLS} />
              </span>
            ) : (
              <span aria-hidden className="w-[1.1em] shrink-0" />
            )}
            {/* As the headings print through a chapter: indented half a rem a
              * level, the title hanging off its marker when it wraps. */}
            <span
              style={{ paddingLeft: `${(entry.level - path[0].entry.level) * 0.5}rem` }}
              className={cn('block min-w-0 flex-1', i === path.length - 1 && 'text-foreground/80')}
            >
              <OutlineLabel entry={entry} />
            </span>
            {i === 0 && (
              // No handler of its own: the tap reaches the list's.
              <button type="button" aria-expanded aria-label="收合綱目位置" className="flex h-[1.5em] shrink-0 items-center">
                <ChevronDown aria-hidden className={cn(OUTLINE_ICON_CLS, 'rotate-180')} />
              </button>
            )}
          </li>
        ))}
      </ol>
      ) : (
    // The icon stays put at the start; only the headings scroll. A tap opens it.
    <div
      role="button"
      tabIndex={0}
      aria-expanded={false}
      aria-label="展開綱目位置"
      onClick={() => setOpen(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          setOpen(true)
        }
      }}
      className="flex cursor-pointer items-center gap-1.5 select-none font-sans text-[0.75em] leading-snug text-muted-foreground"
    >
      <ListTree aria-hidden className={OUTLINE_ICON_CLS} />
      <nav
        ref={ref}
        aria-label="綱目位置"
        // The same line height as the opened list's rows, so its first row
        // sits where this line did.
        className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap leading-normal scroll-fade-x scroll-fade-6 no-scrollbar"
      >
        {path.map(({ entry, idx }, i) => (
          <span key={idx} className={i === path.length - 1 ? 'text-foreground/80' : undefined}>
            {i > 0 && <span className="mx-2.5 text-muted-foreground opacity-60">›</span>}
            {/* The marker's gap as the opened list has it (OutlineLabel's
              * gap-x-1.5), not a space, so the first heading doesn't shift
              * as it opens. */}
            {entry.marker && <span className="mr-1.5">{displayMarker(entry.marker)}</span>}
            {entry.title}
          </span>
        ))}
      </nav>
      <ChevronDown aria-hidden className={OUTLINE_ICON_CLS} />
    </div>
      )}
    </div>
  )
}

/**
 * 上一節 / 下一節 by a sideways swipe, the way the reading page turns chapters:
 * the verse follows the finger with its neighbour sliding in beside it, and a
 * release past a quarter of the width (or a flick) turns to it. Its own
 * component so the carousel's listeners attach once the sheet's content mounts.
 */
function VersePager({
  prev,
  next,
  onPrev,
  onNext,
  resetKey,
  enabled,
  onTargetDir,
  children,
}: {
  prev: React.ReactNode
  next: React.ReactNode
  onPrev: () => void
  onNext: () => void
  resetKey: unknown
  enabled: boolean
  /** Where a drag is heading, once it passes the turning point: the title
   * flips to that verse before the finger lifts, as the reading page's does. */
  onTargetDir: (dir: 'prev' | 'next' | null) => void
  children: React.ReactNode
}) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const { animating, targetDir, trackProps } = useCarousel({
    containerRef: bodyRef,
    trackRef,
    getTransform: (dx) => `translateX(calc(-100% + ${dx}px))`,
    hasPrev: prev != null,
    hasNext: next != null,
    onPrev,
    onNext,
    resetKey,
    enabled,
  })
  useEffect(() => onTargetDir(targetDir), [targetDir, onTargetDir])
  return (
    <div
      ref={bodyRef}
      {...trackProps}
      // A drag that starts on the summary chips scrolls them, not the verses.
      onPointerDownCapture={(e) => {
        if (!(e.target as Element).closest?.('[data-hscroll]')) trackProps.onPointerDownCapture(e)
      }}
      // Sideways drags are the pager's; up and down still pull the drawer.
      data-base-ui-swipe-ignore="x"
      className="relative flex min-h-0 flex-1 touch-pan-y flex-col overflow-hidden"
    >
      <div
        ref={trackRef}
        className="flex min-h-0 flex-1"
        style={{ transition: animating ? `transform ${COMMIT_MS}ms ease-out` : undefined }}
      >
        <div className="pointer-events-none flex min-h-0 w-full shrink-0 flex-col">{prev}</div>
        <div className="flex min-h-0 w-full shrink-0 flex-col">{children}</div>
        <div className="pointer-events-none flex min-h-0 w-full shrink-0 flex-col">{next}</div>
      </div>
    </div>
  )
}

export type VerseBundle = {
  /** The verse itself, shown at the top as it reads on the page. */
  verseData?: Verse
  /** Its English, when 顯示英文 is on — under the Chinese, as on the page. */
  verseEn?: Verse
  notes: Annotation[]
  refs: CrossRef[]
}

/** What the drawer's own verse wires into its body: the list's scroll, picking
 * and a link's gold. A neighbour sliding in beside it goes without. */
type BodyLive = {
  onScroll: (top: number) => void
  picked: Set<string>
  toggle: (key: string) => void
  bindHold: (key: string) => object
  highlighted: Set<string>
  /** The rows the last marker tapped stands for (`n1`, `ra`): tinted as a
   * link's are, to say which they are. */
  focused: Set<string>
  onMarker: (focus: string) => void
  barShown: boolean
}

/**
 * One verse's page of the drawer: the verse, a summary, its notes and 串珠, and the further sections. The verse shown and
 * its neighbours each get one, so a swipe slides the whole next verse in.
 */
function VerseBody({
  bookNo,
  chapterNo,
  verse,
  verseData,
  verseEn,
  notes,
  refs,
  active,
  isTouch,
  underPath,
  listRef,
  live,
}: VerseBundle & {
  bookNo: number
  chapterNo: number
  verse: number
  /** Whether the further sections are wanted (the drawer is open). */
  active: boolean
  isTouch: boolean
  /** Whether the 綱目 line is above the list, its padding doing for the top. */
  underPath: boolean
  /** The drawer's handle on the list it scrolls, for the verse shown. */
  listRef?: React.RefObject<HTMLDivElement | null>
  live?: BodyLive
}) {
  const localRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = listRef ?? localRef
  // Where this verse's list was left, before it's first seen: a neighbour
  // swiped back to slides in there, not at the top and then jumping down.
  const store = sheetPrefix(bookNo, chapterNo, verse)
  useLayoutEffect(() => {
    const el = scrollRef.current
    const raw = readSheet(`${store}scroll`)
    if (el && raw) el.scrollTop = Number(raw)
    // Once, as it mounts: after that the list is the reader's to scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const items = listItems(notes, refs)
  const at: [number, number, number] = [bookNo, chapterNo, verse]
  const picking = (live?.picked.size ?? 0) > 0

  // The further sections: what each holds, to count it in the summary and the
  // headings. Folded to start with, for every verse.
  const glossaryEntries = useVerseTerms('glossary', active ? verseData : undefined, at)
  const typologyEntries = useVerseTerms('typology', active ? verseData : undefined, at)
  const { data: xrefBack } = useXrefBack(active ? bookNo : null)
  const { data: backrefs } = useBackrefs(active ? bookNo : null)
  const key = `${bookNo}.${chapterNo}.${verse}`
  const xrefBackCount = xrefBack?.refs[key]?.length ?? 0
  const backrefCount = (backrefs?.refs[key] ?? []).filter(
    ([b, c, v]) => b !== bookNo || c !== chapterNo || v !== verse,
  ).length
  // Folded to start with, for every verse: each verse's body is its own.
  const [openSections, setOpenSections] = useSheetSet(`${store}sections`)
  // Opening a section brings its heading to the top, so what opened is in view
  // rather than below the fold of the notes above it.
  const showSection = (id: string) =>
    requestAnimationFrame(() =>
      scrollRef.current
        ?.querySelector<HTMLElement>(id === 'notes' ? '[data-section-notes]' : `[data-section="${id}"]`)
        ?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
    )
  const toggleSection = (id: string) => {
    const opening = !openSections.has(id)
    setOpenSections((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    if (opening) showSection(id)
  }
  // A summary chip: open its section (if folded) and bring it up.
  const goToSection = (id: string) => {
    if (id !== 'notes') setOpenSections((prev) => new Set(prev).add(id))
    showSection(id)
  }
  // 註解 and 串珠 share a chip, as they share the list.
  const summary = (
    [
      { id: 'notes', parts: [['註解', notes.length], ['串珠', refs.length]] },
      { id: 'glossary', parts: [['名詞', glossaryEntries.length]] },
      { id: 'typology', parts: [['豫表', typologyEntries.length]] },
      { id: 'backrefs', parts: [['反向註解', backrefCount]] },
      { id: 'xrefback', parts: [['反向串珠', xrefBackCount]] },
    ] as { id: string; parts: [string, number][] }[]
  )
    .map((x) => ({ ...x, parts: x.parts.filter(([, n]) => n > 0) }))
    .filter((x) => x.parts.length > 0)

  return (
    <div
      ref={scrollRef}
      onScroll={live ? (e) => live.onScroll(e.currentTarget.scrollTop) : undefined}
      className={cn(
        // The reader's chosen size, as the cards had under the verse —
        // not the sheet's own small UI text.
        // overscroll-contain: a scroll that reaches the top or bottom stays in
        // the list (it still bounces) instead of carrying on to the page.
        'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 text-[length:var(--reading-fs,1rem)]',
        // On the phone a hold picks a card, so it mustn't also start the
        // system's text selection or its menu.
        isTouch && 'select-none [-webkit-touch-callout:none]',
        !live?.barShown && 'pb-[calc(var(--nav-h)+0.75rem)] md:pb-3',
      )}
    >
      {/* The verse as it reads on the page — its number in the same column,
        * the same type, and its 註 / 串 markers, which here bring that row
        * into view. */}
      {/* On a tint of its own across the sheet, one with the 綱目 line's above
        * the list: what the drawer is about, set apart from what's said about
        * it below. */}
      <div className={cn('-mx-4 -mt-3 bg-muted/40 px-4 pb-4', !underPath && 'pt-3')}>
      {verseData && (
        // Ruled off from the notes below, across the list's padding.
        // Selectable, to copy part of it: the sheet and, on the phone,
        // the list (for holding notes) both turn selection off, so the verse
        // turns it back on. A pull down from it still closes the sheet — on
        // a phone text is picked by holding, not dragging.
        <div
          className="-mx-4 grid grid-cols-[minmax(1.3125em,auto)_1fr] gap-x-2 px-4 font-serif select-text [-webkit-touch-callout:default]"
        >
          <span className="text-right font-sans text-[0.75em] leading-[2.333] tabular-nums text-muted-foreground select-none">
            {verseData.verse === 0 ? '' : verseData.verse}
          </span>
          <p className="font-normal leading-[1.75] text-scripture">
            {renderMarkedText(verseData.text, verseData.marks, notes, refs, (at) => {
              const focus = markerFocus(at)
              if (focus) live?.onMarker(focus)
            })}
          </p>
          {verseEn && (
            <p className="col-start-2 mt-0.5 font-sans text-[0.9375em] leading-[1.625] text-muted-foreground">{renderMarkedText(verseEn.text, verseEn.marks)}</p>
          )}
        </div>
      )}
      </div>
      {/* What the drawer holds for this verse, at a glance; a chip goes to its
        * section, opening it. Off the tint, and held under the header as the
        * list scrolls, one line that scrolls sideways if it must, so it's
        * always to hand. The same padding over and under the chips (what
        * shows round them once it sticks), and a margin more above, off the
        * verse's tint. */}
      {summary.length > 0 && (
        <div data-summary className="sticky -top-3 z-10 -mx-4 mt-1 bg-popover py-2.5">
        <div data-hscroll className="flex gap-1.5 overflow-x-auto px-4 font-sans text-xs no-scrollbar scroll-fade-x scroll-fade-6">
          {summary.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => goToSection(x.id)}
              // On the sheet's own ground (bg-popover), as the row is.
              className="shrink-0 whitespace-nowrap rounded-full border border-border bg-popover px-2.5 py-1 text-muted-foreground transition-colors select-none hover:bg-muted hover:text-foreground"
            >
              {x.parts.map(([label, n], i) => (
                <span key={label}>
                  {i > 0 && ' '}
                  {label} <span className="ml-0.5 font-medium tabular-nums text-primary">{n}</span>
                </span>
              ))}
            </button>
          ))}
        </div>
        </div>
      )}
      {/* 16px all round: the list's own px-4 at the sides, mt-4 off the verse's
        * rule, and mb-3.5 below — a picked row's tint starts 2px inside its
        * edge (rowCls), so that's 16px to the tint too. */}
      <InlineTip id="drawer-hold" ready={items.length > 0} className="mt-2 mb-3.5">
        長按一則註解可以選取，選好幾則後一起複製或分享
      </InlineTip>
      {items.length === 0 ? (
        // Small and quiet, in the sheet's own type: a note about the list, not
        // a line of it.
        <p className="py-4 text-center font-sans text-[0.8125em] text-muted-foreground/80">這節沒有註解或串珠</p>
      ) : (
        // A list, not cards: a rule between rows, and a picked or linked-to
        // row tinted edge to edge (the rules beside a tinted row go, as in
        // the search results). Each row in a <ul> of its own, so the hold
        // can sit on it without anything but <li> inside a <ul>.
        <div data-section-notes className="mb-1 scroll-mt-12 font-sans font-light leading-relaxed">
          {items.map((it) => {
            const isPicked = !!live?.picked.has(it.key)
            const isLinked = !!it.note && !!live?.highlighted.has(`${verse}:${it.note.n}`)
            const isFocused = !isLinked && !!live?.focused.has(it.key)
            return (
              <ul
                key={it.key}
                data-card={it.key}
                data-picked={isPicked || isLinked || isFocused || undefined}
                className={rowCls(isPicked, isLinked, isFocused)}
                {...live?.bindHold(it.key)}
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
                    onSelect={picking ? () => live?.toggle(it.key) : undefined}
                  />
                ) : (
                  <CrossRefCard
                    crossRef={it.ref!}
                    verse={verse}
                    bookNo={bookNo}
                    chapterNo={chapterNo}
                    selected={isPicked}
                    plain
                    onSelect={picking ? () => live?.toggle(it.key) : undefined}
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
      {active && (
        <>
          <Section id="glossary" title="名詞解釋" count={glossaryEntries.length} open={openSections.has('glossary')} onToggle={() => toggleSection('glossary')}>
            <TermCards entries={glossaryEntries} kind="glossary" plain storeKey={`${store}glossary`} />
          </Section>
          <Section id="typology" title="豫表" count={typologyEntries.length} open={openSections.has('typology')} onToggle={() => toggleSection('typology')}>
            <TermCards entries={typologyEntries} kind="typology" plain storeKey={`${store}typology`} />
          </Section>
          <Section id="backrefs" title="反向註解" count={backrefCount} open={openSections.has('backrefs')} onToggle={() => toggleSection('backrefs')}>
            <BackrefCards targets={[at]} plain storeKey={`${store}backrefs`} />
          </Section>
          <Section id="xrefback" title="反向串珠" count={xrefBackCount} open={openSections.has('xrefback')} onToggle={() => toggleSection('xrefback')}>
            <XrefBackCard at={at} storeKey={`${store}xrefback`} />
          </Section>
        </>
      )}
    </div>
  )
}

/** One of the drawer's further sections (名詞, 豫表, 反向註解, 反向串珠): a
 * ruled heading with its count, folded until tapped, so the verse's own notes
 * stay what the drawer is about. */
function Section({
  id,
  title,
  count,
  open,
  onToggle,
  children,
}: {
  id: string
  title: string
  count: number
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  if (count === 0) return null
  return (
    <section data-section={id} className="-mx-4 mt-2 scroll-mt-12 px-4">
      {/* A band across the sheet, set apart from the notes above; the count in
        * a small pill, as the summary chips have it. */}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="-mx-4 flex w-[calc(100%+2rem)] items-center gap-2 bg-muted/50 px-4 py-2.5 text-left font-sans text-[0.8em] text-muted-foreground transition-colors select-none hover:bg-muted"
      >
        <span className="font-medium text-foreground">{title}</span>
        <span className="rounded-full bg-background px-1.5 text-[0.85em] font-medium tabular-nums text-primary">{count}</span>
        <ChevronDown className={cn('ml-auto size-4 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="pb-2">{children}</div>}
    </section>
  )
}

/** A row of the drawer's list: a rule under it, none under the last or along
 * a tinted row's edges; picked rows in the selection blue, a linked-to note
 * in the jump gold, both edge to edge and clipped short of the rules. */
// What a marker tapped asked for: the link gold, a shade lighter — pointed
// out, not marked as what a link was about.
const FOCUS_TINT_CLS =
  'rounded-none bg-highlight/18 shadow-[0_0_0_100vmax_color-mix(in_oklab,var(--color-highlight)_18%,transparent)]'

function rowCls(isPicked: boolean, isLinked: boolean, isFocused = false): string {
  return cn(
    'border-b border-border/60 last:border-b-0 [&:has(+[data-picked])]:border-b-transparent',
    isPicked && ['border-b-transparent', PICKED_TINT_CLS, '[clip-path:inset(2px_-100vmax)]'],
    !isPicked &&
      isLinked && ['border-b-transparent', LINKED_TINT_CLS, '[clip-path:inset(2px_-100vmax)]'],
    !isPicked &&
      !isLinked &&
      isFocused && ['border-b-transparent', FOCUS_TINT_CLS, '[clip-path:inset(2px_-100vmax)]'],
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
  verseBundle,
  highlighted,
  onClearHighlight,
  verses,
}: {
  sheet: VerseSheet | null
  onSheetChange: (sheet: VerseSheet | null) => void
  bookNo: number
  chapterNo: number
  /** A verse of the chapter with its notes and 串珠: the one shown, and its
   * neighbours as a swipe slides them in. */
  verseBundle: (verse: number) => VerseBundle
  /** Notes a link pointed at (`verse:n`), tinted gold as on the page. */
  highlighted: Set<string>
  /** Drops the link's highlight (the ✕ on the gold bar), as on the page. */
  onClearHighlight: () => void
  /** The chapter's verse numbers, in order — for 上一節 / 下一節. */
  verses: number[]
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
  const { notes, refs } = verseBundle(verse)
  const items = listItems(notes, refs)

  // A rule under the header once the list has scrolled under it.
  const [scrolled, setScrolled] = useState(false)

  // 上一節 / 下一節, within the chapter — by the arrows, or a swipe sideways.
  const pos = verses.indexOf(verse)
  const prevVerse = pos > 0 ? verses[pos - 1] : null
  const nextVerse = pos >= 0 && pos < verses.length - 1 ? verses[pos + 1] : null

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
  // What's open in it is kept the same way (sheetState), or the place
  // scrolled to wouldn't be there to come back to.
  const scrollKey = sheet ? `${sheetPrefix(bookNo, chapterNo, sheet.verse)}scroll` : null
  const saveScroll = (top: number) => {
    if (scrollKey) writeSheet(scrollKey, String(Math.round(top)))
  }
  // Put away — by ✕, a pull down, or the back button taking it off the
  // history — it forgets every verse of the chapter it was swiped through, not
  // just the last.
  // Not when the sheet goes because a link in it left the chapter: what it
  // remembered is wanted on the way back. Told apart by the page still being
  // this chapter — the browser's own address, which a link has already
  // changed by the time the sheet's closing reaches here (the router's
  // location can trail it by a render).
  const close = () => onSheetChange(null)
  const wasOpen = useRef(sheet != null)
  useEffect(() => {
    const here = window.location.pathname.replace(/\/$/, '').endsWith(`/${bookNo}/${chapterNo}`)
    // This chapter's only: another chapter's drawer is another page's.
    if (wasOpen.current && sheet == null && here) forgetSheet(`${SHEET_PREFIX}${bookNo}/${chapterNo}/`)
    wasOpen.current = sheet != null
  }, [sheet, bookNo, chapterNo])

  // On opening: back where it was, if it was scrolled; else the card asked for
  // into view. The list keeps growing for a moment after it opens (名詞解釋,
  // 被引用 arrive on their own clock), so the restore is tried again until it
  // holds — unless the reader has started scrolling.
  const focus = sheet?.focus
  // The verse the effect below last ran for: a new focus on the same verse (a
  // marker tapped in the drawer's own verse) goes to that note, rather than
  // back to where the list was left.
  const ranFor = useRef<string | null>(null)
  useEffect(() => {
    if (!scrollKey) return
    const opening = ranFor.current !== scrollKey
    ranFor.current = scrollKey
    const raw = opening ? readSheet(scrollKey) : null
    const saved = raw == null ? null : Number(raw)
    if (saved != null && saved > 0) {
      // The list itself may not be there yet: the sheet opens after the page's
      // cross-fade, and its sections fill in as their data arrives. So each
      // try looks for it afresh, and a touch or wheel on it calls a halt.
      let touched = false
      let watched: HTMLElement | null = null
      const stop = () => (touched = true)
      const timers = [0, 150, 400, 800, 1200, 1800].map((ms) =>
        window.setTimeout(() => {
          const list = listRef.current
          if (!list || touched) return
          if (watched !== list) {
            watched = list
            list.addEventListener('pointerdown', stop, { once: true })
            list.addEventListener('wheel', stop, { once: true })
          }
          if (list.scrollTop < saved) list.scrollTop = saved
        }, ms),
      )
      return () => {
        timers.forEach(clearTimeout)
        watched?.removeEventListener('pointerdown', stop)
        watched?.removeEventListener('wheel', stop)
      }
    }
    // The note asked for, brought up to just under the summary chips (they
    // stay at the top as the list scrolls) — at once as the sheet opens, with
    // a glide when it's already open. Tried each frame for a while: the list
    // may not be there yet.
    if (!focus) return
    const keys = focus.split(',')
    let id = 0
    let tries = 0
    const go = () => {
      const list = listRef.current
      // The first of them: a marker can stand for a note and a 串珠 at once.
      const el = list?.querySelector<HTMLElement>(`[data-card="${keys[0]}"]`)
      if (!list || !el) {
        if (tries++ < 60) id = requestAnimationFrame(go)
        return
      }
      const chips = list.querySelector<HTMLElement>('[data-summary]')?.offsetHeight ?? 0
      const top = el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - chips - 8
      list.scrollTo({ top: Math.max(0, top), behavior: opening ? 'auto' : 'smooth' })
    }
    id = requestAnimationFrame(go)
    return () => cancelAnimationFrame(id)
  }, [scrollKey, focus])

  const label = formatVerseRef(bookNo, chapterNo, verse, citeFormat)
  // The title follows a swipe to the verse it's heading to.
  const [swipeDir, setSwipeDir] = useState<'prev' | 'next' | null>(null)
  const headVerse = (swipeDir === 'prev' ? prevVerse : swipeDir === 'next' ? nextVerse : null) ?? verse
  const headLabel = headVerse === verse ? label : formatVerseRef(bookNo, chapterNo, headVerse, citeFormat)
  // Where that verse stands in the book's 綱目: held under the title, and
  // changing as it does, not sliding with the verses — neighbours mostly share
  // it, and it would slide off only to slide in the same.
  const { data: outline } = useOutline(bookNo)
  const path = useMemo(() => {
    const book = outline?.books.find((x) => x.bookNo === bookNo)
    return book ? outlinePath(book.outline, chapterNo, headVerse) : []
  }, [outline, bookNo, chapterNo, headVerse])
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
    <Drawer open={sheet != null} onOpenChange={(o) => !o && close()}>
      <DrawerContent
        className={cn(
          // On the phone one fixed height, up to just under the app's header
          // (the page keeps its top padding for the notch, hence the inset).
          'h-[calc(100dvh-env(safe-area-inset-top)-var(--header-h))]',
          'md:mx-auto md:mb-6 md:h-auto md:max-h-[80dvh] md:max-w-lg md:shadow-xl md:data-[swipe-direction=down]:[--closed-transform:translate3d(0,calc(100%+1.5rem+2px),0)]',
        )}
      >
        <DrawerTitle className="sr-only">{label} 註解與串珠</DrawerTitle>
        <div className={cn('shrink-0 border-b transition-colors', scrolled ? 'border-border/70' : 'border-transparent')}>
        <div className={HEADER_CLS}>
          {/* As the reading page's header: on a phone a swipe turns the verse,
            * so no arrows; with a mouse, 上一節 / 下一節 at the two edges. */}
          <div className="flex items-center">
            {!isTouch && (
              <button
                type="button"
                aria-label="上一節"
                disabled={prevVerse == null}
                onClick={() => prevVerse != null && onSheetChange({ verse: prevVerse })}
                className={ARROW_CLS}
              >
                <ChevronLeft className="size-5 [stroke-width:1.8]" />
              </button>
            )}
          </div>
          <span className="font-sans text-[0.9375rem] font-semibold tabular-nums text-foreground">{headLabel}</span>
          <div className="flex items-center justify-end gap-1">
            {!isTouch && (
              <button
                type="button"
                aria-label="下一節"
                disabled={nextVerse == null}
                onClick={() => nextVerse != null && onSheetChange({ verse: nextVerse })}
                className={ARROW_CLS}
              >
                <ChevronRight className="size-5 [stroke-width:1.8]" />
              </button>
            )}
            <DrawerClose
              aria-label="關閉"
              className="hidden size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:inline-flex"
            >
              <X className="size-4" />
            </DrawerClose>
          </div>
        </div>
        {path.length > 0 && (
          // Sideways drags scroll the line; up and down still pull the drawer.
          <div data-base-ui-swipe-ignore="x" className="bg-muted/40 px-4 py-3 text-[length:var(--reading-fs,1rem)]">
            {/* One open or closed for the chapter, so it stays as it is from
              * verse to verse. */}
            <OutlinePathLine
              key={`${bookNo}/${chapterNo}`}
              path={path}
              storeKey={`${SHEET_PREFIX}${bookNo}/${chapterNo}/outline`}
            />
          </div>
        )}
        </div>
        {(() => {
          const body = (v: number, live: boolean) => (
            <VerseBody
              key={v}
              bookNo={bookNo}
              chapterNo={chapterNo}
              verse={v}
              {...verseBundle(v)}
              active={sheet != null}
              isTouch={isTouch}
              underPath={path.length > 0}
              listRef={live ? listRef : undefined}
              live={
                live
                  ? {
                      onScroll: (top) => {
                        saveScroll(top)
                        setScrolled(top > 2)
                      },
                      picked,
                      toggle,
                      bindHold,
                      highlighted,
                      focused: new Set(sheet?.focus?.split(',') ?? []),
                      onMarker: (focus) => onSheetChange({ verse, focus }),
                      barShown: barKeys.size > 0,
                    }
                  : undefined
              }
            />
          )
          if (!isTouch) return body(verse, true)
          return (
            <VersePager
              prev={prevVerse != null ? body(prevVerse, false) : null}
              next={nextVerse != null ? body(nextVerse, false) : null}
              onPrev={() => prevVerse != null && onSheetChange({ verse: prevVerse })}
              onNext={() => nextVerse != null && onSheetChange({ verse: nextVerse })}
              resetKey={verse}
              enabled={!picking}
              onTargetDir={setSwipeDir}
            >
              {body(verse, true)}
            </VersePager>
          )
        })()}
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
      </DrawerContent>
    </Drawer>
  )
}
