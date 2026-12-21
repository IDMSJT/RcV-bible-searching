import { cn } from '@/lib/utils'

/**
 * Shared look for the app's action bars — the row of controls that sits at the
 * foot of a surface (search results, the reading selection, the compose editor
 * and its rendered document).
 *
 * They all wear the search results' frame: a full-width row docked to the
 * bottom edge with its own top rule and a solid background, not a floating pill.
 * Where a bar sits (sticky in a scroll region, fixed over the reading surface,
 * in a column's flow) is the page's own business; this is only the frame.
 */
export const ACTION_BAR_CLS = 'flex h-13 items-center border-t border-border bg-card px-4 text-sm'

/**
 * The reading surface's bars, which are portalled to <body> so they escape the
 * carousel's transform. That also means they can't inherit the reading column's
 * box, and a bar spanning the window would run under the nav rail and the
 * sidebar — so the caller measures the column and sets `left` / `width`; only
 * the vertical placement is here. Above the bottom nav on the phone, at the
 * foot of the column on desktop, where there is no nav.
 */
export const FLOATING_ACTION_BAR_CLS = cn(
  ACTION_BAR_CLS,
  'fixed bottom-[var(--nav-h)] z-40 gap-3 md:bottom-0',
)

/** A picked verse's tint, edge to edge of the panel: a shadow spread sideways
 * past the padding (the box itself isn't under its own shadow, hence the bg,
 * mixed exactly the same so the two meet without a seam). Each place clips it
 * back top and bottom with its own clip-path, to its own height. */
export const PICKED_TINT_CLS =
  'rounded-none bg-blue-500/14 shadow-[0_0_0_100vmax_color-mix(in_oklab,var(--color-blue-500)_14%,transparent)] dark:bg-blue-400/18 dark:shadow-[0_0_0_100vmax_color-mix(in_oklab,var(--color-blue-400)_18%,transparent)]'

/** The same edge-to-edge tint in the jump gold: what a link (?hl=) pointed at.
 * Clipped by each place, as PICKED_TINT_CLS is. */
export const LINKED_TINT_CLS =
  'rounded-none bg-highlight/25 shadow-[0_0_0_100vmax_color-mix(in_oklab,var(--color-highlight)_25%,transparent)]'

/** A small grey pill — the default action on a bar (分享, 清除, 合併…). */
export const ACTION_BAR_BTN =
  'rounded-md bg-secondary px-2.5 py-1.5 text-xs font-medium text-secondary-foreground transition-all duration-150 hover:bg-secondary/80 active:scale-95'

/** The same pill in the primary colour — the emphasised action (複製, 列印, 完成). */
export const ACTION_BAR_BTN_PRIMARY =
  'rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition-all duration-150 hover:bg-primary/90 active:scale-95'

/** A frameless icon button — the dismiss (X) on a bar. */
export const ACTION_BAR_BTN_GHOST =
  'rounded-md px-1.5 py-1 text-muted-foreground transition-all duration-150 hover:text-foreground active:scale-95'

/** 「還有 N 則」 under a list cut short: the whole row is the button. Pressed,
 * it shrinks a touch onto a rounded tint (one of the ink, so it shows on a
 * card's grey as on the page); the words stay as they are. Its padding sits
 * outside the column (-mx-2), so the words line up with the rows above. */
export const MORE_BTN_CLS =
  '-mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-1.5 text-left font-sans text-xs text-muted-foreground select-none transition-[scale,background-color] duration-200 ease-out active:scale-[0.98] active:bg-foreground/[0.06]'

