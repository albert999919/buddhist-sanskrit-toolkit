"""Find lines written in another romanization than the one selected.

``convert_script`` never guesses: letters unknown to the selected scheme pass through unchanged. IAST read as
Harvard-Kyoto therefore gives half-converted words (``maṇi`` -> ``म`` + ``ṇ`` + ``इ``), and Harvard-Kyoto read as IAST
silently loses its long vowels and dots (``hUM`` -> ``hum``). The functions here only report such lines, so that the
command line and the workbench can tell the user. They never change the text.

Harvard-Kyoto and SLP1 share most of their letters but not the sounds (``R`` is ṛ in one and ṇ in the other). Where
the two readings of a line differ, both are reported with a preview in IAST, and the choice is left to the reader.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
import re
import unicodedata

from .translit import _PROTECTED_SPAN_RE, convert_script, tokenize

_MAX_TOKENS = 6
_MAX_WORD = 48
_MAX_LINE = 160
_WORD_RE = re.compile(r"[A-Za-z~À-ɏḀ-ỿ̀-ͯ]+")
_ASCII_WORD_RE = re.compile(r"[A-Za-z~]+")
# Letters that neither Harvard-Kyoto nor SLP1 uses (compared after NFC and lowercasing)
_IAST_ONLY_RE = re.compile("[āīūṛṝḷḹṅñṭḍṇśṣṃṁḥēō]|[rl]̥|m̐")
_HK_LETTERS_RE = re.compile(r"[aAiIuURekgGcjJTDNtdnpbmyrlvzSshMHo~]+")
_SLP1_LETTERS_RE = re.compile(r"[aAiIuUfFxXeEoOkKgGNcCjJYwWqQRtTdDnpPbBmyrlLvSzshMH~]+")
# Capitals that can hardly be the start of a compound member: anusvāra or visarga before a consonant or at the end
# of the word (oM, saMgha, duHkha), and a long vowel after a consonant (hUM, zrI)
_INNER_CAPITAL_RE = re.compile(r"(?<=[a-zA-Z])[MH](?![aAiIuUReo])|(?<=[kgGcjJTDNtdnpbmyrlvzSsh])[AIU]")
# The same for words that begin with a small letter; names such as DevOps or VajraRatna are left alone.
_LOWER_WORD_CAPITAL_RE = re.compile(
    r"(?<=k)S|(?<=j)[JY]|G(?=[kg])|J(?=[cj])|N(?=[TDkg])|Y(?=[cj])|S(?=[TN])"  # kSa, jJa, maGgala, paJca, kaNTha
    r"|(?<=z)[RwW]|(?<=r)[NR](?=[aAiIuUeo])|(?<=[aAiIuUeoRfE])[NR](?=[aAiIuUeoEO])"  # kfzRa, varNa, maNi, maRi
    r"|(?<=[kgtdpbmhvszjn])R(?=[kgcjtdnpbmyvszTDNGJSMH])"  # kRta, pRthivI
    r"|(?<=[kgcjtdnpbmyrlvszh])[EO](?!S\b)"  # SLP1 ai, au: vErocana, gOrI; not macOS
    r"|R(?=[wWqQ])|(?<=[gd])R(?=h)|(?<=[aAiIuUeof])S(?=[pkmyv]|[cC][aAiIuUeoy])"  # maRqala, gRhNa, puSpa, paSyati, paScima
    r"|(?<=[aAiIuUeo])S(?=[aAiIuUeo][MHms]?$|ay[aAe])"  # doSa, deSe, praveSayet; not guhyaSamaja
    r"|(?<=[aiuAIU])T(?=$|T|h[aAiIuUey])|D(?=g[aAe])"  # phaT, paThati, khaDga
)
# SLP1 spellings without any capital: kfta, dfzwi
_SLP1_SMALL_RE = re.compile(r"[kgvmpbtdBDjhs][fF][tdnkgcjpbmvzhRwWqQSTDNGKCJPBHM]|z[wWR]")
# SLP1 aspirates: suKa, boDi, budDa, arTa, gacCati
_SLP1_ASPIRATE_RE = re.compile(
    r"(?:[aAiIuUfFeEoOMN][KGCJWQTDPB]|kK|gG|cC|jJ|wW|qQ|tT|dD|pP|bB|[gb]D|dB|[rl][KGTDPB]|[nm][TDPB]|Y[CJ]|s[KTP])"
    r"(?=[aAiIuUfFeEoOyrv])"
)
_VOWELS = frozenset("a ā i ī u ū ṛ ṝ ḷ ḹ e ai o au".split())
_STOPS = frozenset("k g c j ṭ ḍ t d p b".split())
_DENTALS = frozenset("t th d dh n".split())
_RETROFLEX_STOPS = frozenset("ṭ ṭh ḍ ḍh".split())
_DENTAL_STOPS = frozenset("t th d dh".split())


@dataclass(slots=True, frozen=True)
class SchemeConflict:
    line: int  # 1-based
    text: str
    tokens: tuple[str, ...]
    selected: str  # scheme the line is read in
    suggested: str  # scheme the line seems to be written in; the likelier one if there are two
    readings: tuple[tuple[str, str], ...] = ()  # every scheme it may be written in, with that reading in IAST


def _blank_protected_spans(text: str) -> str:
    """Blank out code spans, URLs and Taishō citations without moving any line break."""
    return _PROTECTED_SPAN_RE.sub(lambda m: re.sub(r"[^\r\n]", " ", m.group(0)), text)


def _iast_words(line: str) -> list[str]:
    return [w for w in _WORD_RE.findall(unicodedata.normalize("NFC", line)) if _IAST_ONLY_RE.search(w.lower())]


def _ascii_words(line: str) -> list[str]:
    return [w for w in _WORD_RE.findall(unicodedata.normalize("NFC", line)) if _ASCII_WORD_RE.fullmatch(w)]


def _has_inner_capital(word: str) -> bool:
    return any(c.islower() for c in word) and any(c.isupper() for c in word[1:])


def _is_ascii_scheme_word(word: str) -> bool:
    """True if the word can hardly be IAST: its capitals (or kf, zw) stand where only Harvard-Kyoto or SLP1 puts them."""
    if word[0].islower() and _SLP1_LETTERS_RE.fullmatch(word):
        if _SLP1_SMALL_RE.search(word) or (_SLP1_ASPIRATE_RE.search(word) and not re.match("[ie][A-Z]", word)):
            return True  # but not iPad, eBay
    if not _has_inner_capital(word):
        return False
    if not _HK_LETTERS_RE.fullmatch(word):
        if not _SLP1_LETTERS_RE.fullmatch(word) or (word[0].isupper() and re.search(r"[A-Z]{3}|[AIUEO]{2}$", word[1:])):
            return False  # OpenXML, BytesIO
    return bool(_INNER_CAPITAL_RE.search(word) or (word[0].islower() and _LOWER_WORD_CAPITAL_RE.search(word)))


@lru_cache(maxsize=8192)
def _word_flaws(word: str, scheme: str) -> int:
    """Count what Sanskrit does not have when ``word`` is read in ``scheme``: ``maRi`` as HK is ``maṛi``.

    A capital at the head of the word is not counted: it may only start a sentence.
    """
    flaws = 0
    tokens = tokenize(word, scheme)
    for i, tok in enumerate(tokens):
        prev = tokens[i - 1].value if i else ""
        after = tokens[i + 1].value if i + 1 < len(tokens) else ""
        if i == 0 and word[0].isupper():
            continue
        if tok.kind == "other":
            flaws += _has_inner_capital(word) or bool(_SLP1_SMALL_RE.search(word))
        elif tok.kind == "vowel":
            flaws += prev in _VOWELS or (i > 0 and tokens[i - 1].kind == "mark")
        elif tok.value in ("ṅ", "ñ"):
            flaws += after in _VOWELS and prev not in ("ṅ", "ñ", "j", "c")
        elif tok.value == "h":
            flaws += prev in _STOPS
        elif tok.value == "ṣ":
            following = tokens[i + 2].value if i + 2 < len(tokens) else ""
            at_head = i == 0 and not (after in ("ṭ", "ṭh") or (after in ("a", "o") and following in ("ṭ", "ḍ", "ṇ", "ṣ")))
            flaws += at_head or after in _DENTAL_STOPS or after == "ś"
        elif tok.value == "ś":
            flaws += prev == "k" or after in _DENTAL_STOPS or after in _RETROFLEX_STOPS or after in ("s", "ṣ")
        elif tok.value in _DENTALS:
            flaws += after in _RETROFLEX_STOPS
    return flaws


def reading_flaws(line: str, scheme: str) -> int:
    """How badly the words of ``line`` without IAST letters fit ``scheme`` ("hk" or "slp1"); 0 is a clean reading."""
    return sum(_word_flaws(w, scheme) for w in _ascii_words(line))


@lru_cache(maxsize=8192)
def _read_word(word: str, scheme: str) -> str:
    return convert_script(word, scheme, "iast") if _ASCII_WORD_RE.fullmatch(word) else word


def _preview(line: str, scheme: str) -> str:
    """``line`` in IAST, words without IAST letters read in ``scheme``."""
    return _WORD_RE.sub(lambda m: _read_word(m.group(0), scheme), unicodedata.normalize("NFC", line)).strip()


def ascii_readings(line: str) -> tuple[tuple[str, str], ...]:
    """Read a line of Harvard-Kyoto or SLP1 both ways: ``(scheme, IAST)`` pairs, the likelier scheme first.

    Only one pair (``hk``) is returned where both give the same text, as for ``oM hUM``.
    """
    hk, slp1 = _preview(line, "hk"), _preview(line, "slp1")
    if hk == slp1:
        return (("hk", hk),)
    pairs = (("hk", hk), ("slp1", slp1))
    return pairs[::-1] if reading_flaws(line, "slp1") < reading_flaws(line, "hk") else pairs


def check_line(line: str, selected: str) -> tuple[list[str], tuple[tuple[str, str], ...]]:
    """Return the words of ``line`` that do not fit ``selected``, and the readings that may be meant."""
    if selected == "iast":
        words = [w for w in _ascii_words(line) if _is_ascii_scheme_word(w)]
        return words, ascii_readings(line) if words else ()
    if selected not in ("hk", "slp1"):
        return [], ()
    words = _iast_words(line)
    if words:
        return words, (("iast", convert_script(line, "iast", "iast").strip()),)
    # HK read as SLP1 or the reverse: reported only if the line fails in this scheme and is clean in the other
    words = [w for w in _ascii_words(line) if w[0].islower() and _has_inner_capital(w) and _word_flaws(w, selected)]
    other = "slp1" if selected == "hk" else "hk"
    if words and not reading_flaws(line, other):
        return words, ((other, _preview(line, other)),)
    return [], ()


def _cut(text: str, size: int) -> str:
    return text if len(text) <= size else text[: size - 1] + "…"


def conflicts_in_lines(lines: Iterable[tuple[int, str, str]]) -> list[SchemeConflict]:
    """Check ``(line number, text, selected scheme)`` triples whose protected spans are already blanked."""
    found = []
    for number, line, selected in lines:
        words, readings = check_line(line, selected)
        if words:
            found.append(
                SchemeConflict(
                    number,
                    _cut(line.strip(), _MAX_LINE),
                    tuple(_cut(w, _MAX_WORD) for w in dict.fromkeys(words))[:_MAX_TOKENS],
                    selected,
                    readings[0][0],
                    tuple((scheme, _cut(text, _MAX_LINE)) for scheme, text in readings),
                )
            )
    return found


def find_scheme_conflicts(text: str, selected: str) -> list[SchemeConflict]:
    """List the lines of ``text`` that seem to be written in another romanization than ``selected``."""
    lines = re.split(r"\r\n|\r|\n", _blank_protected_spans(text))
    return conflicts_in_lines((i, ln, selected) for i, ln in enumerate(lines, 1))


def has_iast_letters(text: str) -> bool:
    """True if some word of ``text`` can only be IAST, so that no HK or SLP1 reading fits the whole text."""
    return bool(_iast_words(_blank_protected_spans(text)))


_NAMES = {"iast": "IAST", "hk": "Harvard-Kyoto (HK)", "slp1": "SLP1"}


def describe_conflicts(conflicts: list[SchemeConflict], *, shown: int = 3) -> str:
    """One bilingual paragraph for stderr, or an empty string."""
    if not conflicts:
        return ""

    def where(c: SchemeConflict, lang: str) -> str:
        head = f"第 {c.line} 行" if lang == "zh" else f"line {c.line}:"
        if len(c.readings) < 2:
            return f"{head} {' '.join(c.tokens)}"
        both = (f"{s.upper()} 读作 {_cut(t, _MAX_WORD)}" if lang == "zh" else f"{s.upper()} gives {_cut(t, _MAX_WORD)}"
                for s, t in c.readings)
        return f"{head} {_cut(c.text, _MAX_WORD)}，{'，'.join(both)}" if lang == "zh" else f"{head} {_cut(c.text, _MAX_WORD)}, {', '.join(both)}"

    where_zh = "；".join(where(c, "zh") for c in conflicts[:shown])
    where_en = "; ".join(where(c, "en") for c in conflicts[:shown])
    more = len(conflicts) - shown
    if more > 0:
        where_zh += f"；另有 {more} 行"
        where_en += f"; {more} more"
    pairs = list(dict.fromkeys((c.selected, tuple(sorted(s for s, _ in c.readings))) for c in conflicts))
    reading_zh = "，".join(f"按 {_NAMES[a]} 读，而写法像 {' 或 '.join(_NAMES[s] for s in b)}" for a, b in pairs)
    reading_en = ", ".join(f"read as {_NAMES[a]} but looks like {' or '.join(_NAMES[s] for s in b)}" for a, b in pairs)
    return f"提醒：输入方案可能选错，{reading_zh}（{where_zh}）。\nWarning: {reading_en} ({where_en})."
