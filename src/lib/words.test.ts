import { describe, expect, it } from 'vitest'
import { excerptStart, usesTerm } from './words'

describe('excerptStart', () => {
  it('keeps a short lead whole', () => expect(excerptStart('起初神創造天地', 2, 8)).toBe(0))
  it('starts on a word, within the lead, off a stop', () => {
    const text = '他們就在那裏等候，因為弟兄們都知道使者已經來了'
    const at = text.indexOf('使者')
    const i = excerptStart(text, at, 8)
    expect(i).toBeGreaterThanOrEqual(at - 8)
    expect(text.slice(i, i + 2)).toBe('因為')
  })
})

describe('usesTerm', () => {
  const name = (text: string, n: string) => ({ text, marks: [{ k: 'pn' as const, s: text.indexOf(n), e: text.indexOf(n) + n.length }] })
  it('is not fooled by a longer name', () => {
    expect(usesTerm(name('神又對亞伯拉罕說', '亞伯拉罕'), '亞伯')).toBe(false)
    expect(usesTerm(name('耶和華看中了亞伯和他的供物', '亞伯'), '亞伯')).toBe(true)
  })
  it('takes a full name, and a word around a name', () => {
    expect(usesTerm(name('西門彼得回答說', '西門彼得'), '彼得')).toBe(true)
    expect(usesTerm(name('以色列人行走', '以色列'), '以色列人')).toBe(true)
  })
})
