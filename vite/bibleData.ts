import type { Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Serves the Bible data a book at a time, under addresses that change only
 * when the data does.
 *
 * The files in public/ stay whole (scripts/ builds and reads them, and an
 * installed older version still asks for them). From each this makes
 * data/<name>/<book>.json — the same shape, holding one book — and hands the
 * app a table of content hashes, which it puts on the address (?v=…). The
 * service worker can then keep a file for good: a deploy that didn't touch a
 * book doesn't fetch it again.
 *
 * The hash is a query rather than part of the file name so that a page still
 * running the version before a deploy finds its files where they were.
 */

const BOOKS = 66
const SPLIT = {
  verse: 'books',
  verse_en: 'books',
  outline: 'books',
  annotations: 'notes',
  crossrefs: 'refs',
  xrefback: 'refs',
  backrefs: 'refs',
} as const
const WHOLE = ['glossary', 'typology'] as const

type SplitName = keyof typeof SPLIT
const SPLIT_NAMES = Object.keys(SPLIT) as SplitName[]

/** Characters of hash kept. The table strings them together, so it's fixed. */
const HASH_LEN = 6
const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('base64url').slice(0, HASH_LEN)

const ID = 'virtual:bible-data'
const PLACEHOLDER = '<!-- bible-preload -->'

/** One data file cut into 66: entry i is book i + 1. */
export function splitBooks(name: SplitName, whole: Record<string, unknown>): string[] {
  const field = SPLIT[name]
  if (field === 'books') {
    const books = whole.books as { bookNo: number }[]
    return Array.from({ length: BOOKS }, (_, i) =>
      JSON.stringify({ ...whole, books: books.filter((b) => b.bookNo === i + 1) }),
    )
  }
  const parts: Record<string, unknown>[] = Array.from({ length: BOOKS }, () => ({}))
  for (const [key, value] of Object.entries(whole[field] as Record<string, unknown>)) {
    parts[Number(key.slice(0, key.indexOf('.'))) - 1][key] = value
  }
  return parts.map((p) => JSON.stringify({ ...whole, [field]: p }))
}

/**
 * Runs in <head>, before the stylesheets and the app's own script: starts
 * fetching the book about to be read, which the app then picks up
 * (src/data/bookStore.ts). Kept to what every browser parses.
 */
function preloadScript(base: string, versions: Record<string, string>): string {
  const names = JSON.stringify({ verse: versions.verse, outline: versions.outline })
  return `<script>(function(){try{
var base=${JSON.stringify(base)},v=${names},p=location.pathname.slice(base.length),m=/^(\\d+)(\\/|$)/.exec(p);
if(!p){try{m=/^\\/(\\d+)\\//.exec(JSON.parse(localStorage.getItem('rcv/last-chapter')))}catch(e){}m=m||[0,40]}
var n=m&&+m[1];if(!n||n>${BOOKS})return;
var out=window.__preload={};
for(var k in v){var u=base+'data/'+k+'/'+n+'.json?v='+v[k].substr((n-1)*${HASH_LEN},${HASH_LEN});
out[u]=fetch(u,{priority:'high'});out[u].catch(function(){})}
}catch(e){}})()</script>`
}

export function bibleData(): Plugin {
  let publicDir = ''
  let base = '/'
  let building = false

  // Cut again only when the file has changed (dev, when a script rebuilds it).
  const cuts = new Map<SplitName, { mtime: number; books: string[] }>()
  const cut = (name: SplitName): string[] => {
    const file = path.join(publicDir, `${name}.json`)
    const mtime = statSync(file).mtimeMs
    const had = cuts.get(name)
    if (had?.mtime === mtime) return had.books
    const books = splitBooks(name, JSON.parse(readFileSync(file, 'utf-8')))
    cuts.set(name, { mtime, books })
    return books
  }
  const versions = (): Record<string, string> => ({
    ...Object.fromEntries(SPLIT_NAMES.map((n) => [n, cut(n).map(hash).join('')])),
    ...Object.fromEntries(WHOLE.map((n) => [n, hash(readFileSync(path.join(publicDir, `${n}.json`)))])),
  })

  return {
    name: 'bible-data',
    configResolved(config) {
      publicDir = config.publicDir
      base = config.base
      building = config.command === 'build'
    },
    resolveId: (source) => (source === ID ? '\0' + ID : undefined),
    load: (id) =>
      id === '\0' + ID
        ? `export const HASH_LEN = ${HASH_LEN}\nexport const versions = ${JSON.stringify(versions())}`
        : undefined,
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replace(PLACEHOLDER, () => preloadScript(base, versions())),
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/data\/(\w+)\/(\d+)\.json(?:\?|$)/.exec(req.url ?? '')
        const body = m && m[1] in SPLIT ? cut(m[1] as SplitName)[Number(m[2]) - 1] : undefined
        if (body == null) return next()
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-cache')
        res.end(body)
      })
    },
    generateBundle() {
      if (!building) return
      for (const name of SPLIT_NAMES) {
        cut(name).forEach((source, i) =>
          this.emitFile({ type: 'asset', fileName: `data/${name}/${i + 1}.json`, source }),
        )
      }
    },
  }
}
