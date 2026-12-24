import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { HASH_LEN, versions } from 'virtual:bible-data'
import { createBookStore, keepOnDevice, type BookStore } from './bookStore'
import type {
  Annotation,
  AnnotationData,
  Bible,
  Chapter,
  CrossRef,
  CrossRefData,
  Outline,
  OutlineEntry,
  Verse,
} from '../types/bible'
import { verseKey } from '../types/bible'

const BOOKS = Array.from({ length: 66 }, (_, i) => i + 1)

/** What to load: a book, several, the whole Bible, or nothing (yet). */
export type Want = number | readonly number[] | 'all' | null
export type Loaded<T> = { data: T | null; error: string | null }

function useStore<T>(store: BookStore<T>, want: Want): Loaded<T> {
  // By value, so a caller can pass a fresh array each render.
  const key = want == null || want === 'all' ? want : [...new Set([want].flat())].sort((a, b) => a - b).join()
  const parts = useMemo(
    () => (key === 'all' ? store.all : key ? key.split(',').map(Number) : null),
    [store, key],
  )
  useEffect(() => {
    if (parts) store.ensure(parts)
  }, [store, parts])
  const ready = useSyncExternalStore(store.subscribe, () => parts != null && store.ready(parts))
  const error = useSyncExternalStore(store.subscribe, () => (parts ? store.error(parts) : null))
  const data = useMemo(() => (ready && parts ? store.view(parts) : null), [store, ready, parts])
  return { data, error }
}

type SplitName = Exclude<keyof typeof versions, 'glossary' | 'typology'>

function bookStore<T>(name: SplitName, merge: (parts: T[]) => T, low = false) {
  return createBookStore<T>({
    parts: BOOKS,
    url: (book) =>
      `${import.meta.env.BASE_URL}data/${name}/${book}.json?v=${versions[name].slice((book - 1) * HASH_LEN, book * HASH_LEN)}`,
    merge,
    low,
  })
}

const mergeBooks = <B, T extends { books: B[] }>(parts: T[]): T => ({
  ...parts[0],
  books: parts.flatMap((p) => p.books),
})
const mergeRefs = <R, T extends { refs: Record<string, R> }>(parts: T[]): T => ({
  ...parts[0],
  refs: Object.assign({}, ...parts.map((p) => p.refs)) as Record<string, R>,
})

function fileStore<T>(name: 'glossary' | 'typology') {
  return createBookStore<T>({
    parts: [0],
    url: () => `${import.meta.env.BASE_URL}${name}.json?v=${versions[name]}`,
    merge: (parts) => parts[0],
    low: true,
  })
}

const stores = {
  verse: bookStore<Bible>('verse', mergeBooks),
  verseEn: bookStore<Bible>('verse_en', mergeBooks),
  outline: bookStore<Outline>('outline', mergeBooks),
  annotations: bookStore<AnnotationData>(
    'annotations',
    (parts) => ({ ...parts[0], notes: Object.assign({}, ...parts.map((p) => p.notes)) }),
    true,
  ),
  crossRefs: bookStore<CrossRefData>('crossrefs', mergeRefs, true),
  xrefBack: bookStore<XrefBack>('xrefback', mergeRefs, true),
  backrefs: bookStore<Backrefs>('backrefs', mergeRefs, true),
  glossary: fileStore<Glossary>('glossary'),
  typology: fileStore<Glossary>('typology'),
}

/**
 * Once what the reader opened is up: the rest of the Bible's text into memory,
 * so a search starts at once, and the other files onto the device for reading
 * offline. English only for readers who show it.
 */
const FILL_DELAY_MS = 3000
let filling = false
async function fillRest() {
  await stores.verse.fill()
  // In dev there's no service worker to answer from what's kept.
  if (!import.meta.env.PROD) return
  const addresses = (s: { all: readonly number[]; url: (part: number) => string }) => s.all.map(s.url)
  const { verseEn, ...rest } = stores
  let english = false
  try {
    english = localStorage.getItem('rcv/show-english') === 'true'
  } catch {
    /* no storage */
  }
  await keepOnDevice(
    [...Object.values(rest).flatMap(addresses), ...(english ? addresses(verseEn) : [])],
    new Set(Object.values(stores).flatMap(addresses)),
  )
}
if (typeof window !== 'undefined' && import.meta.env.MODE !== 'test') {
  stores.verse.subscribe(() => {
    if (filling) return
    const { connection } = navigator as { connection?: { saveData?: boolean } }
    if (connection?.saveData) return
    filling = true
    setTimeout(() => void fillRest().catch(() => {}), FILL_DELAY_MS)
  })
}

export const useBible = (want: Want) => useStore(stores.verse, want)
export const useBibleEn = (want: Want) => useStore(stores.verseEn, want)
export const useOutline = (want: Want) => useStore(stores.outline, want)
export const useAnnotations = (want: Want) => useStore(stores.annotations, want)
export const useCrossRefs = (want: Want) => useStore(stores.crossRefs, want)

/** 名詞解釋: footnotes that explain a word (「意，…」), with the word they explain —
 * built from annotations.json (and the few verses that explain a name themselves)
 * by scripts/build_glossary.py. Refs are [bookNo, chapter, verse, note]; note 0
 * means the verse itself. */
export interface Glossary {
  source: string
  /** `here`: an explanation for a search only, not for other verses' drawers. */
  entries: { term: string; defs: { text: string; refs: [number, number, number, number][]; here?: boolean }[] }[]
}
export const useGlossary = (enabled: boolean) => useStore(stores.glossary, enabled ? 'all' : null)

/** 豫表 / 表徵: footnote sentences saying what a thing typifies (「金表徵神聖的性情」),
 * under the word they're about — built by scripts/build_typology.py, same shape
 * as the glossary. */
export const useTypology = (enabled: boolean) => useStore(stores.typology, enabled ? 'all' : null)

/** 被引用: for each verse (「book.ch.v」), the footnotes elsewhere that cite it,
 * as [bookNo, chapter, verse, note] — built by scripts/build_backrefs.check.ts. */
export interface Backrefs {
  source: string
  refs: Record<string, [number, number, number, number][]>
}
export const useBackrefs = (want: Want) => useStore(stores.backrefs, want)

/** 反向串珠: for each verse, the 串珠 elsewhere that point to it but aren't in
 * its own — [bookNo, chapter, verse, marker, word], the word being what the
 * marker hangs on there. Built by scripts/build_xrefback.check.ts. */
export interface XrefBack {
  source: string
  /** [book, chapter, verse, marker, word, where the word is — only when it isn't
   * its first place in the verse]. */
  refs: Record<string, [number, number, number, string, string, number?][]>
}
export const useXrefBack = (want: Want) => useStore(stores.xrefBack, want)

export function findChapter(
  bible: Bible | null,
  bookNo: number,
  chapterNo: number,
): Chapter | null {
  if (!bible) return null
  const book = bible.books.find((b) => b.bookNo === bookNo)
  if (!book) return null
  return book.chapters.find((c) => c.chapterNo === chapterNo) ?? null
}

/** Walk every verse a ref touches, spanning chapters when startCh ≠ endCh.
 * Each yielded item carries its real chapter so callers can label / look up
 * per-chapter data (English, annotations) against the right chapter rather
 * than assuming the ref's start chapter. Skips verse 0 (詩篇 superscriptions)
 * unless it's explicitly the range start. */
export function* eachVerseInRange(
  bible: Bible | null,
  bookNo: number,
  startCh: number,
  endCh: number,
  verseStart: number,
  verseEnd: number,
): Generator<{ chapterNo: number; verse: Verse }> {
  if (!bible) return
  for (let c = startCh; c <= endCh; c++) {
    const ch = findChapter(bible, bookNo, c)
    if (!ch) continue
    const from = c === startCh ? verseStart : 1
    const to = c === endCh ? verseEnd : Infinity
    for (const v of ch.verses) {
      if (v.verse < from || v.verse > to) continue
      if (v.verse === 0 && from > 0) continue
      yield { chapterNo: c, verse: v }
    }
  }
}

/** Footnotes on one verse, in note order ([] when not loaded or none). */
export function notesForVerse(
  data: AnnotationData | null,
  bookNo: number,
  chapterNo: number,
  verse: number,
): Annotation[] {
  return data?.notes[verseKey(bookNo, chapterNo, verse)] ?? []
}

/** Cross-references (串珠) on one verse, in text order ([] when none). */
export function crossRefsForVerse(
  data: CrossRefData | null,
  bookNo: number,
  chapterNo: number,
  verse: number,
): CrossRef[] {
  return data?.refs[verseKey(bookNo, chapterNo, verse)] ?? []
}

/** Outline entries for a given book + chapter, keyed by `${verse}:${segment}`. */
export function chapterOutlineByAnchor(
  outline: Outline | null,
  bookNo: number,
  chapterNo: number,
): Map<string, { entry: OutlineEntry; idx: number }[]> {
  const map = new Map<string, { entry: OutlineEntry; idx: number }[]>()
  if (!outline) return map
  const book = outline.books.find((b) => b.bookNo === bookNo)
  if (!book) return map
  // Carry each entry's index in the book outline so callers can identify one
  // specific heading even when several share the same verse:segment anchor.
  book.outline.forEach((e, idx) => {
    if (e.anchor.chapter !== chapterNo || e.anchor.verse == null) return
    const key = `${e.anchor.verse}:${e.anchor.segment ?? 0}`
    const list = map.get(key)
    if (list) list.push({ entry: e, idx })
    else map.set(key, [{ entry: e, idx }])
  })
  return map
}
