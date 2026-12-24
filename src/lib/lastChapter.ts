/** The chapter last read, as __root keeps it in localStorage ('/43/3'); Matthew 1
 * — a likelier place to begin than Genesis 1 — when there's none. The script in
 * <head> works out the same book (vite/bibleData.ts). */
export function lastChapter(): { bookNo: number; chapterNo: number } {
  try {
    const saved = JSON.parse(localStorage.getItem('rcv/last-chapter') ?? 'null')
    const m = typeof saved === 'string' ? saved.match(/^\/(\d+)\/(\d+)/) : null
    if (m) return { bookNo: Number(m[1]), chapterNo: Number(m[2]) }
  } catch {
    /* malformed / unavailable — use the default */
  }
  return { bookNo: 40, chapterNo: 1 }
}
