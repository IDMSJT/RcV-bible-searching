import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from '@tanstack/react-router'
import { ChevronDown, LoaderCircle, Star, X } from 'lucide-react'
import { parseRefs, type Segment, type VerseRef } from '@/lib/parseRefs'
import {
  refsExist,
  resolveRefs,
  searchKeyword,
  verseTargets,
  type KeywordScope,
  type ResolvedVerse,
} from '@/lib/lookupResults'
import { groupRefs } from '@/lib/refGroups'
import { tokenPattern } from '@/lib/variants'
import { useBible, useBibleEn, useAnnotations, useOutline } from '@/data/loadBible'
import { BOOK_ABBREV } from '@/data/abbrev'
import { BOOK_ABBREV_EN } from '@/data/abbrevEn'
import {
  formatVerseRef,
  formatCitation,
  DEFAULT_CITE_FORMAT,
  DEFAULT_CITE_POSITION,
  DEFAULT_CITE_TEMPLATE,
  DEFAULT_COPY_LANG,
  type CiteFormat,
  type CitePosition,
  type CopyLang,
} from '@/lib/cite'
import { Textarea } from '@/components/ui/textarea'
import { useIsMobile } from '@/lib/useIsMobile'
import { useIsTouch } from '@/lib/useIsTouch'
import { useCarousel, COMMIT_MS } from '@/lib/useCarousel'
import { useLocalStorage } from '@/lib/useLocalStorage'
import { useDebouncedValue } from '@/lib/useDebouncedValue'
import { useLongPress } from '@/lib/useLongPress'
import { trackCopy, trackSearch, trackSoundSuggestion, trackVerseLookup } from '@/lib/analytics'
import { GlossaryCards } from '@/components/GlossaryCards'
import { BackrefCards } from '@/components/BackrefCards'
import { toTraditional } from '@/lib/s2t'
import { loadFold, soundMatches, type Fold } from '@/lib/homophones'
import { displayText } from '@/lib/zhScript'
import { useSavedQueries } from '@/lib/savedQueries'
import { onFocusSearchRequest } from '@/lib/focusSearchSignal'
import { renderMarkedText } from '@/lib/renderVerse'
import { InputActions } from '@/components/InputActions'
import { BookRail, type RailBook } from '@/components/BookRail'
import { ScrollBody } from '@/components/ScrollBody'
import { ACTION_BAR_CLS, ACTION_BAR_BTN, ACTION_BAR_BTN_GHOST, PICKED_TINT_CLS } from '@/lib/chrome'
import { cn } from '@/lib/utils'
import { excerptStart } from '@/lib/words'

// The /search field, shared by both tabs (and both viewports) so they read
// identically: one muted box. The chrome (border, fill, focus ring) lives on
// the shell; the input inside is transparent so the 經節 tab can lay a
// same-metrics highlight backdrop under the caret.
const FIELD_SHELL =
  'relative overflow-hidden rounded-xl border border-border bg-muted/40 transition-colors focus-within:border-ring'
// Starts one line tall (min-h-11 = a line + padding) and is grown to fit its
// content by autoGrow() up to max-h-40, then scrolls. field-sizing-fixed keeps
// the browser out of the sizing so autoGrow owns it — the CSS field-sizing that
// would do this natively isn't in older Safari/Chrome, and this works
// everywhere. border-0 + bg-transparent drop the base Textarea's own chrome so
// only the shell's shows; min-h overrides its min-h-16.
const FIELD_INPUT =
  'block max-h-40 min-h-11 w-full resize-none overflow-y-auto border-0 bg-transparent px-3 py-2.5 font-serif text-base leading-relaxed break-words whitespace-pre-wrap shadow-none outline-none field-sizing-fixed focus-visible:ring-0 dark:bg-transparent [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'

/** Grow a textarea to fit its text: reset to auto to measure, then to the
 * scroll height. CSS max-h caps the visible height and turns on the scrollbar
 * past it, so this only ever needs to set the height, not clamp it. */
function autoGrow(el: HTMLTextAreaElement | null): void {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

const PLACEHOLDER = '輸入經文出處，例如：約一1，三16，十四6'

function refHl(ref: VerseRef): string {
  // Cross-chapter range → 「chA:vA-chB:vB」. ChapterView clips it to the
  // chapter being viewed. Mutually exclusive with the note forms.
  if (ref.endChapter !== ref.chapter) {
    return `${ref.chapter}:${ref.verseStart}-${ref.endChapter}:${ref.verseEnd}`
  }
  // Bare 註 (noteAll). Single verse → 「v:*」 = all notes (connected also tints
  // the verse). Range → tint the span AND expand every verse's notes.
  if (ref.noteAll) {
    if (ref.verseStart === ref.verseEnd) {
      return ref.noteDirect ? `${ref.verseStart}:*` : `${ref.verseStart},${ref.verseStart}:*`
    }
    const parts = [`${ref.verseStart}-${ref.verseEnd}`]
    for (let v = ref.verseStart; v <= ref.verseEnd; v++) parts.push(`${v}:*`)
    return parts.join(',')
  }
  // Direct 注N (noteDirect) → the note alone is the target, so the URL only
  // expands+tints that note. No verse range.
  if (ref.note != null && ref.noteDirect && ref.verseStart === ref.verseEnd) {
    return `${ref.verseStart}:${ref.note}`
  }
  const range =
    ref.verseStart === ref.verseEnd
      ? String(ref.verseStart)
      : `${ref.verseStart}-${ref.verseEnd}`
  // Connected 注N → tint verse AND expand note.
  return ref.note != null && ref.verseStart === ref.verseEnd
    ? `${range},${ref.verseStart}:${ref.note}`
    : range
}

function refKey(bookNo: number, chapterNo: number, hl: string): string {
  return `${bookNo}/${chapterNo}/${hl}`
}

/** Format a single resolved verse as a quotable line for copy. Returns an
 * empty string when the requested format needs English but the verse has none,
 * so callers can `.filter(Boolean)` and not emit blank lines. */
function formatCopyText(
  r: ResolvedVerse,
  format: 'zh' | 'en' | 'both',
  cite: CiteFormat,
  pos: CitePosition,
  template: string,
): string {
  // Note-only rows have no verse text and no English source — fold every
  // format down to the note body with a 註N-suffixed label.
  if (r.noteOnly && r.noteToShow) {
    if (format === 'en') return ''
    const label = `${formatVerseRef(r.bookNo, r.chapterNo, r.verse.verse, cite)}註${r.noteToShow.n}`
    return formatCitation(label, r.noteToShow.text, pos, ['『', '』'], '', template)
  }
  // Outline rows, same idea — no note number to suffix with, so 「綱目」 says
  // what kind of text this is instead.
  if (r.outlineTitle) {
    if (format === 'en') return ''
    const label = `${formatVerseRef(r.bookNo, r.chapterNo, r.verse.verse, cite)}綱目`
    return formatCitation(label, r.outlineTitle, pos, ['『', '』'], '', template)
  }
  const zhLabel = formatVerseRef(r.bookNo, r.chapterNo, r.verse.verse, cite)
  const enLabel = `${BOOK_ABBREV_EN[r.bookNo] ?? ''} ${r.chapterNo}:${r.verse.verse}`
  const zh = formatCitation(zhLabel, r.verse.text, pos, ['『', '』'], '', template)
  if (format === 'zh') return zh
  const en = r.enText ? formatCitation(enLabel, r.enText, pos, ['"', '"'], ' ', template) : ''
  if (format === 'en') return en
  return r.enText ? `${zh}\n${en}` : zh
}

/** Does a parsed ref's (possibly cross-chapter) range cover this verse? Lets a
 * hovered result row — including the note rows a 與註 expands into — light its
 * source token in the input. */
function refCoversVerse(ref: VerseRef, bookNo: number, chapter: number, verse: number): boolean {
  if (ref.bookNo !== bookNo) return false
  if (chapter < ref.chapter || chapter > ref.endChapter) return false
  if (chapter === ref.chapter && verse < ref.verseStart) return false
  if (chapter === ref.endChapter && verse > ref.verseEnd) return false
  return true
}

function renderBackdrop(
  segments: Segment[],
  refFound: boolean[],
  activeKey: string | null,
  hoveredVerse: { bookNo: number; chapter: number; verse: number } | null,
  hoveredGroup: number | null,
) {
  // Citations of one chapter written in a row — 「賽十一1，2」 — read as one
  // citation, the way they do in the reading view: lit together, and with the
  // punctuation between them inside the tint so it runs unbroken.
  const groups = groupRefs(segments)

  // Segments are emitted in input order; ref segments carry the resolved
  // VerseRefs while everything else (prose, separators) renders plain. The flat
  // `refFound` cursor is keyed to the same VerseRef order as the results list,
  // so a segment with several refs (a 創一1、5 token that yields two) consumes
  // that many slots.
  const startOf: number[] = []
  let cursor = 0
  for (const seg of segments) {
    startOf.push(cursor)
    cursor += seg.refs?.length ?? 0
  }

  const state = groups.map((g) => {
    let resolved = true
    let lit = false
    for (let i = g.from; i <= g.to; i++) {
      const seg = segments[i]
      if (!seg.refs?.length) continue
      seg.refs.forEach((ref, j) => {
        if (refFound[startOf[i] + j] === false) resolved = false
        // active = the exact open ref; hover lights any token whose range covers
        // the hovered row's verse, so 與註-expanded note rows light it too.
        if (refKey(ref.bookNo, ref.chapter, refHl(ref)) === activeKey) lit = true
        if (
          hoveredVerse &&
          refCoversVerse(ref, hoveredVerse.bookNo, hoveredVerse.chapter, hoveredVerse.verse)
        ) {
          lit = true
        }
      })
    }
    return { resolved, lit }
  })

  // One span per group, so the tint is one box rather than several stitched
  // together. Prose between groups keeps its own place in the run.
  const out: ReactNode[] = []
  let at = 0
  for (const [gi, g] of groups.entries()) {
    for (; at < g.from; at++) out.push(<Fragment key={at}>{segments[at].text}</Fragment>)
    const { resolved, lit } = state[gi]
    // Same look a cross-reference has in the reading view: recognised refs read
    // as links, and the one in play picks up the tint. Colour and background
    // only — the backdrop has to stay glyph-for-glyph with the textarea above
    // it, so anything affecting metrics (weight, spacing) would break alignment.
    out.push(
      <span
        key={g.from}
        // Read back by the pointer hit-test: the backdrop can't be hovered, so
        // which citation the mouse is over is worked out from these boxes.
        data-group={gi}
        className={cn(
          'rounded-sm',
          resolved ? 'text-primary' : 'bg-destructive/15 text-destructive',
          resolved && (lit || hoveredGroup === gi) && 'bg-primary/15',
        )}
      >
        {segments
          .slice(g.from, g.to + 1)
          .map((s) => s.text)
          .join('')}
      </span>,
    )
    at = g.to + 1
  }
  for (; at < segments.length; at++) out.push(<Fragment key={at}>{segments[at].text}</Fragment>)
  return out
}

type LookupTab = 'ref' | 'kw'
// Keyword matches put on the page at a time. A broad word (神, 愛) hits
// thousands of verses, and rendering them all at once drags on a phone; so the
// list starts with this many and takes the next batch as the reader nears its
// end (see LoadMore). Copy-all is gated separately.
const KW_PAGE = 500

// Past this many results, "copy / share all" (what the buttons do when nothing
// is picked) stops being a real action — a broad keyword can return thousands.
// So above it, with no manual selection, the buttons give way to a nudge to
// select; picking any verses brings them back, acting on the selection.
const COPY_ALL_MAX = 200
// How long typing has to pause before the keyword search runs.
const KW_DEBOUNCE_MS = 200
// …and before that search counts as one the reader made (analytics).
const KW_TRACK_MS = 1500

// 注音 still in the input method: ㄅ–ㄩ (and the extended block) or a tone mark.
const BOPOMOFO = /[\u3100-\u312f\u31a0-\u31bf\u02c7\u02ca\u02cb\u02d9]/
const isComposing = (v: string) => BOPOMOFO.test(v)
// Stable empty-tokens reference so the 經節 panel's memoized ResultList isn't
// invalidated by a fresh [] on every parent re-render (e.g. each swipe frame).
const NO_TOKENS: string[] = []
// Stable empties for the inactive tab's panel (keeps the memoized ResultList /
// CopyAllBar from re-rendering during a swipe).
const EMPTY_SELECTION: ReadonlySet<number> = new Set()

// Wrap every token occurrence (case-insensitive) in a highlighted <mark>. Used
// by the keyword tab so the visible text shows the user *what* matched their
// query, not just *which verse* matched.
function highlightTokens(text: string, tokens: string[]): ReactNode {
  if (!text || tokens.length === 0) return text
  // Longest-first so 「abc」 wins over 「ab」 at the same position when both
  // were in the query. RegExp's `g` walks left-to-right and the alternation
  // engine commits the first matching arm, so the order matters.
  const sorted = [...tokens].sort((a, b) => b.length - a.length)
  // Each char expands to its variant class (吃 → [吃喫]) so the mark lands on
  // whichever form the verse actually uses, not just the typed glyph.
  const pattern = sorted.map(tokenPattern).join('|')
  const re = new RegExp(`(${pattern})`, 'gi')
  const out: ReactNode[] = []
  let last = 0
  let key = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index))
    out.push(
      <mark key={`k${key++}`} className="rounded-sm bg-highlight/30 text-primary">
        {m[0]}
      </mark>,
    )
    last = re.lastIndex
    // Defensive guard for zero-length matches — none of the user-typed
    // tokens should produce them, but if they ever did the loop would spin.
    if (m[0].length === 0) re.lastIndex++
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Where the first token hit starts in `text` (same matching as
 * highlightTokens: case-insensitive, variant-tolerant), or -1. */
function firstHit(text: string, tokens: string[]): number {
  if (!text || tokens.length === 0) return -1
  const pattern = [...tokens].sort((a, b) => b.length - a.length).map(tokenPattern).join('|')
  const m = new RegExp(pattern, 'i').exec(text)
  return m ? m.index : -1
}

// How much of the text before a hit the one-line excerpt keeps. The line is cut
// at its end by CSS, so the hit has to sit near the start to stay in view on a
// phone; this many characters of lead-in still says where in the verse it is.
const EXCERPT_LEAD = 8

/** The verse (or note / heading) cut down to start shortly before its first
 * hit, with 「…」 where it was cut. */
function excerptAround(text: string, at: number): string {
  const start = excerptStart(text, at, EXCERPT_LEAD)
  return start > 0 ? `…${text.slice(start)}` : text
}

/** A row's reference, as its left column shows it. Direct-note rows tag it with
 * the note number — 「啟21:23註1」 — so it matches what the user typed in the
 * input. An outline row's is its place in the outline (「創 綱目 四」), not a
 * chapter:verse — that's what identifies a heading, the verse is just where it
 * happens to land. */
function rowLabel(r: ResolvedVerse): string {
  const abbrev = BOOK_ABBREV[r.bookNo] ?? ''
  if (r.noteOnly && r.noteToShow) return `${abbrev}${r.chapterNo}:${r.verse.verse}註${r.noteToShow.n}`
  if (r.outlineTitle) return `${abbrev} 綱目 ${r.outlineMarker}`
  return `${abbrev}${r.chapterNo}:${r.verse.verse}`
}

/** Rows per block of the list. A block is its own grid that the browser skips
 * entirely while it's off screen (content-visibility), and a pick re-renders
 * and re-lays-out only the block it's in — so a list thousands of rows long
 * costs about what the screenful in view does. */
const CHUNK = 100

/** How wide, in em of the label's own font, a label is likely to set: CJK at a
 * full em, digits and punctuation (tabular) at about 0.6. Blocks can't size
 * their reference column to one another, so every block takes the widest
 * label in the list instead, and the columns still line up down the page. */
function labelEms(label: string): number {
  let w = 0
  for (const ch of label) w += /[\u2e80-\u9fff\uf900-\ufaff]/.test(ch) ? 1 : ch === ' ' ? 0.3 : 0.6
  return w
}

/** The result rows for one tab, memoized so the long list (a batch of 500 at a time) doesn't
 * re-render for reasons that have nothing to do with it — a drag no longer
 * re-renders the parent at all (useCarousel writes the track's transform
 * straight to the DOM), but other parent-level state still can. All props
 * are referentially stable in those cases, so the memo holds. */
const ResultList = memo(function ResultList({
  rows,
  limit = Infinity,
  onMore,
  tokens,
  error,
  loading,
  isEmpty,
  hint,
  activeBookNo,
  activeChapterNo,
  activeHl,
  hovered,
  selected,
  selectMode,
  onToggle,
  onHold,
  onHover,
  onNavigate,
  fromHoveredRef,
}: {
  rows: ResolvedVerse[]
  /** How many of `rows` are on the page; `onMore` asks for the next batch. */
  limit?: number
  onMore?: () => void
  /** Rows produced by the citation under the mouse, as a range over the flat
   * ref list — the whole block lights so it reads as one answer. */
  fromHoveredRef?: [number, number] | null
  tokens: string[]
  error: string | null
  loading: boolean
  isEmpty: boolean
  hint: string
  activeBookNo: number | null
  activeChapterNo: number | null
  activeHl: string | undefined
  hovered: number | null
  /** Indices of the currently selected rows (multi-select). */
  selected: ReadonlySet<number>
  /** A tap picks the row instead of opening it. */
  selectMode: boolean
  onToggle: (index: number) => void
  /** A row held down: starts 選擇 with that row picked. */
  onHold: (index: number) => void
  onHover: (index: number, hovering: boolean) => void
  /** After a row's link is followed — closes the drawer even when the path
   * doesn't change (another verse in the chapter on screen). */
  onNavigate?: () => void
}) {
  const bindHold = useLongPress(onHold)
  const isTouch = useIsTouch()
  // Whether a tap picks or opens is asked at the tap, not handed to every row
  // as a prop: starting or ending the picking then re-renders no row at all,
  // only the ones whose pick changed.
  const picking = useRef(selectMode)
  useLayoutEffect(() => {
    picking.current = selectMode
  })
  const isPicking = useCallback(() => picking.current, [])
  // Every block's reference column, sized to the widest label in the list (in
  // the list's em: keyword labels are set at 0.8em, the 經節 tab's at 0.75em),
  // with a little to spare for the estimate.
  const labelWidth = useMemo(() => {
    let most = 0
    for (const r of rows) most = Math.max(most, labelEms(rowLabel(r)))
    return most * (tokens.length > 0 ? 0.8 : 0.75) + 0.3
  }, [rows, tokens])
  if (error) return <p className="text-base text-destructive">資料載入失敗：{error}</p>
  if (isEmpty) return hint ? <p className="text-base text-muted-foreground">{hint}</p> : null
  if (loading) return <p className="text-base text-muted-foreground">載入中…</p>
  if (rows.length === 0) return <p className="text-base text-muted-foreground">找不到符合的經節</p>
  const shown = Math.min(limit, rows.length)
  const chunks: number[] = []
  for (let at = 0; at < shown; at += CHUNK) chunks.push(at)
  return (
    <div
      // Clear hover when leaving the list. Row spacing is each row's own py (not
      // a grid gap) so there's no dead strip between rows — hover always tracks
      // the row under the cursor without flicker.
      onMouseLeave={() => onHover(-1, false)}
      style={{ '--label-w': `${labelWidth}em` } as React.CSSProperties}
      className="font-serif text-[length:calc(var(--reading-fs,1rem)*0.9375)] leading-relaxed"
    >
      {chunks.map((start) => (
        <ResultChunk
          key={start}
          rows={rows}
          start={start}
          end={Math.min(start + CHUNK, shown)}
          last={shown}
          tokens={tokens}
          activeBookNo={activeBookNo}
          activeChapterNo={activeChapterNo}
          activeHl={activeHl}
          hovered={hovered}
          fromHoveredRef={fromHoveredRef}
          selected={selected}
          isPicking={isPicking}
          onToggle={onToggle}
          bindHold={bindHold}
          noCallout={isTouch}
          onHover={onHover}
          onNavigate={onNavigate}
        />
      ))}
      {rows.length > limit && onMore && <LoadMore key={limit} onMore={onMore} />}
    </div>
  )
})

type ChunkProps = {
  rows: ResolvedVerse[]
  start: number
  end: number
  /** How many rows the whole list shows — the very last one drops its rule. */
  last: number
  tokens: string[]
  activeBookNo: number | null
  activeChapterNo: number | null
  activeHl: string | undefined
  hovered: number | null
  fromHoveredRef?: [number, number] | null
  selected: ReadonlySet<number>
  isPicking: () => boolean
  onToggle: (index: number) => void
  bindHold: ReturnType<typeof useLongPress<number>>
  noCallout: boolean
  onHover: (index: number, hovering: boolean) => void
  onNavigate?: () => void
}

/** Whether anything this block shows differs between two renders: the picks
 * and the hover are compared only over its own rows, so a pick elsewhere in
 * the list leaves it alone. */
function sameChunk(a: ChunkProps, b: ChunkProps): boolean {
  for (const k of Object.keys(a) as (keyof ChunkProps)[]) {
    if (k === 'selected' || k === 'hovered' || k === 'last') continue
    if (a[k] !== b[k]) return false
  }
  const mine = (i: number | null) => i != null && i >= a.start && i < a.end
  if ((mine(a.hovered) || mine(b.hovered)) && a.hovered !== b.hovered) return false
  if ((a.last === a.end || b.last === b.end) && a.last !== b.last) return false
  if (a.selected !== b.selected)
    for (let i = a.start; i < a.end; i++) if (a.selected.has(i) !== b.selected.has(i)) return false
  return true
}

const ResultChunk = memo(function ResultChunk({
  rows,
  start,
  end,
  last,
  tokens,
  activeBookNo,
  activeChapterNo,
  activeHl,
  hovered,
  fromHoveredRef,
  selected,
  isPicking,
  onToggle,
  bindHold,
  noCallout,
  onHover,
  onNavigate,
}: ChunkProps) {
  const out: ReactNode[] = []
  for (let i = start; i < end; i++) {
    const r = rows[i]
    const active =
      activeBookNo === r.bookNo && activeChapterNo === r.chapterNo && activeHl === refHl(r.ref)
    const fromHovered =
      fromHoveredRef != null &&
      r.refIndex != null &&
      r.refIndex >= fromHoveredRef[0] &&
      r.refIndex < fromHoveredRef[1]
    out.push(
      <ResultRow
        key={`${r.bookNo}-${r.chapterNo}-${r.verse.verse}-${i}`}
        resolved={r}
        highlightTokens={tokens}
        active={active}
        hover={hovered === i || fromHovered}
        selected={selected.has(i)}
        isPicking={isPicking}
        index={i}
        isLast={i === last - 1}
        onToggle={onToggle}
        bindHold={bindHold}
        noCallout={noCallout}
        sameChapter={r.bookNo === activeBookNo && r.chapterNo === activeChapterNo}
        onHover={onHover}
        onNavigate={onNavigate}
      />,
    )
  }
  return (
    // Off screen, the browser keeps the block's last measured height and skips
    // its rows altogether (style, layout, paint) until it scrolls near. That
    // also clips what's painted to the block, so it reaches out over the list's
    // side padding (-mx-4 px-4): a picked row's tint runs edge to edge.
    <div className="-mx-4 grid grid-cols-[var(--label-w)_1fr] gap-x-2 px-4 [contain-intrinsic-size:auto_4000px] [content-visibility:auto]">
      {out}
    </div>
  )
}, sameChunk)

/**
 * The foot of a list that has more to show: asks for the next batch as it comes
 * within a screen of view. Keyed by the batch, so each one is a fresh observer —
 * one that starts out in view (a short batch on a tall screen) reports that at
 * once instead of waiting for a change that never comes.
 */
function LoadMore({ onMore }: { onMore: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onMore()
      },
      { rootMargin: '0px 0px 100% 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [onMore])
  return (
    <div ref={ref} className="col-span-2 flex justify-center py-4 text-muted-foreground">
      <LoaderCircle className="size-4 animate-spin" aria-label="載入更多" />
    </div>
  )
}

/** Favourited query strings, shown as chips while the field is empty — tap one
 * to fill it (and run the search) and get back to it faster than retyping.
 * Hidden the moment there's text, so it never competes with real results. */
function SavedQueriesList({
  queries,
  onPick,
  onRemove,
}: {
  queries: string[]
  onPick: (q: string) => void
  onRemove: (q: string) => void
}) {
  if (queries.length === 0) return null
  return (
    <div className="flex flex-col">
      {queries.map((q) => (
        // Overlaid remove button, not nested in the pick button — same reason
        // as the catalog's history rows: a press on the corner is the remove
        // button's alone, never the pick button's.
        <div key={q} className="relative flex w-full items-center">
          <button
            type="button"
            onClick={() => onPick(q)}
            // min-w-0 here too — a flex item's own default min-width is its
            // content size, same issue as the text span below one level down.
            // Without it this button (not just its text) refuses to shrink,
            // so the span's min-w-0/truncate never has a constrained box to
            // elide against.
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2.5 pr-10 pl-1 text-left text-base transition-colors hover:bg-muted"
          >
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Star className="size-4" />
            </span>
            {/* min-w-0: a flex item's default min-width is its content size,
             * which overrides truncate's overflow-hidden and lets it push the
             * row wider / off-screen instead of eliding. */}
            <span className="min-w-0 truncate">{q}</span>
          </button>
          <button
            type="button"
            aria-label="移除收藏"
            onClick={() => onRemove(q)}
            // right-0, not right-1: the row sits in the same p-4 box the
            // InputActions bar's px-4 does, and that star button's flush
            // against its own edge (justify-end, no extra inset) — matching
            // that exactly is what lines the two columns of icons up.
            className="absolute top-1/2 right-0 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors after:absolute after:-inset-2 after:content-[''] hover:bg-muted hover:text-foreground md:after:inset-0"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  )
}

export function LookupPanel({ onNavigate }: { onNavigate?: () => void } = {}) {
  const [tab, setTab] = useLocalStorage<LookupTab>('rcv/lookup-tab', 'kw')
  const [q, setQ] = useLocalStorage('rcv/lookup-q', '')
  const [kw, setKw] = useLocalStorage('rcv/lookup-kw', '')
  // Prototyping with a plain <select> before deciding whether this earns the
  // app's usual segmented-button look.
  const [kwScope, setKwScope] = useLocalStorage<KeywordScope>('rcv/lookup-kw-scope', 'verse')
  const savedRef = useSavedQueries('ref')
  const savedKw = useSavedQueries('kw')
  const { data, error: bibleError } = useBible('all')
  const [showEnglish] = useLocalStorage('rcv/show-english', false)
  const { data: bibleEn } = useBibleEn(showEnglish ? 'all' : null)
  const location = useLocation()

  const activeMatch = location.pathname.match(/^\/(\d+)\/(\d+)/)
  const activeBookNo = activeMatch ? Number(activeMatch[1]) : null
  const activeChapterNo = activeMatch ? Number(activeMatch[2]) : null
  const activeHl = (location.search as { hl?: string }).hl
  const activeKey =
    activeBookNo != null && activeChapterNo != null && activeHl != null
      ? refKey(activeBookNo, activeChapterNo, activeHl)
      : null

  // Simplified typed here still finds its verses. Only when the length is kept: the
  // backdrop is laid over the textarea and must stay in step with the caret.
  const qRead = useMemo(() => {
    const t = toTraditional(q)
    return t.length === q.length ? t : q
  }, [q])
  const { refs, segments } = useMemo(() => parseRefs(qRead), [qRead])

  // The notes and outlines are only loaded for a search that reads them: a
  // keyword search over 註解 / 綱目, or a 經節 that asks for a note (太一21注3 —
  // whatever 顯示註釋 says, which only gates ChapterView's own markers).
  const searching = kw.trim() !== ''
  const kwNotes = searching && (kwScope === 'note' || kwScope === 'all')
  const kwOutline = searching && (kwScope === 'outline' || kwScope === 'all')
  const refNotes = refs.some((r) => r.note != null || r.noteAll)
  const { data: annotations, error: notesError } = useAnnotations(kwNotes || refNotes ? 'all' : null)
  const { data: outline, error: outlineError } = useOutline(kwOutline ? 'all' : null)
  // Each tab waits for what its own search reads, rather than show the part
  // that's here and then grow.
  const kwReady = !!data && (!kwNotes || !!annotations) && (!kwOutline || !!outline)
  const refReady = !!data && (!refNotes || !!annotations)
  const kwError = bibleError ?? (kwNotes ? notesError : null) ?? (kwOutline ? outlineError : null)
  const refError = bibleError ?? (refNotes ? notesError : null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const kwTextareaRef = useRef<HTMLTextAreaElement>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const isMobile = useIsMobile()

  // Two-tab carousel: [關鍵字, 經節] sit side by side in a 200%-wide track on
  // mobile; dragging slides between them and a release snaps to the nearer tab.
  // Reuses the reading pager's gesture hook — prev = 關鍵字 (left), next = 經節.
  const activeIndex = tab === 'kw' ? 0 : 1
  const bodyRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  // The tab bar's active-segment pill — driven off the same drag as the
  // track, so it slides under the finger instead of snapping at commit. `w`
  // is the TRACK's width (passed in by the hook), not the (narrower) bar's —
  // dx/w is "how far across one tab's worth of drag", and applying that same
  // fraction as the indicator's OWN translateX% keeps the two in lockstep
  // regardless of the bar being a different width than the track.
  const indicatorRef = useRef<HTMLDivElement>(null)
  const { animating, targetDir, trackProps } = useCarousel({
    containerRef: bodyRef,
    trackRef,
    getTransform: (dx) => `translateX(calc(${-activeIndex * 100}% + ${dx}px))`,
    indicatorRef,
    // Minus, not plus: a left drag (negative dx) heads toward the next
    // (right-hand) tab, so the indicator's own position has to increase
    // toward +100% as dx goes negative.
    getIndicatorTransform: (dx, w) => `translateX(${(activeIndex - dx / w) * 100}%)`,
    hasPrev: activeIndex > 0,
    hasNext: activeIndex < 1,
    onPrev: () => setTab('kw'),
    onNext: () => setTab('ref'),
    // Dismiss the keyboard while the finger is still down — the only window
    // iOS lets us touch it in. No auto-*opening* here: on touch, nothing in
    // this panel opens the keyboard on its own anymore, only an explicit tap
    // into a field does — but a field that was already focused when the
    // swipe started should still let go of it rather than leave the keyboard
    // hovering over whichever panel the swipe lands on.
    onCommit: () => {
      if (!isMobile) return
      ;(document.activeElement as HTMLElement | null)?.blur()
    },
    resetKey: tab,
    enabled: isMobile,
    // A direct tab-button tap (no drag) should still slide, not snap — only
    // two fixed slots here, so "move toward the tapped one" always makes
    // sense (unlike the reading pager's 3-slot track, which can land on an
    // arbitrary catalog jump with no direction to animate toward).
    animateDirectReset: true,
  })
  // Light the tab the swipe is heading to as soon as it passes the threshold.
  const visualTab: LookupTab = targetDir === 'prev' ? 'kw' : targetDir === 'next' ? 'ref' : tab

  // Tapping the 搜尋 nav icon while already on /search has nowhere to
  // navigate to, but is still an explicit "let me type" request — the one
  // case left that still focuses on touch, since nothing here does it
  // automatically anymore (see onCommit above).
  useEffect(
    () =>
      onFocusSearchRequest(() => {
        const ta = tab === 'ref' ? textareaRef.current : kwTextareaRef.current
        if (!ta) return
        ta.focus()
        // Land the caret after whatever's already there, not wherever it was
        // left (often the start, for a field that hasn't been touched since
        // its text was set some other way — picking a saved query, say).
        ta.selectionStart = ta.selectionEnd = ta.value.length
      }),
    [tab],
  )

  // Keep the highlight backdrop scrolled in lock-step with the textarea. On
  // mobile both tab panels are mounted (carousel), on desktop only the active
  // one — either way this attaches once the ref textarea / backdrop exist.
  useEffect(() => {
    const ta = textareaRef.current
    const bd = backdropRef.current
    if (!ta || !bd) return
    const sync = () => {
      bd.scrollTop = ta.scrollTop
      bd.scrollLeft = ta.scrollLeft
    }
    sync() // catch any initial offset
    ta.addEventListener('scroll', sync, { passive: true })
    return () => ta.removeEventListener('scroll', sync)
  }, [tab, isMobile])

  // Grow the fields to fit their text — on every value change, which covers
  // typing, paste and clear alike. Backdrop follows via the shell it shares.
  useEffect(() => {
    autoGrow(kwTextareaRef.current)
  }, [kw])
  useEffect(() => {
    autoGrow(textareaRef.current)
  }, [q])

  const resolvedRefs = useMemo(
    () => resolveRefs(refs, { bible: data, bibleEn, annotations, outline, showEnglish }),
    [refs, data, bibleEn, annotations, outline, showEnglish],
  )

  // The keyword search reads the whole Bible (and notes, outlines) each time, so
  // it runs when typing pauses rather than on every keystroke; the field itself
  // still shows each character at once.
  // While 注音 is still being composed (ㄈㄥˋ before it becomes 奉) the field holds
  // keys, not words: the search waits for the character.
  const kwSettled = useDebouncedValue(kw, KW_DEBOUNCE_MS, (v) => v.trim() === '', isComposing)
  const kwRead = useMemo(() => toTraditional(kwSettled), [kwSettled])
  const resolvedKw = useMemo(
    () =>
      searchKeyword(
        kwRead,
        { bible: data, bibleEn, annotations, outline, showEnglish },
        Infinity,
        kwScope,
      ),
    [kwRead, data, bibleEn, annotations, outline, showEnglish, kwScope],
  )

  // Nothing found as typed: try again by sound (別士巴 → 別是巴). The table is
  // only fetched the first time it's needed.
  const [fold, setFold] = useState<Fold | null>(null)
  const needSound = kwReady && resolvedKw.total === 0 && /[\u3400-\u9fff]/.test(kwRead)
  useEffect(() => {
    if (needSound && !fold) void loadFold().then((f) => setFold(() => f))
  }, [needSound, fold])
  // Results on screen are for an older query: typing hasn't paused yet, or the
  // sound table for a misspelling is still on its way.
  const kwPending =
    kw.trim() !== '' && !isComposing(kw) && (kw !== kwSettled || (needSound && !fold))
  const soundKw = useMemo(
    () =>
      needSound && fold
        ? searchKeyword(
            kwRead,
            { bible: data, bibleEn, annotations, outline, showEnglish },
            Infinity,
            kwScope,
            fold,
          )
        : null,
    [needSound, fold, kwRead, data, bibleEn, annotations, outline, showEnglish, kwScope],
  )
  const bySound = !!soundKw && soundKw.total > 0
  const kwResult = bySound ? soundKw : resolvedKw
  // What the sound search matched, as the text writes it — 別是巴 for 別士巴 —
  // to highlight, to tell the reader, and to look up in 名詞解釋. Most frequent
  // first: what was meant is usually the common word, not the rarest one that
  // happens to sound the same (ties keep canonical order — Map keeps insertion).
  const soundWords = useMemo(() => {
    if (!bySound || !fold) return []
    const count = new Map<string, number>()
    const words = kwRead.trim().split(/\s+/).filter(Boolean)
    for (const r of soundKw.rows) {
      const text = r.outlineTitle ?? r.noteToShow?.text ?? r.verse.text
      for (const w of words) for (const m of soundMatches(text, w, fold)) count.set(m, (count.get(m) ?? 0) + 1)
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w)
  }, [bySound, soundKw, fold, kwRead])

  // Analytics: each search the reader actually stopped at — the query unchanged
  // for a while, not each pause on the way to it (奉 on the way to 奉獻), and any
  // sound lookup back — but not the query restored on opening.
  const kwStopped = useDebouncedValue(kwRead, KW_TRACK_MS)
  const trackedKw = useRef(kwRead)
  useEffect(() => {
    const term = kwStopped.trim()
    if (!term || !kwReady || kwPending || kwStopped !== kwRead || trackedKw.current === kwStopped) return
    trackedKw.current = kwStopped
    trackSearch({
      term,
      scope: kwScope,
      results: kwResult.total,
      bySound,
      suggestion: bySound ? soundWords[0] : undefined,
    })
  }, [kwStopped, kwRead, kwReady, kwPending, kwScope, kwResult.total, bySound, soundWords])
  // And the 經節 field, once typing has rested a second.
  const qSettled = useDebouncedValue(q, 1000)
  const trackedQ = useRef(qSettled)
  useEffect(() => {
    if (!qSettled.trim() || isComposing(qSettled) || trackedQ.current === qSettled) return
    trackedQ.current = qSettled
    trackVerseLookup(qSettled.trim(), refs.length)
  }, [qSettled, refs.length])

  const resolved = tab === 'ref' ? resolvedRefs : kwResult.rows

  // Per-ref: did it resolve to at least one real verse? (parsed but not found → error)
  const refFound = useMemo(() => refsExist(refs, data), [refs, data])

  // Which citation in the input the mouse is over, and the rows it produced.
  // The backdrop is behind the textarea and can't be hovered, so the pointer is
  // tested against the boxes those spans occupy — they sit glyph-for-glyph over
  // the text, which is what makes that reliable.
  const [hoveredGroup, setHoveredGroup] = useState<number | null>(null)
  const groupRefRange = useMemo(() => {
    const ranges: [number, number][] = []
    const startOf: number[] = []
    let cursor = 0
    for (const seg of segments) {
      startOf.push(cursor)
      cursor += seg.refs?.length ?? 0
    }
    for (const g of groupRefs(segments)) {
      const last = segments[g.to]
      ranges.push([startOf[g.from], startOf[g.to] + (last.refs?.length ?? 0)])
    }
    return ranges
  }, [segments])

  const onBackdropHover = (e: React.MouseEvent) => {
    const bd = backdropRef.current
    if (!bd) return
    const { clientX: x, clientY: y } = e
    for (const el of bd.querySelectorAll<HTMLElement>('[data-group]')) {
      for (const r of el.getClientRects()) {
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          setHoveredGroup(Number(el.dataset.group))
          return
        }
      }
    }
    setHoveredGroup(null)
  }

  // The block of rows one citation produced. Hovering the citation in the input
  // or any row it produced lights all of them: they are one answer, and the
  // rows sit flush against each other so the tint reads as a single block.
  const litRefRange = useMemo(() => {
    if (hoveredGroup != null) return groupRefRange[hoveredGroup] ?? null
    const from = hovered != null ? resolvedRefs[hovered]?.refIndex : undefined
    if (from == null) return null
    return groupRefRange.find(([a, b]) => from >= a && from < b) ?? null
  }, [hoveredGroup, groupRefRange, hovered, resolvedRefs])

  // Key of the result row currently under the mouse — so its source token in
  // the input backdrop highlights along with the row's own lit state.
  const hoveredRow = hovered != null ? resolved[hovered] : null
  const hoveredVerse = hoveredRow
    ? { bookNo: hoveredRow.bookNo, chapter: hoveredRow.chapterNo, verse: hoveredRow.verse.verse }
    : null

  // Stable so the memoized ResultList isn't re-rendered every swipe frame.
  const onHover = useCallback((i: number, h: boolean) => setHovered(h ? i : null), [])

  // Multi-select: holding a row picks it, and while anything is picked a tap
  // on a row picks or drops it instead of opening it; 複製 / 分享 take the
  // picked rows. Dropping the last one ends it — there's no mode apart from the
  // picks themselves. Indices into the active tab's result list; reset on tab
  // change or query edit (so stale indices never linger).
  const [selected, setSelected] = useState<Set<number>>(() => new Set())
  const selectMode = selected.size > 0
  const toggleSel = useCallback((i: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }, [])
  const holdSel = useCallback((i: number) => {
    setSelected((prev) => (prev.has(i) ? prev : new Set(prev).add(i)))
  }, [])
  const clearSel = useCallback(() => setSelected(new Set()), [])
  // How many keyword rows are on the page; back to one batch for a new search.
  const [kwLimit, setKwLimit] = useState(KW_PAGE)
  const kwScopeKey = `${kwRead}\u0000${kwScope}`
  const [prevKwScopeKey, setPrevKwScopeKey] = useState(kwScopeKey)
  if (prevKwScopeKey !== kwScopeKey) {
    setPrevKwScopeKey(kwScopeKey)
    setKwLimit(KW_PAGE)
  }
  const moreKw = useCallback(() => setKwLimit((l) => l + KW_PAGE), [])
  // The book rail runs over every book that has a match; one past the rows on
  // the page brings in everything up to it (and a batch more) to land on.
  const reachKwBook = (bookNo: number) => {
    const at = kwResult.rows.findIndex((r) => r.bookNo === bookNo)
    if (at >= 0) setKwLimit((l) => Math.max(l, at + KW_PAGE))
  }

  // Reset the selection when the active tab or its query changes — stale indices
  // would point at the wrong rows. Done during render (React's "adjust state when
  // an input changes" pattern), not an effect.
  const selScope = `${tab}\u0000${tab === 'kw' ? kw : q}`
  const [prevSelScope, setPrevSelScope] = useState(selScope)
  if (prevSelScope !== selScope) {
    setPrevSelScope(selScope)
    setSelected(new Set())
  }

  // Tokens the keyword search highlights inside its result rows — always derived
  // from kw because the keyword panel is mounted even while the 經節 tab is
  // active (carousel). The ref panel passes [] so its rows use the mark renderer.
  const kwTokens = useMemo(
    () => (bySound ? soundWords : kwRead.trim().toLowerCase().split(/\s+/).filter(Boolean)),
    [bySound, soundWords, kwRead],
  )

  // The 經節 field: the highlight backdrop laid under a transparent textarea,
  // both on FIELD_INPUT so the coloured refs sit exactly under the caret. One
  // line tall to start, same as 關鍵字 — the placeholder is one line now too.
  const refInput = (
    <div className="flex flex-col gap-3">
      <div className={FIELD_SHELL}>
        <div
          ref={backdropRef}
          aria-hidden
          className={cn(FIELD_INPUT, 'pointer-events-none absolute inset-0 text-foreground')}
        >
          {renderBackdrop(segments, refFound, activeKey, hoveredVerse, hoveredGroup)}
        </div>
        <Textarea
          ref={textareaRef}
          value={q}
          onMouseMove={onBackdropHover}
          onMouseLeave={() => setHoveredGroup(null)}
          onChange={(e) => setQ(e.target.value)}
          placeholder={PLACEHOLDER}
          rows={1}
          spellCheck={false}
          data-base-ui-swipe-ignore
          // placeholder:truncate — only the placeholder ellipsizes on a narrow
          // screen; FIELD_INPUT's own whitespace-pre-wrap still lets real
          // typed text wrap normally, since that rule only targets ::placeholder.
          className={cn(
            FIELD_INPUT,
            'relative text-transparent caret-foreground placeholder:truncate',
          )}
        />
      </div>
      <InputActions
        value={q}
        onChange={setQ}
        focusRef={textareaRef}
        scan
        variant="bar"
        favorited={savedRef.isSaved(q)}
        onToggleFavorite={() => savedRef.toggle(q)}
      />
    </div>
  )

  const kwInput = (
    <div className="flex flex-col gap-3">
      <div className={FIELD_SHELL}>
        <Textarea
          ref={kwTextareaRef}
          value={kw}
          onChange={(e) => setKw(e.target.value)}
          placeholder="搜尋關鍵字（空白分隔多詞）"
          rows={1}
          spellCheck={false}
          data-base-ui-swipe-ignore
          className={FIELD_INPUT}
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        {/* appearance-none + a drawn-in chevron — the native dropdown arrow is
         * OS-rendered and doesn't reliably pick up our dark-mode colours. */}
        <div className="relative">
          <select
            value={kwScope}
            onChange={(e) => setKwScope(e.target.value as KeywordScope)}
            className="h-7 appearance-none rounded-md bg-secondary py-0 pr-6 pl-2.5 text-xs font-medium text-secondary-foreground"
          >
            <option value="all">全部</option>
            <option value="verse">經文</option>
            <option value="note">註解</option>
            <option value="outline">綱目</option>
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-1.5 size-3 -translate-y-1/2 text-secondary-foreground" />
        </div>
        <InputActions
          value={kw}
          onChange={setKw}
          focusRef={kwTextareaRef}
          variant="bar"
          favorited={savedKw.isSaved(kw)}
          onToggleFavorite={() => savedKw.toggle(kw)}
        />
      </div>
    </div>
  )

  const kwPanel = (
    <SearchTabPanel
      input={kwInput}
      resolved={kwResult.rows}
      total={kwResult.total}
      selected={tab === 'kw' ? selected : EMPTY_SELECTION}
      selectMode={tab === 'kw' && selectMode}
      onClear={clearSel}
      scrollKey={`lookup:kw:${kw}`}
      active={tab === 'kw'}
      onReachBook={reachKwBook}
    >
      {/* Below the input's own bordered box, not inside it — these are
       * results-area content (an alternate empty state), not input chrome. */}
      {kw.trim() === '' && (
        <SavedQueriesList
          queries={savedKw.saved}
          onPick={(v) => {
            setKw(v)
            kwTextareaRef.current?.blur()
          }}
          onRemove={savedKw.toggle}
        />
      )}
      {/* While a search is pending the old results stay, faded, under a spinner —
       * they're still roughly right, and an empty flash on every keystroke
       * would be worse. */}
      <div className="relative">
      <div className={cn('transition-opacity duration-150', kwPending && 'opacity-40')}>
      {bySound && (
        <p className="mb-2 text-sm text-muted-foreground">
          你是不是想搜尋：
          {soundWords.slice(0, 3).map((w, i) => (
            <Fragment key={w}>
              {i > 0 && '、'}
              {/* Takes the suggestion as the query — the search then runs as typed. */}
              <button
                type="button"
                onClick={() => {
                  trackSoundSuggestion(kw.trim(), w)
                  setKw(w)
                }}
                className="text-primary underline-offset-2 hover:underline"
              >
                {w}
              </button>
            </Fragment>
          ))}
        </p>
      )}
      <GlossaryCards query={bySound ? (soundWords[0] ?? kwRead) : kwRead} onNavigate={onNavigate} />
      <GlossaryCards kind="typology" query={bySound ? (soundWords[0] ?? kwRead) : kwRead} onNavigate={onNavigate} />
      <ResultList
        rows={kwResult.rows}
        limit={kwLimit}
        onMore={moreKw}
        tokens={kwTokens}
        error={kwError}
        loading={!kwReady}
        isEmpty={kw.trim() === ''}
        hint=""
        activeBookNo={activeBookNo}
        activeChapterNo={activeChapterNo}
        activeHl={activeHl}
        hovered={hovered}
        selected={tab === 'kw' ? selected : EMPTY_SELECTION}
        selectMode={tab === 'kw' && selectMode}
        onToggle={toggleSel}
        onHold={holdSel}
        onHover={onHover}
        onNavigate={onNavigate}
      />
      </div>
      {kwPending && (
        <div className="pointer-events-none absolute inset-x-0 top-6 flex justify-center">
          {/* On a disc of its own so it reads over the faded text under it. */}
          <span className="rounded-full bg-background p-2 shadow-md ring-1 ring-border">
            <LoaderCircle aria-label="搜尋中" className="size-5 animate-spin text-primary" />
          </span>
        </div>
      )}
      </div>
    </SearchTabPanel>
  )
  const refTargets = useMemo(() => verseTargets(resolvedRefs), [resolvedRefs])
  const refPanel = (
    <SearchTabPanel
      input={refInput}
      resolved={resolvedRefs}
      total={resolvedRefs.length}
      selected={tab === 'ref' ? selected : EMPTY_SELECTION}
      selectMode={tab === 'ref' && selectMode}
      onClear={clearSel}
      scrollKey={`lookup:ref:${q}`}
      active={tab === 'ref'}
    >
      {q.trim() === '' && (
        <SavedQueriesList
          queries={savedRef.saved}
          onPick={(v) => {
            setQ(v)
            textareaRef.current?.blur()
          }}
          onRemove={savedRef.toggle}
        />
      )}
      <ResultList
        rows={resolvedRefs}
        fromHoveredRef={litRefRange}
        tokens={NO_TOKENS}
        error={refError}
        loading={!refReady}
        isEmpty={q.trim() === ''}
        hint=""
        activeBookNo={activeBookNo}
        activeChapterNo={activeChapterNo}
        activeHl={activeHl}
        hovered={hovered}
        selected={tab === 'ref' ? selected : EMPTY_SELECTION}
        selectMode={tab === 'ref' && selectMode}
        onToggle={toggleSel}
        onHold={holdSel}
        onHover={onHover}
        onNavigate={onNavigate}
      />
      <BackrefCards targets={refTargets} onNavigate={onNavigate} />
    </SearchTabPanel>
  )

  return (
    <div className="flex h-full flex-col">
      {/* A segmented pill at the top — no separate title strip, on either
       * viewport. The active-segment pill slides continuously with the drag
       * (see indicatorRef/getIndicatorTransform above); visualTab still flips
       * the text colour the moment a drag crosses the commit threshold. */}
      <div className="relative mx-4 mt-3 mb-3 flex overflow-hidden rounded-xl border border-border bg-background">
        <div
          ref={indicatorRef}
          aria-hidden
          className="absolute inset-y-0 left-0 z-0 w-1/2 bg-muted/40 ring-1 ring-border"
          style={{ transition: animating ? `transform ${COMMIT_MS}ms ease-out` : undefined }}
        />
        <button
          type="button"
          onClick={() => setTab('kw')}
          className={cn(
            'relative z-10 flex-1 py-2.5 text-center text-sm transition-colors',
            visualTab === 'kw'
              ? 'font-medium text-foreground'
              : 'font-normal text-muted-foreground',
          )}
        >
          關鍵字
        </button>
        <button
          type="button"
          onClick={() => setTab('ref')}
          className={cn(
            'relative z-10 flex-1 py-2.5 text-center text-sm transition-colors',
            visualTab === 'ref'
              ? 'font-medium text-foreground'
              : 'font-normal text-muted-foreground',
          )}
        >
          經節
        </button>
      </div>

      {isMobile ? (
        // Mobile: both tabs ride a 200%-wide track; the gesture hook slides it
        // (straight to the DOM — see useCarousel) and a release snaps to the
        // nearer tab. touch-pan-y lets vertical scrolling through while the
        // hook locks + owns horizontal drags.
        <div
          ref={bodyRef}
          {...trackProps}
          // In the drawer, sideways drags switch the tabs; up and down still
          // pull the drawer.
          data-base-ui-swipe-ignore="x"
          className="relative min-h-0 flex-1 touch-pan-y overflow-hidden"
        >
          <div
            ref={trackRef}
            className="flex h-full"
            style={{
              transition: animating ? `transform ${COMMIT_MS}ms ease-out` : undefined,
            }}
          >
            <div className="h-full w-full shrink-0">{kwPanel}</div>
            {/* A rule between the two panels, shown as you swipe across — like
              * the book/chapter divider in the catalog. A left box-shadow, not a
              * border: a border's box takes a pixel off the content and shifts
              * this panel's field out of line with the other tab's. */}
            <div className="h-full w-full shrink-0 shadow-[-1px_0_0_var(--color-border)]">
              {refPanel}
            </div>
          </div>
        </div>
      ) : (
        // Desktop: no swipe — render only the active tab's panel.
        <div className="min-h-0 flex-1">{tab === 'kw' ? kwPanel : refPanel}</div>
      )}
    </div>
  )
}

/** One tab's surface: a fixed input header, a scrollable results body, and the
 * copy bar stuck to the bottom (floats over the results while scrolling, sinks
 * to the bottom when they're short). */
function SearchTabPanel({
  input,
  children,
  resolved,
  total,
  selected,
  selectMode,
  onClear,
  scrollKey,
  active,
  onReachBook,
}: {
  input: ReactNode
  children: ReactNode
  resolved: ResolvedVerse[]
  total: number
  selected: ReadonlySet<number>
  selectMode: boolean
  onClear: () => void
  /** Remembers this tab's scroll under this key, so leaving the phone's /search
   * page into a verse and coming back lands where the reader left the list.
   * Carries the query so a new search starts at the top, not at the old offset;
   * the two tabs pass different keys so both survive being mounted at once. */
  scrollKey: string
  /** True when this is the visible tab — only then is the book rail mounted, so
   * the two tabs (both mounted on mobile) don't stack two rails. */
  active: boolean
  /** The rail was dragged to a book whose rows aren't on the page yet. */
  onReachBook?: (bookNo: number) => void
}) {
  // Touch, not width: the rail is a drag, so a tablet wants it even at the
  // desktop layout where the panel sits in the sidebar — the same test the
  // reading view's verse rail uses.
  const isTouch = useIsTouch()
  const scrollRef = useRef<HTMLDivElement>(null)
  // The books that turned up results, in the order they appear (canonical); the
  // rail indexes these, the drag runs over all of them, the dots thin to fit.
  const books = useMemo<RailBook[]>(() => {
    const seen = new Set<number>()
    const out: RailBook[] = []
    for (const r of resolved) {
      if (seen.has(r.bookNo)) continue
      seen.add(r.bookNo)
      out.push({ no: r.bookNo, label: BOOK_ABBREV[r.bookNo] ?? '' })
    }
    return out
  }, [resolved])
  return (
    <div className="flex h-full flex-col">
      {/* The field carries its own border and the actions sit under it as a
       * plain row, an even 12px between each. A bottom rule separates the whole
       * input area from the results below. */}
      <div className="border-b border-border px-4 pb-3">{input}</div>
      {/* The results box is the rail's frame of reference — relative so the rail
       * centres in the results, not the whole panel (which includes the field);
       * the ScrollBody fills it and scrolls within. pb-0 drops ScrollBody's own
       * nav-height padding: the /search wrapper already holds the panel above
       * the bottom nav. */}
      <div className="relative min-h-0 flex-1">
        <ScrollBody
          ref={scrollRef}
          restoreKey={scrollKey}
          className="absolute inset-0 pb-0 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {/* min-h-full + a flex-1 content row pushes the sticky copy bar to the
           * bottom even when the results don't fill the pane. */}
          <div className="flex min-h-full flex-col">
            <div className="flex-1 px-4 py-2">{children}</div>
            <CopyAllBar
              resolved={resolved}
              total={total}
              selected={selected}
              selectMode={selectMode}
              onClear={onClear}
            />
          </div>
        </ScrollBody>
        {active && isTouch && books.length > 0 && (
          <BookRail books={books} scrollRef={scrollRef} onMissing={onReachBook} />
        )}
      </div>
    </div>
  )
}

/** A picked row's tint (PICKED_TINT_CLS), clipped back a little inside the row's
 * top and bottom: a margin of white above and below without making the row
 * taller, and two picked rows in a row stay apart. */
const PICKED_ROW_CLS = cn(PICKED_TINT_CLS, '[clip-path:inset(2px_-100vmax)]')

/** One result row. Memoized, with the index and the list's own (stable)
 * callbacks passed rather than closures made per row, so a pick, a hover or
 * another batch arriving re-renders only the rows it changed — not every row
 * of a list thousands long. */
const ResultRow = memo(function ResultRow({
  resolved,
  highlightTokens: hlTokens,
  active,
  hover,
  selected,
  isPicking,
  index,
  isLast,
  onToggle,
  bindHold,
  noCallout,
  sameChapter,
  onHover,
  onNavigate,
}: {
  resolved: ResolvedVerse
  /** Lowercased query tokens — when non-empty, verse / English text in the
   * row gets a keyword-highlight overlay instead of the marks-based renderer.
   * Empty array on the ref tab. */
  highlightTokens: string[]
  active: boolean
  hover: boolean
  selected: boolean
  /** Whether rows are being picked right now — a tap then picks this one. */
  isPicking: () => boolean
  /** This row's place in the list, handed back to the callbacks below. */
  index: number
  /** The list's final row, which has no rule under it. */
  isLast: boolean
  onToggle: (index: number) => void
  /** useLongPress's binder — holding a row picks it. */
  bindHold: ReturnType<typeof useLongPress<number>>
  /** On a touch screen a hold picks the row, so it mustn't also bring up the
   * system's text selection or link menu. */
  noCallout: boolean
  /** The row points into the chapter already on screen. */
  sameChapter: boolean
  onHover: (index: number, hovering: boolean) => void
  onNavigate?: () => void
}) {
  const hold = bindHold(index)
  // Keyword rows open to the whole text on a tap (see below).
  const [open, setOpen] = useState(false)
  const { bookNo, chapterNo, verse, enText, enMarks, noteToShow, outlineTitle } =
    resolved
  const label = rowLabel(resolved)
  const lit = active || hover

  // Each row is a real link, so it opens in a new tab / shows the link menu like
  // any other. Into the chapter already on screen, skip the router's
  // scroll-to-top so the page glides straight to the verse instead of bouncing
  // off the top first; another chapter keeps the default reset.
  const navProps = {
    to: '/$bookNo/$chapterNo',
    params: { bookNo, chapterNo },
    search: { hl: refHl(resolved.ref) },
    resetScroll: sameChapter ? false : undefined,
  } as const
  const linkProps = {
    ...navProps,
    onClick: (e: React.MouseEvent) => {
      if (isPicking()) {
        e.preventDefault()
        onToggle(index)
        return
      }
      onNavigate?.()
    },
    onMouseEnter: () => onHover(index, true),
    // The book rail scrolls to a book by its first data-book row (results are
    // in canonical order).
    'data-book': bookNo,
  } as const

  // Keyword results read as a list of hits, one line each: the reference, then
  // the text from just before the first match, cut at the end of the line. The
  // full verse opens in place on a tap; what this list answers first is where the
  // word occurs. The references share one column (the list's subgrid), so the
  // excerpts line up.
  if (hlTokens.length > 0) {
    const body = outlineTitle ?? (noteToShow ? noteToShow.text.replace(/\n+/g, ' ') : verse.text)
    let line = body
    let at = firstHit(body, hlTokens)
    // Matched only in the English — show the English line instead.
    if (at < 0 && enText) {
      const enAt = firstHit(enText, hlTokens)
      if (enAt >= 0) {
        line = enText
        at = enAt
      }
    }
    const toggle = () => (isPicking() ? onToggle(index) : setOpen(!open))
    return (
      // A tap opens the row to the whole verse (or note, heading) and closes it
      // again; the reference is the link into the chapter.
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        data-book={bookNo}
        data-picked={selected || undefined}
        {...hold}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            toggle()
          }
        }}
        onMouseEnter={() => onHover(index, true)}
        className={cn(
          // Reference and text on one centre line — they're two sizes, and
          // a shared baseline left each sitting at a different height. Opened to
          // several lines, the reference stays level with the first.
          'col-span-2 grid cursor-pointer grid-cols-subgrid gap-x-4 border-b border-border/60 py-2.5',
          isLast && 'border-b-0',
          noCallout && 'select-none [-webkit-touch-callout:none]',
          open ? 'items-start' : 'items-center',
          // A picked row is a band of its own: no rule under it, nor under the
          // row above (the one that would run along its top edge).
          '[&:has(+[data-picked])]:border-b-transparent',
          selected && ['border-b-transparent', PICKED_ROW_CLS],
        )}
      >
        <Link
          {...navProps}
          onClick={(e) => {
            e.stopPropagation()
            if (isPicking()) {
              e.preventDefault()
              onToggle(index)
              return
            }
            onNavigate?.()
          }}
          className={cn(
            'inline-flex shrink-0 items-center whitespace-nowrap font-sans text-[0.8em] tabular-nums text-primary transition-opacity hover:underline',
            // Opened: the label's line box matches the text's first line, so the
            // two stay centred on each other.
            open && 'h-[calc(1em/0.8*1.625)]',
            !lit && 'opacity-90',
          )}
        >
          {label}
        </Link>
        <div
          className={cn(
            'min-w-0 flex-1 transition-colors',
            lit ? 'text-foreground' : 'text-foreground/90',
          )}
        >
          {open ? (
            <>
              <p>{highlightTokens(body, hlTokens)}</p>
              {enText && body === verse.text && (
                <p className="mt-0.5 font-sans text-[0.9em] text-muted-foreground">
                  {highlightTokens(enText, hlTokens)}
                </p>
              )}
            </>
          ) : (
            <p className={cn('truncate', line === enText && 'font-sans text-[0.9em]')}>
              {highlightTokens(excerptAround(line, Math.max(at, 0)), hlTokens)}
            </p>
          )}
        </div>
      </div>
    )
  }

  return (
    <Link
      {...linkProps}
      {...hold}
      className={cn(
        'col-span-2 grid grid-cols-subgrid items-baseline py-[0.3125rem]',
        noCallout && 'select-none [-webkit-touch-callout:none]',
        selected && PICKED_ROW_CLS,
      )}
    >
      <span
        className={cn(
          'self-start whitespace-nowrap pt-1 text-left text-[0.75em] font-sans transition-colors',
          active && 'font-medium',
          lit ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        {label}
      </span>
      <div>
        {outlineTitle ? (
          // Outline row — a single-line heading, so no split/link-parsing like
          // the note branch needs.
          <p className={cn('transition-colors', lit ? 'text-foreground' : 'text-foreground/90')}>
            {hlTokens.length > 0 ? highlightTokens(outlineTitle, hlTokens) : outlineTitle}
          </p>
        ) : noteToShow ? (
          // Note row — render the note body where verse text normally goes, so a
          // note result lays out identically to a verse result. A keyword hit
          // inside it shows what matched, same as a verse hit does — at the
          // cost of its reference links (renderNoteText) while highlighted,
          // since a plain string is what highlightTokens works on.
          noteToShow.text.split('\n').map((para, i) => (
            <p
              key={i}
              className={cn('transition-colors', lit ? 'text-foreground' : 'text-foreground/90')}
            >
              {/* Plain text: the row is itself a link, and a link can't hold
               * the note's own reference links. */}
              {hlTokens.length > 0 ? highlightTokens(para, hlTokens) : para}
            </p>
          ))
        ) : (
          <>
            <p className={cn('transition-colors', lit ? 'text-foreground' : 'text-foreground/90')}>
              {hlTokens.length > 0
                ? highlightTokens(verse.text, hlTokens)
                : renderMarkedText(verse.text, verse.marks)}
            </p>
            {enText && (
              // Match ChapterView's English styling so the lookup result feels
              // of-a-piece with the reading surface for the same verse.
              <p className="mt-0.5 font-sans text-[0.9em] text-muted-foreground">
                {hlTokens.length > 0 ? highlightTokens(enText, hlTokens) : renderMarkedText(enText, enMarks)}
              </p>
            )}
          </>
        )}
      </div>
    </Link>
  )
})

/** Bottom action bar for the results. Copies / shares every result, or — after
 * 選擇 — the rows picked. The language (中文 / 英文 / 中英文) is a setting, so 複製 / 分享 are
 * plain buttons. Same pill shell as the chapter selection bar. Returns null when
 * there's nothing. */
function CopyAllBar({
  resolved,
  total,
  selected,
  selectMode,
  onClear,
}: {
  resolved: ResolvedVerse[]
  total: number
  selected: ReadonlySet<number>
  /** Picking rows: 複製 / 分享 act on the picked ones, ✕ drops them all. */
  selectMode: boolean
  onClear: () => void
}) {
  const [cite] = useLocalStorage<CiteFormat>('rcv/cite-format', DEFAULT_CITE_FORMAT)
  const [pos] = useLocalStorage<CitePosition>('rcv/cite-position', DEFAULT_CITE_POSITION)
  const [template] = useLocalStorage('rcv/cite-template', DEFAULT_CITE_TEMPLATE)
  const [copyLang] = useLocalStorage<CopyLang>('rcv/copy-lang', DEFAULT_COPY_LANG)
  const [showEnglish] = useLocalStorage('rcv/show-english', false)
  // Nothing to copy → no bar over the (also empty) results.
  if (resolved.length === 0) return null

  // en / both only make sense with English loaded; otherwise force 中文.
  const lang: CopyLang = showEnglish ? copyLang : 'zh'
  const sep = lang === 'both' ? '\n\n' : '\n'
  const target = selectMode ? resolved.filter((_, i) => selected.has(i)) : resolved
  const text = () =>
    displayText(target.map((r) => formatCopyText(r, lang, cite, pos, template)).filter(Boolean).join(sep))

  const copy = async () => {
    const t = text()
    if (!t) return
    trackCopy('search', 'copy', target.length)
    try { await navigator.clipboard.writeText(t) } catch { /* denied */ }
    onClear()
  }
  const share = async () => {
    const t = text()
    if (!t) return
    trackCopy('search', 'share', target.length)
    try {
      if (navigator.share) await navigator.share({ text: t })
      else await navigator.clipboard.writeText(t)
      onClear()
    } catch {
      /* share sheet dismissed — keep the selection */
    }
  }

  // The docked action row shared with the rest of the app (see chrome.ts): fills
  // the width, its own top rule and solid background all the separation from the
  // scrolling results it needs. sticky so it floats over the results and sinks
  // to the foot when they're short.
  return (
    <div className={cn('sticky bottom-0 z-10 shrink-0 gap-2', ACTION_BAR_CLS)}>
      <span className="whitespace-nowrap text-sm text-muted-foreground">
        {selectMode
          ? `已選 ${selected.size} 節`
          : total > resolved.length
            ? `共 ${total} 節（顯示前 ${resolved.length}）`
            : `共 ${total} 節`}
      </span>
      <div className="ml-auto flex items-center gap-2">
        {/* Copying everything only while it's a reasonable amount — a copy of
         * hundreds of verses would choke the clipboard / share sheet; holding
         * a row and picking is the way to take some of them. */}
        {(selectMode || resolved.length <= COPY_ALL_MAX) && (
          <>
            <button type="button" onClick={share} className={ACTION_BAR_BTN}>
              分享
            </button>
            <button type="button" onClick={copy} className={ACTION_BAR_BTN}>
              複製
            </button>
          </>
        )}
        {selectMode && (
          <button type="button" onClick={onClear} aria-label="取消選擇" className={ACTION_BAR_BTN_GHOST}>
            <X className="size-4" />
          </button>
        )}
      </div>
    </div>
  )
}

