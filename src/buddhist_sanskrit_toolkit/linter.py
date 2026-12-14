"""IAST philological linter for Buddhist Sanskrit critical editions.

Rules implemented:
- IAST001 (error): Non-standard diacritics (e.g., upper-dot ``ṁ`` instead of IAST ``ṃ``).
- IAST002 (warning): Decomposed Unicode combining sequences (NFD instead of NFC, excluding ``m̐``).
- IAST003 (info): Word-final ``-ṃ`` before explicit pause (daṇḍa) or following Sanskrit vowel
  (orthography-dependent; automatically exempts single-syllable mantra bījākṣaras and mantra lines).
- IAST004 (info): Word-final ``-m`` before an initial consonant within the same Sanskrit clause.
- IAST005 (warning): Mid-compound uppercase letters inside Sanskrit words containing diacritics.
- IAST006 (warning): Fullwidth bar ``｜`` or non-Latin Indic scripts mixed into IAST Sanskrit lines.

Safe-by-default ``fix_iast``:
- By default, ``fix_iast`` ONLY performs lossless character normalization (``ṁ`` -> ``ṃ``, NFC,
  fullwidth ``｜`` on Sanskrit danda lines), preserving line endings (CRLF/LF), Markdown code spans,
  links, CLI flags, quoted metalinguistic tokens, and English prose.
- Sandhi rewriting (``fix_sandhi=True``) and compound lowercasing (``lowercase_compounds=True``)
  are strictly opt-in.
"""

from __future__ import annotations

from dataclasses import dataclass
import re
import unicodedata

IAST_DIACRITICS = frozenset("āīūṛṝḷḹṅñṭḍṇśṣṃḥṁĀĪŪṚṜḶḸṄÑṬḌṆŚṢṂḤṀ")
IAST_VOWEL_CHARS = frozenset("aāiīuūṛṝḷḹeoïü")
IAST_CONSONANT_STARTS = frozenset("kgṅcjñṭḍṇtdnpbmyrlvśṣsh")

# Homorganic nasal map for stop consonants when orthography == "homorganic"
HOMORGANIC_NASAL_FOR_STOP: dict[str, str] = {
    "k": "ṅ",
    "g": "ṅ",
    "c": "ñ",
    "j": "ñ",
    "ṭ": "ṇ",
    "ḍ": "ṇ",
    "t": "n",
    "d": "n",
    "p": "m",
    "b": "m",
}

# Match Sanskrit/Latin word tokens NOT preceded by a hyphen (so '-ṃ' grammatical suffixes are ignored)
IAST_WORD_RE = re.compile(
    r"(?<![-\w/])[A-Za-zĀāĪīŪūṚṛṜṝḶḷḸḹṄṅÑñṬṭḌḍṆṇŚśṢṣṂṃḤḥṀṁïü']+(?:\u0310)?(?![-\w])"
)

# Protected non-Sanskrit spans on a line: inline code, markdown link URLs, bare URLs, CLI flags,
# and short metalinguistic citations inside quotes/brackets like 「-ṃ」 or '-ṃ'
_IGNORE_NON_CODE_SPAN_RE = re.compile(
    r"(\[[^\]]*\]\([^)]*\)"
    r"|https?://\S+"
    r"|--[A-Za-z0-9_-]+"
    r"|[「『“\"']\s*-[A-Za-zṃḥṁ]+\s*[」』”\"'])"
)

# Non-Latin Brahmic script characters mixed unexpectedly into untabbed IAST lines
_INDIC_SCRIPT_RE = re.compile(r"[\u0900-\u097F\U00011580-\U000115FF]+")
_FENCE_OPEN_RE = re.compile(r"^ {0,3}(`{3,}|~{3,})")

# Unambiguously English words (excluding valid Sanskrit particles like te, me, na, sa, hi, va, no)
_ENGLISH_ONLY_WORDS = frozenset(
    {
        "the",
        "and",
        "for",
        "from",
        "with",
        "into",
        "this",
        "that",
        "are",
        "was",
        "were",
        "have",
        "has",
        "had",
        "not",
        "can",
        "will",
        "would",
        "should",
        "could",
        "them",
        "their",
        "there",
        "these",
        "those",
        "when",
        "where",
        "which",
        "while",
        "install",
        "python",
        "license",
        "output",
        "input",
        "file",
        "line",
        "text",
        "toolkit",
        "sanskrit",
        "siddham",
        "devanagari",
        "chinese",
        "buddhist",
        "edition",
        "manuscript",
        "verse",
        "note",
    }
)

_ENGLISH_M_WORDS = frozenset(
    {
        "am",
        "from",
        "them",
        "palm",
        "system",
        "term",
        "form",
        "norm",
        "item",
        "custom",
        "program",
        "problem",
        "medium",
        "diagram",
    }
)

_ENGLISH_STOPWORDS = _ENGLISH_ONLY_WORDS | frozenset({"is", "to", "of", "in", "on", "or", "by", "as", "at", "be", "use", "via", "all", "only"})

_SANSKRIT_LEXICAL_MARKERS = frozenset(
    {
        "namo",
        "namaḥ",
        "svāhā",
        "bhagavān",
        "bhagavate",
        "tathāgata",
        "bodhi",
        "bodhisattva",
        "buddha",
        "buddham",
        "dharma",
        "dharmam",
        "saṅgha",
        "saṃgha",
        "śaraṇam",
        "gacchāmi",
        "evam",
        "evaṃ",
        "śrutam",
        "āha",
        "iti",
        "tadyathā",
        "phaṭ",
        "hūṃ",
        "oṃ",
    }
)

_MANTRA_LINE_MARKERS = frozenset({"oṃ", "svāhā", "phaṭ", "hūṃ", "namaḥ", "namo", "tadyathā", "siddhaṃ"})

MANTRA_BIJA_EXEMPTIONS = frozenset(
    {
        "oṃ",
        "hūṃ",
        "hrīṃ",
        "śrīṃ",
        "klīṃ",
        "aiṃ",
        "auṃ",
        "āṃ",
        "īṃ",
        "ūṃ",
        "aṃ",
        "trāṃ",
        "krīṃ",
        "kṣiṃ",
        "kṣuṃ",
        "jrīṃ",
        "ṣkaṃ",
        "bhrūṃ",
        "dhīṃ",
        "strīṃ",
        "khaṃ",
        "hāṃ",
        "māṃ",
        "lāṃ",
        "vāṃ",
        "rāṃ",
        "yāṃ",
        "hūṃhūṃ",
        "siddhaṃ",
    }
)

_VOWEL_NUCLEUS_RE = re.compile(r"(?:ai|au|[aāiīuūṛṝḷḹeoïü])", re.IGNORECASE)


@dataclass(frozen=True, slots=True)
class LintIssue:
    rule_id: str
    severity: str  # "error" | "warning" | "info"
    line: int
    column: int
    token: str
    message_zh: str
    message_en: str
    suggestion: str = ""


def _has_cjk(text: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" or "\u3400" <= ch <= "\u4dbf" for ch in text)


def _has_diacritics(text: str) -> bool:
    if any(ch in IAST_DIACRITICS for ch in text):
        return True
    # Also detect pure NFD decomposed IAST (e.g., s\u0301a\u0304ntih\u0323 -> śāntiḥ)
    if any(unicodedata.combining(ch) != 0 for ch in text):
        nfc = unicodedata.normalize("NFC", text)
        return any(ch in IAST_DIACRITICS for ch in nfc)
    return False


def _count_vowel_nuclei(word: str) -> int:
    return len(_VOWEL_NUCLEUS_RE.findall(word))


def _is_exempt_bija_or_mantra_token(
    low_word: str,
    line_is_mantra: bool,
    exempt_mantra_bija: bool,
    extra_exemptions: frozenset[str],
) -> bool:
    if not exempt_mantra_bija:
        return False
    if low_word in MANTRA_BIJA_EXEMPTIONS or low_word in extra_exemptions:
        return True
    # Rule-based exemption: any single-syllable word ending in -ṃ or -ḥ (e.g., khaṃ, aṃ, hāṃ, OṂ)
    if (low_word.endswith("ṃ") or low_word.endswith("ḥ")) and _count_vowel_nuclei(low_word) <= 1:
        return True
    # Mantra invocation ending 'siddhaṃ' or mantra line final seed
    if line_is_mantra and low_word.endswith("ṃ") and _count_vowel_nuclei(low_word) <= 2:
        return True
    return False


def _find_code_span_intervals(line: str) -> list[tuple[int, int]]:
    """Parse CommonMark 6.1 backtick code spans by exact matching backtick-run length."""
    intervals: list[tuple[int, int]] = []
    i = 0
    n = len(line)
    while i < n:
        if line[i] != "`":
            i += 1
            continue
        start = i
        while i < n and line[i] == "`":
            i += 1
        tick_len = i - start
        j = i
        matched_end: int | None = None
        while j < n:
            if line[j] != "`":
                j += 1
                continue
            c_start = j
            while j < n and line[j] == "`":
                j += 1
            if (j - c_start) == tick_len:
                matched_end = j
                break
        if matched_end is not None:
            intervals.append((start, matched_end))
            i = matched_end
    return intervals


def _protected_intervals(line: str) -> list[tuple[int, int]]:
    raw_spans = _find_code_span_intervals(line)
    raw_spans.extend((m.start(), m.end()) for m in _IGNORE_NON_CODE_SPAN_RE.finditer(line))
    if not raw_spans:
        return []
    raw_spans.sort()
    merged: list[tuple[int, int]] = [raw_spans[0]]
    for s, e in raw_spans[1:]:
        ps, pe = merged[-1]
        if s <= pe:
            merged[-1] = (ps, max(pe, e))
        else:
            merged.append((s, e))
    return merged


def _mask_protected_spans(line: str, intervals: list[tuple[int, int]]) -> str:
    if not intervals:
        return line
    parts: list[str] = []
    cursor = 0
    for s, e in intervals:
        if s > cursor:
            parts.append(line[cursor:s])
        parts.append(" ")
        cursor = e
    if cursor < len(line):
        parts.append(line[cursor:])
    return "".join(parts)


def _in_intervals(pos: int, end: int, intervals: list[tuple[int, int]]) -> bool:
    return any(s <= pos and end <= e for s, e in intervals)


def _classify_line_as_sanskrit(unmasked_line: str) -> bool:
    """Determine whether a line is a Sanskrit IAST line (as opposed to English/Markdown/CJK prose)."""
    stripped = unmasked_line.strip()
    if not stripped:
        return False
    if stripped.startswith(("#", "```", "~~~", "|---", "<!--")):
        return False
    # Chinese note or translation line (even if quoting 1-2 Sanskrit words inline) is NOT a pure Sanskrit clause
    if _has_cjk(stripped):
        return False

    words = [w.lower() for w in re.findall(r"[A-Za-zĀāĪīŪūṚṛṜṝḶḷḸḹṄṅÑñṬṭḌḍṆṇŚśṢṣṂṃḤḥṀṁ]+", stripped)]
    if not words:
        return False

    if any(w in _ENGLISH_ONLY_WORDS for w in words):
        return False
    en_hits = sum(1 for w in words if w in _ENGLISH_STOPWORDS)
    if en_hits >= 2 or (en_hits >= 1 and not _has_diacritics(stripped)):
        return False

    if _has_diacritics(stripped):
        return True
    if "|" in stripped or "||" in stripped or "｜" in stripped:
        return True
    if any(w in _SANSKRIT_LEXICAL_MARKERS for w in words):
        return True

    return False


def _match_fence_open(raw_line: str) -> tuple[str, int] | None:
    m = _FENCE_OPEN_RE.match(raw_line)
    if m is None:
        return None
    marker = m.group(1)
    # Per CommonMark 4.5, backtick fence info strings cannot contain backticks (prevents inline ```code``` false open)
    if marker[0] == "`" and "`" in raw_line[m.end() :]:
        return None
    return marker[0], len(marker)


def _is_fence_close(raw_line: str, fence_char: str, fence_len: int) -> bool:
    return bool(re.match(rf"^ {{0,3}}{re.escape(fence_char)}{{{fence_len},}}[ \t]*$", raw_line))


def _first_nfd_column(raw_line: str) -> int | None:
    """Return 1-based column of the first character that changes under NFC normalization in O(N) time."""
    if unicodedata.normalize("NFC", raw_line) == raw_line:
        return None
    n = len(raw_line)
    for idx, ch in enumerate(raw_line):
        if unicodedata.combining(ch) != 0:
            w_start = max(0, idx - 2)
            w_end = min(n, idx + 3)
            win = raw_line[w_start:w_end]
            if unicodedata.normalize("NFC", win) != win:
                return max(1, idx)
    return 1


def _split_lines_preserving_crlf(text: str) -> list[tuple[str, str]]:
    """Split on \\r\\n, standalone \\r, or \\n (never on \\x0c/\\u2028) and preserve exact line endings."""
    result: list[tuple[str, str]] = []
    for m in re.finditer(r"([^\r\n]*)(\r\n|\r|\n|$)", text):
        content, ending = m.group(1), m.group(2)
        if content == "" and ending == "" and m.start() == len(text):
            break
        result.append((content, ending))
    return result


def lint_iast(
    text: str,
    *,
    exempt_mantra_bija: bool = True,
    extra_bija_exemptions: set[str] | None = None,
    allow_initial_capital: bool = True,
    orthography: str = "standard",
) -> list[LintIssue]:
    """Audit IAST Sanskrit text and return structured philological lint issues.

    ``orthography`` options:
    - ``"standard"``: ``-m`` before explicit daṇḍa pause or vowel; ``-ṃ`` before consonants.
    - ``"homorganic"``: like standard, plus suggests homorganic nasals (ṅ/ñ/ṇ/n/m) before stops.
    - ``"anusvara"``: permissive of ``-ṃ`` before pause; only checks pre-vocalic ``-ṃ``.
    """
    if orthography not in ("standard", "homorganic", "anusvara"):
        raise ValueError(f"Unsupported orthography '{orthography}'.")

    extra_set = frozenset(w.lower() for w in (extra_bija_exemptions or set()))
    issues: list[LintIssue] = []
    active_fence: tuple[str, int] | None = None

    for line_idx, (raw_line, _ending) in enumerate(_split_lines_preserving_crlf(text), start=1):
        stripped_raw = raw_line.strip()
        if active_fence is not None:
            if _is_fence_close(raw_line, active_fence[0], active_fence[1]):
                active_fence = None
            continue
        opened = _match_fence_open(raw_line)
        if opened is not None:
            active_fence = opened
            continue
        if not stripped_raw or stripped_raw.startswith(">"):
            continue

        intervals = _protected_intervals(raw_line)

        # Remove protected spans when testing line language classification
        unmasked = _mask_protected_spans(raw_line, intervals)
        is_sanskrit_line = _classify_line_as_sanskrit(unmasked)

        # Skip apparatus notes (> ...), Chinese/English prose lines, and non-Sanskrit Markdown lines
        if not is_sanskrit_line:
            continue

        # IAST002: NFD decomposed diacritic check with exact column
        nfd_col = _first_nfd_column(raw_line)
        if nfd_col is not None and not _in_intervals(nfd_col - 1, nfd_col, intervals):
            issues.append(
                LintIssue(
                    rule_id="IAST002",
                    severity="warning",
                    line=line_idx,
                    column=nfd_col,
                    token="(NFD)",
                    message_zh="检出未归一化的拆散组合变音符（NFD），易致检索失效与字体错位，建议转为 NFC。",
                    message_en="Decomposed Unicode combining marks (NFD) detected; normalize to NFC.",
                    suggestion=unicodedata.normalize("NFC", raw_line),
                )
            )

        line = unicodedata.normalize("NFC", raw_line)
        intervals = _protected_intervals(line)

        # IAST001: Non-standard upper-dot ṁ / Ṁ
        for m in re.finditer(r"[ṁṀ]", line):
            if _in_intervals(m.start(), m.end(), intervals):
                continue
            issues.append(
                LintIssue(
                    rule_id="IAST001",
                    severity="error",
                    line=line_idx,
                    column=m.start() + 1,
                    token=m.group(0),
                    message_zh="随韵（anusvāra）使用上点「ṁ」，标准 IAST 作下点「ṃ」。",
                    message_en="Upper-dot 'ṁ' used for anusvāra; standard IAST uses lower-dot 'ṃ'.",
                    suggestion="ṃ",
                )
            )

        # IAST006: Fullwidth bar ｜ or stray non-Latin Indic script on an IAST Sanskrit line
        if is_sanskrit_line:
            for m in re.finditer(r"｜", line):
                if _in_intervals(m.start(), m.end(), intervals):
                    continue
                issues.append(
                    LintIssue(
                        rule_id="IAST006",
                        severity="warning",
                        line=line_idx,
                        column=m.start() + 1,
                        token="｜",
                        message_zh="梵文句读使用全角竖线「｜」，IAST 宜用半角「|」或「||」。",
                        message_en="Fullwidth bar '｜' in IAST clause; use ASCII '|' or '||'.",
                        suggestion="|",
                    )
                )
            for m_ind in _INDIC_SCRIPT_RE.finditer(line):
                if _in_intervals(m_ind.start(), m_ind.end(), intervals) or "\t" in line:
                    continue
                issues.append(
                    LintIssue(
                        rule_id="IAST006",
                        severity="warning",
                        line=line_idx,
                        column=m_ind.start() + 1,
                        token=m_ind.group(0),
                        message_zh=f"IAST 行内混入非拉丁婆罗米系文字「{m_ind.group(0)}」。",
                        message_en=f"Non-Latin Indic characters '{m_ind.group(0)}' mixed into IAST line.",
                    )
                )

        # Word-level checks
        word_matches = [
            wm for wm in IAST_WORD_RE.finditer(line) if not _in_intervals(wm.start(), wm.end(), intervals)
        ]

        # IAST005: Mid-compound uppercase (ONLY on words containing IAST diacritics and NOT all-caps!)
        for wm in word_matches:
            word = wm.group(0)
            core = word.lstrip("'")
            if len(core) <= 1 or core.isupper():
                continue
            if _has_diacritics(core):
                tail = core[1:] if allow_initial_capital else core
                if any(ch.isupper() for ch in tail):
                    issues.append(
                        LintIssue(
                            rule_id="IAST005",
                            severity="warning",
                            line=line_idx,
                            column=wm.start() + 1,
                            token=word,
                            message_zh=f"含变音符之梵文复合词内部出现大写字母「{word}」，IAST 复合词中段宜小写。",
                            message_en=f"Mid-compound uppercase in '{word}'; IAST compounds are normally lowercase.",
                            suggestion=word.lower(),
                        )
                    )

        # Sandhi checks (IAST003 / IAST004) apply ONLY on genuine Sanskrit lines (never on CJK note lines!)
        if not is_sanskrit_line:
            continue

        lower_words_on_line = {wm.group(0).lower().replace("ṁ", "ṃ") for wm in word_matches}
        line_is_mantra = bool(lower_words_on_line & _MANTRA_LINE_MARKERS)

        for idx, wm in enumerate(word_matches):
            word = wm.group(0)
            col = wm.start() + 1
            low_word = word.lower().replace("ṁ", "ṃ")
            after_pos = wm.end()
            next_wm = word_matches[idx + 1] if idx + 1 < len(word_matches) else None
            between = line[after_pos : next_wm.start()] if next_wm else line[after_pos:]

            # Explicit pause ONLY when followed by daṇḍa (|, ||, ।, ॥, ｜) — line break alone is NOT a pause!
            has_explicit_danda = bool(re.search(r"[|।॥｜]", between))
            has_other_separator = bool(re.search(r"[,;:!?()\[\]\t/]", between))

            if low_word.endswith("ṃ"):
                if _is_exempt_bija_or_mantra_token(low_word, line_is_mantra, exempt_mantra_bija, extra_set):
                    continue
                m_char = "M" if word[-1].isupper() else "m"
                fixed = word[:-1] + m_char
                if has_explicit_danda and orthography != "anusvara":
                    issues.append(
                        LintIssue(
                            rule_id="IAST003",
                            severity="info",
                            line=line_idx,
                            column=col,
                            token=word,
                            message_zh=f"句读停顿前作随韵「{word}」，标准校订体例多作唇鼻音「{fixed}」。",
                            message_en=f"Pre-daṇḍa '-ṃ' in '{word}'; standard critical editions prefer '-m' ('{fixed}').",
                            suggestion=fixed,
                        )
                    )
                elif not has_explicit_danda and not has_other_separator and next_wm is not None:
                    next_low = next_wm.group(0).lower().lstrip("'")
                    if next_low and next_low[0] in IAST_VOWEL_CHARS:
                        issues.append(
                            LintIssue(
                                rule_id="IAST003",
                                severity="info",
                                line=line_idx,
                                column=col,
                                token=word,
                                message_zh=f"后接元音词「{next_wm.group(0)}」时作「{word}」，连读体例多作「{fixed}」。",
                                message_en=f"Pre-vocalic '-ṃ' in '{word}' before '{next_wm.group(0)}'; expected '{fixed}'.",
                                suggestion=fixed,
                            )
                        )
                    elif orthography == "homorganic" and next_low:
                        stop_head = next_low[0]
                        if stop_head in HOMORGANIC_NASAL_FOR_STOP:
                            nasal = HOMORGANIC_NASAL_FOR_STOP[stop_head]
                            hom_fixed = word[:-1] + nasal
                            issues.append(
                                LintIssue(
                                    rule_id="IAST003",
                                    severity="info",
                                    line=line_idx,
                                    column=col,
                                    token=word,
                                    message_zh=f"塞音「{next_wm.group(0)}」前作通用随韵「{word}」，同部位鼻音体例可作「{hom_fixed}」。",
                                    message_en=f"Anusvāra '{word}' before stop '{next_wm.group(0)}'; homorganic nasal option is '{hom_fixed}'.",
                                    suggestion=hom_fixed,
                                )
                            )

            elif (
                low_word.endswith("m")
                and low_word not in _ENGLISH_M_WORDS
                and not has_explicit_danda
                and not has_other_separator
                and next_wm is not None
            ):
                next_low = next_wm.group(0).lower()
                if next_low and next_low[0] in IAST_CONSONANT_STARTS:
                    m_dot = "Ṃ" if word[-1].isupper() else "ṃ"
                    if orthography == "homorganic" and next_low[0] in HOMORGANIC_NASAL_FOR_STOP:
                        nasal = HOMORGANIC_NASAL_FOR_STOP[next_low[0]]
                        fixed = word[:-1] + (nasal.upper() if word[-1].isupper() else nasal)
                    else:
                        fixed = word[:-1] + m_dot
                    issues.append(
                        LintIssue(
                            rule_id="IAST004",
                            severity="info",
                            line=line_idx,
                            column=col,
                            token=word,
                            message_zh=f"辅音词「{next_wm.group(0)}」前作「{word}」，句内连声体例多作「{fixed}」。",
                            message_en=f"Pre-consonantal '-m' in '{word}' before '{next_wm.group(0)}'; sandhi option is '{fixed}'.",
                            suggestion=fixed,
                        )
                    )

    return issues


def fix_iast(
    text: str,
    *,
    fix_sandhi: bool = False,
    lowercase_compounds: bool = False,
    exempt_mantra_bija: bool = True,
    extra_bija_exemptions: set[str] | None = None,
    orthography: str = "standard",
) -> str:
    """Auto-fix IAST text safely while preserving CRLF/LF line endings and non-Sanskrit spans.

    By default, ONLY lossless normalization is applied (``ṁ`` -> ``ṃ``, NFC, fullwidth ``｜`` on
    Sanskrit lines). Pass ``fix_sandhi=True`` and/or ``lowercase_compounds=True`` to opt into
    editorial sandhi and compound-casing rewrites on detected Sanskrit lines.
    """
    extra_set = frozenset(w.lower() for w in (extra_bija_exemptions or set()))
    out_chunks: list[str] = []
    active_fence: tuple[str, int] | None = None

    for raw_line, ending in _split_lines_preserving_crlf(text):
        stripped_raw = raw_line.strip()
        if active_fence is not None:
            if _is_fence_close(raw_line, active_fence[0], active_fence[1]):
                active_fence = None
            out_chunks.append(raw_line + ending)
            continue
        opened = _match_fence_open(raw_line)
        if opened is not None:
            active_fence = opened
            out_chunks.append(raw_line + ending)
            continue
        if not stripped_raw or stripped_raw.startswith(">"):
            out_chunks.append(raw_line + ending)
            continue

        intervals = _protected_intervals(raw_line)
        unmasked_probe = _mask_protected_spans(raw_line, intervals)
        is_sanskrit_line = _classify_line_as_sanskrit(unmasked_probe)
        if not is_sanskrit_line:
            out_chunks.append(raw_line + ending)
            continue

        # Segment line by protected spans so code/URLs/flags/quoted grammar tokens are untouched
        norm_segments: list[str] = []
        cursor = 0
        for s_pos, e_pos in intervals:
            if s_pos > cursor:
                seg = unicodedata.normalize("NFC", raw_line[cursor:s_pos])
                seg = seg.replace("ṁ", "ṃ").replace("Ṁ", "Ṃ")
                if is_sanskrit_line:
                    seg = seg.replace("｜", "|")
                norm_segments.append(seg)
            norm_segments.append(raw_line[s_pos:e_pos])
            cursor = e_pos
        if cursor < len(raw_line):
            seg = unicodedata.normalize("NFC", raw_line[cursor:])
            seg = seg.replace("ṁ", "ṃ").replace("Ṁ", "Ṃ")
            if is_sanskrit_line:
                seg = seg.replace("｜", "|")
            norm_segments.append(seg)

        line = "".join(norm_segments)
        if not (fix_sandhi or lowercase_compounds):
            out_chunks.append(line + ending)
            continue

        intervals = _protected_intervals(line)
        matches = [
            wm for wm in IAST_WORD_RE.finditer(line) if not _in_intervals(wm.start(), wm.end(), intervals)
        ]
        if not matches:
            out_chunks.append(line + ending)
            continue

        lower_words_on_line = {wm.group(0).lower() for wm in matches}
        line_is_mantra = bool(lower_words_on_line & _MANTRA_LINE_MARKERS)

        pieces: list[str] = []
        pos_cursor = 0
        for idx, wm in enumerate(matches):
            pieces.append(line[pos_cursor : wm.start()])
            word = wm.group(0)
            core = word.lstrip("'")

            if lowercase_compounds and len(core) > 1 and not core.isupper() and _has_diacritics(core):
                if any(ch.isupper() for ch in core[1:]):
                    word = word.lower()

            if fix_sandhi and is_sanskrit_line:
                if orthography == "homorganic":
                    word = re.sub(
                        r"ṃ([kgcjṭḍtdpb])",
                        lambda m_in: HOMORGANIC_NASAL_FOR_STOP[m_in.group(1).lower()] + m_in.group(1),
                        word,
                        flags=re.IGNORECASE,
                    )
                low_word = word.lower()
                next_wm = matches[idx + 1] if idx + 1 < len(matches) else None
                between = line[wm.end() : next_wm.start()] if next_wm else line[wm.end() :]
                has_explicit_danda = bool(re.search(r"[|।॥]", between))
                has_other_separator = bool(re.search(r"[,;:!?()\[\]\t/]", between))

                if low_word.endswith("ṃ") and not _is_exempt_bija_or_mantra_token(
                    low_word, line_is_mantra, exempt_mantra_bija, extra_set
                ):
                    m_char = "M" if word[-1].isupper() else "m"
                    if has_explicit_danda and orthography != "anusvara":
                        word = word[:-1] + m_char
                    elif not has_explicit_danda and not has_other_separator and next_wm is not None:
                        next_low = next_wm.group(0).lower().lstrip("'")
                        if next_low and next_low[0] in IAST_VOWEL_CHARS:
                            word = word[:-1] + m_char
                        elif orthography == "homorganic" and next_low and next_low[0] in HOMORGANIC_NASAL_FOR_STOP:
                            word = word[:-1] + HOMORGANIC_NASAL_FOR_STOP[next_low[0]]
                elif (
                    low_word.endswith("m")
                    and low_word not in _ENGLISH_M_WORDS
                    and not has_explicit_danda
                    and not has_other_separator
                    and next_wm is not None
                ):
                    next_low = next_wm.group(0).lower()
                    if next_low and next_low[0] in IAST_CONSONANT_STARTS:
                        if orthography == "homorganic" and next_low[0] in HOMORGANIC_NASAL_FOR_STOP:
                            nasal = HOMORGANIC_NASAL_FOR_STOP[next_low[0]]
                            word = word[:-1] + (nasal.upper() if word[-1].isupper() else nasal)
                        else:
                            word = word[:-1] + ("Ṃ" if word[-1].isupper() else "ṃ")

            pieces.append(word)
            pos_cursor = wm.end()

        pieces.append(line[pos_cursor:])
        out_chunks.append("".join(pieces) + ending)

    return "".join(out_chunks)
