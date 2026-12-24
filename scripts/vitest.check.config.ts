import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { bibleData } from '../vite/bibleData.ts'

/** Runs the `.check.ts` files, which the normal suite leaves alone — they need
 * a fetched cache and report rather than assert. See check_footnote_links.py. */
export default defineConfig({
  // src/data/loadBible.ts imports its table of hashes.
  plugins: [bibleData()],
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  test: {
    include: ['scripts/**/*.check.ts'],
    root: fileURLToPath(new URL('..', import.meta.url)),
    // The report is the point; vitest swallows console.log by default.
    disableConsoleIntercept: true,
  },
})
