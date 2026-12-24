/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

/** Injected by vite (define) — `major.minor.<git commit count>`. */
declare const __APP_VERSION__: string

/** Content hashes of the data files — see vite/bibleData.ts. */
declare module 'virtual:bible-data' {
  /** Length of one hash; a split file's 66 are strung together in book order. */
  export const HASH_LEN: number
  export const versions: Record<
    | 'verse'
    | 'verse_en'
    | 'outline'
    | 'annotations'
    | 'crossrefs'
    | 'xrefback'
    | 'backrefs'
    | 'glossary'
    | 'typology',
    string
  >
}

interface Window {
  /** Fetches started by the script in <head>, by address. */
  __preload?: Record<string, Promise<Response>>
}
