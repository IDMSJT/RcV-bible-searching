import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/** Vertical room each label gets on the rail. Big enough to stay legible and to
 * keep the drag from feeling twitchy. */
const RAIL_SLOT = 20

/** Grab-only padding above the first mark and below the last, so the ends are
 * easy to reach — a drag there clamps to the first / last verse. */
const PAD = 12

/** One stop on the rail: `id` is what the page is told to jump to, `label` what
 * is printed on the rail and shown in the bubble. */
export type RailItem = { id: number; label: string }

/**
 * The verse rail down the right edge — 經節軌 — in the manner of a phone contact
 * list's A–Z index: drag it to run through the chapter, release to land. Only
 * the labels are spaced out; the drag itself maps continuously over every
 * verse, so a chapter can be scrubbed as finely as it has verses.
 *
 * The number that follows a held finger is the 數字泡泡, below. Not a preview:
 * that word is taken here by the list of verses a citation opens.
 *
 * Its height follows the chapter's length rather than the screen's — a short
 * chapter gets a short rail — with the label spacing widening as needed to keep
 * the whole thing inside the reading area. */
export function VerseRail({
  items,
  thin = false,
  onScrub,
  areaRef,
}: {
  items: RailItem[]
  /** Print only every 5th / 10th / … label when there are too many to fit —
   * for verses, whose ids are the verse numbers. Off, every item is printed:
   * the outline's few headings are all worth a label. */
  thin?: boolean
  /** The reading surface the bubble centres on. Portalled to the body, the
   * bubble would otherwise sit in the middle of the *window* — which on a
   * tablet is the sidebar, since the reading column is only the right of it. */
  areaRef?: React.RefObject<HTMLElement | null>
  /** Runs on press and on every move, so the page tracks the finger — then once
   * with null when the finger lifts, which is the page's cue to drop whatever
   * it was showing only for the duration of the drag. */
  onScrub: (id: number | null) => void
}) {
  const railRef = useRef<HTMLDivElement | null>(null)
  const marksRef = useRef<HTMLDivElement | null>(null)
  const [held, setHeld] = useState<string | null>(null)
  const [heldX, setHeldX] = useState<number | null>(null)
  const [budget, setBudget] = useState(() => window.innerHeight * 0.62)

  useEffect(() => {
    const onResize = () => setBudget(window.innerHeight * 0.62)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const marks = useMemo(() => {
    if (!thin) return items
    const last = items[items.length - 1]
    for (const step of [5, 10, 20, 25, 50]) {
      const out = items.filter((v, i) => i === 0 || v.id % step === 0 || v === last)
      if (out.length * RAIL_SLOT <= budget) return out
    }
    return [items[0], last]
  }, [items, thin, budget])

  const pick = (clientY: number) => {
    // Measure against the marks, not the padded hit area, so a drag in the pad
    // above / below clamps to the first / last verse.
    const el = marksRef.current
    if (!el) return
    const { top, height } = el.getBoundingClientRect()
    const frac = Math.min(1, Math.max(0, (clientY - top) / height))
    const item = items[Math.round(frac * (items.length - 1))]
    if (item == null) return
    const area = areaRef?.current?.getBoundingClientRect()
    setHeldX(area ? area.left + area.width / 2 : null)
    setHeld(item.label)
    onScrub(item.id)
  }

  const release = () => {
    setHeld(null)
    onScrub(null)
  }

  // Portalled to the body: on touch the reading surface sits inside the pager's
  // transformed carousel track, and a transform makes `fixed` resolve against
  // that ancestor instead of the viewport — the rail would land off-screen
  // beside the neighbouring panel. The copy bars are portalled for the same
  // reason.
  return createPortal(
    <>
      {/* 數字泡泡 — which stop the finger is on, while it is held. */}
      {held != null && (
        // The minimum has to clear two digits and their padding, or the bubble
        // still grows by a hair between 9 and 10: at text-lg two tabular digits
        // are about 22px and px-2 adds 16, so 2.5rem covers both and one digit
        // is padded out to match. Three keeps growing, which is right — the
        // psalms have verses past a hundred.
        <div
          style={heldX != null ? { left: heldX } : undefined}
          className="pointer-events-none fixed top-1/2 left-1/2 z-50 flex min-w-10 -translate-x-1/2 -translate-y-1/2 justify-center rounded-lg bg-foreground px-2 py-1.5 font-sans text-lg font-normal text-background shadow-lg tabular-nums"
        >
          {held}
        </div>
      )}
      <div
        ref={railRef}
        data-tip-anchor="verse-rail"
        // Capture keeps the drag on the rail once it starts, so the pager's
        // horizontal swipe can't steal it mid-scrub.
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          pick(e.clientY)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e.clientY)
        }}
        onPointerUp={release}
        onPointerCancel={release}
        style={{ height: marks.length * RAIL_SLOT + PAD * 2 }}
        className="fixed top-1/2 right-0 z-30 flex w-8 -translate-y-1/2 touch-none items-center justify-end select-none"
      >
        {/* The numbers sit in a centred column so PAD of grab-only space is above
          * and below; the look is unchanged. */}
        <div
          ref={marksRef}
          style={{ height: marks.length * RAIL_SLOT }}
          className="flex flex-col items-end justify-between pr-1 font-sans text-[0.6875rem] leading-none font-medium text-muted-foreground/70 tabular-nums"
        >
          {marks.map((m) => (
            <span key={m.id}>{m.label}</span>
          ))}
        </div>
      </div>
    </>,
    document.body,
  )
}
