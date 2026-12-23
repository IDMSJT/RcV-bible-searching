#!/usr/bin/env python3
"""Build public/typology.json — 豫表 / 表徵, from the 恢復本 footnotes.

The notes say, in so many words, what the things of the Old Testament stand
for: 「橄欖樹出產點燈的油，這油豫表聖靈。」「在聖經裏，金表徵神聖的性情。」 Each such
sentence becomes an entry under the word it is about, with the footnote it came
from, so a card can say what 會幕 or 燔祭 typifies and send the reader to the note.

The word is taken two ways, both checked against the verse the note hangs on:
  * named first in the sentence — 「金表徵…」「方舟的建造豫表…」 — and found in the verse;
  * not named (「豫表基督作神子民的安息。」) — the word at the note's marker, the
    same way build_glossary.py finds an idea's word (concept_term), or the verse
    text up to the next stop when the note doesn't repeat it.
A sentence whose subject is 「這」「這些」 or a clause (「因以色列人的不潔…，這表徵…」)
names nothing the reader would search for, and is left out.

Same shape as glossary.json: {term, defs: [{text, refs: [[book, ch, v, note]]}]},
and `here: true` on a statement for a search only, not for other verses' drawers.
scripts/typology_overrides.json corrects what the rules get wrong — keyed
「book.ch.v:n」: {"skip": true}; {"drop": ["…"]} for words to leave out; {"term":
"…"} to rename the (first) one left; {"add": {"word": "how its statement opens"}}
for one the rules miss.
Run:  cd scripts && .venv/bin/python build_typology.py
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from build_glossary import concept_term, split_sentences

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "public" / "typology.json"
OVERRIDES = HERE / "typology_overrides.json"

TYPE_WORD = re.compile(r"豫表|表徵")
# 「X豫表…」「X，表徵…」「X乃是豫表…」 — X a short run of text, no clause punctuation.
# No 「^」: it's used with .match(), at a sentence's start or at a clause's. Not
# 「X所表徵」 — that's the passive (「由別是巴所表徵」), where X is what's typified.
NAMED = re.compile(r"(?:這裏的|這裏|此處的|這|此)?([一-鿿]{1,12}?)，?(?:乃是|就是|是|乃|也|都)?(?:豫表|表徵)")
# 「X是基督的豫表」「逾越節是基督的一個豫表」 — the type named, then what it types.
OF_TYPE = re.compile(r"([\u4e00-\u9fff]{1,6}?)(?:乃是|是)[^，。；]{1,16}?的(?:一個)?(?:豫表|表徵)")
# 「這一個門」「一個門」「這個人」: a pointing word, or 一 with a measure word,
# ahead of a noun — not part of the word. Other numbers are (七盞燈, 十二支派).
COUNTED = re.compile(r"^(?:[這那此每]一?[個隻位條座件塊根枝把]?|一[個隻位條座件塊根枝把])(?=[\u4e00-\u9fff])")
# A subject that is nothing but a count (一個, 三).
MEASURE_ONLY = re.compile(r"^[這那此每]?[一二三四五六七八九十百千萬兩幾]+[個隻位條座件塊根枝把]?$")
# 「由X所表徵」「X所豫表的」: X is what's typified, not the type.
PASSIVE = re.compile(r"由|所")
UNNAMED = re.compile(r"^(?:豫表|表徵)")
NOT_A_SUBJECT = {"這", "這些", "這事", "這一切", "此", "它", "它們", "祂", "他", "他們", "這裏", "這一", "按豫表"}


# A card is for a thing the reader would look up — 會幕, 嗎哪, 以撒 — not for
# what a sentence happened to open with: 「把血灑在」「要拆毀房子」「在路上」「並且」
# 「是個」(這是個豫表). So a word with a function character anywhere in it, one
# that ends 的 / 了 / 個, or one longer than six characters, is left out.
FUNCTION_CHARS = set("把被要給就不而並但又也都乃是將與和在之其所了可如")


# What the types point to, not types themselves: a sentence opening on one
# (「基督應驗了這豫表…」) isn't saying what 基督 typifies.
ANTITYPES = {"基督", "神", "主", "召會", "那靈", "撒但", "三一神", "新耶路撒冷", "耶穌", "聖靈"}


def looks_like_a_word(term: str) -> bool:
    return term not in ANTITYPES and (
        len(term) <= 6
        and not (set(term) & FUNCTION_CHARS)
        and term[-1] not in "的了個"
        and term[0] != "有"  # 有人, 有花苞
    )


def subject_word(subject: str, verse_text: str, bible_text: str) -> str:
    """The word a statement is about. The subject itself when the verse has it,
    or its head before 「的」 (「方舟的建造豫表…」 → 方舟), or the longest start of it
    the verse has (「胸牌上刻有…寶石」 → 胸牌). Failing those, the subject or its head
    as long as it's a word the Bible uses somewhere (「逾越節是基督的豫表」 on a verse
    that says 節期, 「夏甲」 in a note on 加四) — two to six characters, so not a
    clause — and kept whole: never cut back to its head there. A one-character word (金, 油) only from the verse itself."""
    # 「這一個門豫表基督」: the subject is 門, not 一個門 — and never just 一個.
    subject = COUNTED.sub("", subject) or subject
    head = subject.split("的", 1)[0]
    if subject in verse_text and not MEASURE_ONLY.match(subject):
        return subject
    if len(head) >= 2 and head in verse_text:
        return head
    for ln in range(len(subject) - 1, 1, -1):
        if subject[:ln] in verse_text and not MEASURE_ONLY.match(subject[:ln]):
            return subject[:ln]
    # Not 「的」's head here: in 「基督的長袍表徵…」 (賽6:1, whose verse says 衣裳)
    # the thing is the robe, and 基督 is what it typifies.
    if 2 <= len(subject) <= 6 and subject in bible_text:
        return subject
    return ""


def statements(sentence: str) -> list[tuple[str, str]]:
    """(subject, statement) for each 「X豫表/表徵…」 in a sentence: the sentence
    itself when it opens on one, and each later clause that opens a parallel one
    — 「柱頂表徵榮耀…，鉤子表徵維繫的能力，杆子表徵聯結的力量。」 gives three. A
    parallel clause runs to the next one or the sentence's end."""
    out: list[tuple[str, str]] = []
    starts: list[tuple[int, str]] = []
    m = NAMED.match(sentence) or OF_TYPE.match(sentence)
    if m and m.group(1) not in NOT_A_SUBJECT and not PASSIVE.search(m.group(1)):
        starts.append((0, m.group(1)))
    for c in re.finditer(r"[，；]", sentence):
        cm = NAMED.match(sentence, c.end())
        if cm and cm.group(1) not in NOT_A_SUBJECT and 1 <= len(cm.group(1)) <= 6 and not PASSIVE.search(cm.group(1)):
            starts.append((c.end(), cm.group(1)))
    for i, (at, subject) in enumerate(starts):
        if i == 0 and at == 0:
            out.append((subject, sentence))  # the whole sentence, as it was written
        else:
            end = starts[i + 1][0] - 1 if i + 1 < len(starts) else len(sentence) - 1
            out.append((subject, re.sub(r"。[”」』）]*$", "", sentence[at:end]).rstrip("，；。") + "。"))
    return out


# 「這裏的家表徵撒但的國」「在此表徵…」「在這豫表裏…」: what a word stands for
# in this one place. Kept, but after the statements that hold anywhere — a
# search lists them last, and a verse's drawer leaves them out (the app tests
# the same words; see src/lib/termCards.ts).
HERE_ONLY = re.compile(r"這裏|那裏|在此|此處|本節|這節|本章|這章|在這")


def sentences_about_types(note: str) -> list[str]:
    return [s.strip().lstrip("）) ") for s in split_sentences(note) if TYPE_WORD.search(s)]


# Words a sentence opens on that aren't things, whatever it goes on to say.
NOT_A_THING = set(
    "起來 出去 因此 經過 分別 然後 首先 特別 進一步 二者 一切 回來 管理 謹守 頭上 殿裏 剩下 喊叫 舉起 撕裂 "
    "全身 兩邊 吐出 合起來 回那 用以抬櫃".split()
)
# Everyday things: true where the note says it, not in every verse with a house.
EVERYDAY = set("房屋 丈夫 男人 外邦人 膀臂 量器 第三天 第七天 冬天 耕地 瘸腿 新婦 莊稼 腰帶 內袍 子孫 僕人 首領 牲畜 後裔".split())
# Said of the thing itself though the sentence isn't put as 「X豫表…」.
ABOUT_ANYWAY = set("約拿單 按手 初熟 母牛 石榴 窗戶 路得 外袍 眾星 瑪拉 磐石 沉香 迦南美地".split())


def is_here_only(term: str, text: str) -> bool:
    """Whether a statement is only for a search. One about something else of the
    word's (「雅各經過示劍上到伯特利去，表徵…」, 「長老團的按手，表徵…」) would
    read, beside another verse, as what 雅各 typifies."""
    if HERE_ONLY.search(text) or term in EVERYDAY:
        return True
    t = re.escape(term)
    v = "(?:豫表|表徵|預表|象徵)"
    about = (
        rf"^{v}",
        rf"^{t}(?:這國|本身|和[^，。]{{1,6}}?)?，?(?:也|乃|就|既|是|特別|都|同樣|又|一起)*(?:可以)?{v}",
        rf"^{t}，?(?:乃|就|也|都)*(?:是|作)[^。]*{v}",
    )
    return term not in ABOUT_ANYWAY and not any(re.match(p, text) for p in about)


def added(note: str, opening: str) -> str:
    """The statement in `note` that opens with `opening`, to its own end."""
    at = note.index(opening)  # a typo in the overrides should stop the build
    sent = split_sentences(note[at:])[0]
    return re.split(r"；(?![^（]*）)", sent)[0].rstrip("。") + "。"


def main() -> int:
    verses: dict[str, dict] = {}
    for b in json.load(open(ROOT / "public/verse.json"))["books"]:
        for c in b["chapters"]:
            for v in c["verses"]:
                verses[f"{b['bookNo']}.{c['chapterNo']}.{v['verse']}"] = v
    notes = json.load(open(ROOT / "public/annotations.json"))["notes"]
    bible_text = "\n".join(v["text"] for v in verses.values())

    overrides = json.load(open(OVERRIDES))
    entries: dict[str, dict] = {}
    for key, ns in notes.items():
        verse = verses.get(key)
        if not verse:
            continue
        text = verse["text"]
        ref = [int(x) for x in key.split(".")]
        for n in ns:
            ov = overrides.get(f"{key}:{n['n']}", {})
            if ov.get("skip") and not ov.get("add"):
                continue
            off = n["offsets"][0]
            found: list[tuple[str, str]] = []
            for sent in sentences_about_types(n["text"]):
                named = [(subject_word(sub, text, bible_text), st) for sub, st in statements(sent)]
                found += [(w, st) for w, st in named if w]
                if not named and UNNAMED.match(sent):
                    # Unnamed: the word at the marker, only when the note itself
                    # uses it too — the verse alone gives 「殺了罷」「發沉」.
                    w = concept_term(text, off, n["text"])
                    if w:
                        found.append((w, sent))
            found = [
                (w, st) for w, st in found
                if w not in NOT_A_SUBJECT and w not in NOT_A_THING and looks_like_a_word(w) and w not in ov.get("drop", [])
            ]
            if ov.get("term") and found:
                first = found[0][0]
                found = [(ov["term"] if w == first else w, st) for w, st in found]
            if ov.get("skip"):
                found = []
            found += [(w, added(n["text"], opening)) for w, opening in ov.get("add", {}).items()]
            seen: set[str] = set()
            for term, st in found:
                # (No NOT_A_WORD_START check here: a named subject is the word
                # the note chose, and 以撒 starts with 以. concept_term already
                # applies it to the unnamed case.)
                if term in seen:
                    continue  # one statement per word per note: its first
                seen.add(term)
                e = entries.setdefault(term, {"term": term, "defs": []})
                same = next((d for d in e["defs"] if d["text"] == st), None)
                if same:
                    same["refs"].append([*ref, n["n"]])
                else:
                    e["defs"].append({"text": st, "refs": [[*ref, n["n"]]]})

    for e in entries.values():
        for d in e["defs"]:
            if is_here_only(e["term"], d["text"]):
                d["here"] = True
        e["defs"].sort(key=lambda d: "here" in d)  # stable: canonical order otherwise

    data = {
        "source": "恢復本註解中說明豫表、表徵的句子，由 scripts/build_typology.py 產生",
        "entries": sorted(entries.values(), key=lambda e: e["defs"][0]["refs"][0]),
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    n_defs = sum(len(e["defs"]) for e in entries.values())
    print(f"wrote {OUT.relative_to(ROOT)}: {len(entries)} terms, {n_defs} statements, {OUT.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
