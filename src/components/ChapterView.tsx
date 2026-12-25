import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Link, useLocation, useNavigate, useRouter, useSearch } from '@tanstack/react-router'
import { X } from 'lucide-react'
import {
  useBible,
  useBibleEn,
  useOutline,
  useAnnotations,
  useCrossRefs,
  findChapter,
  notesForVerse,
  crossRefsForVerse,
  chapterOutlineByAnchor,
} from '@/data/loadBible'
import { BOOK_BY_NO } from '@/data/canon'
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
import { renderMarkedText, sliceMarks, type MarkersAt } from '@/lib/renderVerse'
import { VerseNotesDrawer, type VerseSheet } from '@/components/VerseNotesDrawer'
import { markerFocus } from '@/lib/sheetState'
import { OutlineLabel } from '@/components/OutlineLabel'
import { ScrollBody } from '@/components/ScrollBody'
import { rememberScroll } from '@/lib/scrollMemory'
import {
  FLOATING_ACTION_BAR_CLS,
  ACTION_BAR_BTN,
  ACTION_BAR_BTN_PRIMARY,
  ACTION_BAR_BTN_GHOST,
  PICKED_TINT_CLS,
  LINKED_TINT_CLS,
} from '@/lib/chrome'
import type { HlItem } from '@/lib/highlight'
import { REVEAL_GAP, revealInScroll } from '@/lib/revealInScroll'
import { useIsTouch } from '@/lib/useIsTouch'
import { useLongPress } from '@/lib/useLongPress'
import { useLocalStorage } from '@/lib/useLocalStorage'
import { displayText } from '@/lib/zhScript'
import { trackCopy, trackOpenNote } from '@/lib/analytics'
import { cn } from '@/lib/utils'
import type { Annotation, CrossRef, Mark, OutlineEntry } from '@/types/bible'

/** Footnotes whose anchors fall in [start, end), re-based to that slice. A note
 * anchored in more than one place keeps only the anchors inside the slice. */
function sliceNotes(notes: Annotation[] | undefined, start: number, end: number): Annotation[] {
  if (!notes) return []
  const out: Annotation[] = []
  for (const n of notes) {
    const offsets = n.offsets.filter((o) => o >= start && o < end).map((o) => o - start)
    if (offsets.length > 0) out.push({ ...n, offsets })
  }
  return out
}

/** Cross-refs anchored in [start, end), re-based to that slice. A marker placed
 * in more than one spot keeps only the anchors inside the slice. */
function sliceCrossRefs(refs: CrossRef[] | undefined, start: number, end: number): CrossRef[] {
  if (!refs) return []
  const out: CrossRef[] = []
  for (const r of refs) {
    const offsets = r.offsets.filter((o) => o >= start && o < end).map((o) => o - start)
    if (offsets.length > 0) out.push({ ...r, offsets })
  }
  return out
}

function OutlineHeading({
  entry,
  entryIdx,
  tight,
  highlight,
  innerRef,
  bookNo,
}: {
  entry: OutlineEntry
  entryIdx: number
  tight: boolean
  highlight?: boolean
  innerRef?: (el: HTMLElement | null) => void
  bookNo: number
}) {
  // Match the outline page's rows: the whole column is the link (block +
  // paddingLeft indent), while the hover / highlight tint sits on just the text
  // span (inline, -mx-1 so the bg bleeds without shifting layout). Tapping jumps
  // to this exact entry on the outline page (?oe=index — index, not the anchor,
  // so duplicate-anchor entries stay distinct), the reverse of the outline
  // page's ?oh= link back into the chapter.
  return (
    <Link
      ref={innerRef}
      to="/$bookNo"
      params={{ bookNo }}
      search={{ oe: String(entryIdx) }}
      style={{ paddingLeft: `${(entry.level - 1) * 0.5}rem` }}
      className={cn(
        'group col-start-2 block pr-2 font-sans text-[0.875em] text-muted-foreground transition-colors hover:text-foreground',
        !tight && 'mt-2 first:mt-0',
      )}
    >
      <OutlineLabel entry={entry} highlight={highlight} />
    </Link>
  )
}

type Row =
  | { kind: 'heading'; entry: OutlineEntry; idx: number; tight: boolean; hl: boolean; ref: boolean; key: string }
  | {
      kind: 'verse'
      /** Raw verse number, used as the toggle key for note expansion. Stays
       * set even when `num` is hidden on continuation rows of a split verse. */
      verse: number
      num: number | ''
      text: string
      /** English under the verse, only when 顯示英文 is on AND the verse number's
       * start segment (not split fragments) maps to a known English string. */
      en?: string
      enMarks?: Mark[]
      marks?: Mark[]
      /** Inline footnote markers + bodies for this verse (when 顯示註釋 is on). */
      notes?: Annotation[]
      /** Cross-reference (串珠) markers for this verse (when 顯示串珠 is on). */
      refs?: CrossRef[]
      hl: boolean
      ref: boolean
      key: string
    }

/** Collapse sorted verse numbers into 「1~2」/「5」 range strings, keeping each
 * range's start verse for ordering. */
function collapseRanges(nums: number[]): { start: number; text: string }[] {
  const sorted = [...nums].sort((a, b) => a - b)
  const out: { start: number; text: string }[] = []
  for (let i = 0; i < sorted.length; ) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    out.push({ start: sorted[i], text: i === j ? `${sorted[i]}` : `${sorted[i]}~${sorted[j]}` })
    i = j + 1
  }
  return out
}

/** A one-line list of a selection: verses collapsed into ranges, notes as
 * 「5註1」, everything ordered by verse (verse before its note). e.g. 「1~2，5，5註1」 */
function summarizeSelection(verseSet: Set<number>, noteSet: Set<string>): string {
  const entries: { v: number; note: number; text: string }[] = []
  for (const r of collapseRanges([...verseSet])) {
    entries.push({ v: r.start, note: 0, text: r.text })
  }
  for (const key of noteSet) {
    const [v, n] = key.split(':').map(Number)
    entries.push({ v, note: 1, text: `${v}註${n}` })
  }
  entries.sort((a, b) => a.v - b.v || a.note - b.note)
  return entries.map((e) => e.text).join('，')
}

export function ChapterView({
  bookNo,
  chapterNo,
  highlights = [],
  ohIndex,
  active = true,
  onSelectingChange,
  onScrubApi,
}: {
  bookNo: number
  chapterNo: number
  /** Combined highlight list — verses to tint and / or notes to expand+tint. */
  highlights?: HlItem[]
  /** Index (in the book outline) of the heading to scroll to + tint — from a
   * ?oh= link on the outline page. Index, not anchor, so two entries sharing a
   * verse target only the clicked one. */
  ohIndex?: number
  /** Carousel panels render three chapters; only the centred (active) one
   * responds to verse taps, shows the selection bar, and runs the oh-scroll. */
  active?: boolean
  /** Reports whether the active panel has a verse selection, so the pager can
   * pause the swipe gesture while selecting. */
  onSelectingChange?: (selecting: boolean) => void
  /** Hands the pager a way to jump this panel to a verse — the rail lives up
   * there so it can flip to the next chapter mid-swipe, but only this panel
   * knows its own scroll container. */
  onScrubApi?: (scrub: ((verse: number | null) => void) | null) => void
}) {
  const { data, error } = useBible(bookNo)
  const { data: outline } = useOutline(bookNo)
  const [showOutline] = useLocalStorage('rcv/show-outline', true)
  const [showEnglish] = useLocalStorage('rcv/show-english', false)
  const [showNotes] = useLocalStorage('rcv/show-notes', true)
  const [showRefs] = useLocalStorage('rcv/show-crossrefs', true)
  const [citeFormat] = useLocalStorage<CiteFormat>('rcv/cite-format', DEFAULT_CITE_FORMAT)
  const [citePosition] = useLocalStorage<CitePosition>('rcv/cite-position', DEFAULT_CITE_POSITION)
  const [citeTemplate] = useLocalStorage('rcv/cite-template', DEFAULT_CITE_TEMPLATE)
  const [copyLang] = useLocalStorage<CopyLang>('rcv/copy-lang', DEFAULT_COPY_LANG)
  const { data: bibleEn } = useBibleEn(showEnglish ? bookNo : null)
  const { data: annotations } = useAnnotations(showNotes ? bookNo : null)
  const { data: crossRefs } = useCrossRefs(showRefs ? bookNo : null)
  const enChapter = showEnglish ? findChapter(bibleEn, bookNo, chapterNo) : null
  const chapter = findChapter(data, bookNo, chapterNo)
  // The notes are a flat `book.chapter.verse` map, so gather this
  // chapter's notes once (keyed by verse) instead of re-looking-up per row.
  const chapterNotes = useMemo(() => {
    const m = new Map<number, Annotation[]>()
    if (!showNotes || !annotations || !chapter) return m
    for (const v of chapter.verses) {
      const notes = notesForVerse(annotations, bookNo, chapterNo, v.verse)
      if (notes.length) m.set(v.verse, notes)
    }
    return m
  }, [showNotes, annotations, chapter, bookNo, chapterNo])
  const chapterRefs = useMemo(() => {
    const m = new Map<number, CrossRef[]>()
    if (!showRefs || !crossRefs || !chapter) return m
    for (const v of chapter.verses) {
      const refs = crossRefsForVerse(crossRefs, bookNo, chapterNo, v.verse)
      if (refs.length) m.set(v.verse, refs)
    }
    return m
  }, [showRefs, crossRefs, chapter, bookNo, chapterNo])
  // Click-to-expand state — each entry is keyed `${verse}:${noteN}`. Lives in
  // local state because reading-position is ephemeral; navigating away should
  // collapse everything.
  // Pre-compute highlight lookup sets / ranges from the hl URL list, used
  // both to tint verses & notes and to seed the expanded-notes set so a
  // direct link like 「?hl=13,13:1」 lands with the body already open.
  // Verse-tint ranges for THIS chapter. Plain 'verse' items pass through;
  // 'crange' (cross-chapter) items are clipped to the slice that falls inside
  // the chapter being viewed — start chapter highlights startV→end, middle
  // chapters highlight the whole thing, end chapter highlights 1→endV.
  // Infinity as the upper bound just means "to the last verse" (the consumer
  // only does `v.verse <= end`).
  const verseRanges = useMemo(() => {
    const out: { start: number; end: number }[] = []
    for (const h of highlights) {
      if (h.kind === 'verse') {
        out.push({ start: h.start, end: h.end })
      } else if (h.kind === 'crange') {
        if (chapterNo < h.startCh || chapterNo > h.endCh) continue
        out.push({
          start: chapterNo === h.startCh ? h.startV : 1,
          end: chapterNo === h.endCh ? h.endV : Infinity,
        })
      }
    }
    return out
  }, [highlights, chapterNo])
  const noteHighlights = useMemo(() => {
    const s = new Set<string>()
    for (const h of highlights) {
      if (h.kind === 'note') {
        s.add(`${h.verse}:${h.n}`)
      } else if (h.kind === 'noteAll') {
        // 「v:*」 — expand to every note the verse actually has.
        const vNotes = chapterNotes.get(h.verse) ?? []
        for (const n of vNotes) s.add(`${h.verse}:${n.n}`)
      }
    }
    return s
  }, [highlights, chapterNotes])

  const isTouch = useIsTouch()

  // The drawer a tap on a verse opens: its notes and cross-references. Kept in
  // the URL (?sheet=22, ?sheet=22:n3), replacing the entry rather than adding
  // one: going out through a link in it and coming back finds it open where it
  // was, and the back button doesn't step through every verse opened. Only the
  // active panel's — the carousel's neighbours see the same URL.
  const navigate = useNavigate()
  const { sheet: sheetParam } = useSearch({ strict: false }) as { sheet?: string }
  // A link that names a note (?hl=13:1, a 名詞解釋 card) opens the drawer on it —
  // once: on an entry where the drawer was already opened or put away, coming
  // back leaves it as the reader left it. Open from the first render, not set
  // after the page lands, so the page arrives with it already up rather than
  // sliding it in after.
  const hlNoteKey = active ? ([...noteHighlights][0] ?? '') : ''
  const sheetSeen = useLocation({ select: (l) => l.state.sheetSeen === true })
  const hlSheet = hlNoteKey && !sheetParam && !sheetSeen ? hlNoteKey : null
  const sheet = useMemo<VerseSheet | null>(() => {
    if (!active) return null
    if (!sheetParam) {
      if (!hlSheet) return null
      const [v, n] = hlSheet.split(':')
      return { verse: Number(v), focus: `n${n}` }
    }
    const [v, focus] = sheetParam.split(':')
    const verse = Number(v)
    return Number.isInteger(verse) ? { verse, focus: focus || undefined } : null
  }, [active, sheetParam, hlSheet])
  // Opening the drawer adds a history entry, so the back button / edge swipe
  // puts it away before it leaves the page; closing it (✕, a pull down) goes
  // back off that entry. Anything done while it's open — another verse, a
  // marker — replaces the entry instead, or the back button would step through
  // them all. An entry that arrived with the drawer open (a note link, coming
  // back) wasn't pushed by it, so closing that one replaces too.
  const router = useRouter()
  const sheetPushed = useLocation({ select: (l) => l.state.sheetPushed === true })
  const setSheet = useCallback(
    (next: VerseSheet | null, opts?: { replace?: boolean }) => {
      if (!next && sheetPushed && !opts?.replace) {
        router.history.back()
        return
      }
      const push = next != null && !sheetParam && !opts?.replace
      navigate({
        to: '/$bookNo/$chapterNo',
        params: { bookNo, chapterNo },
        search: (prev) => ({
          ...prev,
          sheet: next ? (next.focus ? `${next.verse}:${next.focus}` : String(next.verse)) : undefined,
        }),
        state: (prev) => ({ ...prev, sheetSeen: true, sheetPushed: push || (next != null && prev.sheetPushed) }),
        replace: !push,
        resetScroll: false,
        // Not a new page: no cross-fade (the router's default), or the drawer
        // opens twice over — the page dissolving into itself, then the slide.
        viewTransition: false,
      })
    },
    [navigate, router, bookNo, chapterNo, sheetParam, sheetPushed],
  )
  const openSheet = useCallback(
    (verse: number, at?: MarkersAt) => {
      const notes = chapterNotes.get(verse) ?? []
      const refs = chapterRefs.get(verse) ?? []
      trackOpenNote(bookNo, chapterNo, verse, notes.length, refs.length)
      // A marker names what it stands for, so the drawer opens on that row.
      setSheet({ verse, focus: at ? markerFocus(at) : undefined })
    },
    [chapterNotes, chapterRefs, bookNo, chapterNo, setSheet],
  )
  // …and written into the URL, so it's remembered like one opened by hand.
  useEffect(() => {
    if (!hlSheet) return
    const [v, n] = hlSheet.split(':')
    // Already open on arrival: written in place, not pushed.
    setSheet({ verse: Number(v), focus: `n${n}` }, { replace: true })
  }, [hlSheet, setSheet])

  // --- 多選經節 -------------------------------------------------------------
  // Hold a verse (or Ctrl/⌘-click it) to start picking; while anything is
  // picked a tap adds or drops a verse instead of opening its drawer, and the
  // floating bar (non-modal, so you can keep tapping) copies / shares them.
  // Dropping the last one is what ends the picking — there's no mode apart
  // from the picks themselves.
  const [selected, setSelected] = useState<Set<number>>(() => new Set())

  const toggleSelect = useCallback((verse: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(verse)) next.delete(verse)
      else next.add(verse)
      return next
    })
  }, [])

  const hasSelection = selected.size > 0

  // True while the user has a live native text selection inside this panel — so
  // a partial-copy drag / long-press doesn't also toggle the whole verse, and
  // the pager pauses the swipe while they drag to select.
  const [textSelecting, setTextSelecting] = useState(false)

  // Clear the picks whenever the chapter changes. (The drawer goes on its own:
  // another chapter's URL carries no ?sheet=.)
  const [shownChapter, setShownChapter] = useState(`${bookNo}/${chapterNo}`)
  if (shownChapter !== `${bookNo}/${chapterNo}`) {
    setShownChapter(`${bookNo}/${chapterNo}`)
    setSelected(new Set())
  }

  /** Which verse the 經節軌 is being held over, or null when it isn't. */
  const [scrubbing, setScrubbing] = useState<number | null>(null)

  // Bring a verse to the top of the panel, matching the gap the ?hl / ?oh jumps
  // land with. Instant, because the rail is dragged and has to track the finger.
  //
  // Also tints the verse the 數字泡泡 is naming, so the bubble and the text agree
  // about where the finger is: the top of the panel is a coarse answer on a
  // chapter whose verses run long, and on the last screenful the scroll stops
  // moving altogether while the bubble keeps counting. null is the lift.
  const scrubTo = useCallback((verse: number | null) => {
    // flushSync so the grey tint is committed to the DOM before we scroll:
    // otherwise the scroll (synchronous) lands this frame and the tint (a React
    // re-render) only the next, so the verse arrives a frame before its colour
    // — a visible flash as you drag. Committing both before the browser paints
    // shows them together.
    flushSync(() => setScrubbing(verse))
    if (verse == null) return
    const panel = panelRef.current
    const el = panel?.querySelector<HTMLElement>(`[data-verse="${verse}"]`)
    if (!panel || !el) return
    panel.scrollTop +=
      el.getBoundingClientRect().top - panel.getBoundingClientRect().top - REVEAL_GAP
  }, [])

  useEffect(() => {
    if (!active) return
    onScrubApi?.(scrubTo)
    // A panel that stops being the active one can't be told the finger lifted,
    // so it clears its own tint on the way out.
    return () => {
      onScrubApi?.(null)
      setScrubbing(null)
    }
  }, [active, onScrubApi, scrubTo])

  // Let the pager pause the swipe while a verse selection OR a text selection is
  // active — or the drawer is up: it's portalled, but React still bubbles its
  // touches up through the pager, so a sideways swipe on a card would turn the
  // chapter underneath it.
  useEffect(() => {
    onSelectingChange?.(hasSelection || textSelecting || sheet != null)
  }, [hasSelection, textSelecting, sheet, onSelectingChange])

  const book = BOOK_BY_NO.get(bookNo)
  const panelRef = useRef<HTMLDivElement | null>(null)

  // Lay the action bar across the reading column. It is portalled to <body>, so
  // it has no box to inherit — left to itself it would span the window, running
  // under the desktop nav rail and sidebar. Measured onto the element rather
  // than held in state: the position is a consequence of layout, not something
  // the render needs to know, and writing it directly keeps a resize from
  // costing a render. Only one bar (selection or highlight) is ever up, so they
  // share the ref.
  const barRef = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const sync = () => {
      const bar = barRef.current
      if (!bar) return
      const { left, width } = panel.getBoundingClientRect()
      bar.style.left = `${left}px`
      bar.style.width = `${width}px`
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(panel)
    window.addEventListener('resize', sync)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', sync)
    }
  })

  // Track a live native text selection inside this panel (selectionchange is a
  // document-level event, so scope it to nodes within panelRef).
  useEffect(() => {
    if (!active) return
    const onSel = () => {
      const sel = document.getSelection()
      const el = panelRef.current
      const inside =
        !!sel &&
        !sel.isCollapsed &&
        sel.toString().trim().length > 0 &&
        !!el &&
        sel.anchorNode != null &&
        el.contains(sel.anchorNode)
      setTextSelecting(inside)
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [active])

  const scrollRef = useRef<HTMLElement | null>(null)
  const assignScroll = useCallback((el: HTMLElement | null) => {
    scrollRef.current = el
  }, [])
  const ohKey = ohIndex != null ? String(ohIndex) : ''
  // First verse touched by any hl item (verse range OR note ref) — used as
  // the scroll target so the landing position matches what the user clicked.
  const firstHlVerse =
    verseRanges[0]?.start ??
    (highlights.find((h) => h.kind === 'note' || h.kind === 'noteAll') as
      | { verse: number }
      | undefined)?.verse ??
    null

  /** Where the last jump was aimed, so a re-run can tell a reader's move from
   * the page catching up with itself. */
  const lastJump = useRef('')
  useEffect(() => {
    if (!active || !data || (firstHlVerse == null && !ohKey)) return
    // Arriving at a chapter, the panel opens at the top, and gliding from there
    // shows a stretch of blank until the animation catches up. So an arrival
    // lands INSTANTLY, and the smooth glide is kept for the one case that earns
    // it: the reader moving the hl inside the chapter they are already reading
    // (約1:14 → 約1:29), watching the page travel between two verses they can
    // both see. An outline jump (?oh=) is a navigation, never a glide.
    //
    // Keyed on the target and not on the chapter, because this effect runs
    // again when the annotations land — same destination, second pass, since
    // they arrive on their own clock after the chapter's own data. That pass is
    // the page correcting itself now the note cards have taken their room, and
    // it has to be instant too: keyed on the chapter, the first pass spent the
    // signal and the correction inherited the glide, so arriving cross-chapter
    // looked like a jump to the top followed by a long slide down.
    const target = `${bookNo}/${chapterNo}/${firstHlVerse ?? ''}/${ohKey}`
    const readerMoved =
      lastJump.current !== '' &&
      lastJump.current !== target &&
      lastJump.current.startsWith(`${bookNo}/${chapterNo}/`)
    lastJump.current = target
    const behavior: ScrollBehavior = readerMoved && !ohKey ? 'smooth' : 'instant'
    // Defer one frame so this runs after the layout has settled.
    const id = requestAnimationFrame(() => {
      if (!scrollRef.current) return
      // Named, so it goes to the top even if it was already on screen.
      revealInScroll(scrollRef.current, { align: 'top', behavior })
    })
    return () => cancelAnimationFrame(id)
  }, [active, data, bookNo, chapterNo, firstHlVerse, ohKey])

  // A verse/heading-focused view (?hl / ?oh) is transient: ScrollBody neither
  // restores into it nor records it, so the jump lands on the verse and the
  // plain reading position underneath is left alone. (Only ever true for the
  // active panel — the neighbours get no hl/oh; they restore-only instead, so a
  // swipe back reveals them already at the reader's last position.)
  const isJumpView = ohIndex != null || firstHlVerse != null


  // A tap toggles the verse. The page normally stays put — moving the tapped
  // verse out from under the finger is worse than the bar sitting near it — but
  // a verse clipped by the top edge, or hidden under the selection bar that
  // appears at the bottom, is the very thing you just selected. So, once the bar
  // has rendered, bring the added verse fully between the top edge and the bar
  // if it isn't; a verse already in view doesn't move. A verse taller than that
  // gap shows its start.
  const selectVerse = (verse: number) => {
    const adding = !selected.has(verse)
    toggleSelect(verse)
    if (!adding) return
    requestAnimationFrame(() => {
      const panel = panelRef.current
      const el = panel?.querySelector<HTMLElement>(`[data-verse="${verse}"]`)
      if (!panel || !el) return
      const bar = document.querySelector<HTMLElement>('[data-action-bar]')
      const r = el.getBoundingClientRect()
      const top = panel.getBoundingClientRect().top + REVEAL_GAP
      const bottom = (bar?.getBoundingClientRect().top ?? panel.getBoundingClientRect().bottom) - REVEAL_GAP
      const delta = r.top < top ? r.top - top : r.bottom > bottom ? r.bottom - bottom : 0
      if (delta !== 0) panel.scrollTo({ top: panel.scrollTop + delta, behavior: 'smooth' })
    })
  }

  // Holding a verse picks it (see versePress). Up here with the other hooks;
  // what it calls is defined below, by the time a hold can fire.
  const bindHold = useLongPress<number>((verse) => {
    if (!selected.has(verse)) selectVerse(verse)
  })

  if (error) {
    return <p className="p-8 text-sm text-destructive">資料載入失敗：{error}</p>
  }
  if (!data) {
    return <p className="p-8 text-sm text-muted-foreground">載入中…</p>
  }
  if (!book) {
    return <p className="p-8 text-sm text-muted-foreground">找不到書卷</p>
  }

  const outlineMap = showOutline
    ? chapterOutlineByAnchor(outline, bookNo, chapterNo)
    : new Map<string, { entry: OutlineEntry; idx: number }[]>()

  // A tap opens the verse's drawer — or, while verses are picked, adds or drops
  // it. Holding a verse (or Ctrl/⌘-clicking it) is how picking starts. On the
  // phone the hold takes over from the system's long-press text selection; on
  // the desktop a drag still selects text, and the click that ends the drag is
  // left alone so it doesn't also act on the verse.
  const versePress = (verse: number): React.ComponentProps<'div'> =>
    !active
      ? {}
      : {
          ...bindHold(verse),
          onClick: (e) => {
            const sel = document.getSelection()
            if (textSelecting || (sel != null && !sel.isCollapsed && sel.toString().trim().length > 0))
              return
            if (hasSelection || e.metaKey || e.ctrlKey) selectVerse(verse)
            else openSheet(verse)
          },
        }

  // A native (Ctrl/⌘-C or long-press) copy of a text selection emits our own
  // citation format instead of the raw HTML: one line per verse or note, the
  // selected words quoted in 『』/"" with the reference. When only part of a verse
  // is taken the ref gains a 上/中/下 segment marker (prefix / middle / suffix);
  // notes carry no such marker, only 註N (cross-refs 串a). A verse split by a mid-verse heading
  // spans several data-verse rows, so its portion is accumulated by verse number
  // and compared against the full verse.text. Verse numbers / footnote markers
  // are user-select:none, so they stay out, and a selection that touches none of a
  // verse, note or cross-ref card falls through to the browser's
  // plain copy. The action-bar copy uses clipboard.writeText and never fires this.
  const handleCopy = (e: React.ClipboardEvent) => {
    const sel = window.getSelection()
    const panel = panelRef.current
    if (
      !sel ||
      sel.isCollapsed ||
      !panel ||
      sel.anchorNode == null ||
      !panel.contains(sel.anchorNode)
    ) {
      return
    }
    const whole = sel.toString().trim()
    if (!whole) return
    const range = sel.getRangeAt(0)
    const isEn = /[A-Za-z]/.test(whole) && !/[\u4e00-\u9fff]/.test(whole)

    const cleanText = (frag: DocumentFragment): string => {
      const div = document.createElement('div')
      div.appendChild(frag)
      div.querySelectorAll('.select-none').forEach((n) => n.remove())
      return (div.textContent ?? '').replace(/\s+/g, ' ').trim()
    }

    // Walk the marked elements in document order so the emitted lines read in
    // the same order as the page: verse, then whatever notes were opened under it.
    const byVerse = new Map<number, string>()
    const byNote = new Map<string, string>()
    const order: string[] = []
    panel.querySelectorAll<HTMLElement>('[data-verse],[data-note],[data-crossref]').forEach((el) => {
      if (!range.intersectsNode(el)) return
      const nr = document.createRange()
      nr.selectNodeContents(el)
      const inter = range.cloneRange()
      if (inter.compareBoundaryPoints(Range.START_TO_START, nr) < 0) {
        inter.setStart(nr.startContainer, nr.startOffset)
      }
      if (inter.compareBoundaryPoints(Range.END_TO_END, nr) > 0) {
        inter.setEnd(nr.endContainer, nr.endOffset)
      }
      const portion = cleanText(inter.cloneContents())
      if (!portion) return
      const refAttr = el.getAttribute('data-crossref')
      const noteAttr = el.getAttribute('data-note')
      if (refAttr) {
        const key = `r${refAttr}`
        if (!byNote.has(key)) order.push(key)
        byNote.set(key, (byNote.get(key) ?? '') + portion)
      } else if (noteAttr) {
        const key = `n${noteAttr}`
        if (!byNote.has(key)) order.push(key)
        byNote.set(key, (byNote.get(key) ?? '') + portion)
      } else {
        const verse = Number(el.getAttribute('data-verse'))
        const key = `v${verse}`
        if (!byVerse.has(verse)) order.push(key)
        byVerse.set(verse, (byVerse.get(verse) ?? '') + portion)
      }
    })
    if (order.length === 0) return

    const norm = (s: string) => s.replace(/\s+/g, '')
    const lines = order.map((key) => {
      if (key.startsWith('n') || key.startsWith('r')) {
        const [verseStr, nStr] = key.slice(1).split(':')
        const kind = key.startsWith('n') ? '註' : '串'
        const label = `${formatVerseRef(bookNo, chapterNo, Number(verseStr), citeFormat)}${kind}${nStr}`
        return formatCitation(label, byNote.get(key) ?? '', citePosition, ['『', '』'], '', citeTemplate)
      }
      const verse = Number(key.slice(1))
      const portion = byVerse.get(verse) ?? ''
      if (isEn) {
        const abbr = BOOK_ABBREV_EN[bookNo] ?? ''
        return formatCitation(`${abbr} ${chapterNo}:${verse}`, portion, citePosition, ['"', '"'], ' ', citeTemplate)
      }
      // The portion comes off the page, so it is in whichever script is showing.
      const full = norm(displayText(chapter?.verses.find((x) => x.verse === verse)?.text ?? ''))
      const p = norm(portion)
      // Which slice of the verse was taken → 上 (prefix) / 下 (suffix) / 中 (middle);
      // no marker when the whole verse (or an unmatched fragment) is selected.
      let segMark = ''
      if (p && full && p !== full) {
        if (full.startsWith(p)) segMark = '上'
        else if (full.endsWith(p)) segMark = '下'
        else if (full.includes(p)) segMark = '中'
      }
      const label = formatVerseRef(bookNo, chapterNo, verse, citeFormat) + segMark
      return formatCitation(label, portion, citePosition, ['『', '』'], '', citeTemplate)
    })

    e.clipboardData.setData('text/plain', displayText(lines.join('\n')))
    trackCopy('chapter', 'text_selection', lines.length)
    e.preventDefault()
  }

  // en / both only apply with English loaded; otherwise force 中文.
  const copyLangEff: CopyLang = showEnglish ? copyLang : 'zh'
  // Shared by the blue selection bar (verseSet=selected) and the yellow hl bar
  // (verseSet=highlighted verses) — same citation format either way.
  const buildCopyText = (verseSet: Set<number>, noteSet: Set<string>) => {
    const sep = copyLangEff === 'both' ? '\n\n' : '\n'
    const parts: string[] = []
    for (const v of chapter?.verses ?? []) {
      if (verseSet.has(v.verse)) {
        const zh = formatCitation(
          formatVerseRef(bookNo, chapterNo, v.verse, citeFormat),
          v.text,
          citePosition,
          ['『', '』'],
          '',
          citeTemplate,
        )
        if (copyLangEff === 'zh') {
          parts.push(zh)
        } else {
          const enText = enChapter?.verses.find((x) => x.verse === v.verse)?.text
          const en = enText
            ? formatCitation(
                `${BOOK_ABBREV_EN[bookNo] ?? ''} ${chapterNo}:${v.verse}`,
                enText,
                citePosition,
                ['"', '"'],
                ' ',
                citeTemplate,
              )
            : ''
          if (copyLangEff === 'en') {
            if (en) parts.push(en)
          } else {
            parts.push(enText ? `${zh}\n${en}` : zh)
          }
        }
      }
      // Notes on this verse (Chinese only), kept in note order.
      if (noteSet.size > 0) {
        const vNotes = chapterNotes.get(v.verse) ?? []
        for (const n of vNotes) {
          if (noteSet.has(`${v.verse}:${n.n}`)) {
            const label = `${formatVerseRef(bookNo, chapterNo, v.verse, citeFormat)}註${n.n}`
            parts.push(formatCitation(label, n.text, citePosition, ['『', '』'], '', citeTemplate))
          }
        }
      }
    }
    return parts.filter(Boolean).join(sep)
  }
  const selectedText = () => displayText(buildCopyText(selected, new Set()))

  const exitSelection = () => setSelected(new Set())

  const copySelected = async () => {
    const text = selectedText()
    if (text) {
      trackCopy('chapter', 'copy', selected.size)
      try {
        await navigator.clipboard.writeText(text)
      } catch {
        /* clipboard denied */
      }
    }
    exitSelection()
  }

  const shareSelected = async () => {
    const text = selectedText()
    if (!text) return
    trackCopy('chapter', 'share', selected.size)
    try {
      if (navigator.share) await navigator.share({ text })
      else await navigator.clipboard.writeText(text)
      exitSelection() // only dismiss after a completed share — keep the
      // selection if the user backs out of the share sheet.
    } catch {
      /* cancelled / denied — leave the selection so they can retry */
    }
  }

  // Yellow (?hl=) action bar: the verses / notes the URL is tinting. Only shown
  // when there's no manual (blue) selection.
  const hlVerseSet = new Set<number>()
  for (const v of chapter?.verses ?? []) {
    if (v.verse !== 0 && verseRanges.some((r) => v.verse >= r.start && v.verse <= r.end)) {
      hlVerseSet.add(v.verse)
    }
  }
  const hlNoteSet = noteHighlights
  const hlActive = active && !hasSelection && (hlVerseSet.size > 0 || hlNoteSet.size > 0)
  const hlText = () => displayText(buildCopyText(hlVerseSet, hlNoteSet))
  // ✕ removes the highlight by stripping ?hl= from the URL — so re-clicking the
  // same search result re-adds it and re-lights the verse (a local dismiss
  // wouldn't, since the URL never changed). Persist the current scroll first so
  // the restore that fires when hl clears keeps us on the verse instead of
  // jumping back to the old reading position.
  const clearHl = () => {
    rememberScroll(panelRef.current, `/${bookNo}/${chapterNo}`)
    navigate({
      to: '/$bookNo/$chapterNo',
      params: { bookNo, chapterNo },
      // Only the highlight goes; an open verse drawer stays.
      search: (prev) => ({ sheet: prev.sheet }),
      replace: true,
      resetScroll: false,
      viewTransition: false,
    })
  }
  const copyHl = async () => {
    const text = hlText()
    if (text) {
      trackCopy('chapter_highlight', 'copy')
      try {
        await navigator.clipboard.writeText(text)
      } catch {
        /* clipboard denied */
      }
    }
  }
  const shareHl = async () => {
    const text = hlText()
    if (!text) return
    trackCopy('chapter_highlight', 'share')
    try {
      if (navigator.share) await navigator.share({ text })
      else await navigator.clipboard.writeText(text)
    } catch {
      /* cancelled / denied */
    }
  }

  const rows: Row[] = []
  let headingRefDone = false
  if (chapter) {
    for (const v of chapter.verses) {
      const hl = verseRanges.some((r) => v.verse >= r.start && v.verse <= r.end)
      const isFirst = v.verse === firstHlVerse
      const headingsAt = (seg: number) => outlineMap.get(`${v.verse}:${seg}`) ?? []
      const segCount = v.segments?.length ?? 1
      const anyMid =
        segCount > 1 &&
        Array.from({ length: segCount }, (_, s) => s).some((s) => s > 0 && headingsAt(s).length > 0)

      const pushHeading = (e: OutlineEntry, idx: number, key: string) => {
        const isTarget = idx === ohIndex
        const takeRef = isTarget && !headingRefDone
        if (takeRef) headingRefDone = true
        rows.push({
          kind: 'heading',
          entry: e,
          idx,
          tight: rows[rows.length - 1]?.kind === 'heading',
          hl: isTarget,
          ref: takeRef,
          key,
        })
      }

      // English text for this verse (under the LAST segment if split, else the
      // single row). 詩篇 v0 superscriptions don't have an English equivalent
      // in this DB, so the lookup naturally returns undefined and we skip.
      const enVerse = enChapter?.verses.find((x) => x.verse === v.verse)
      const verseNotes = chapterNotes.get(v.verse)

      if (anyMid && v.segments) {
        let off = 0
        const lastSeg = v.segments.length - 1
        v.segments.forEach((segText, s) => {
          headingsAt(s).forEach(({ entry, idx }, i) => pushHeading(entry, idx, `h${v.verse}-${s}-${i}`))
          rows.push({
            kind: 'verse',
            verse: v.verse,
            num: s === 0 && v.verse !== 0 ? v.verse : '',
            text: segText,
            en: s === lastSeg ? enVerse?.text : undefined,
            enMarks: enVerse?.marks,
            marks: sliceMarks(v.marks, off, off + segText.length),
            // A split verse's notes / cross-refs are anchored against the whole
            // verse, so each fragment takes the ones that land inside it.
            notes: sliceNotes(verseNotes, off, off + segText.length),
            refs: sliceCrossRefs(chapterRefs.get(v.verse), off, off + segText.length),
            hl,
            ref: isFirst && s === 0,
            key: `v${v.verse}-${s}`,
          })
          off += segText.length
        })
      } else {
        headingsAt(0).forEach(({ entry, idx }, i) => pushHeading(entry, idx, `h${v.verse}-${i}`))
        rows.push({
          kind: 'verse',
          verse: v.verse,
          num: v.verse === 0 ? '' : v.verse,
          text: v.text,
          en: enVerse?.text,
          enMarks: enVerse?.marks,
          marks: v.marks,
          notes: verseNotes,
          refs: chapterRefs.get(v.verse),
          hl,
          ref: isFirst,
          key: `v${v.verse}`,
        })
      }
    }
  }

  return (
    <>
      {/* One carousel panel: its own vertical scroll. The header / paging /
       * swipe live in the pager above; this is just the chapter body. */}
      <ScrollBody
        ref={panelRef}
        // Its own chapter, not the URL's — the two carousel neighbours are
        // mounted under the middle panel's pathname, so each must name its own
        // key or they'd all read/write the same slot.
        restoreKey={`/${bookNo}/${chapterNo}`}
        paused={isJumpView}
        restoreOnly={!active}
        onCopy={handleCopy}
        className="h-full overscroll-y-contain [overflow-anchor:none]"
      >
      <article
        className={cn(
          // Extra bottom room while a bar is up, so the last verses can still
          // scroll clear of it: the bar's own height (h-13 = 3.25rem) on top of
          // the breathing room the page already has. Spelled out at both sizes
          // because the base py differs (py-6 / md:py-10) — and because an
          // unprefixed pb would lose to md:py-10, media queries coming later in
          // the sheet, which left the desktop bar sitting on the last verses.
          // The transition stays defined and only the duration toggles:
          // instant (duration-0) when it appears so the scroll-to-centre has
          // room right away, but eased (duration-300) when it collapses so the
          // margin shrinks smoothly on exit.
          'mx-auto max-w-3xl px-4 py-6 transition-[padding-bottom] md:px-8 md:py-10',
          // Clear of the verse rail, which floats over this edge on touch.
          isTouch && 'pr-6',
          hasSelection || hlActive
            ? 'pb-[calc(1.5rem+3.25rem)] duration-0 md:pb-[calc(2.5rem+3.25rem)]'
            : 'duration-300',
        )}
      >
        {/* TODO: 展開/收起所有註釋 — toggleAll + allExpanded are wired up
         * and ready (see useMemo above); UI is hidden until we decide on a
         * better entry point than a top-right text button. */}
        {chapter ? (
        <div className="grid grid-cols-[minmax(1.3125em,auto)_1fr] gap-x-2 gap-y-2.5 font-serif text-[length:var(--reading-fs,1rem)]">
          {rows.map((r) =>
            r.kind === 'heading' ? (
              <OutlineHeading
                key={r.key}
                entry={r.entry}
                entryIdx={r.idx}
                tight={r.tight}
                highlight={r.hl}
                innerRef={r.ref ? assignScroll : undefined}
                bookNo={bookNo}
              />
            ) : (
              <Fragment key={r.key}>
                <span
                  ref={r.ref ? assignScroll : undefined}
                  {...versePress(r.verse)}
                  // At 0.75em the number needs a line-height of 1.75 / 0.75 ≈
                  // 2.333 to make a line box the same height as the verse text's
                  // first line (1em × leading-[1.75] = 1.75em), so the digit
                  // sits centred against it — no manual top nudge. Update both if
                  // the body line-height changes.
                  className="text-right text-[0.75em] leading-[2.333] font-sans tabular-nums text-muted-foreground select-none"
                >
                  {/* The tint goes on the digits, not on this cell: the cell is
                    * a grid item whose area is the whole row, and a row holding
                    * open cards is tall — painting it drew a band the height of
                    * everything below.
                    *
                    * The chip is drawn as a ring, not as padding. Padding needed
                    * a matching -mx-1 to keep the digits from moving when the
                    * tint appeared, and that pair — padding plus a negative
                    * margin, on an inline box inside a right-aligned track — is
                    * where the phone and the desktop stopped agreeing: measured
                    * off a screenshot, the left 4px simply wasn't drawn, so the
                    * digits sat off-centre in their own chip. A ring is painted
                    * outward from the border box and joins no layout at all, so
                    * there is nothing left to disagree about — and in Chrome it
                    * covers the same pixels the padded one did. The ring's width
                    * is added to the corner radius, hence the smaller one. */}
                  <span
                    className={cn(
                      'rounded-xs',
                      // The rail's tint yields to both of the others: gold and
                      // the selection each say something that outlasts the drag,
                      // and this only says where the finger is.
                      scrubbing === r.verse &&
                        !r.hl &&
                        !selected.has(r.verse) &&
                        'bg-muted text-foreground ring-4 ring-muted',
                    )}
                  >
                    {r.num}
                  </span>
                </span>
                {/* No select-none here: the verse text is natively selectable so
                 * the user can drag / long-press to copy just part of it. */}
                <div
                  {...versePress(r.verse)}
                  // On the phone a hold picks the verse, so it mustn't also
                  // start the system's text selection or its menu.
                  className={cn(isTouch && 'select-none [-webkit-touch-callout:none]')}
                >
                  {/* One continuous tint over the verse + its English, like the
                   * search results: blue when picked, gold when a link pointed
                   * here (?hl=), the blue winning.
                   * data-verse sits here, not on the row: it marks what counts
                   * as verse text for handleCopy, so selecting inside the note /
                   * cross-ref cards below copies plainly instead of coming out
                   * dressed as a verse citation. */}
                  <div
                    data-verse={r.verse}
                    className={cn(
                      'rounded px-1 -mx-1',
                      // Edge to edge like the search results, taking the verse
                      // number with it; clipped to the verse box plus 3px each
                      // way — so it stays off the cards open below, and two
                      // verses picked one after the other keep a thin strip of
                      // page between them (gap-y-2.5 less 2 × 3px), as there.
                      selected.has(r.verse) && [PICKED_TINT_CLS, '[clip-path:inset(-3px_-100vmax)]'],
                      // A verse a link pointed at, the same band in gold (the
                      // selection's blue wins where a verse is both).
                      r.hl && !selected.has(r.verse) && [LINKED_TINT_CLS, '[clip-path:inset(-3px_-100vmax)]'],
                    )}
                  >
                    <p className="px-1 -mx-1 font-normal leading-[1.75] text-scripture">
                      {renderMarkedText(r.text, r.marks, r.notes, r.refs, (at) =>
                        // While picking, a marker is just part of the verse.
                        hasSelection ? selectVerse(r.verse) : openSheet(r.verse, at),
                      )}
                    </p>
                    {r.en && (
                      <p className="mt-0.5 font-sans text-[0.9375em] leading-[1.625] text-muted-foreground">{renderMarkedText(r.en, r.enMarks)}</p>
                    )}
                  </div>
                </div>
              </Fragment>
            ),
          )}
        </div>
        ) : (
          <div className="rounded-md border border-dashed border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
            {book.name} 第 {chapterNo} 章 — 資料尚未爬取
          </div>
        )}
      </article>
      </ScrollBody>

      {/* Non-modal selection card (no overlay) so the verses behind it stay
       * tappable and you can keep adding to the selection. Portalled to <body>
       * so it escapes the carousel track's transform / overflow-clip — a fixed
       * child of a transformed element is positioned (and clipped) by it, not
       * the viewport. Only the active panel owns it. */}
      {active &&
        hasSelection &&
        createPortal(
          <div
            ref={barRef}
            data-action-bar
            className={FLOATING_ACTION_BAR_CLS}
          >
          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted-foreground">
            <span
              aria-hidden
              className="size-3 shrink-0 rounded-sm bg-blue-500/14 dark:bg-blue-400/18"
            />
            <span className="truncate">
              已選 {selected.size} 節：{summarizeSelection(selected, new Set())}
            </span>
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={shareSelected}
              className={ACTION_BAR_BTN}
            >
              分享
            </button>
            <button
              type="button"
              onClick={copySelected}
              className={ACTION_BAR_BTN_PRIMARY}
            >
              複製
            </button>
            <button
              type="button"
              onClick={exitSelection}
              aria-label="取消"
              className={ACTION_BAR_BTN_GHOST}
            >
              <X className="size-4" />
            </button>
          </div>
        </div>,
          document.body,
        )}

      {/* Yellow (?hl=) action bar — copy/share what you jumped to; X removes the
       * tint (locally, without touching the URL). Hidden once a manual (blue)
       * selection begins. The gold swatch signals it's the highlight, not a
       * selection. */}
      {hlActive &&
        createPortal(
          <div
            ref={barRef}
            data-action-bar
            className={FLOATING_ACTION_BAR_CLS}
          >
          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted-foreground">
            {/* The gold swatch signals it's the highlight, not a selection —
              * the same shape the selection bar uses, in its own colour. */}
            <span aria-hidden className="size-3 shrink-0 rounded-sm bg-highlight/25" />
            <span className="truncate">
              已標示 {hlVerseSet.size > 0 ? `${hlVerseSet.size} 節` : `${hlNoteSet.size} 註`}：
              {summarizeSelection(hlVerseSet, hlNoteSet)}
            </span>
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={shareHl}
              className={ACTION_BAR_BTN}
            >
              分享
            </button>
            <button
              type="button"
              onClick={copyHl}
              className={ACTION_BAR_BTN_PRIMARY}
            >
              複製
            </button>
            <button
              type="button"
              onClick={clearHl}
              aria-label="移除標示"
              className={ACTION_BAR_BTN_GHOST}
            >
              <X className="size-4" />
            </button>
          </div>
        </div>,
          document.body,
        )}

      {active && (
        <VerseNotesDrawer
          sheet={sheet}
          onSheetChange={setSheet}
          bookNo={bookNo}
          chapterNo={chapterNo}
          verseBundle={(n) => ({
            verseData: chapter?.verses.find((v) => v.verse === n),
            verseEn: enChapter?.verses.find((v) => v.verse === n),
            notes: chapterNotes.get(n) ?? [],
            refs: chapterRefs.get(n) ?? [],
          })}
          highlighted={noteHighlights}
          onClearHighlight={clearHl}
          verses={chapter?.verses.map((v) => v.verse) ?? []}
        />
      )}
    </>
  )
}
