import { useCallback, useEffect, useRef, type PointerEvent, type MouseEvent } from 'react'

/** How long a press has to be held to count. Long enough that a tap never gets
 * there, short enough that holding doesn't feel like waiting. */
export const LONG_PRESS_MS = 450

/** A finger drifting further than this is scrolling, not holding. */
const SLOP_PX = 8

type Handlers = {
  onPointerDown: (e: PointerEvent) => void
  onPointerMove: (e: PointerEvent) => void
  onPointerUp: () => void
  onPointerCancel: () => void
  onPointerLeave: () => void
  onClickCapture: (e: MouseEvent) => void
  onContextMenu: (e: MouseEvent) => void
}

/**
 * Press-and-hold, with a finger or the mouse. `bind(key)` gives the handlers to
 * spread on one element; `onHold(key)` runs once the press has been held still
 * for LONG_PRESS_MS.
 *
 * The click that ends a hold is swallowed in the capture phase, before it
 * reaches anything inside — the hold already did what the press was for, and
 * the tap underneath it would otherwise act a second time (picking a verse and
 * then unpicking it). The phone's own long-press menu is held off the same way,
 * but only while a hold is under way: a right-click on the desktop still gets
 * the browser's menu.
 *
 * A press that starts inside `[data-no-hold]` is not a hold.
 */
export function useLongPress<K>(onHold: (key: K) => void): (key: K) => Handlers {
  const hold = useRef(onHold)
  useEffect(() => {
    hold.current = onHold
  })
  const press = useRef<{ timer?: number; x: number; y: number; fired: boolean }>({ x: 0, y: 0, fired: false })
  const cancel = useCallback(() => {
    window.clearTimeout(press.current.timer)
    press.current.timer = undefined
  }, [])
  // Nothing is left ticking when the element goes away mid-press.
  useEffect(() => cancel, [cancel])

  return useCallback(
    (key: K): Handlers => ({
      onPointerDown: (e) => {
        if (e.button !== 0) return
        // Something inside that has its own use for a press (a citation, an
        // opened verse) opts out with data-no-hold.
        if ((e.target as Element).closest?.('[data-no-hold]')) return
        cancel()
        press.current = {
          x: e.clientX,
          y: e.clientY,
          fired: false,
          timer: window.setTimeout(() => {
            press.current.timer = undefined
            press.current.fired = true
            navigator.vibrate?.(10)
            hold.current(key)
          }, LONG_PRESS_MS),
        }
      },
      onPointerMove: (e) => {
        const p = press.current
        if (p.timer != null && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP_PX) cancel()
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onClickCapture: (e) => {
        if (!press.current.fired) return
        press.current.fired = false
        e.stopPropagation()
        e.preventDefault()
      },
      onContextMenu: (e) => {
        if (press.current.timer != null || press.current.fired) e.preventDefault()
      },
    }),
    [cancel],
  )
}
