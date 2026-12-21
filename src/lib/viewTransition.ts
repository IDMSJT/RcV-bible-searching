/**
 * The page cross-fade under way, if any (main.tsx notes each one it starts).
 *
 * While a view transition runs, the screen shows the browser's still pictures
 * of the old page and the new, not the live page. Anything that starts moving
 * in that window — a drawer sliding in as the page arrives — is seen once in
 * the picture and again, half-way through, when the live page comes back. So
 * such a thing waits for the fade to end.
 */
let current: ViewTransition | null = null

export function noteViewTransition(t: ViewTransition): void {
  current = t
  const clear = () => {
    if (current === t) current = null
  }
  t.finished.then(clear, clear)
}

/** Run `fn` once no page cross-fade is running (now, if none is). Returns a
 * function that cancels it if it hasn't run yet. */
export function afterViewTransition(fn: () => void): () => void {
  let cancelled = false
  if (!current) {
    fn()
    return () => {}
  }
  const run = () => {
    if (!cancelled) fn()
  }
  current.finished.then(run, run)
  return () => {
    cancelled = true
  }
}
