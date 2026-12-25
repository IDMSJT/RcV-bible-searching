/** English abbreviations for the 66 Bible books, keyed by bookNo (1-66).
 * Mirrors the form used in Recovery Version English citations (e.g. "Matt").
 */
export const BOOK_ABBREV_EN: Record<number, string> = {
  1: 'Gen', 2: 'Exo', 3: 'Lev', 4: 'Num', 5: 'Deut',
  6: 'Josh', 7: 'Judg', 8: 'Ruth',
  9: '1 Sam', 10: '2 Sam', 11: '1 Kings', 12: '2 Kings',
  13: '1 Chron', 14: '2 Chron',
  15: 'Ezra', 16: 'Neh', 17: 'Esth', 18: 'Job',
  19: 'Psa', 20: 'Prov', 21: 'Eccl', 22: 'S.S.',
  23: 'Isa', 24: 'Jer', 25: 'Lam', 26: 'Ezek', 27: 'Dan',
  28: 'Hos', 29: 'Joel', 30: 'Amos', 31: 'Obad', 32: 'Jonah',
  33: 'Mic', 34: 'Nah', 35: 'Hab', 36: 'Zeph', 37: 'Hag',
  38: 'Zech', 39: 'Mal',
  40: 'Matt', 41: 'Mark', 42: 'Luke', 43: 'John', 44: 'Acts',
  45: 'Rom', 46: '1 Cor', 47: '2 Cor', 48: 'Gal',
  49: 'Eph', 50: 'Phil', 51: 'Col',
  52: '1 Thes', 53: '2 Thes',
  54: '1 Tim', 55: '2 Tim', 56: 'Titus', 57: 'Philem',
  58: 'Heb', 59: 'James',
  60: '1 Pet', 61: '2 Pet',
  62: '1 John', 63: '2 John', 64: '3 John',
  65: 'Jude', 66: 'Rev',
}

/** Other ways the books are written in English — full names, and the
 * abbreviations other Bibles use — for reading a reference, never for showing
 * one. Lowercase. The numbered books are in NUMBERED_EN below. 「is」 and 「am」
 * are left out on purpose: they are words before they are Isaiah and Amos. */
export const BOOK_NAMES_EN: Record<number, string[]> = {
  1: ['genesis', 'gn'], 2: ['exodus', 'exod', 'ex'], 3: ['leviticus', 'lv'],
  4: ['numbers', 'nm'], 5: ['deuteronomy', 'deu', 'dt'],
  6: ['joshua', 'jos'], 7: ['judges', 'jdg'], 8: ['rut'],
  15: ['ezr'], 16: ['nehemiah'], 17: ['esther', 'est'],
  19: ['psalms', 'psalm', 'pss', 'ps'], 20: ['proverbs', 'pro', 'prv'],
  21: ['ecclesiastes', 'eccles', 'ecc'],
  22: ['song of songs', 'song of solomon', 'song', 'sos', 'ss'],
  23: ['isaiah'], 24: ['jeremiah'], 25: ['lamentations'],
  26: ['ezekiel', 'eze', 'ezk'], 27: ['daniel', 'dn'],
  28: ['hosea'], 29: ['joe'], 30: ['amo'], 31: ['obadiah', 'oba'],
  32: ['jon'], 33: ['micah'], 34: ['nahum'], 35: ['habakkuk'],
  36: ['zephaniah', 'zep'], 37: ['haggai'], 38: ['zechariah', 'zec'], 39: ['malachi'],
  40: ['matthew', 'mat', 'mt'], 41: ['mrk', 'mk'], 42: ['luk', 'lk'],
  43: ['jhn', 'jn'], 44: ['act'],
  45: ['romans', 'rm'], 48: ['galatians'], 49: ['ephesians'],
  50: ['philippians', 'php'], 51: ['colossians'],
  56: ['tit'], 57: ['philemon', 'phlm', 'phm'], 58: ['hebrews'],
  59: ['jas'], 65: ['jud'], 66: ['revelations', 'revelation', 'rv'],
}

/** The books that come in ones, twos and threes: the first one's bookNo, how
 * many there are, and the names that take a number in front. */
export const NUMBERED_EN: { first: number; count: number; names: string[] }[] = [
  { first: 9, count: 2, names: ['samuel', 'sam', 'sa', 'sm'] },
  { first: 11, count: 2, names: ['kings', 'kgs', 'ki'] },
  { first: 13, count: 2, names: ['chronicles', 'chron', 'chr'] },
  { first: 46, count: 2, names: ['corinthians', 'cor', 'co'] },
  { first: 52, count: 2, names: ['thessalonians', 'thess', 'thes', 'th'] },
  { first: 54, count: 2, names: ['timothy', 'tim', 'tm'] },
  { first: 60, count: 2, names: ['peter', 'pet', 'pt'] },
  { first: 62, count: 3, names: ['john', 'jhn', 'jn'] },
]

/** 「1 John」, 「1John」, 「I John」, 「1st John」, 「First John」. Any of them left out
 * would be read as the Gospel, since 「John」 is a book by itself. */
export const NUMBER_PREFIXES_EN = [
  ['1 ', '1', 'i ', '1st ', 'first '],
  ['2 ', '2', 'ii ', '2nd ', 'second '],
  ['3 ', '3', 'iii ', '3rd ', 'third '],
]
