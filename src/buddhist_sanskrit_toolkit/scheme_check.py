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
import os
import re
import unicodedata

from .translit import _PROTECTED_SPAN_RE, convert_script, tokenize

_MAX_TOKENS = 6
_MAX_WORD = 48
_MAX_LINE = 160
_WORD_RE = re.compile(r"[A-Za-z~À-ɏḀ-ỿ̀-ͯ]+")
_ASCII_WORD_RE = re.compile(r"[A-Za-z~]+")
_ANY_WORD_RE = re.compile(r"(?:[^\W\d_]|[~̀-ͯ])+")  # letters of every script
# Letters that neither Harvard-Kyoto nor SLP1 uses (compared after NFC and lowercasing)
_IAST_ONLY_RE = re.compile("[āīūṛṝḷḹṅñṭḍṇśṣṃṁḥēō]|[rl]̥|m̐")
_HK_LETTERS_RE = re.compile(r"[aAiIuURekgGcjJTDNtdnpbmyrlvzSshMHo~]+")
_SLP1_LETTERS_RE = re.compile(r"[aAiIuUfFxXeEoOkKgGNcCjJYwWqQRtTdDnpPbBmyrlLvSzshMH~]+")
# Capitals that can hardly be the start of a compound member: anusvāra or visarga before a consonant or at the end
# of the word (oM, saMgha, duHkha), and a long vowel after a consonant (hUM, zrI; SLP1 KAhi)
_INNER_CAPITAL_RE = re.compile(r"(?<=[a-zA-Z])[MH](?![aAiIuUReo])|(?<=[kgGcjJTDNtdnpbmyrlvzSsh])[AIU]|^[KCPB][AIU](?=[a-z])")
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
_CAMEL_CASE_RE = re.compile(r"(?:[A-Z][a-z]{2,}){2,}")  # DevaDatta, GuhyaSamaja
# SLP1 spellings without any capital: kfta, dfzwi, rakza
_SLP1_SMALL_RE = re.compile(r"[kgvmpbtdBDjhs][fF][tdnkgcjpbmvzhRwWqQSTDNGKCJPBHM]|z[wWR]|kz")
# SLP1 aspirates: suKa, boDi, budDa, arTa, gacCati
_SLP1_ASPIRATE_RE = re.compile(
    r"(?:[aAiIuUfFeEoOMN][KGCJWQTDPB]|kK|gG|cC|jJ|wW|qQ|tT|dD|pP|bB|[gb]D|dB|[rl][KGTDPB]|[nm][TDPB]|Y[CJ]|s[KTP])"
    r"(?=[aAiIuUfFeEoOyrv])"
)
_VOWELS = frozenset("a ā i ī u ū ṛ ṝ ḷ ḹ e ai o au".split())
_STOPS = frozenset("k g c j ṭ ḍ t d p b".split())
_ASPIRATES = frozenset("kh gh ch jh ṭh ḍh th dh ph bh".split())
_RETROFLEX_STOPS = frozenset("ṭ ṭh ḍ ḍh".split())
# What may follow these consonants besides a vowel, a mark or the end of the word
_FOLLOWERS = {
    "ṅ": frozenset("k kh g gh ṅ n m h ś ṣ s".split()),
    "ñ": frozenset("c ch j jh ñ ś".split()),
    "ṇ": frozenset("ṭ ṭh ḍ ḍh ṇ m y v h".split()),
    "ś": frozenset("c ch n m y r l v ś".split()),
    "ṣ": frozenset("k kh ṭ ṭh ṇ p ph m y v ṣ".split()),
}
# What may stand before ṭ ṭh ḍ ḍh besides a vowel or a mark
_BEFORE_RETROFLEX = frozenset("ṭ ḍ ṇ ṣ k".split())
# Parts of frequent words, in IAST. They tell the schemes apart where the sounds alone do not: boDi is bodhi in SLP1
# and boḍi in Harvard-Kyoto, prajJA is prajñā in Harvard-Kyoto and prajjhā in SLP1.
_COMMON_RE = re.compile(
    "^(?:khaṃ$|math[aā]|ath[aāo]|kath[aā]|yath|tathā|eṣ[aāo]|ṣaḍ|ṣaṇ|ṣaṣṭ|ṣaṭ(?:$|[ckptsṭ])|śar(?:aṇ|īr)|śat(?:ru|ā|e|aṃ|ena)|śaṅk|śast|śanai|śaṃk|śāṃ|śo[bckṣ]|śīr|śīt|śve|śuc(?:[aāi])|śur|śuk|dhī|ḍām|ḍomb|oḍ[iy]|paṭ(?:[āuoṭh]|a(?!n)|e(?:$|ṣ|na))|naṭ(?:[eo]$|ī|a(?:$|[ḥṃmksyr]))|ghor|chāy)"
    "|b[ou]dh|dharm|dhar[aāo]|dhār|dhātu|dhyā|dhūp|dhruv|dhvaj|sādh|[sāa]mādh|vidh|adhi|adho|adhv|nidh|madhy|medh|mūrdh|krodh|rudh[iry]|badh|dadh|sudh|sidh|udh[aāv]|yudh|vadh"
    "|bhagav|bhūt|bhūm|bhāv|khād|tathāg|[iy]athā|sarvath|anyath|prath|caturth|arth|mithy|pṛth|nāth|gāth|vīth|rath[aāe]|amogh|megh|ghoṣ|ghaṇṭ|vighn|saṃgh|jaṅgh|ghāt|ghṛt"
    "|^bhav|bhakt|bhadr|bhairav|bhikṣ|^bhaya|^bhīt|^bhīm|^bhaga[ḥmṃnv]|^bhed[aeio]|^bhind|^bhuvan|^bhasm|^bhoj|^bhr[aā]m|^bhāry|^bhagn|^bhūy|bhrān"
    "|^khalu|^khinn|^khed[ao]|^khāh|^khyā|^kharv|^khavajr|^khecar|^dhan[auv]|^dhyey|^dhūm|^dhvaṃs|^dhīr|^dhaval|^ched|^ghasmar|^jhag"
    "|tāthāg|dhipat|paridh|pidh|vyādh|[ait]dhā$|kath(?:y|it)|keś[iī]|mahiṣ|aśok|ratneś|kramaś|śāśvat|śabar|śyām|viśra[mn]|paraśu|aṃśu|viṇmūtr|triṣu|īrṣy|kalmaṣ|niṣp|nairṛt"
    "|chind|chatr|phal|phaṭ|sphar|sphur|vairoc|maitr|[aā]iv|prajñ|jñ|maṇ[iḍ]|guṇ|karuṇ|paṭal|paṭṭ|paṭā|paṭh|pāṭh|pīṭh|nāṭ(?:y|ay)|kūṭ|koṭ(?:[īy]|i(?!tṣ)|a[kry])|kuṭ|puṭ"
    "|ghaṭ|jaṭ(?:[āīh]|i[lk]|in(?!g)|a(?:$|[mṃḥ]))|lāṭ|vikaṭ|kaṭ[āe]|varaṭak|karoṭ|sphuṭ|truṭ|vaṣaṭ|[aā]uṣaṭ|ḍāk|cūḍ|krīḍ|pīḍ|nāḍ[iī]|garuḍ|khaḍg|ṣoḍaś|jhaṭ|(?:^|[^a])tāḍ|jaḍ|gūḍh|dṛḍh|mūḍh|rūḍh|līḍh|gāḍh"
    "|śūny|śānt|śārip|śakt|śiv|śaśi|śir[ao]|śīl|śīrṣ|śatr|śabd|śāk|śās|śaraṇ|śuddh|śubh|śodh(?!aṣ)|śūl|śmaś|śākh|śikh|śaṅkh|śvās|śraddh|śrāv|śrut|śrot|śrī|śre|ślok|śṛṇ|śṛṅ"
    "|kāś|deś|(?:^|[^dr])veś[aāeoy]|dveṣ|śvar|kliś|viṃś|triṃś|diś(?:[aāyo]|i(?!n))|(?:^|[^inory])diśe$|diśet|praviś|āviś|āveś|upaviś|aviśet|viśv|viśāl|viśār|viśat|aśv|pārśv|darś|sparś|paśy|paśu|pāś[aāeo]|nāś|naś[yt]|vaś[aāīoye]|(?:^|[^a])kuś[aāo]|akuśal|keś[aāeo]|kośa|kleś"
    "|īśv|īśa|raśm|(?:^|[^h])yaś[aā]|daś[aāy]|[āor]daśe|kalaś|aiśān|niśc|aniśa(?:$|[ṃḥm])|niśam|niśā|saṃś|aśeṣ|upaśam|praśam|praśas|piśāc|[aāiuoṃ]śc|[aā]naś"
    "|eṣā[mṃ]|eṣ[uv]$|viṣam|viśeṣ|śeṣ|puruṣ|doṣ(?:[aā]|e[ṇṣ])|(?:^|[^r])doṣo|[aiu]doṣe|roṣ(?:[ā]|a(?:$|[ṇṃḥhksvmy])|it|e[ṇṣ])|toṣ|poṣ[aāy]|tuṣ[ṭykpuāaiv]|duṣ|puṣ[ṭpkmyāaeiṇ]|yoṣ|bhāṣ|bhūṣ|bhīṣ|bhiṣ|abhiṣ|harṣ|varṣ|karṣ(?:[aāiīuoṇṭ]|y[aāo])|niṣ(?:īd|edh|ev|aṇ|ād|y)|kaṣāy|kāṣāy|pāṣāṇ|īṣat|uṣṇ"
    "|[^v]iṣy|bhaviṣ|^viṣ(?:a[myṃḥk]|āṇ|āp)|nirviṣ|preṣ(?:[aāy]|it)|pratyūṣ|[kdmghsv]ṛ[ṣśtd]|nṛty|gṛh|kṣ"
)
# Frequent words that can be told by the capital at their head alone, which SLP1 writes for an aspirate: Paw, Bavati,
# Bagavan, Gozayet. Other words of that shape may be names or English: Palace, Pali, Gordon, Binder.
_HEAD_WORD_RE = re.compile(
    "^(?:phaṭ(?:$|ṭ|iti)|jhaṭit|bhav(?:at[iu]|ant[iuo]|asi$|e[td]$|edi|eyam|eyu|iṣy)|bhagava[tn]|bhuvan[aāe]|bhakṣ|bhikṣ|bhiṣikt"
    "|dharm(?:o$|e[ṇṣ]|asy|oday|a[bcdgjklmnprstv].{3})|dhruvam|dhyey|dhvaja|khaḍg|ghoṣ(?:a$|ay|e[ṇn])|ghaṭ(?:a$|ay|asy|e[ṣn])|ghṛt|chind(?:a$|ay|ant|et$)|bhinda$|phalena$)"
)
# English words and names that would pass for Harvard-Kyoto or SLP1, mostly because of a z: Kazakh would be kaśakh. They are
# what two large English word lists leave over; the first letter is lower-cased before the comparison.
_ENGLISH_RE = re.compile(
    "^(?:bAe$|mSc$|exFAT$|anesthetiz|chedzoy|cuzco|ghazvanid|kazakh|khazar|khazis?$|kolkhoz|morbidezza|nazcan?$|podhoretz|rhizocephal|vaduz$|valdez|victoza|ziv$|zucchett|zucchin|zukerman|zukor|zurich)"
)
_BARS_RE = re.compile("[|\uff5c\u0964\u0965\U000115c2\U000115c3]")  # they close a line of Sanskrit, in any of their forms
# Aspirates that are frequent in Sanskrit and rare in English
_ASPIRATE_RE = re.compile("[kbdjṭḍ]h|cch|sth")


@dataclass(slots=True, frozen=True)
class SchemeConflict:
    line: int  # 1-based
    text: str
    tokens: tuple[str, ...]
    selected: str  # scheme the line is read in
    suggested: str  # scheme the line seems to be written in; the likelier one if there are two
    # Every scheme it may be written in, with that reading in IAST. None if the line only has letters that ``selected`` lacks
    readings: tuple[tuple[str, str], ...] = ()
    unread: tuple[tuple[str, str], ...] = ()  # (scheme, letters it does not have), for the readings in which some are left
    # Only if the line mixes HK and SLP1: (scheme, word, reading) of a word that fits HK only and of one that fits SLP1 only
    mixed: tuple[tuple[str, str, str], ...] = ()
    left: str = ""  # letters of a lecture line that stay among the aksharas if it is converted as it is; see ``leftover_conflict``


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
    if _is_english(word):
        return False
    if word[0].islower() and _SLP1_LETTERS_RE.fullmatch(word):
        if _SLP1_SMALL_RE.search(word) or (_SLP1_ASPIRATE_RE.search(word) and not re.match("[ie][A-Z]", word)):
            return True  # but not iPad, eBay
    if not _has_inner_capital(word):
        return False
    if not _HK_LETTERS_RE.fullmatch(word):
        if not _SLP1_LETTERS_RE.fullmatch(word) or (word[0].isupper() and re.search(r"[A-Z]{3}|[AIUEO]{2}$", word[1:])):
            return False  # OpenXML, BytesIO
    return bool(_INNER_CAPITAL_RE.search(word) or (word[0].islower() and _LOWER_WORD_CAPITAL_RE.search(word)))


def _is_english(word: str) -> bool:
    return bool(_ENGLISH_RE.match(word[0].lower() + word[1:]))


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
        v = tok.value
        consonant_after = i + 1 < len(tokens) and tokens[i + 1].kind == "cons"
        consonant_before = i > 0 and tokens[i - 1].kind == "cons"
        if tok.kind == "other":
            flaws += _has_inner_capital(word) or bool(_SLP1_SMALL_RE.search(word))
        elif tok.kind == "vowel":
            flaws += prev in _VOWELS or (i > 0 and tokens[i - 1].kind == "mark")
        elif v == "h":
            flaws += prev in _STOPS or prev in _ASPIRATES
        elif v in _ASPIRATES and (after in _STOPS or after in _ASPIRATES):
            flaws += 1
        elif v in _RETROFLEX_STOPS:
            flaws += consonant_before and prev not in _BEFORE_RETROFLEX
        elif v in _FOLLOWERS:
            if v in ("ṅ", "ñ"):
                bad = after in _VOWELS and prev not in ("ṅ", "ñ", "j", "c")
            elif v == "ṇ":
                bad = after == "h" and consonant_before
            elif v == "ś":
                bad = prev == "k"
            else:
                third = tokens[i + 2].value if i + 2 < len(tokens) else ""
                bad = i == 0 and not (after in ("ṭ", "ṭh") or (after in ("a", "o") and third in ("ṭ", "ḍ", "ṇ", "ṣ")))
            flaws += bad or (consonant_after and after not in _FOLLOWERS[v])
    return flaws


def _familiar(reading: str) -> int:
    """2 if a word read in IAST contains part of a frequent word, 1 if at least an aspirate, else 0."""
    return 2 if _COMMON_RE.search(reading) else int(bool(_ASPIRATE_RE.search(reading)))


def _meant(word: str, scheme: str) -> str:
    """``word`` in IAST. A capital that only stands at its head may just start a sentence (Sarva, This), so it is lowered,
    unless it is an aspirate of SLP1 that makes a frequent word of it: ``Bavati`` is bhavati."""
    if not word[1:].islower():
        return _read_word(word, scheme)
    plain = _read_word(word.lower(), scheme)
    if scheme == "slp1" and word[0] in "KGCJWQTDPB" and _familiar(plain) < 2:
        aspirated = _read_word(word, scheme)
        if _familiar(aspirated) == 2:
            return aspirated
    return plain


@lru_cache(maxsize=8192)
def _word_scheme(word: str) -> str:
    """Return "hk" or "slp1" if ``word`` makes sense in that scheme only, or an empty string if it cannot be told."""
    hk, slp1 = _word_flaws(word, "hk"), _word_flaws(word, "slp1")
    if len(word) < 3 or word.isupper() or (hk and slp1) or _is_english(word):
        return ""
    hk_known, slp1_known = (_familiar(_meant(word, scheme)) for scheme in ("hk", "slp1"))
    if not hk and not slp1:
        fits = "hk" if hk_known == 2 > slp1_known else "slp1" if slp1_known == 2 > hk_known else ""
    else:
        fits, known = ("hk", hk_known) if slp1 else ("slp1", slp1_known)
        if word[0].isupper() and fits == "slp1" and known < 2:
            known = 0  # the aspirate may be no more than its first letter: WordPress
        if not known and not _is_ascii_scheme_word(word):
            return ""
    # Phalanx and Earthwork have letters that HK lacks; the B of Buddha may just start a sentence
    return "" if fits and any(tok.kind == "other" for tok in tokenize(word[0].lower() + word[1:], fits)) else fits


@lru_cache(maxsize=8192)
def _is_head_only(word: str) -> bool:
    """True if nothing but the capital at its head speaks for SLP1 (``Pala``, phala) and the word may as well be a name or
    English (``Palace``, ``Pali``). Such a word counts only beside other SLP1 words or in a line set as Sanskrit."""
    return (
        word[0] in "KGCJWQTDPB"
        and word[1:].islower()
        and _word_scheme(word) == "slp1"
        and _familiar(_read_word(word.lower(), "slp1")) < 2
        and not _HEAD_WORD_RE.search(_read_word(word, "slp1"))
    )


@lru_cache(maxsize=8192)
def _is_misread_as_iast(word: str) -> bool:
    """True if ``word`` would come out wrong as IAST. Every check of text read as IAST asks this question, so that no
    line is reported in one place and passed over in another.

    That is a word that can hardly be IAST, and one that makes sense in Harvard-Kyoto or SLP1 only, if IAST lacks some of
    its letters (``ziva``, ``Paw``) or if a frequent word appears in that scheme only (``praviSati``, ``BAvayet``). ``bodhi``
    is the same in all of them, and names such as bodhiSattva and DevaDatta are left alone. ``_misread_words`` adds the
    words that need support from their line.
    """
    if _is_ascii_scheme_word(word):
        return True
    scheme = _word_scheme(word)
    if not scheme or _is_head_only(word):
        return False
    if any(tok.kind == "other" for tok in tokenize(word, "iast")):
        return True
    parts = set(_COMMON_RE.findall(_meant(word, scheme))) - set(_COMMON_RE.findall(word.lower()))
    return bool(parts) and not _CAMEL_CASE_RE.fullmatch(word)


def reading_flaws(line: str, scheme: str) -> int:
    """How badly the words of ``line`` without IAST letters fit ``scheme`` ("hk" or "slp1"); 0 is a clean reading."""
    return sum(_word_flaws(w, scheme) for w in _ascii_words(line))


@lru_cache(maxsize=8192)
def _read_word(word: str, scheme: str) -> str:
    return convert_script(word, scheme, "iast") if _ASCII_WORD_RE.fullmatch(word) else word


def _preview(line: str, scheme: str) -> str:
    """``line`` in IAST, words without IAST letters read in ``scheme``."""
    return _WORD_RE.sub(lambda m: _read_word(m.group(0), scheme), unicodedata.normalize("NFC", line)).strip()


def scheme_evidence(line: str, sanskrit: bool = False) -> dict[str, tuple[str, ...]]:
    """The words of ``line`` that make sense in Harvard-Kyoto only and those that make sense in SLP1 only.

    Beside IAST letters a plain word such as ``bodhi`` is IAST; only words that would be misread as IAST count there.
    A word told by the capital at its head alone (``Pala``) counts beside other SLP1 words, and in a line that is known to
    be Sanskrit, by its bars or because the caller says so; in neither case beside IAST letters.
    """
    found: dict[str, list[str]] = {"hk": [], "slp1": []}
    beside_iast = bool(_iast_words(line))
    head_only = []
    for word in dict.fromkeys(_ascii_words(line)):
        if _is_head_only(word):
            head_only.append(word)
        elif (scheme := _word_scheme(word)) and (not beside_iast or _is_misread_as_iast(word)):
            found[scheme].append(word)
    if not beside_iast and (found["slp1"] or sanskrit or _BARS_RE.search(line)):
        found["slp1"] += head_only
    return {scheme: tuple(words) for scheme, words in found.items()}


def _misread_words(line: str, sanskrit: bool = False) -> list[str]:
    """The words of ``line`` that would come out wrong as IAST."""
    supported = scheme_evidence(line, sanskrit)["slp1"]
    return [w for w in _ascii_words(line) if _is_misread_as_iast(w) or (_is_head_only(w) and w in supported)]


def ascii_readings(line: str, sanskrit: bool = False) -> tuple[tuple[str, str], ...]:
    """Read a line of Harvard-Kyoto or SLP1 both ways: ``(scheme, IAST)`` pairs, the likelier scheme first.

    Only one pair (``hk``) is returned where both give the same text, as for ``oM hUM``.
    """
    hk, slp1 = _preview(line, "hk"), _preview(line, "slp1")
    if hk == slp1:
        return (("hk", hk),)
    pairs = (("hk", hk), ("slp1", slp1))
    evidence = scheme_evidence(line, sanskrit)
    balance = len(evidence["slp1"]) - len(evidence["hk"]) or reading_flaws(line, "hk") - reading_flaws(line, "slp1")
    return pairs[::-1] if balance > 0 else pairs


def _read_as_sanskrit(line: str, selected: str) -> bool:
    """True if the first letter of a word told by its capital alone has a value in the selected scheme. HK makes ``ḍarma`` of
    ``Darma`` and ``ṅordon`` of ``Gordon``, which is wrong for a name as well, so there the word is asked about."""
    return selected == "hk" and any(w[0] in "GJTD" and _is_head_only(w) for w in _ascii_words(line))


def check_line(line: str, selected: str, sanskrit: bool = False) -> tuple[list[str], tuple[tuple[str, str], ...], bool]:
    """Return the words of ``line`` that do not fit ``selected``, the readings that may be meant, and whether the line
    mixes Harvard-Kyoto and SLP1, so that neither reading fits all of it. ``sanskrit``: see ``scheme_evidence``."""
    sanskrit = sanskrit or _read_as_sanskrit(line, selected)
    if selected == "iast":
        words = _misread_words(line, sanskrit)
        if not words:
            return [], (), False
        hk, slp1 = scheme_evidence(line, sanskrit).values()
        mixed = bool(hk and slp1)
        return [*hk[:3], *slp1[:3], *words] if mixed else words, ascii_readings(line, sanskrit), mixed
    if selected not in ("hk", "slp1"):
        return [], (), False
    words = _iast_words(line)
    evidence = scheme_evidence(line, sanskrit)
    if words:
        return words, (("iast", convert_script(line, "iast", "iast").strip()),), bool(evidence["hk"] and evidence["slp1"])
    other = "slp1" if selected == "hk" else "hk"
    if not evidence[other]:
        return [], (), False
    mixed = bool(evidence[selected])
    return list(evidence[other]), ascii_readings(line, sanskrit) if mixed else ((other, _preview(line, other)),), mixed


def _unread(line: str, scheme: str) -> str:
    """The letters of the words without IAST letters that ``scheme`` does not have, such as ``f`` in HK."""
    left = (tok.value for w in _ascii_words(line) for tok in tokenize(w, scheme) if tok.kind == "other")
    return " ".join(dict.fromkeys(left))[:15]


def _letters_left(word: str, selected: str) -> list[str]:
    """Letters of ``word`` that ``selected`` does not have and that stay among the aksharas: those of ``_WORD_RE``, and cased
    letters of any other kind, full width or Cyrillic, which are easily taken for Latin ones. Han characters have no case
    and may well stand in a line. The V of ``Vajra`` in HK is none of them, since it comes out as v."""
    if selected != "iast":
        word = convert_script(word, selected, "iast")
    others = (t.value for t in tokenize(word, "iast") if t.kind == "other")
    return [v for v in others if _WORD_RE.fullmatch(v) or any(unicodedata.category(c) in ("Lu", "Ll", "Lt") for c in v)]


def leftover_conflict(number: int, line: str, selected: str) -> SchemeConflict | None:
    """Report a line of Sanskrit with letters that ``selected`` does not have, so that they stay as they are (``wax`` in IAST)."""
    words = [w for w in _ANY_WORD_RE.findall(unicodedata.normalize("NFC", line)) if _letters_left(w, selected)]
    if not words:
        return None
    left = dict.fromkeys(v for w in words for v in _letters_left(w, selected))
    return SchemeConflict(
        number,
        _cut(line.strip(), _MAX_LINE, line.strip().find(words[0])),
        tuple(_cut(w, _MAX_WORD) for w in dict.fromkeys(words))[:_MAX_TOKENS],
        selected,
        selected,
        unread=((selected, " ".join(left)[:15]),),
    )


def _cut(text: str, size: int, at: int = 0) -> str:
    """At most ``size`` characters of ``text``, with the word at position ``at`` among them."""
    if len(text) <= size:
        return text
    start = text.rfind(" ", 0, at) + 1
    if at - start >= size // 2:
        start = at  # inside one very long word
    start = max(0, start - size // 4)
    part = text[start : start + size - 2]
    return ("…" if start else "") + part + ("…" if start + len(part) < len(text) else "")


def _cut_alike(texts: Iterable[str], size: int) -> list[str]:
    """Cut several readings of one line at the same place, so that the first word in which they differ is shown."""
    texts = list(texts)
    at = len(os.path.commonprefix(texts)) if len(texts) > 1 else 0
    return [_cut(t, size, at) for t in texts]


def conflicts_in_lines(lines: Iterable[tuple[int, str, str]], sanskrit: bool = False) -> list[SchemeConflict]:
    """Check ``(line number, text, selected scheme)`` triples whose protected spans are already blanked.

    ``sanskrit``: the lines are known to be Sanskrit, see ``scheme_evidence``.
    """
    found = []
    for number, line, selected in lines:
        words, readings, mixed = check_line(line, selected, sanskrit)
        if words:
            line = unicodedata.normalize("NFC", line).strip()
            evidence = scheme_evidence(line, sanskrit or _read_as_sanskrit(line, selected)) if mixed else {}
            found.append(
                SchemeConflict(
                    number,
                    _cut(line, _MAX_LINE, line.find(words[0])),
                    tuple(_cut(w, _MAX_WORD) for w in dict.fromkeys(words))[:_MAX_TOKENS],
                    selected,
                    readings[0][0],
                    tuple(zip((s for s, _ in readings), _cut_alike((t for _, t in readings), _MAX_LINE))),
                    tuple((s, left) for s, _ in readings if s != "iast" and (left := _unread(line, s))),
                    tuple((s, _cut(evidence[s][0], _MAX_WORD), _cut(_read_word(evidence[s][0], s), _MAX_WORD)) for s in evidence),
                )
            )
    return found


def find_scheme_conflicts(text: str, selected: str) -> list[SchemeConflict]:
    """List the lines of ``text`` that seem to be written in another romanization than ``selected``."""
    lines = re.split(r"\r\n|\r|\n", _blank_protected_spans(text))
    return conflicts_in_lines((i, ln, selected) for i, ln in enumerate(lines, 1))


def first_evidence(text: str, selected: str = "iast") -> list[dict[str, object]]:
    """Where ``text`` first has a word that makes sense in Harvard-Kyoto only, and where one that does in SLP1 only.

    With both in it, the whole text can be converted in neither scheme.
    """
    found: dict[str, dict[str, object]] = {}
    for number, line in enumerate(re.split(r"\r\n|\r|\n", _blank_protected_spans(text)), 1):
        for scheme, words in scheme_evidence(line, _read_as_sanskrit(line, selected)).items():
            if words and scheme not in found:
                found[scheme] = {"scheme": scheme, "line": number, "word": _cut(words[0], _MAX_WORD)}
        if len(found) == 2:
            break
    return list(found.values())


def has_iast_letters(text: str) -> bool:
    """True if some word of ``text`` can only be IAST, so that no HK or SLP1 reading fits the whole text."""
    return bool(_iast_words(_blank_protected_spans(text)))


_NAMES = {"iast": "IAST", "hk": "Harvard-Kyoto (HK)", "slp1": "SLP1"}


def describe_conflicts(conflicts: list[SchemeConflict], *, shown: int = 3) -> str:
    """One bilingual paragraph for stderr, or an empty string."""
    if not conflicts:
        return ""

    def where(c: SchemeConflict, lang: str) -> str:
        said = spelling(c, lang)
        if c.left and lang == "zh":
            said += f"，{_NAMES[c.selected]} 没有字母 {c.left}，不改就会原样留下"
        elif c.left:
            said += f", {_NAMES[c.selected]} has no {c.left}, which will be left as it is"
        return said

    def spelling(c: SchemeConflict, lang: str) -> str:
        head = f"第 {c.line} 行" if lang == "zh" else f"line {c.line}:"
        if c.mixed:
            a, b = ((w, s.upper()) for s, w, _ in c.mixed)
            beside = " ".join(c.tokens) if c.suggested == "iast" else ""
            if lang == "zh":
                return f"{head}混有两种写法，{a[0]} 像 {a[1]}，{b[0]} 像 {b[1]}，请分成两行" + (f"，另有 IAST 字母（{beside}）" if beside else "")
            return f"{head} mixes two schemes, {a[0]} looks like {a[1]} and {b[0]} like {b[1]}, please separate them" + (
                f"; it has IAST letters too ({beside})" if beside else "")
        if not c.readings:
            scheme, left = c.unread[0]
            if lang == "zh":
                return f"{head} {' '.join(c.tokens)}，{_NAMES[scheme]} 没有字母 {left}，会原样留下"
            return f"{head} {' '.join(c.tokens)}, {_NAMES[scheme]} has no {left}, which will be left as it is"
        if len(c.readings) < 2:
            return f"{head} {' '.join(c.tokens)}"
        unread = dict(c.unread)
        both = []
        for (s, _), t in zip(c.readings, _cut_alike((t for _, t in c.readings), _MAX_WORD)):
            left = unread.get(s, "")
            if lang == "zh":
                both.append(f"{s.upper()} 读作 {t}" + (f"（{s.upper()} 没有字母 {left}）" if left else ""))
            else:
                both.append(f"{s.upper()} gives {t}" + (f" ({s.upper()} has no {left})" if left else ""))
        text = _cut(c.text, _MAX_WORD, c.text.find(c.tokens[0]))
        return f"{head} {text}，{'，'.join(both)}" if lang == "zh" else f"{head} {text}, {', '.join(both)}"

    conflicts = sorted(conflicts, key=lambda c: not c.mixed)  # the lines that no choice of scheme can mend come first
    where_zh = "；".join(where(c, "zh") for c in conflicts[:shown])
    where_en = "; ".join(where(c, "en") for c in conflicts[:shown])
    more = len(conflicts) - shown
    if more > 0:
        where_zh += f"；另有 {more} 行"
        where_en += f"; {more} more"
    reading_zh, reading_en = [], []
    if conflicts[0].mixed:
        reading_zh.append("同一行里混有 Harvard-Kyoto (HK) 与 SLP1 两种写法")
        reading_en.append("Harvard-Kyoto (HK) and SLP1 are mixed in one line")
    for a, b in dict.fromkeys((c.selected, tuple(sorted(s for s, _ in c.readings))) for c in conflicts if c.readings and not c.mixed):
        reading_zh.append(f"按 {_NAMES[a]} 读，而写法像 {' 或 '.join(_NAMES[s] for s in b)}")
        reading_en.append(f"read as {_NAMES[a]} but looks like {' or '.join(_NAMES[s] for s in b)}")
    if not reading_zh:
        return f"提醒：所选的写法里没有某些字母（{where_zh}）。\nWarning: some letters do not exist in the scheme selected ({where_en})."
    return f"提醒：输入方案可能选错，{'，'.join(reading_zh)}（{where_zh}）。\nWarning: {', '.join(reading_en)} ({where_en})."
