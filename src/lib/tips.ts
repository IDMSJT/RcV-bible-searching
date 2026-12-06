import { useEffect, useSyncExternalStore } from 'react'

/**
 * 使用說明: the welcome card and the one-time tips, and which of them the reader
 * has already seen — kept in localStorage, so each shows once per device.
 * Settings can reset them all (「重新顯示使用說明」).
 *
 * One tip at a time: a tip that wants the screen while another is up waits for
 * a later visit rather than stacking on top of it.
 */

const SEEN_KEY = 'rcv/tips-seen'
export const WELCOME = 'welcome'

const listeners = new Set<() => void>()
let seen: Set<string> = read()
/** The tip on screen right now, if any. */
let showing: string | null = null

function read(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_KEY)
    if (raw) return new Set(JSON.parse(raw) as string[])
  } catch {
    /* storage unavailable or malformed — start fresh */
  }
  // Someone who used the app before the welcome card existed doesn't need it:
  // any setting or reading position of ours already stored says they have.
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith('rcv/') && k !== SEEN_KEY) return new Set([WELCOME])
    }
  } catch {
    /* storage unavailable */
  }
  return new Set()
}

function emit() {
  for (const l of listeners) l()
}

function write() {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]))
  } catch {
    /* storage unavailable — the tip just shows again next time */
  }
}

/** Mark a tip seen: it won't show again on this device. */
export function markSeen(id: string): void {
  if (seen.has(id)) return
  seen = new Set(seen).add(id)
  if (showing === id) showing = null
  write()
  emit()
}

/** Show the welcome card and every tip again (from Settings). */
export function resetTips(): void {
  seen = new Set()
  showing = null
  write()
  emit()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/**
 * Whether tip `id` should be on screen: not seen yet, the welcome card already
 * dealt with (a tip never competes with it), `ready` (the thing it points at is
 * there), and no other tip up. While it shows it holds the screen; it lets go
 * when it's seen or goes away unseen (the page changed), for the next one.
 */
export function useTip(id: string, ready = true): boolean {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => `${seen.has(id)}|${seen.has(WELCOME)}|${showing}`,
  )
  const [isSeen, welcomeDone, current] = snapshot.split('|')
  const show =
    isSeen !== 'true' &&
    ready &&
    (id === WELCOME || welcomeDone === 'true') &&
    (current === 'null' || current === id)
  useEffect(() => {
    if (!show) return
    if (showing === null) {
      showing = id
      emit()
    }
    return () => {
      if (showing === id) {
        showing = null
        emit()
      }
    }
  }, [show, id])
  return show
}
