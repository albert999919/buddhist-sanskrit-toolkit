"""Find lines written in another romanization than the one selected.

``convert_script`` never guesses: letters unknown to the selected scheme pass through unchanged. IAST read as
Harvard-Kyoto therefore gives half-converted words (``maṇi`` -> ``म`` + ``ṇ`` + ``इ``), and Harvard-Kyoto read as IAST
silently loses its long vowels and dots (``hUM`` -> ``hum``). The functions here only report such lines, so that the
command line and the workbench can tell the user. They never change the text.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
import re
import unicodedata

from .translit import _PROTECTED_SPAN_RE

_MAX_TOKENS = 6
_WORD_RE = re.compile(r"[A-Za-z\u00C0-\u024F\u1E00-\u1EFF\u0300-\u036F]+")
# Letters that neither Harvard-Kyoto nor SLP1 uses (compared after NFC and lowercasing)
_IAST_ONLY_RE = re.compile("[āīūṛṝḷḹṅñṭḍṇśṣṃṁḥēō]|[rl]\u0325|m\u0310")
_HK_LETTERS_RE = re.compile(r"[aAiIuURekgGcjJTDNtdnpbmyrlvzSshMHo]+")
# Capitals that can hardly be the start of a compound member: anusvāra or visarga before a consonant or at the end
# of the word (oM, saMgha, duHkha), and a long vowel after a consonant (hUM, zrI)
_HK_CAPITAL_RE = re.compile(r"(?<=[a-zA-Z])[MH](?![aAiIuUReo])|(?<=[kgGcjJTDNtdnpbmyrlvzSsh])[AIU]")


@dataclass(slots=True, frozen=True)
class SchemeConflict:
    line: int  # 1-based
    text: str
    tokens: tuple[str, ...]
    selected: str  # scheme the line is read in
    suggested: str  # scheme the line seems to be written in


def _blank_protected_spans(text: str) -> str:
    """Blank out code spans, URLs and Taishō citations without moving any line break."""
    return _PROTECTED_SPAN_RE.sub(lambda m: re.sub(r"[^\r\n]", " ", m.group(0)), text)


def _iast_words(line: str) -> list[str]:
    return [w for w in _WORD_RE.findall(line) if _IAST_ONLY_RE.search(unicodedata.normalize("NFC", w).lower())]


def _hk_words(line: str) -> list[str]:
    return [
        w
        for w in _WORD_RE.findall(line)
        if _HK_LETTERS_RE.fullmatch(w) and any(c.islower() for c in w) and _HK_CAPITAL_RE.search(w)
    ]


def check_line(line: str, selected: str) -> tuple[list[str], str]:
    """Return the words of ``line`` that do not fit ``selected``, and the scheme they seem to be written in."""
    if selected in ("hk", "slp1"):
        return _iast_words(line), "iast"
    if selected == "iast":
        return _hk_words(line), "hk"
    return [], selected


def conflicts_in_lines(lines: Iterable[tuple[int, str, str]]) -> list[SchemeConflict]:
    """Check ``(line number, text, selected scheme)`` triples whose protected spans are already blanked."""
    found = []
    for number, line, selected in lines:
        words, suggested = check_line(line, selected)
        if words:
            tokens = tuple(dict.fromkeys(words))[:_MAX_TOKENS]
            found.append(SchemeConflict(number, line.strip()[:160], tokens, selected, suggested))
    return found


def find_scheme_conflicts(text: str, selected: str) -> list[SchemeConflict]:
    """List the lines of ``text`` that seem to be written in another romanization than ``selected``."""
    lines = re.split(r"\r\n|\r|\n", _blank_protected_spans(text))
    return conflicts_in_lines((i, ln, selected) for i, ln in enumerate(lines, 1))


_NAMES = {"iast": "IAST", "hk": "Harvard-Kyoto (HK)", "slp1": "SLP1"}


def describe_conflicts(conflicts: list[SchemeConflict], *, shown: int = 3) -> str:
    """One bilingual paragraph for stderr, or an empty string."""
    if not conflicts:
        return ""
    where_zh = "；".join(f"第 {c.line} 行 {' '.join(c.tokens)}" for c in conflicts[:shown])
    where_en = "; ".join(f"line {c.line}: {' '.join(c.tokens)}" for c in conflicts[:shown])
    more = len(conflicts) - shown
    if more > 0:
        where_zh += f"；另有 {more} 行"
        where_en += f"; {more} more"
    pairs = list(dict.fromkeys((c.selected, c.suggested) for c in conflicts))
    reading_zh = "，".join(f"按 {_NAMES[a]} 读，而写法像 {_NAMES[b]}" for a, b in pairs)
    reading_en = ", ".join(f"read as {_NAMES[a]} but looks like {_NAMES[b]}" for a, b in pairs)
    return f"提醒：输入方案可能选错，{reading_zh}（{where_zh}）。\nWarning: {reading_en} ({where_en})."
