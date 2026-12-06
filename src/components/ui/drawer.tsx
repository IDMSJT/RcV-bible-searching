import * as React from "react"
import { Drawer as DrawerPrimitive } from "vaul"

import { cn } from "@/lib/utils"

/** vaul's exit, in ms: how long a closing drawer is still mounted. */
const EXIT_MS = 500

let freeTimer: number | undefined
/**
 * Give the page back the moment a drawer starts to close, not when its exit
 * animation ends.
 *
 * A modal drawer locks the page for as long as it's mounted, and that includes
 * vaul's half-second slide out — long enough to feel like the page froze. Two
 * locks: taps (Radix sets pointer-events: none on <body>; the stylesheet lifts
 * it while a drawer's state is closed, see index.css) and scrolling
 * (react-remove-scroll cancels every touchmove / wheel that reaches the
 * document from outside the drawer). For the second, the page's own scroll
 * gestures are stopped at #root for the length of the exit — after React has
 * seen them there, before the lock can — so the browser goes on to scroll.
 */
function freePageWhileClosing() {
  const root = document.getElementById("root")
  if (!root) return
  const pass = (e: Event) => e.stopPropagation()
  window.clearTimeout(freeTimer)
  for (const type of ["touchmove", "wheel"]) root.addEventListener(type, pass, { passive: true })
  freeTimer = window.setTimeout(() => {
    for (const type of ["touchmove", "wheel"]) root.removeEventListener(type, pass)
  }, EXIT_MS + 50)
}

/** How near the screen's side a touch must start to be the phone's own swipe
 * back — the same strip the reading carousel leaves alone (useCarousel). */
const EDGE = 24

let edgeTouch = false
const onEdgeStart = (e: TouchEvent) => {
  const x = e.touches[0]?.clientX ?? EDGE
  edgeTouch = x < EDGE || x > window.innerWidth - EDGE
}
const onEdgeMove = (e: TouchEvent) => {
  if (edgeTouch) e.stopPropagation()
}
let edgeUsers = 0
/**
 * Leave a swipe from the screen's side to the phone while a drawer is up.
 *
 * The drawer's scroll lock (react-remove-scroll, listening on the document)
 * cancels every touchmove it doesn't own, and the browser's swipe back is one
 * of them — so with a drawer open the page couldn't be swiped back. A touch
 * that starts at the edge is stopped on the window, in the capture phase,
 * before the lock can see it; nothing in the app pages on an edge touch, and
 * pointer events (vaul's own drag) aren't touched.
 */
function useEdgeSwipeBack(open: boolean | undefined) {
  React.useEffect(() => {
    if (!open) return
    if (edgeUsers++ === 0) {
      window.addEventListener("touchstart", onEdgeStart, { capture: true, passive: true })
      window.addEventListener("touchmove", onEdgeMove, { capture: true, passive: true })
    }
    return () => {
      if (--edgeUsers === 0) {
        window.removeEventListener("touchstart", onEdgeStart, { capture: true })
        window.removeEventListener("touchmove", onEdgeMove, { capture: true })
      }
    }
  }, [open])
}

function Drawer({
  open,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Root>) {
  useEdgeSwipeBack(open)
  // A drawer closed from outside (its open prop) frees the page too, not only
  // one closed from within (onOpenChange).
  const [wasOpen, setWasOpen] = React.useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (wasOpen && !open) freePageWhileClosing()
  }
  return (
    <DrawerPrimitive.Root
      data-slot="drawer"
      open={open}
      onOpenChange={(o) => {
        if (!o) freePageWhileClosing()
        onOpenChange?.(o)
      }}
      {...props}
    />
  )
}

function DrawerTrigger({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Trigger>) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />
}

function DrawerPortal({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Portal>) {
  return <DrawerPrimitive.Portal data-slot="drawer-portal" {...props} />
}

function DrawerClose({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Close>) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />
}

function DrawerOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Overlay>) {
  return (
    <DrawerPrimitive.Overlay
      data-slot="drawer-overlay"
      className={cn(
        "pointer-events-none fixed inset-0 z-50 bg-black/10 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

function DrawerContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Content>) {
  return (
    <DrawerPortal data-slot="drawer-portal">
      <DrawerOverlay />
      <DrawerPrimitive.Content
        data-slot="drawer-content"
        className={cn(
          "group/drawer-content fixed z-50 flex h-auto flex-col border-border bg-popover text-sm text-popover-foreground data-[vaul-drawer-direction=bottom]:inset-x-0 data-[vaul-drawer-direction=bottom]:bottom-0 data-[vaul-drawer-direction=bottom]:border-t data-[vaul-drawer-direction=left]:inset-y-0 data-[vaul-drawer-direction=left]:left-0 data-[vaul-drawer-direction=left]:w-3/4 data-[vaul-drawer-direction=left]:border-r data-[vaul-drawer-direction=right]:inset-y-0 data-[vaul-drawer-direction=right]:right-0 data-[vaul-drawer-direction=right]:w-3/4 data-[vaul-drawer-direction=right]:border-l data-[vaul-drawer-direction=top]:inset-x-0 data-[vaul-drawer-direction=top]:top-0 data-[vaul-drawer-direction=top]:border-b data-[vaul-drawer-direction=left]:sm:max-w-sm data-[vaul-drawer-direction=right]:sm:max-w-sm data-[vaul-drawer-direction=bottom]:overflow-hidden",
          className
        )}
        {...props}
      >
        {children}
      </DrawerPrimitive.Content>
    </DrawerPortal>
  )
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn(
        "flex flex-col gap-0.5 p-4 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-center group-data-[vaul-drawer-direction=top]/drawer-content:text-center md:gap-1.5 md:text-left",
        className
      )}
      {...props}
    />
  )
}

function DrawerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function DrawerTitle({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn("font-medium text-foreground", className)}
      {...props}
    />
  )
}

function DrawerDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
}
