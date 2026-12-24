import { BOOK_ABBREV } from '@/data/abbrev'
import { findChapter, useBible, useXrefBack } from '@/data/loadBible'
import { RefRows } from '@/components/RefRows'

// Rows shown before 「還有 N 處」: a central verse (約3:16) is pointed to from dozens.
const MAX_SHOWN = 8

/**
 * 反向串珠 in a verse's drawer: the 串珠 elsewhere that point here but aren't
 * among this verse's own. Each verse's reference, then its text from just
 * before the word the 串珠 hangs on, that word marked, so what links it here
 * can be seen at a glance.
 */
export function XrefBackCard({ at: [b, c, v], storeKey }: { at: [number, number, number]; storeKey?: string }) {
  const { data } = useXrefBack(b)
  const items = data?.refs[`${b}.${c}.${v}`] ?? []
  const { data: bible } = useBible(items.map(([from]) => from))
  if (items.length === 0 || !bible) return null
  const rows = items.map(([fb, fc, fv, , word, pos]) => {
    const text = findChapter(bible, fb, fc)?.verses.find((x) => x.verse === fv)?.text ?? ''
    const at = word ? (pos ?? text.indexOf(word)) : -1
    return {
      key: `${fb}.${fc}.${fv}`,
      label: `${BOOK_ABBREV[fb] ?? ''}${fc}:${fv}`,
      link: { bookNo: fb, chapterNo: fc, hl: String(fv) },
      text,
      at,
      len: at < 0 ? 0 : word.length,
    }
  })
  return <RefRows rows={rows} max={MAX_SHOWN} unit="處" storeKey={storeKey} />
}
