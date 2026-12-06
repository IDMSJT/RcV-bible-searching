import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { markSeen, useTip, WELCOME } from '@/lib/tips'
import { trackTip } from '@/lib/analytics'
import { cn } from '@/lib/utils'

/**
 * The welcome card: what the app is for, on a first visit, in four lines. One
 * button puts it away for good; tapping outside does too.
 */
export function WelcomeCard() {
  const show = useTip(WELCOME)
  useEffect(() => {
    if (show) trackTip(WELCOME, 'shown')
  }, [show])
  if (!show) return null
  const close = () => {
    trackTip(WELCOME, 'done')
    markSeen(WELCOME)
  }
  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30 p-6 animate-in fade-in-0"
      onClick={close}
    >
      <div
        role="dialog"
        aria-labelledby="welcome-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border border-border bg-card p-5 shadow-xl animate-in zoom-in-95"
      >
        <h2 id="welcome-title" className="text-base font-semibold text-foreground">
          歡迎使用恢復本聖經查詢
        </h2>
        <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted-foreground">
          {[
            ['閱讀', '左右滑動換章；點一節經文，看它的註解和串珠'],
            ['選取', '長按經文可以選取幾節，一起複製或分享'],
            ['搜尋', '查經節或關鍵字，打錯字也找得到'],
            ['綱要', '貼上或拍下綱要，經文自動帶出來'],
          ].map(([head, body]) => (
            <li key={head} className="flex gap-3">
              <span className="w-8 shrink-0 font-medium text-primary">{head}</span>
              <span>{body}</span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={close}
          className="mt-5 w-full rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          開始讀經
        </button>
      </div>
    </div>,
    document.body,
  )
}

/**
 * A one-time bubble beside the thing it explains, found by `anchor` (a CSS
 * selector) — the verse rail, say. Points at it with a small arrow; goes away
 * for good at the first tap anywhere, which is usually the reader trying it.
 */
export function FloatingTip({
  id,
  anchor,
  side = 'left',
  ready = true,
  children,
}: {
  id: string
  anchor: string
  side?: 'left' | 'top' | 'bottom'
  ready?: boolean
  children: ReactNode
}) {
  // A moment after the page settles, not the instant it mounts.
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!ready) return
    const t = window.setTimeout(() => setSettled(true), 800)
    return () => window.clearTimeout(t)
  }, [ready])
  const show = useTip(id, ready && settled)
  const [box, setBox] = useState<DOMRect | null>(null)

  useLayoutEffect(() => {
    if (!show) return
    const measure = () => setBox(document.querySelector(anchor)?.getBoundingClientRect() ?? null)
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [show, anchor])

  useEffect(() => {
    if (!show) return
    trackTip(id, 'shown')
    // Any tap dismisses it — the first a beat later, so the tap that brought
    // the page up doesn't take the tip with it.
    const dismiss = () => markSeen(id)
    const t = window.setTimeout(() => window.addEventListener('pointerdown', dismiss, { once: true }), 300)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('pointerdown', dismiss)
    }
  }, [show, id])

  if (!show || !box) return null
  const GAP = 10
  const style: React.CSSProperties =
    side === 'left'
      ? { top: box.top + box.height / 2, right: window.innerWidth - box.left + GAP, transform: 'translateY(-50%)' }
      : side === 'top'
        ? { bottom: window.innerHeight - box.top + GAP, left: box.left + box.width / 2, transform: 'translateX(-50%)' }
        : { top: box.bottom + GAP, left: box.left + box.width / 2, transform: 'translateX(-50%)' }
  return createPortal(
    <div
      role="status"
      style={style}
      className="pointer-events-none fixed z-[65] max-w-56 rounded-lg bg-foreground px-3 py-2 text-sm leading-snug text-background shadow-lg animate-in fade-in-0"
    >
      {children}
      {/* The arrow, on the side facing what the tip is about. */}
      <span
        aria-hidden
        className={cn(
          'absolute size-2.5 rotate-45 bg-foreground',
          side === 'left' && 'top-1/2 -right-1 -translate-y-1/2',
          side === 'top' && '-bottom-1 left-1/2 -translate-x-1/2',
          side === 'bottom' && '-top-1 left-1/2 -translate-x-1/2',
        )}
      />
    </div>,
    document.body,
  )
}

/**
 * A one-time hint in the flow of a panel — under the search field, at the top
 * of a drawer's list — with its own ✕.
 */
export function InlineTip({
  id,
  ready = true,
  className,
  children,
}: {
  id: string
  ready?: boolean
  className?: string
  children: ReactNode
}) {
  const show = useTip(id, ready)
  useEffect(() => {
    if (show) trackTip(id, 'shown')
  }, [show, id])
  if (!show) return null
  return (
    <div
      role="note"
      className={cn(
        'flex items-start gap-2 rounded-md bg-primary/10 px-3 py-2 font-sans text-sm leading-relaxed text-foreground/90',
        className,
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      <button
        type="button"
        aria-label="知道了"
        onClick={() => {
          trackTip(id, 'done')
          markSeen(id)
        }}
        className="-mr-1 shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}
