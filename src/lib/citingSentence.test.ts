import { expect, it } from 'vitest'
import { citingSentence, isPointer } from '@/lib/citingSentence'

const cite = (text: string, target: [number, number, number]) => {
  const r = citingSentence(text, [40, 1, 1, 1], target)
  return { ...r, mark: r.at < 0 ? '' : r.text.slice(r.at, r.at + r.len) }
}

it('starts at the sentence when the citation is in brackets', () => {
  const r = cite('前一句。神賜下獨生子為代價。（約三16。）後一句。', [43, 3, 16])
  expect(r.text).toBe('神賜下獨生子為代價。（約三16。）')
  expect(r.mark).toBe('約三16')
  expect(r.fromStart).toBe(true)
})
it('starts near a citation in the text itself', () => {
  expect(cite('這是約三16所說的。', [43, 3, 16]).fromStart).toBeUndefined()
})
it('keeps a closing quote with its sentence', () => {
  expect(cite('祂說，“神的國。”約三16說到愛。', [43, 3, 16]).text).toBe('約三16說到愛。')
  expect(cite('約三16說，“神愛世人。”後一句。', [43, 3, 16]).text).toBe('約三16說，“神愛世人。”')
})
it('ends at a line break', () => {
  expect(cite('一、甲項\n二、約三16的愛\n三、丙項', [43, 3, 16]).text).toBe('二、約三16的愛')
})
it('isPointer', () => {
  expect(isPointer('見太一1註1。')).toBe(true)
  expect(isPointer('13～17節，見太二二15～22註。')).toBe(true)
  expect(isPointer('看見神的人。')).toBe(false)
  expect(isPointer('見證就是約櫃裏面的律法。')).toBe(false)
})
