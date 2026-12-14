"""Sanskrit prosody (Chandas) analyzer and collation helper.

Syllabifies Sanskrit verses across continuous pāda sandhi, computes Laghu (⏑, 1 mātrā)
and Guru (—, 2 mātrās) weights (including Pāṇini 6.1.73 ``che ca`` positional length
before ``ch``), identifies Anuṣṭubh/Śloka (Pathyā & Vipulā variants), 21 Samavṛtta
fixed meters generated directly from classical tri-syllabic ``gaṇa`` definitions,
Upajāti, and 8-gaṇa Āryā mātrā-vṛtta.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import re
import unicodedata

from .translit import Token, convert_script, tokenize

SHORT_VOWELS = frozenset({"a", "i", "u", "ṛ", "ḷ"})
LONG_VOWELS = frozenset({"ā", "ī", "ū", "ṝ", "ḹ", "e", "ai", "o", "au"})

# Classical Chandaḥśāstra gaṇa table (ya-mā-tā-rā-ja-bhā-na-sa-la-gam)
GANA_MAP: dict[str, str] = {
    "ya": "LGG",
    "ma": "GGG",
    "ta": "GGL",
    "ra": "GLG",
    "ja": "LGL",
    "bha": "GLL",
    "na": "LLL",
    "sa": "LLG",
    "la": "L",
    "ga": "G",
}


def build_gana_pattern(gana_spec: str) -> str:
    return "".join(GANA_MAP[g] for g in gana_spec.split())


# (Chinese scholarly name [marking modern coined names explicitly], gaṇa specification)
SAMAVRTTA_SPECS: dict[str, tuple[str, str]] = {
    "Indravajrā": ("因陀罗金刚律（今拟，11音节）", "ta ta ja ga ga"),
    "Upendravajrā": ("近因陀罗金刚律（今拟，11音节）", "ja ta ja ga ga"),
    "Dodhaka": ("动摇律（今拟，11音节）", "bha bha bha ga ga"),
    "Śālinī": ("贞女律（今拟，11音节）", "ma ta ta ga ga"),
    "Rathoddhatā": ("车扬律（今拟，11音节）", "ra na ra la ga"),
    "Svāgatā": ("善来律（今拟，11音节）", "ra na bha ga ga"),
    "Vaṃśastha": ("竹立律（今拟，12音节）", "ja ta ja ra"),
    "Indravaṃśā": ("因陀罗竹律（今拟，12音节）", "ta ta ja ra"),
    "Drutavilambita": ("疾徐律（今拟，12音节）", "na bha bha ra"),
    "Bhujaṅgaprayāta": ("蛇行律（今拟，12音节）", "ya ya ya ya"),
    "Toṭaka": ("欢舞律（今拟，12音节）", "sa sa sa sa"),
    "Praharṣiṇī": ("极喜律（今拟，13音节）", "ma na ja ra ga"),
    "Vasantatilakā": ("春饰律（今拟，14音节）", "ta bha ja ja ga ga"),
    "Mālinī": ("花鬘律（今拟，15音节）", "na na ma ya ya"),
    "Pañcacāmara": ("五拂律（今拟，16音节）", "ja ra ja ra ja ga"),
    "Mandākrāntā": ("缓步律（今拟，17音节）", "ma bha na ta ta ga ga"),
    "Śikhariṇī": ("峰顶律（今拟，17音节）", "ya ma na sa bha la ga"),
    "Pṛthvī": ("地律（今拟，17音节）", "ja sa ja sa ya la ga"),
    "Hariṇī": ("牝鹿律（今拟，17音节）", "na sa ma ra sa la ga"),
    "Śārdūlavikrīḍita": ("虎戏律（今拟，19音节）", "ma sa ja sa ta ta ga"),
    "Sragdharā": ("持鬘律（今拟，21音节）", "ma ra bha na ya ya ya"),
}

SAMAVRTTA_PATTERNS: dict[str, tuple[str, str]] = {
    name: (zh_label, build_gana_pattern(spec))
    for name, (zh_label, spec) in SAMAVRTTA_SPECS.items()
}


@dataclass(frozen=True, slots=True)
class Syllable:
    text: str
    vowel: str
    weight: str  # "L" (Laghu ⏑) or "G" (Guru —)
    matras: int  # 1 or 2

    @property
    def symbol(self) -> str:
        return "⏑" if self.weight == "L" else "—"


@dataclass(slots=True)
class PadaAnalysis:
    index: int
    raw_text: str
    syllables: list[Syllable]
    pattern: str
    symbols: str
    matra_total: int
    matched_meter: str = ""
    notes_zh: list[str] = field(default_factory=list)
    notes_en: list[str] = field(default_factory=list)

    @property
    def syllable_count(self) -> int:
        return len(self.syllables)


@dataclass(slots=True)
class MeterAnalysis:
    meter_name: str
    meter_name_zh: str
    is_valid: bool
    padas: list[PadaAnalysis]
    collation_warnings_zh: list[str] = field(default_factory=list)
    collation_warnings_en: list[str] = field(default_factory=list)


def _strip_metadata_and_verse_numbers(verse_text: str) -> str:
    """Remove Markdown headings/notes and trailing verse numbers like || 1.2 ||, || 1a ||, or || Śikṣ 12 ||."""
    norm_text = unicodedata.normalize("NFC", verse_text)
    kept_lines: list[str] = []
    for raw_ln in norm_text.splitlines():
        s = raw_ln.strip()
        if not s or s.startswith(("#", ">", "```")):
            continue
        kept_lines.append(s)
    joined = "\n".join(kept_lines)
    # Strip verse colophon numbers (must contain at least one digit, up to 3 short tokens including IAST abbreviations)
    tok_cls = r"[A-Za-zĀāĪīŪūṚṛṜṝḶḷḸḹṄṅÑñṬṭḌḍṆṇŚśṢṣṂṃḤḥ0-9०-९._-]"
    danda_num_re = (
        r"(?:\|\||॥|𑗃)\s*"
        rf"(?=(?:{tok_cls}|\s){{0,24}}[0-9०-९])"
        rf"{tok_cls}+(?:\s+{tok_cls}+){{0,2}}"
        r"\s*(?:\|\||॥|𑗃)"
    )
    bracket_num_re = (
        r"\[\s*"
        rf"(?=(?:{tok_cls}|\s){{0,24}}[0-9०-९])"
        rf"{tok_cls}+(?:\s+{tok_cls}+){{0,2}}"
        r"\s*\]"
    )
    joined = re.sub(danda_num_re, "||", joined)
    joined = re.sub(bracket_num_re, "", joined)
    return joined


def syllabify_pada(text: str, source_script: str = "iast") -> list[Syllable]:
    """Syllabify a single pāda across word boundaries with akṣara-aligned display."""
    iast_text = convert_script(text, source_script, "iast") if source_script.lower() != "iast" else text
    tokens = tokenize(iast_text, "iast", preserve_protected=False)
    phon_tokens: list[Token] = [t for t in tokens if t.kind in ("cons", "vowel", "mark")]
    if not phon_tokens:
        return []

    vowel_indices = [idx for idx, t in enumerate(phon_tokens) if t.kind == "vowel"]
    if not vowel_indices:
        return []

    # Group display tokens according to Sanskrit akṣara orthography:
    # All consonants immediately preceding a vowel belong to that akṣara onset,
    # while marks (ṃ, ḥ, m̐) and pāda-final virāma consonants attach to the preceding vowel.
    syllables: list[Syllable] = []
    for v_pos_idx, v_tok_idx in enumerate(vowel_indices):
        v_tok = phon_tokens[v_tok_idx]
        if v_pos_idx == 0:
            ak_start = 0
        else:
            prev_v = vowel_indices[v_pos_idx - 1]
            # Start after any marks attached to prev_v
            k = prev_v + 1
            while k < v_tok_idx and phon_tokens[k].kind == "mark":
                k += 1
            ak_start = k

        next_v = vowel_indices[v_pos_idx + 1] if v_pos_idx + 1 < len(vowel_indices) else len(phon_tokens)
        after_tokens = phon_tokens[v_tok_idx + 1 : next_v]

        if v_pos_idx + 1 == len(vowel_indices):
            ak_end = len(phon_tokens)
        else:
            k = v_tok_idx + 1
            while k < next_v and phon_tokens[k].kind == "mark":
                k += 1
            ak_end = k

        syl_text = "".join(t.value for t in phon_tokens[ak_start:ak_end])

        has_mark = any(t.kind == "mark" for t in after_tokens)
        following_cons = [t for t in after_tokens if t.kind == "cons"]

        # Pāṇini 6.1.73 (che ca): single 'ch' after a short vowel geminates to 'cch', making syllable Guru
        followed_by_ch = len(following_cons) >= 1 and following_cons[0].value == "ch"
        is_at_end_with_coda = (v_pos_idx + 1 == len(vowel_indices)) and (len(following_cons) >= 1)

        is_guru = (
            (v_tok.value in LONG_VOWELS)
            or has_mark
            or (len(following_cons) >= 2)
            or followed_by_ch
            or is_at_end_with_coda
        )
        weight = "G" if is_guru else "L"
        syllables.append(
            Syllable(
                text=syl_text,
                vowel=v_tok.value,
                weight=weight,
                matras=2 if is_guru else 1,
            )
        )

    return syllables


def _pattern_matches_fixed(actual: str, expected: str) -> bool:
    if len(actual) != len(expected):
        return False
    return actual[:-1] == expected[:-1]


def _matches_any_samavrtta(pattern: str) -> bool:
    return any(_pattern_matches_fixed(pattern, tpl) for _zh, tpl in SAMAVRTTA_PATTERNS.values())


def _try_split_even_samavrtta_half_line(chunk: str, syls: list[Syllable]) -> tuple[tuple[str, str], bool] | None:
    """If a line contains two concatenated Samavṛtta/Upajāti pādas (22..42 even syllables), split in half."""
    n = len(syls)
    if n < 22 or n > 42 or n % 2 != 0:
        return None
    half = n // 2
    left_pat = "".join(s.weight for s in syls[:half])
    right_pat = "".join(s.weight for s in syls[half:])

    indra_tpl = SAMAVRTTA_PATTERNS["Indravajrā"][1]
    upendra_tpl = SAMAVRTTA_PATTERNS["Upendravajrā"][1]
    matches_pair = any(
        _pattern_matches_fixed(left_pat, tpl) and _pattern_matches_fixed(right_pat, tpl)
        for _zh, tpl in SAMAVRTTA_PATTERNS.values()
    ) or (
        (_pattern_matches_fixed(left_pat, indra_tpl) or _pattern_matches_fixed(left_pat, upendra_tpl))
        and (_pattern_matches_fixed(right_pat, indra_tpl) or _pattern_matches_fixed(right_pat, upendra_tpl))
    )
    if not matches_pair:
        return None

    words = chunk.split()
    for k in range(1, len(words)):
        left_w = " ".join(words[:k])
        right_w = " ".join(words[k:])
        if len(syllabify_pada(left_w, "iast")) == half and len(syllabify_pada(right_w, "iast")) == half:
            return (left_w, right_w), False

    return ("".join(s.text for s in syls[:half]), "".join(s.text for s in syls[half:])), True


def _try_split_near_ardhasloka(line: str) -> tuple[str, str] | None:
    """Split a 15- or 17-syllable Anuṣṭubh half-verse (with 1 omitted/extra syllable) near syllable 8."""
    words = line.split()
    if len(words) < 2:
        return None
    best_pair: tuple[str, str] | None = None
    best_diff = 99
    for k in range(1, len(words)):
        left = " ".join(words[:k])
        right = " ".join(words[k:])
        ls = len(syllabify_pada(left, "iast"))
        rs = len(syllabify_pada(right, "iast"))
        diff = abs(ls - 8) + abs(rs - 8)
        if diff < best_diff and 7 <= ls <= 9 and 7 <= rs <= 9:
            best_diff = diff
            best_pair = (left, right)
    return best_pair


def split_into_padas(iast_verse_text: str) -> tuple[list[str], dict[int, int]]:
    """Split IAST verse text into pādas.

    Returns ``(padas, midword_splits)`` where ``midword_splits`` maps
    1-based pāda index -> midpoint syllable count when split inside a compound.
    """
    cleaned = _strip_metadata_and_verse_numbers(iast_verse_text)
    raw_chunks = re.split(r"(?:\|\||[|।॥\n;/]+)", cleaned)
    chunks = [c.strip() for c in raw_chunks if c.strip() and syllabify_pada(c, "iast")]

    chunk_syls = [syllabify_pada(c, "iast") for c in chunks]
    has_16_chunk = any(len(s) == 16 and not _matches_any_samavrtta("".join(x.weight for x in s)) for s in chunk_syls)

    expanded: list[str] = []
    midword_splits: dict[int, int] = {}

    for chunk, syls in zip(chunks, chunk_syls):
        pat = "".join(s.weight for s in syls)

        # 1. Single-pāda match against 11..21 syllable Samavṛtta template -> keep intact
        if _matches_any_samavrtta(pat):
            expanded.append(chunk)
            continue

        # 2. Half-stanza (2-pāda per line) Samavṛtta / Upajāti (22..42 even syllables) -> split into 2 pādas
        even_half = _try_split_even_samavrtta_half_line(chunk, syls)
        if even_half is not None:
            pair, is_midword = even_half
            half_cnt = len(syls) // 2
            expanded.append(pair[0])
            if is_midword:
                midword_splits[len(expanded)] = half_cnt
            expanded.append(pair[1])
            if is_midword:
                midword_splits[len(expanded)] = half_cnt
            continue

        # 3. Subdivide 16-syllable Anuṣṭubh ardhaślokas into 8 + 8 pādas
        if len(syls) == 16:
            word_split = _try_split_ardhasloka_on_space(chunk)
            if word_split is not None:
                expanded.extend(word_split)
            else:
                left_s = "".join(s.text for s in syls[:8])
                right_s = "".join(s.text for s in syls[8:])
                expanded.append(left_s)
                midword_splits[len(expanded)] = 8
                expanded.append(right_s)
                midword_splits[len(expanded)] = 8
            continue

        # 4. If sibling line is a 16-syllable Anuṣṭubh half-verse and this line is 15 or 17 syllables
        # (not matching Mālinī/Hariṇī/Mandākrāntā), split near syllable 8 to surface 7/9-syllable anomaly
        if has_16_chunk and len(syls) in (15, 17):
            near_pair = _try_split_near_ardhasloka(chunk)
            if near_pair is not None:
                expanded.extend(near_pair)
                continue

        expanded.append(chunk)

    return expanded, midword_splits


def _try_split_ardhasloka_on_space(line: str) -> tuple[str, str] | None:
    words = line.split()
    if len(words) < 2:
        return None
    for k in range(1, len(words)):
        left = " ".join(words[:k])
        right = " ".join(words[k:])
        if len(syllabify_pada(left, "iast")) == 8 and len(syllabify_pada(right, "iast")) == 8:
            return (left, right)
    return None


def _verify_arya_half(syllables: list[Syllable], is_second_half: bool) -> bool:
    """Verify strict 8-gaṇa Āryā structure.

    First half: gaṇas 1..7 = [4, 4, 4, 4, 4, 4, 4] mātrās + gaṇa 8 (1 syllable, functionally 2 mātrās);
                gaṇa 6 must be LGL or LLLL; odd gaṇas (1, 3, 5, 7) cannot be LGL (Ja-gaṇa).
    Second half: gaṇas 1..7 = [4, 4, 4, 4, 4, 1, 4] mātrās + gaṇa 8 (1 syllable);
                gaṇa 6 must be a single L (1 mātrā); odd gaṇas (1, 3, 5, 7) cannot be LGL.
    """
    if len(syllables) < 10:
        return False
    target_ganas = [4, 4, 4, 4, 4, 1, 4] if is_second_half else [4, 4, 4, 4, 4, 4, 4]
    idx = 0
    n = len(syllables)

    for gana_num, expected_matras in enumerate(target_ganas, start=1):
        acc = 0
        pats: list[str] = []
        while idx < n and acc < expected_matras:
            acc += syllables[idx].matras
            pats.append(syllables[idx].weight)
            idx += 1
        if acc != expected_matras:
            return False
        gana_pat = "".join(pats)
        if gana_num in (1, 3, 5, 7) and gana_pat == "LGL":
            return False
        if not is_second_half and gana_num == 6 and gana_pat not in ("LGL", "LLLL"):
            return False
        if is_second_half and gana_num == 6 and gana_pat != "L":
            return False

    # Remaining must be exactly 1 final syllable (gaṇa 8)
    return (n - idx) == 1


def _classify_sloka_pada(
    pattern: str,
    is_even_pada: bool,
    *,
    bhs_mode: bool = False,
) -> tuple[bool, str, str, str]:
    if len(pattern) != 8:
        return (
            False,
            "Length mismatch",
            f"音节数为 {len(pattern)}（室路迦模板为 8 音节）。",
            f"Syllable count is {len(pattern)} (expected 8 for Anuṣṭubh).",
        )

    cadence = pattern[4:7]
    s2_3 = pattern[1:3]
    s2_4 = pattern[1:4]
    s4 = pattern[3]

    if is_even_pada:
        if cadence == "LGL":
            if s2_3 == "LL":
                if bhs_mode:
                    return (
                        True,
                        "BHS Even (s2-3 LL)",
                        "偶数句第5至7音节合律（LGL），第2、3音节连轻（⏑ ⏑）按 BHS 宽容模式放行。",
                        "Even-pāda cadence LGL valid; syllables 2-3 L-L accepted under BHS mode.",
                    )
                return (
                    False,
                    "BHS candidate (s2-3 LL)",
                    "偶数句第5至7音节虽为 LGL，但第2、3音节连轻（⏑ ⏑）违古典室路迦禁律（属 BHS 宽式候选，可开启 --bhs 放行）。",
                    "Even-pāda syllables 2-3 are L-L, violating classical Anuṣṭubh opening constraint (enable --bhs for BHS licence).",
                )
            if s2_4 == "GLG":
                if bhs_mode:
                    return (
                        True,
                        "BHS Even (s2-4 GLG)",
                        "偶数句第5至7音节合律（LGL），第2至4音节为 ra-gaṇa（— ⏑ —），按 BHS 宽容模式放行。",
                        "Even-pāda cadence LGL valid; syllables 2-4 G-L-G (ra-gaṇa) accepted under BHS mode.",
                    )
                return (
                    False,
                    "Irregular even opening (s2-4 GLG)",
                    "偶数句第2至4音节为 — ⏑ —（ra-gaṇa），违古典室路迦偶句开首禁律（可开启 --bhs 宽容模式放行）。",
                    "Even-pāda syllables 2-4 are G-L-G (ra-gaṇa), disallowed in classical Anuṣṭubh (enable --bhs for BHS licence).",
                )
            return (
                True,
                "Even Pathyā (⏑—⏑)",
                "偶数句古典正格（第5至7音节 ⏑ — ⏑，且开首合于古典律则）合律。",
                "Valid classical even-pāda Pathyā (syllables 5-7: ⏑ — ⏑).",
            )
        if bhs_mode and s2_3 != "LL":
            return (
                True,
                f"BHS even cadence ({cadence})",
                f"偶数句第5至7音节为 {cadence}（BHS 混合梵语宽容模式放行；古典室路迦标准为 LGL）。",
                f"Even-pāda cadence {cadence} accepted under BHS mode (classical standard: LGL).",
            )
        return (
            False,
            f"Irregular even cadence ({cadence})",
            f"偶数句第5至7音节为 {cadence}（古典室路迦标准为 LGL ⏑—⏑），请核查佛教混合梵语格律或底本异文。",
            f"Non-standard even-pāda cadence {cadence} (classical standard: LGL ⏑—⏑).",
        )

    # Odd pāda: Pathyā (LGG) or 4 Vipulās (each classical Vipulā requires syllable 4 to be Guru 'G', and s2-3 != 'LL')
    odd_variants = {
        "LGG": ("Pathyā 正格", "Odd Pathyā (⏑——)", False),
        "LLL": ("Na-vipulā 变格", "Odd Na-vipulā (⏑⏑⏑)", True),
        "GLL": ("Bha-vipulā 变格", "Odd Bha-vipulā (—⏑⏑)", True),
        "GGG": ("Ma-vipulā 变格", "Odd Ma-vipulā (———)", True),
        "GLG": ("Ra-vipulā 变格", "Odd Ra-vipulā (—⏑—)", True),
    }
    if cadence in odd_variants:
        zh_label, en_label, requires_s4_guru = odd_variants[cadence]
        violates_s2_3 = s2_3 == "LL"
        violates_s4 = requires_s4_guru and (s4 != "G")

        if not violates_s2_3 and not violates_s4:
            return (
                True,
                en_label,
                f"奇数句合于古典 {zh_label}（第5至7音节 {cadence}）。",
                f"Valid classical odd-pāda {en_label} (syllables 5-7: {cadence}).",
            )

        reasons_zh: list[str] = []
        reasons_en: list[str] = []
        if violates_s2_3:
            reasons_zh.append("第2、3音节连轻（⏑ ⏑）")
            reasons_en.append("syllables 2-3 are L-L")
        if violates_s4:
            reasons_zh.append(f"{zh_label}要求第4音节为重音（当前为轻音 ⏑）")
            reasons_en.append(f"{en_label} requires 4th syllable Guru (got Laghu)")

        detail_zh = "；".join(reasons_zh)
        detail_en = "; ".join(reasons_en)
        if bhs_mode and not (violates_s2_3 and violates_s4):
            return (
                True,
                f"BHS {en_label}",
                f"奇数句第5至7音节为 {cadence}（{detail_zh}，按 BHS 宽容模式放行）。",
                f"Odd-pāda {cadence} ({detail_en}; accepted under BHS mode).",
            )
        return (
            False,
            f"Irregular {en_label}",
            f"奇数句第5至7音节虽为 {cadence}，但{detail_zh}，不合古典室路迦严格律则。",
            f"Odd-pāda cadence {cadence} fails classical constraints: {detail_en}.",
        )

    if bhs_mode and s2_3 != "LL":
        return (
            True,
            f"BHS odd cadence ({cadence})",
            f"奇数句第5至7音节为 {cadence}（BHS 混合梵语宽容模式放行）。",
            f"Odd-pāda cadence {cadence} accepted under BHS mode.",
        )

    return (
        False,
        f"Non-classical odd cadence ({cadence})",
        f"奇数句第5至7音节为 {cadence}，不在古典 Pathyā 与四类 Vipulā 之列。",
        f"Odd-pāda cadence {cadence} outside classical Pathyā/Vipulā.",
    )


def _auto_detect_abugida_script(text: str, declared_script: str) -> str:
    s = declared_script.lower().strip()
    if s != "iast":
        return s
    body = _strip_metadata_and_verse_numbers(text)
    has_latin = any("a" <= c.lower() <= "z" for c in body)
    if not has_latin:
        if any(0x11580 <= ord(c) <= 0x115FF for c in body):
            return "siddham"
        if any(0x0900 <= ord(c) <= 0x097F for c in body):
            return "devanagari"
    return s


def analyze_verse(
    verse_text: str,
    source_script: str = "iast",
    *,
    bhs_mode: bool = False,
) -> MeterAnalysis:
    """Analyze prosodic meter across any supported script (IAST, Devanāgarī, Siddham, HK, SLP1)."""
    precleaned = _strip_metadata_and_verse_numbers(verse_text)
    eff_script = _auto_detect_abugida_script(precleaned, source_script)
    iast_text = (
        convert_script(precleaned, eff_script, "iast", strip_siddham_sign=True)
        if eff_script != "iast"
        else precleaned
    )
    pada_strings, midword_splits = split_into_padas(iast_text)
    if not pada_strings:
        return MeterAnalysis(
            meter_name="Empty",
            meter_name_zh="空文本",
            is_valid=False,
            padas=[],
        )

    padas: list[PadaAnalysis] = []
    for idx, p_str in enumerate(pada_strings, start=1):
        syls = syllabify_pada(p_str, source_script="iast")
        pattern = "".join(s.weight for s in syls)
        symbols = " ".join(s.symbol for s in syls)
        matras = sum(s.matras for s in syls)
        pa = PadaAnalysis(
            index=idx,
            raw_text=p_str,
            syllables=syls,
            pattern=pattern,
            symbols=symbols,
            matra_total=matras,
        )
        if idx in midword_splits:
            split_pos = midword_splits[idx]
            pa.notes_zh.append(f"注：本半颂无空格词界，已按第{split_pos}音节中点切分（句界位于连写词内）。")
            pa.notes_en.append(f"Note: half-verse split at syllable {split_pos} midpoint inside continuous compound.")
        padas.append(pa)

    counts = [p.syllable_count for p in padas]
    warnings_zh: list[str] = []
    warnings_en: list[str] = []

    # 1. Exact Samavṛtta match across all pādas
    for m_name, (m_zh, template) in SAMAVRTTA_PATTERNS.items():
        if all(_pattern_matches_fixed(p.pattern, template) for p in padas):
            for p in padas:
                p.matched_meter = m_name
                p.notes_zh.append(f"契合 {m_zh}。")
                p.notes_en.append(f"Matches {m_name} ({len(template)} syllables).")
            return MeterAnalysis(
                meter_name=m_name,
                meter_name_zh=m_zh,
                is_valid=True,
                padas=padas,
            )

    # 2. Upajāti (Indravajrā + Upendravajrā mixture)
    indra_tpl = SAMAVRTTA_PATTERNS["Indravajrā"][1]
    upendra_tpl = SAMAVRTTA_PATTERNS["Upendravajrā"][1]
    if all(
        _pattern_matches_fixed(p.pattern, indra_tpl) or _pattern_matches_fixed(p.pattern, upendra_tpl)
        for p in padas
    ):
        for p in padas:
            sub = "Indravajrā" if _pattern_matches_fixed(p.pattern, indra_tpl) else "Upendravajrā"
            p.matched_meter = f"Upajāti ({sub})"
            p.notes_zh.append(f"契合近生律（今拟，Upajāti，本句为 {sub}）。")
            p.notes_en.append(f"Matches Upajāti ({sub}).")
        return MeterAnalysis(
            meter_name="Upajāti",
            meter_name_zh="近生律（今拟，11音节混合格）",
            is_valid=True,
            padas=padas,
        )

    # 3. Near-miss Samavṛtta (at least 2 pādas total, all but 1 match template, and outlier within +-2 syllables)
    if len(padas) >= 2:
        for m_name, (m_zh, template) in SAMAVRTTA_PATTERNS.items():
            matched_padas = [p for p in padas if _pattern_matches_fixed(p.pattern, template)]
            outliers = [p for p in padas if not _pattern_matches_fixed(p.pattern, template)]
            if len(outliers) == 1 and len(matched_padas) >= 1 and abs(outliers[0].syllable_count - len(template)) <= 2:
                for p in padas:
                    if _pattern_matches_fixed(p.pattern, template):
                        p.matched_meter = m_name
                        p.notes_zh.append(f"契合 {m_zh}。")
                        p.notes_en.append(f"Matches {m_name}.")
                    else:
                        diff = p.syllable_count - len(template)
                        if diff != 0:
                            msg_zh = (
                                f"第 {p.index} 句共 {p.syllable_count} 音节（与 {m_zh} 模板标准 {len(template)} 音节相差 {diff:+d} 音节），"
                                "请核查输入转写、连声分合、佛教混合梵语伸缩或底本异文。"
                            )
                            msg_en = (
                                f"Pāda {p.index} has {p.syllable_count} syllables ({diff:+d} vs. {len(template)} expected for {m_name}); "
                                "check transliteration, sandhi resolution, BHS licence, or manuscript reading."
                            )
                        else:
                            mismatch_pos = [
                                str(k + 1)
                                for k in range(len(template) - 1)
                                if p.pattern[k] != template[k]
                            ]
                            pos_str = ", ".join(mismatch_pos)
                            msg_zh = f"第 {p.index} 句音节数为 {len(template)}，第 {pos_str} 音节轻重与 {m_zh} 模板相异，请核查长短音或异文。"
                            msg_en = f"Pāda {p.index} differs from {m_name} weight template at syllable(s) {pos_str}."
                        p.notes_zh.append(msg_zh)
                        p.notes_en.append(msg_en)
                        warnings_zh.append(msg_zh)
                        warnings_en.append(msg_en)
                return MeterAnalysis(
                    meter_name=f"{m_name} (irregular)",
                    meter_name_zh=f"{m_zh}（含异格句）",
                    is_valid=bhs_mode,
                    padas=padas,
                    collation_warnings_zh=warnings_zh,
                    collation_warnings_en=warnings_en,
                )

    # 4. Strict 8-gaṇa Āryā verification (on 2 half-verses or 4 quarters merged into 2 halves)
    if len(padas) == 2 and _verify_arya_half(padas[0].syllables, False) and _verify_arya_half(padas[1].syllables, True):
        total_matras = sum(p.matra_total for p in padas)
        for p in padas:
            p.matched_meter = "Āryā"
            p.notes_zh.append(f"共 {p.matra_total} 摩多，八音步切分与第六步律则契合圣者律（Āryā）。")
            p.notes_en.append(f"{p.matra_total} mātrās; matches strict 8-gaṇa Āryā cadence.")
        return MeterAnalysis(
            meter_name="Āryā",
            meter_name_zh=f"圣者律（今拟，Āryā，共 {total_matras} 摩多）",
            is_valid=True,
            padas=padas,
        )
    if len(padas) == 4:
        h1 = padas[0].syllables + padas[1].syllables
        h2 = padas[2].syllables + padas[3].syllables
        if _verify_arya_half(h1, False) and _verify_arya_half(h2, True):
            total_matras = sum(p.matra_total for p in padas)
            for p in padas:
                p.matched_meter = "Āryā"
                p.notes_zh.append("合并半颂后契合八音步圣者律（Āryā）。")
                p.notes_en.append("Matches strict 8-gaṇa Āryā when paired as half-verses.")
            return MeterAnalysis(
                meter_name="Āryā",
                meter_name_zh=f"圣者律（今拟，Āryā，共 {total_matras} 摩多）",
                is_valid=True,
                padas=padas,
            )

    # 5. Anuṣṭubh / Śloka (室路迦, 8-syllable meter)
    sloka_zh_title = "室路迦（旧作输卢迦、首卢迦，Anuṣṭubh 8音节律）"
    if any(c == 8 for c in counts) and all(6 <= c <= 10 for c in counts):
        all_ok = True
        for p in padas:
            is_even = (p.index % 2 == 0) if len(padas) >= 2 else False
            if p.syllable_count != 8:
                diff = p.syllable_count - 8
                w_zh = (
                    f"第 {p.index} 句共 {p.syllable_count} 音节（与室路迦标准 8 音节相差 {diff:+d} 音节），"
                    "请核查连声省并、佛教混合梵语格律伸缩、输入转写或写本异文。"
                )
                w_en = (
                    f"Pāda {p.index} has {p.syllable_count} syllables ({diff:+d} vs. 8 expected for Anuṣṭubh); "
                    "check sandhi, BHS prosodic licence, transliteration, or manuscript reading."
                )
                p.notes_zh.append(w_zh)
                p.notes_en.append(w_en)
                warnings_zh.append(w_zh)
                warnings_en.append(w_en)
                if not (bhs_mode and abs(diff) <= 1):
                    all_ok = False
            else:
                ok, label, n_zh, n_en = _classify_sloka_pada(
                    p.pattern, is_even_pada=is_even, bhs_mode=bhs_mode
                )
                p.matched_meter = f"Anuṣṭubh ({label})"
                p.notes_zh.append(n_zh)
                p.notes_en.append(n_en)
                if not ok:
                    all_ok = False
                    warnings_zh.append(f"第 {p.index} 句：{n_zh}")
                    warnings_en.append(f"Pāda {p.index}: {n_en}")

        return MeterAnalysis(
            meter_name="Anuṣṭubh (Śloka)",
            meter_name_zh=sloka_zh_title,
            is_valid=all_ok,
            padas=padas,
            collation_warnings_zh=warnings_zh,
            collation_warnings_en=warnings_en,
        )

    # 6. Unclassified: never claim is_valid=True without matching a verified meter template
    return MeterAnalysis(
        meter_name="Unclassified",
        meter_name_zh=f"未能定律（各句音节数：{counts}）",
        is_valid=False,
        padas=padas,
    )
