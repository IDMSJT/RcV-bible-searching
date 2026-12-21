import { useState } from 'react'

/**
 * What a verse's drawer remembers for the way back — where its list was
 * scrolled, which sections and rows were open — kept in sessionStorage under
 * one prefix per verse, so a link out of the drawer and the back button find
 * it as it was. Putting the drawer away forgets the lot (forgetSheet).
 */
export const SHEET_PREFIX = 'rcv/sheet/'

/** The storage key prefix for a verse's drawer. */
export function sheetPrefix(book: number, chapter: number, verse: number): string {
  return `${SHEET_PREFIX}${book}/${chapter}/${verse}/`
}

export function readSheet(key: string): string | null {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeSheet(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value)
  } catch {
    /* storage unavailable */
  }
}

/** Drops everything a verse's drawer remembered. */
export function forgetSheet(prefix: string): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i)
      if (k?.startsWith(prefix)) sessionStorage.removeItem(k)
    }
  } catch {
    /* storage unavailable */
  }
}

/** A set of open things (sections, rows), remembered under `key` when given. */
export function useSheetSet(key: string | undefined): [Set<string>, (update: (prev: Set<string>) => Set<string>) => void] {
  const [set, setSet] = useState<Set<string>>(() => {
    const raw = key ? readSheet(key) : null
    try {
      return new Set(raw ? (JSON.parse(raw) as string[]) : [])
    } catch {
      return new Set()
    }
  })
  const update = (fn: (prev: Set<string>) => Set<string>) =>
    setSet((prev) => {
      const next = fn(prev)
      if (key) writeSheet(key, JSON.stringify([...next]))
      return next
    })
  return [set, update]
}

/** An on / off, remembered under `key` when given. */
export function useSheetFlag(key: string | undefined): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => (key ? readSheet(key) === '1' : false))
  const set = (v: boolean) => {
    setOn(v)
    if (key) writeSheet(key, v ? '1' : '0')
  }
  return [on, set]
}
/** The rows a marker stands for, as a sheet's `focus`: 「1a」 is note 1 and
 * cross-reference a, `n1,ra`. */
export function markerFocus(at: { notes: (string | number)[]; refs: string[] }): string | undefined {
  const keys = [...at.notes.map((n) => `n${n}`), ...at.refs.map((r) => `r${r}`)]
  return keys.length > 0 ? keys.join(',') : undefined
}
