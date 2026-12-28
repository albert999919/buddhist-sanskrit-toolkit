"""Multi-script bidirectional transliteration for Buddhist Sanskrit.

Supported scripts:
- ``iast``: International Alphabet of Sanskrit Transliteration (with ISO 15919 input normalization
  and diaeresis ``aï`` / ``aü`` hiatus disambiguation)
- ``devanagari``: Devanāgarī (Unicode U+0900..U+097F)
- ``siddham``: Siddham / Siddhaṃātṛkā (Unicode U+11580..U+115FF)
- ``hk``: Harvard-Kyoto ASCII transliteration
- ``slp1``: Sanskrit Library Phonetic (SLP1, Cologne Digital Sanskrit Lexicon standard)
"""

from __future__ import annotations

from dataclasses import dataclass
import re
import unicodedata

SUPPORTED_SCRIPTS = ("iast", "devanagari", "siddham", "hk", "slp1")
ROMAN_SCHEMES = ("iast", "hk", "slp1")

SIDDHAM_SIGN_INVOCATION = "\U000115C1"  # 𑗁 SIDDHAM SIGN SIDDHAM


@dataclass(frozen=True, slots=True)
class Token:
    kind: str  # "vowel" | "cons" | "mark" | "punct" | "digit" | "other"
    value: str  # Canonical phoneme or literal passthrough string


VOWELS_CANONICAL = (
    "ai",
    "au",
    "a",
    "ā",
    "i",
    "ī",
    "u",
    "ū",
    "ṛ",
    "ṝ",
    "ḷ",
    "ḹ",
    "e",
    "o",
)

CONSONANTS_CANONICAL = (
    "kh",
    "gh",
    "ch",
    "jh",
    "ṭh",
    "ḍh",
    "th",
    "dh",
    "ph",
    "bh",
    "k",
    "g",
    "ṅ",
    "c",
    "j",
    "ñ",
    "ṭ",
    "ḍ",
    "ṇ",
    "t",
    "d",
    "n",
    "p",
    "b",
    "m",
    "y",
    "r",
    "l",
    "v",
    "ś",
    "ṣ",
    "s",
    "h",
)

CANDRABINDU_IAST = "m\u0310"  # m̐

# Page, column and line as in T18p0188c17, also as a range: p0188c17-18, p0188c17-a02, p0188c17-0189a02
_CITED_LINES = r"p\d{4}[abc]\d{2}(?:-(?:p?\d{4}(?=[abc]))?[abc]?\d{2})?"
# Protected spans in mixed academic prose: inline code `...`, URLs, Taishō citations (e.g. T08n0251, T18p0004a26,
# T18n0861_001, T08n0251_p0848c21).
# The citation part is matched with ASCII rules: under Unicode rules a Han character counts as a word character, so
# there would be no word boundary in "参见T08n0251经" and the citation would be transliterated.
_PROTECTED_SPAN_RE = re.compile(
    r"(`[^`]+`|https?://\S+"
    r"|(?a:\bT\d{2}(?:n\d{4}[a-zA-Z]?(?:_(?:\d{3}|" + _CITED_LINES + r"))?|" + _CITED_LINES + r")\b))"
)

# Paired single-quoted span detector: opening quote must precede a non-space, closing quote must
# follow a non-space and be followed by whitespace, punctuation, or end-of-line (never matching
# two separate word-initial avagrahas like "so 'ham iti ko 'pi").
_PAIRED_SINGLE_QUOTE_RE = re.compile(
    r"(?:^|(?<=[\s(\[{]))['\u2018\u2019](\S(?:[^'\u2018\u2019\r\n]*?\S)?)['\u2018\u2019](?=$|[\s.,;:!?|)\]}])"
)

HK_TO_CANONICAL: dict[str, tuple[str, str]] = {
    "lRR": ("vowel", "ḹ"),
    "lR": ("vowel", "ḷ"),
    "RR": ("vowel", "ṝ"),
    "ai": ("vowel", "ai"),
    "au": ("vowel", "au"),
    "a": ("vowel", "a"),
    "A": ("vowel", "ā"),
    "i": ("vowel", "i"),
    "I": ("vowel", "ī"),
    "u": ("vowel", "u"),
    "U": ("vowel", "ū"),
    "R": ("vowel", "ṛ"),
    "e": ("vowel", "e"),
    "o": ("vowel", "o"),
    "kh": ("cons", "kh"),
    "gh": ("cons", "gh"),
    "ch": ("cons", "ch"),
    "jh": ("cons", "jh"),
    "Th": ("cons", "ṭh"),
    "Dh": ("cons", "ḍh"),
    "th": ("cons", "th"),
    "dh": ("cons", "dh"),
    "ph": ("cons", "ph"),
    "bh": ("cons", "bh"),
    "k": ("cons", "k"),
    "g": ("cons", "g"),
    "G": ("cons", "ṅ"),
    "c": ("cons", "c"),
    "j": ("cons", "j"),
    "J": ("cons", "ñ"),
    "T": ("cons", "ṭ"),
    "D": ("cons", "ḍ"),
    "N": ("cons", "ṇ"),
    "t": ("cons", "t"),
    "d": ("cons", "d"),
    "n": ("cons", "n"),
    "p": ("cons", "p"),
    "b": ("cons", "b"),
    "m": ("cons", "m"),
    "y": ("cons", "y"),
    "r": ("cons", "r"),
    "l": ("cons", "l"),
    "v": ("cons", "v"),
    "z": ("cons", "ś"),
    "S": ("cons", "ṣ"),
    "s": ("cons", "s"),
    "h": ("cons", "h"),
    "M": ("mark", "ṃ"),
    "H": ("mark", "ḥ"),
    "~": ("mark", CANDRABINDU_IAST),
    "||": ("punct", "||"),
    "|": ("punct", "|"),
    "'": ("punct", "'"),
}

CANONICAL_TO_HK: dict[str, str] = {v[1]: k for k, v in HK_TO_CANONICAL.items()}

SLP1_TO_CANONICAL: dict[str, tuple[str, str]] = {
    "a": ("vowel", "a"),
    "A": ("vowel", "ā"),
    "i": ("vowel", "i"),
    "I": ("vowel", "ī"),
    "u": ("vowel", "u"),
    "U": ("vowel", "ū"),
    "f": ("vowel", "ṛ"),
    "F": ("vowel", "ṝ"),
    "x": ("vowel", "ḷ"),
    "X": ("vowel", "ḹ"),
    "e": ("vowel", "e"),
    "E": ("vowel", "ai"),
    "o": ("vowel", "o"),
    "O": ("vowel", "au"),
    "k": ("cons", "k"),
    "K": ("cons", "kh"),
    "g": ("cons", "g"),
    "G": ("cons", "gh"),
    "N": ("cons", "ṅ"),
    "c": ("cons", "c"),
    "C": ("cons", "ch"),
    "j": ("cons", "j"),
    "J": ("cons", "jh"),
    "Y": ("cons", "ñ"),
    "w": ("cons", "ṭ"),
    "W": ("cons", "ṭh"),
    "q": ("cons", "ḍ"),
    "Q": ("cons", "ḍh"),
    "R": ("cons", "ṇ"),
    "t": ("cons", "t"),
    "T": ("cons", "th"),
    "d": ("cons", "d"),
    "D": ("cons", "dh"),
    "n": ("cons", "n"),
    "p": ("cons", "p"),
    "P": ("cons", "ph"),
    "b": ("cons", "b"),
    "B": ("cons", "bh"),
    "m": ("cons", "m"),
    "y": ("cons", "y"),
    "r": ("cons", "r"),
    "l": ("cons", "l"),
    "v": ("cons", "v"),
    "S": ("cons", "ś"),
    "z": ("cons", "ṣ"),
    "s": ("cons", "s"),
    "h": ("cons", "h"),
    "M": ("mark", "ṃ"),
    "H": ("mark", "ḥ"),
    "~": ("mark", CANDRABINDU_IAST),
    "..": ("punct", "||"),
    ".": ("punct", "|"),
    "||": ("punct", "||"),
    "|": ("punct", "|"),
    "'": ("punct", "'"),
}

CANONICAL_TO_SLP1: dict[str, str] = {
    "a": "a",
    "ā": "A",
    "i": "i",
    "ī": "I",
    "u": "u",
    "ū": "U",
    "ṛ": "f",
    "ṝ": "F",
    "ḷ": "x",
    "ḹ": "X",
    "e": "e",
    "ai": "E",
    "o": "o",
    "au": "O",
    "k": "k",
    "kh": "K",
    "g": "g",
    "gh": "G",
    "ṅ": "N",
    "c": "c",
    "ch": "C",
    "j": "j",
    "jh": "J",
    "ñ": "Y",
    "ṭ": "w",
    "ṭh": "W",
    "ḍ": "q",
    "ḍh": "Q",
    "ṇ": "R",
    "t": "t",
    "th": "T",
    "d": "d",
    "dh": "D",
    "n": "n",
    "p": "p",
    "ph": "P",
    "b": "b",
    "bh": "B",
    "m": "m",
    "y": "y",
    "r": "r",
    "l": "l",
    "v": "v",
    "ś": "S",
    "ṣ": "z",
    "s": "s",
    "h": "h",
    "ṃ": "M",
    "ḥ": "H",
    CANDRABINDU_IAST: "~",
    "||": "||",
    "|": "|",
    "'": "'",
}

# Devanāgarī tables
DEVA_VIRAMA = "\u094d"
DEVA_NUKTA = "\u093c"
DEVA_INDEP_VOWELS = {
    "a": "\u0905",
    "ā": "\u0906",
    "i": "\u0907",
    "ī": "\u0908",
    "u": "\u0909",
    "ū": "\u090a",
    "ṛ": "\u090b",
    "ṝ": "\u0960",
    "ḷ": "\u090c",
    "ḹ": "\u0961",
    "e": "\u090f",
    "ai": "\u0910",
    "o": "\u0913",
    "au": "\u0914",
}
DEVA_VOWEL_SIGNS = {
    "a": "",
    "ā": "\u093e",
    "i": "\u093f",
    "ī": "\u0940",
    "u": "\u0941",
    "ū": "\u0942",
    "ṛ": "\u0943",
    "ṝ": "\u0944",
    "ḷ": "\u0962",
    "ḹ": "\u0963",
    "e": "\u0947",
    "ai": "\u0948",
    "o": "\u094b",
    "au": "\u094c",
}
DEVA_CONSONANTS = {
    "k": "\u0915",
    "kh": "\u0916",
    "g": "\u0917",
    "gh": "\u0918",
    "ṅ": "\u0919",
    "c": "\u091a",
    "ch": "\u091b",
    "j": "\u091c",
    "jh": "\u091d",
    "ñ": "\u091e",
    "ṭ": "\u091f",
    "ṭh": "\u0920",
    "ḍ": "\u0921",
    "ḍh": "\u0922",
    "ṇ": "\u0923",
    "t": "\u0924",
    "th": "\u0925",
    "d": "\u0926",
    "dh": "\u0927",
    "n": "\u0928",
    "p": "\u092a",
    "ph": "\u092b",
    "b": "\u092c",
    "bh": "\u092d",
    "m": "\u092e",
    "y": "\u092f",
    "r": "\u0930",
    "l": "\u0932",
    "v": "\u0935",
    "ś": "\u0936",
    "ṣ": "\u0937",
    "s": "\u0938",
    "h": "\u0939",
}
DEVA_MARKS = {
    CANDRABINDU_IAST: "\u0901",
    "ṃ": "\u0902",
    "ḥ": "\u0903",
}
DEVA_PUNCT = {
    "|": "\u0964",
    "||": "\u0965",
    "'": "\u093d",
}
DEVA_DIGITS = {str(d): chr(0x0966 + d) for d in range(10)}

# Siddham tables (Unicode U+11580..U+115FF).
# Note: U+115B6 and U+115B7 are unassigned in Unicode; post-consonantal vocalic ḷ/ḹ
# use VIRAMA + independent vocalic letter by toolkit convention (documented in README).
SIDD_VIRAMA = "\U000115BF"
SIDD_NUKTA = "\U000115C0"
SIDD_INDEP_VOWELS = {
    "a": "\U00011580",
    "ā": "\U00011581",
    "i": "\U00011582",
    "ī": "\U00011583",
    "u": "\U00011584",
    "ū": "\U00011585",
    "ṛ": "\U00011586",
    "ṝ": "\U00011587",
    "ḷ": "\U00011588",
    "ḹ": "\U00011589",
    "e": "\U0001158A",
    "ai": "\U0001158B",
    "o": "\U0001158C",
    "au": "\U0001158D",
}
SIDD_ALT_INDEP_VOWELS = {
    "\U000115D8": "i",
    "\U000115D9": "i",
    "\U000115DA": "ī",
    "\U000115DB": "u",
}
SIDD_VOWEL_SIGNS = {
    "a": "",
    "ā": "\U000115AF",
    "i": "\U000115B0",
    "ī": "\U000115B1",
    "u": "\U000115B2",
    "ū": "\U000115B3",
    "ṛ": "\U000115B4",
    "ṝ": "\U000115B5",
    "e": "\U000115B8",
    "ai": "\U000115B9",
    "o": "\U000115BA",
    "au": "\U000115BB",
}
SIDD_ALT_VOWEL_SIGNS = {
    "\U000115DC": "u",
    "\U000115DD": "ū",
}
SIDD_CONSONANTS = {
    "k": "\U0001158E",
    "kh": "\U0001158F",
    "g": "\U00011590",
    "gh": "\U00011591",
    "ṅ": "\U00011592",
    "c": "\U00011593",
    "ch": "\U00011594",
    "j": "\U00011595",
    "jh": "\U00011596",
    "ñ": "\U00011597",
    "ṭ": "\U00011598",
    "ṭh": "\U00011599",
    "ḍ": "\U0001159A",
    "ḍh": "\U0001159B",
    "ṇ": "\U0001159C",
    "t": "\U0001159D",
    "th": "\U0001159E",
    "d": "\U0001159F",
    "dh": "\U000115A0",
    "n": "\U000115A1",
    "p": "\U000115A2",
    "ph": "\U000115A3",
    "b": "\U000115A4",
    "bh": "\U000115A5",
    "m": "\U000115A6",
    "y": "\U000115A7",
    "r": "\U000115A8",
    "l": "\U000115A9",
    "v": "\U000115AA",
    "ś": "\U000115AB",
    "ṣ": "\U000115AC",
    "s": "\U000115AD",
    "h": "\U000115AE",
}
SIDD_MARKS = {
    CANDRABINDU_IAST: "\U000115BC",
    "ṃ": "\U000115BD",
    "ḥ": "\U000115BE",
}
SIDD_PUNCT = {
    "|": "\U000115C2",
    "||": "\U000115C3",
    "'": "'",
}

_DEVA_REV_INDEP = {v: k for k, v in DEVA_INDEP_VOWELS.items()}
_DEVA_REV_SIGN = {v: k for k, v in DEVA_VOWEL_SIGNS.items() if v}
_DEVA_REV_CONS = {v: k for k, v in DEVA_CONSONANTS.items()} | {"\u0933": "l"}  # ळ fallback
_DEVA_REV_MARK = {v: k for k, v in DEVA_MARKS.items()}
_DEVA_REV_PUNCT = {v: k for k, v in DEVA_PUNCT.items()}
_DEVA_REV_DIGIT = {v: k for k, v in DEVA_DIGITS.items()}

_SIDD_REV_INDEP = {v: k for k, v in SIDD_INDEP_VOWELS.items()} | SIDD_ALT_INDEP_VOWELS
_SIDD_REV_SIGN = {v: k for k, v in SIDD_VOWEL_SIGNS.items() if v} | SIDD_ALT_VOWEL_SIGNS
_SIDD_REV_CONS = {v: k for k, v in SIDD_CONSONANTS.items()}
_SIDD_REV_MARK = {v: k for k, v in SIDD_MARKS.items()}
_SIDD_REV_PUNCT = {
    "\U000115C2": "|",
    "\U000115C3": "||",
}


def normalize_iso15919_to_iast(text: str) -> str:
    """Normalize ISO 15919 variants and NFC forms to canonical IAST."""
    norm = unicodedata.normalize("NFC", text)
    # ISO 15919 ring-below vocalics (r̥, r̥̄, l̥, l̥̄) and macron ē/ō, upper-dot ṁ
    replacements = (
        ("r\u0325\u0304", "ṝ"),
        ("R\u0325\u0304", "Ṝ"),
        ("l\u0325\u0304", "ḹ"),
        ("L\u0325\u0304", "Ḹ"),
        ("r\u0325", "ṛ"),
        ("R\u0325", "Ṛ"),
        ("l\u0325", "ḷ"),
        ("L\u0325", "Ḷ"),
        ("ē", "e"),
        ("Ē", "E"),
        ("ō", "o"),
        ("Ō", "O"),
        ("ṁ", "ṃ"),
        ("Ṁ", "ṃ"),
    )
    for src, dst in replacements:
        if src in norm:
            norm = norm.replace(src, dst)
    return norm


def _find_paired_quote_positions(text: str) -> set[int]:
    """Return character indices of paired opening/closing single quotes (not avagraha)."""
    positions: set[int] = set()
    for m in _PAIRED_SINGLE_QUOTE_RE.finditer(text):
        positions.add(m.start())
        positions.add(m.end() - 1)
    return positions


# Full-width Latin letters and bars typed through a Chinese IME, and the daṇḍas of Devanagari and Siddham
_ROMAN_WIDTH = {c: c - 0xFEE0 for c in (*range(0xFF21, 0xFF3B), *range(0xFF41, 0xFF5B), 0xFF5C)} | {
    0x0964: "|", 0x0965: "||", 0x115C2: "|", 0x115C3: "||"
}


def normalize_roman_width(text: str) -> str:
    """Write full-width letters and bars, and daṇḍas, as they are typed in romanized text: ``vajｒa ॥`` is ``vajra ||``.

    Code spans, URLs and Taishō citations stay as they are. ``convert_script`` does not do this by itself; whoever checks a
    romanized text before converting it has to check and convert the same letters, so both start from here.
    """
    parts = _PROTECTED_SPAN_RE.split(text)  # every second part is a protected span
    return "".join(part if i % 2 else part.translate(_ROMAN_WIDTH) for i, part in enumerate(parts))


def tokenize(
    text: str,
    source_script: str,
    *,
    preserve_protected: bool = True,
    strip_siddham_sign: bool = False,
) -> list[Token]:
    """Parse input string in ``source_script`` into a canonical Token stream."""
    script = source_script.lower().strip()
    if script not in SUPPORTED_SCRIPTS:
        raise ValueError(f"Unsupported source script '{source_script}'. Supported: {SUPPORTED_SCRIPTS}")

    if strip_siddham_sign and SIDDHAM_SIGN_INVOCATION in text:
        text = re.sub(rf"^{SIDDHAM_SIGN_INVOCATION}[ \t]*", "", text, flags=re.MULTILINE)

    if preserve_protected and script in ("iast", "hk", "slp1"):
        tokens: list[Token] = []
        cursor = 0
        for m in _PROTECTED_SPAN_RE.finditer(text):
            if m.start() > cursor:
                tokens.extend(_tokenize_raw(text[cursor : m.start()], script))
            tokens.append(Token("other", m.group(0)))
            cursor = m.end()
        if cursor < len(text):
            tokens.extend(_tokenize_raw(text[cursor:], script))
        return tokens

    return _tokenize_raw(text, script)


def _tokenize_raw(text: str, script: str) -> list[Token]:
    if script == "iast":
        return _tokenize_iast(text)
    if script == "hk":
        return _tokenize_hk(text)
    if script == "slp1":
        return _tokenize_slp1(text)
    if script == "devanagari":
        return _tokenize_abugida(
            text,
            virama=DEVA_VIRAMA,
            nukta=DEVA_NUKTA,
            rev_indep=_DEVA_REV_INDEP,
            rev_sign=_DEVA_REV_SIGN,
            rev_cons=_DEVA_REV_CONS,
            rev_mark=_DEVA_REV_MARK,
            rev_punct=_DEVA_REV_PUNCT,
            rev_digit=_DEVA_REV_DIGIT,
        )
    # Normalize Unicode NFD Siddham two-part vowels (U+115B8+U+115AF -> U+115BA, U+115B9+U+115AF -> U+115BB)
    sidd_norm = (
        unicodedata.normalize("NFC", text)
        .replace("\U000115B8\U000115AF", "\U000115BA")
        .replace("\U000115B9\U000115AF", "\U000115BB")
    )
    return _tokenize_abugida(
        sidd_norm,
        virama=SIDD_VIRAMA,
        nukta=SIDD_NUKTA,
        rev_indep=_SIDD_REV_INDEP,
        rev_sign=_SIDD_REV_SIGN,
        rev_cons=_SIDD_REV_CONS,
        rev_mark=_SIDD_REV_MARK,
        rev_punct=_SIDD_REV_PUNCT,
        rev_digit={},
        parse_ascii_avagraha=True,
    )


def _is_avagraha_at(s: str, pos: int, quote_positions: set[int]) -> bool:
    ch = s[pos]
    if ch == "\u02bc":  # ʼ MODIFIER LETTER APOSTROPHE is unconditionally avagraha
        return True
    if ch not in ("'", "\u2019"):
        return False
    if pos in quote_positions:
        return False
    # Look back across any whitespace (including line breaks for multi-line te\n'pi)
    k = pos - 1
    while k >= 0 and s[k].isspace():
        k -= 1
    prev_nonspace = s[k].lower() if k >= 0 else ""
    next_ch = s[pos + 1].lower() if pos + 1 < len(s) else ""
    next_is_skt_letter = bool(next_ch and (next_ch.isalpha() or next_ch in "āīūṛṝḷḹṅñṭḍṇśṣ"))
    if not next_is_skt_letter:
        return False
    # Word-initial or excerpt-initial avagraha (e.g., "'ham", "te\n'pi", "| 'pi") when not a paired quote
    if k < 0 or prev_nonspace in ("e", "o", "ā", "a", "|", "।", "॥"):
        return True
    prev_ch = s[pos - 1].lower() if pos > 0 else ""
    return prev_ch.isspace()


def _tokenize_iast(text: str) -> list[Token]:
    s = normalize_iso15919_to_iast(text)
    quote_positions = _find_paired_quote_positions(s)
    tokens: list[Token] = []
    i = 0
    n = len(s)
    vowel_keys = sorted(VOWELS_CANONICAL, key=len, reverse=True)
    cons_keys = sorted(CONSONANTS_CANONICAL, key=len, reverse=True)

    while i < n:
        ch = s[i]
        if ch in ("\u200c", "\u200d"):  # ZWNJ / ZWJ
            i += 1
            continue
        if ch == "\u0950":  # ॐ
            tokens.append(Token("vowel", "o"))
            tokens.append(Token("mark", "ṃ"))
            i += 1
            continue
        if s.startswith("||", i):
            tokens.append(Token("punct", "||"))
            i += 2
            continue
        if ch == "|":
            tokens.append(Token("punct", "|"))
            i += 1
            continue
        if _is_avagraha_at(s, i, quote_positions):
            tokens.append(Token("punct", "'"))
            i += 1
            continue
        if s.startswith(CANDRABINDU_IAST, i) or s.startswith("M\u0310", i):
            tokens.append(Token("mark", CANDRABINDU_IAST))
            i += 2
            continue

        # Diaeresis hiatus vowels ï / ü (e.g., praüga, aï -> separate vowel token 'u' / 'i')
        low_ch = ch.lower()
        if low_ch == "ï":
            tokens.append(Token("vowel", "i"))
            i += 1
            continue
        if low_ch == "ü":
            tokens.append(Token("vowel", "u"))
            i += 1
            continue
        # Colon hiatus disambiguator between a and i/u (e.g., a:i -> a + i)
        if ch == ":" and i > 0 and i + 1 < n and s[i - 1].lower() == "a" and s[i + 1].lower() in ("i", "u"):
            i += 1
            continue

        low_slice = s[i : i + 3].lower()
        if low_slice.startswith("ṃ"):
            tokens.append(Token("mark", "ṃ"))
            i += 1
            continue
        if low_slice.startswith("ḥ"):
            tokens.append(Token("mark", "ḥ"))
            i += 1
            continue
        if ch.isdigit() and ch.isascii():
            tokens.append(Token("digit", ch))
            i += 1
            continue

        matched = False
        for vk in vowel_keys:
            if low_slice.startswith(vk):
                tokens.append(Token("vowel", vk))
                i += len(vk)
                matched = True
                break
        if matched:
            continue

        for ck in cons_keys:
            if low_slice.startswith(ck):
                tokens.append(Token("cons", ck))
                i += len(ck)
                matched = True
                break
        if matched:
            continue

        tokens.append(Token("other", ch))
        i += 1

    return tokens


def _tokenize_hk(text: str) -> list[Token]:
    keys = sorted(HK_TO_CANONICAL.keys(), key=len, reverse=True)
    quote_positions = _find_paired_quote_positions(text)
    tokens: list[Token] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch.isdigit() and ch.isascii():
            tokens.append(Token("digit", ch))
            i += 1
            continue
        if ch in ("'", "\u2019", "\u02bc"):
            if _is_avagraha_at(text, i, quote_positions):
                tokens.append(Token("punct", "'"))
            else:
                tokens.append(Token("other", ch))
            i += 1
            continue
        if ch == ":" and i > 0 and i + 1 < n and text[i - 1] == "a" and text[i + 1] in ("i", "u"):
            i += 1
            continue
        # Disambiguate post-vocalic l + R (e.g. alRta = a + l + ṛ + ta) vs post-consonantal vocalic lR (klRpta = k + ḷ + pta)
        if text.startswith("lR", i) and not text.startswith("lRR", i):
            prev_is_vowel = bool(tokens and tokens[-1].kind == "vowel")
            if prev_is_vowel:
                tokens.append(Token("cons", "l"))
                tokens.append(Token("vowel", "ṛ"))
                i += 2
                continue
        matched = False
        for k in keys:
            if k == "'":
                continue
            if text.startswith(k, i):
                kind, val = HK_TO_CANONICAL[k]
                tokens.append(Token(kind, val))
                i += len(k)
                matched = True
                break
        if not matched:
            tokens.append(Token("other", ch))
            i += 1
    return tokens


def _tokenize_slp1(text: str) -> list[Token]:
    keys = sorted(SLP1_TO_CANONICAL.keys(), key=len, reverse=True)
    quote_positions = _find_paired_quote_positions(text)
    tokens: list[Token] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch.isdigit() and ch.isascii():
            tokens.append(Token("digit", ch))
            i += 1
            continue
        # Protect decimal points between digits (e.g. 1.2) from turning into daṇḍa
        if ch == "." and i > 0 and i + 1 < n and text[i - 1].isdigit() and text[i + 1].isdigit():
            tokens.append(Token("other", "."))
            i += 1
            continue
        if ch in ("'", "\u2019", "\u02bc"):
            if _is_avagraha_at(text, i, quote_positions):
                tokens.append(Token("punct", "'"))
            else:
                tokens.append(Token("other", ch))
            i += 1
            continue
        matched = False
        for k in keys:
            if k == "'":
                continue
            if text.startswith(k, i):
                kind, val = SLP1_TO_CANONICAL[k]
                tokens.append(Token(kind, val))
                i += len(k)
                matched = True
                break
        if not matched:
            tokens.append(Token("other", ch))
            i += 1
    return tokens


def _tokenize_abugida(
    text: str,
    *,
    virama: str,
    nukta: str,
    rev_indep: dict[str, str],
    rev_sign: dict[str, str],
    rev_cons: dict[str, str],
    rev_mark: dict[str, str],
    rev_punct: dict[str, str],
    rev_digit: dict[str, str],
    parse_ascii_avagraha: bool = False,
) -> list[Token]:
    quote_positions = _find_paired_quote_positions(text) if parse_ascii_avagraha else set()
    tokens: list[Token] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch in ("\u200c", "\u200d", nukta):
            i += 1
            continue
        if parse_ascii_avagraha and ch in ("'", "\u2019", "\u02bc") and i not in quote_positions:
            next_ch = text[i + 1] if i + 1 < n else ""
            if next_ch and (next_ch in rev_cons or next_ch in rev_indep):
                tokens.append(Token("punct", "'"))
                i += 1
                continue
        if ch == "\u0950":  # ॐ
            tokens.append(Token("vowel", "o"))
            tokens.append(Token("mark", "ṃ"))
            i += 1
            continue
        if ch in rev_cons:
            tokens.append(Token("cons", rev_cons[ch]))
            step = 1
            if i + step < n and text[i + step] == nukta:
                step += 1
            if i + step < n and text[i + step] == virama:
                i += step + 1
            elif i + step < n and text[i + step] in rev_sign:
                tokens.append(Token("vowel", rev_sign[text[i + step]]))
                i += step + 1
            else:
                tokens.append(Token("vowel", "a"))
                i += step
            continue
        if ch in rev_indep:
            tokens.append(Token("vowel", rev_indep[ch]))
            i += 1
            continue
        if ch in rev_mark:
            tokens.append(Token("mark", rev_mark[ch]))
            i += 1
            continue
        if ch in rev_punct:
            tokens.append(Token("punct", rev_punct[ch]))
            i += 1
            continue
        if ch in rev_digit:
            tokens.append(Token("digit", rev_digit[ch]))
            i += 1
            continue
        if ch.isdigit() and ch.isascii():
            tokens.append(Token("digit", ch))
            i += 1
            continue
        tokens.append(Token("other", ch))
        i += 1
    return tokens


# The spaces a writer leaves between words: the ASCII space, the no-break space, and the full-width space of a Chinese IME
_WORD_SPACES = frozenset(" \u00a0\u3000")


def join_across_spaces(tokens: list[Token]) -> list[Token]:
    """Drop the spaces between a word that ends in a consonant and the letter that begins the next word.

    A manuscript writes ``bhagavat uṣṇīṣa`` with ``t`` and ``u`` in one akṣara, ``tu``, and ``sphur jvala`` with the
    conjunct ``rjva``; a word-final consonant never stands alone under a virāma there. Only this is joined: spaces after a
    vowel, anusvāra or visarga stay, and so do line breaks, daṇḍas, digits, other punctuation and protected spans, since
    none of them is a letter to join to. No sandhi is applied: ``sarva artha`` keeps its space and both of its ``a``.
    """
    out: list[Token] = []
    i = 0
    n = len(tokens)
    while i < n:
        tok = tokens[i]
        out.append(tok)
        i += 1
        if tok.kind != "cons":
            continue
        j = i
        while j < n and tokens[j].kind == "other" and tokens[j].value in _WORD_SPACES:
            j += 1
        if i < j < n and tokens[j].kind in ("cons", "vowel"):
            i = j
    return out


def render_tokens(
    tokens: list[Token],
    target_script: str,
    *,
    prepend_siddham_sign: bool = False,
    join_spaces: bool = False,
) -> str:
    """Render canonical Token stream into ``target_script``.

    ``join_spaces`` applies to Siddham only: see ``join_across_spaces``.
    """
    script = target_script.lower().strip()
    if script not in SUPPORTED_SCRIPTS:
        raise ValueError(f"Unsupported target script '{target_script}'. Supported: {SUPPORTED_SCRIPTS}")

    if script == "iast":
        out_iast: list[str] = []
        for idx, t in enumerate(tokens):
            if (
                t.kind == "vowel"
                and t.value in ("i", "u")
                and idx > 0
                and tokens[idx - 1].kind == "vowel"
                and tokens[idx - 1].value == "a"
            ):
                # Hiatus disambiguation (e.g., प्रउग -> praüga, अइ -> aï) for lossless round-trip
                out_iast.append("ï" if t.value == "i" else "ü")
            else:
                out_iast.append(t.value)
        return "".join(out_iast)

    if script == "hk":
        out_hk: list[str] = []
        for idx, t in enumerate(tokens):
            if (
                t.kind == "vowel"
                and t.value in ("i", "u")
                and idx > 0
                and tokens[idx - 1].kind == "vowel"
                and tokens[idx - 1].value == "a"
            ):
                out_hk.append(f":{t.value}")
            elif t.kind in ("vowel", "cons", "mark", "punct"):
                out_hk.append(CANONICAL_TO_HK[t.value])
            else:
                out_hk.append(t.value)
        return "".join(out_hk)

    if script == "slp1":
        return "".join(
            CANONICAL_TO_SLP1[t.value] if t.kind in ("vowel", "cons", "mark", "punct") else t.value
            for t in tokens
        )

    if script == "devanagari":
        return _render_abugida(
            tokens,
            virama=DEVA_VIRAMA,
            indep_vowels=DEVA_INDEP_VOWELS,
            vowel_signs=DEVA_VOWEL_SIGNS,
            consonants=DEVA_CONSONANTS,
            marks=DEVA_MARKS,
            punct=DEVA_PUNCT,
            digits=DEVA_DIGITS,
        )

    rendered = _render_abugida(
        join_across_spaces(tokens) if join_spaces else tokens,
        virama=SIDD_VIRAMA,
        indep_vowels=SIDD_INDEP_VOWELS,
        vowel_signs=SIDD_VOWEL_SIGNS,
        consonants=SIDD_CONSONANTS,
        marks=SIDD_MARKS,
        punct=SIDD_PUNCT,
        digits={str(d): str(d) for d in range(10)},
    )
    if prepend_siddham_sign and rendered.strip() and not rendered.lstrip().startswith(SIDDHAM_SIGN_INVOCATION):
        return f"{SIDDHAM_SIGN_INVOCATION} {rendered}"
    return rendered


def _render_abugida(
    tokens: list[Token],
    *,
    virama: str,
    indep_vowels: dict[str, str],
    vowel_signs: dict[str, str],
    consonants: dict[str, str],
    marks: dict[str, str],
    punct: dict[str, str],
    digits: dict[str, str],
) -> str:
    out: list[str] = []
    i = 0
    n = len(tokens)
    while i < n:
        tok = tokens[i]
        if tok.kind == "cons":
            out.append(consonants[tok.value])
            if i + 1 < n and tokens[i + 1].kind == "vowel":
                v = tokens[i + 1].value
                if v in vowel_signs:
                    out.append(vowel_signs[v])
                    i += 2
                else:
                    out.append(virama)
                    out.append(indep_vowels[v])
                    i += 2
            else:
                out.append(virama)
                i += 1
        elif tok.kind == "vowel":
            out.append(indep_vowels[tok.value])
            i += 1
        elif tok.kind == "mark":
            out.append(marks[tok.value])
            i += 1
        elif tok.kind == "punct":
            out.append(punct.get(tok.value, tok.value))
            i += 1
        elif tok.kind == "digit":
            out.append(digits.get(tok.value, tok.value))
            i += 1
        else:
            out.append(tok.value)
            i += 1
    return "".join(out)


def convert_script(
    text: str,
    source_script: str = "iast",
    target_script: str = "siddham",
    *,
    prepend_siddham_sign: bool = False,
    strip_siddham_sign: bool = False,
    preserve_protected: bool = True,
    join_spaces: bool = False,
) -> str:
    """Convert Sanskrit text from ``source_script`` to ``target_script``.

    ``join_spaces`` writes a word-final consonant in one akṣara with the next word (``join_across_spaces``). It changes
    Siddham output only, and leaves text that was Siddham to begin with as its writer spaced it.
    """
    tokens = tokenize(
        text,
        source_script,
        preserve_protected=preserve_protected,
        strip_siddham_sign=strip_siddham_sign,
    )
    return render_tokens(
        tokens,
        target_script,
        prepend_siddham_sign=prepend_siddham_sign,
        join_spaces=join_spaces and source_script.lower().strip() != "siddham",
    )
