import { describe, expect, it } from 'vitest'
import { formatOutlineRange } from './chinese'

describe('formatOutlineRange', () => {
  it.each([
    ['1:2b～2:3', '一2下～二3'],
    ['24～25', '24～25'],
    ['撒上16:1～撒下24:25', '撒上十六1～撒下二四25'],
    ['王上2:12～11:43a', '王上二12～十一43上'],
    ['一～十三', '一～十三'],
  ])('%s → %s', (range, shown) => {
    expect(formatOutlineRange(range)).toBe(shown)
  })
})
