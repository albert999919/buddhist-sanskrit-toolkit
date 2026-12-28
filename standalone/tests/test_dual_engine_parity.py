"""Parity of the standalone JavaScript engine with the Python package in this repository (``../../src``).

1. Transliteration: fixed mantras and edge strings over all script pairs, the 1,904 vowel / mark syllables, the
   1,089 two-consonant clusters, 500 random phrases, and 30,000 random strings of letters, quotes and punctuation.
   The number of cases actually run is printed. Then every case with a space in it again with spaces joined over
   (``join_spaces``), with 4,000 phrases of words that end in consonants, from and into all five scripts.
2. Lecture parsing and font segmentation on 600 random lectures, and 300 lectures parsed with spaces joined over.
3. The HK / SLP1 judgement behind the warnings of both programs, on 6,000 romanized lines.
4. The generated .docx: well-formed parts, one font in all four slots, embedded font restored byte for byte.
5. Character and wording boundary of every text file in this project and in a fresh build of the deliverable.

Registered differences (the page is meant to differ from the Python package here):
- Devanāgarī is bound to Nirmala UI; the Python package names Noto Serif Devanagari unless told otherwise;
- read as IAST, more words with a capital inside are pointed out (McDonald), because the page goes on converting
  while the workbench stops and asks;
- in HK lectures a line with English words ("The Heart Sutra") stays ordinary text.
On top of the engine the page applies rules of its own (src/input_check.js, checked by test_modules.js): IAST found in
HK / SLP1 input is read as IAST, empty lines at the start are dropped, and the opening sign stands before the first
Siddham letter instead of before a Chinese title.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import random
import subprocess
import sys
import tempfile
import unicodedata
import xml.etree.ElementTree as ET
import zipfile

HERE = Path(__file__).resolve().parent
PROJECT_ROOT = HERE.parent
PY_TOOLKIT_SRC = PROJECT_ROOT.parent / "src"
sys.path[:0] = [str(PY_TOOLKIT_SRC), str(PROJECT_ROOT)]

import build  # noqa: E402
import buddhist_sanskrit_toolkit  # noqa: E402
from buddhist_sanskrit_toolkit import __version__ as PY_VERSION, scheme_check  # noqa: E402
from buddhist_sanskrit_toolkit.exporter import find_collation_conflicts, parse_collation_text, segment_by_script  # noqa: E402
from buddhist_sanskrit_toolkit.translit import (  # noqa: E402
    CANDRABINDU_IAST,
    CONSONANTS_CANONICAL,
    SUPPORTED_SCRIPTS,
    VOWELS_CANONICAL,
    convert_script,
)

# An installed copy of the package must not stand in for the one next to this project.
assert Path(buddhist_sanskrit_toolkit.__file__).resolve().is_relative_to(PY_TOOLKIT_SRC.resolve())

TTF_PATH = PROJECT_ROOT / "assets" / "NotoSansSiddham-Regular.ttf"


def build_cases() -> list[tuple[str, str, str, bool, bool, bool]]:
    """Return tuples of (text, src, dst, prepend_sign, strip_sign, preserve_protected)."""
    cases: list[tuple[str, str, str, bool, bool, bool]] = []

    # 1. Core mantras, seeds, and edge strings across all 5x5 script pairs
    core_iast = [
        "a vi ra hūṃ khaṃ ||",
        "oṃ",
        "hūṃ",
        f"hū{CANDRABINDU_IAST}",
        "hrīḥ",
        "bhrūṃ",
        "trāṃ",
        "prajñā",
        "kṣa",
        "jña",
        "rka",
        "kḷpta",
        "kḹpta",
        "oṃ amogha vairocana mahāmudrā maṇipadma jvala pravarttaya hūṃ ||",
        "namo bhagavatyai āryaprajñāpāramitāyai ||\ntadyathā gate gate pāragate pārasaṃgate bodhi svāhā ||",
        "tārakā timiraṃ dīpo māyāvaśyāya budbudam |\nsvapnaṃ ca vidyud abhraṃ ca evaṃ draṣṭavya saṃskṛtam ||",
        "'ham so 'ham iti ko 'pi | te\n'pi 'dharma' iti 'a' '' ''' 'x'y'",
        "praüga aï a:i a:u ॐ 123 1.2",
        "See `evaṁ śrutaṃ` at https://example.org/test?a=1 and T08n0251 or T18p0004a26.",
        "r\u0325 r\u0325\u0304 l\u0325 l\u0325\u0304 ē ō ṁ Ṁ",
    ]
    for s in core_iast:
        for dst in SUPPORTED_SCRIPTS:
            cases.append((s, "iast", dst, False, False, True))
            cases.append((s, "iast", dst, True, False, True))
            mid = convert_script(s, "iast", dst)
            for back in SUPPORTED_SCRIPTS:
                cases.append((mid, dst, back, False, True, True))

    # HK & SLP1 edge cases
    hk_specials = [
        "a vi ra hUM khaM ||",
        "alRta klRpta klRRpta",
        "pra:uga a:i",
        "'ham so 'ham 'dharma' ko 'pi",
    ]
    for s in hk_specials:
        for dst in SUPPORTED_SCRIPTS:
            cases.append((s, "hk", dst, False, False, True))

    slp1_specials = [
        "1.2 3.14 dharma. dharma..",
        "klxpta klXpta prajYA kza",
        "'ham so 'ham 'dharma' ko 'pi",
    ]
    for s in slp1_specials:
        for dst in SUPPORTED_SCRIPTS:
            cases.append((s, "slp1", dst, False, False, True))

    # Siddham NFD two-part vowels & CR vs LF invocation stripping
    light_sidd = convert_script(
        "oṃ amogha vairocana mahāmudrā maṇipadma jvala pravarttaya hūṃ ko kau namo",
        "iast",
        "siddham",
        prepend_siddham_sign=True,
    )
    light_sidd_nfd = unicodedata.normalize("NFD", light_sidd)
    for dst in SUPPORTED_SCRIPTS:
        cases.append((light_sidd_nfd, "siddham", dst, False, True, True))
        cases.append(("\U000115C1 \U00011580\r\U000115C1 \U00011580\n\U000115C1 \U00011580", "siddham", dst, False, True, True))

    # 2. Full 1,904 independent vowel + consonant-vowel + 4 mark states matrix
    marks = ["", "ṃ", "ḥ", CANDRABINDU_IAST]
    syllables: list[str] = []
    for v in VOWELS_CANONICAL:
        for m in marks:
            syllables.append(v + m)
    for c in CONSONANTS_CANONICAL:
        for v in VOWELS_CANONICAL:
            for m in marks:
                syllables.append(c + v + m)
    assert len(syllables) == (14 * 4 + 33 * 14 * 4)  # 1,904

    for syl in syllables:
        cases.append((syl, "iast", "siddham", False, False, False))
        cases.append((syl, "iast", "devanagari", False, False, False))
        sidd = convert_script(syl, "iast", "siddham", preserve_protected=False)
        deva = convert_script(syl, "iast", "devanagari", preserve_protected=False)
        cases.append((sidd, "siddham", "iast", False, False, False))
        cases.append((deva, "devanagari", "iast", False, False, False))
        cases.append((deva, "devanagari", "siddham", False, False, False))
        cases.append((sidd, "siddham", "devanagari", False, False, False))

    # 3. Full 33x33 = 1,089 biconsonantal cluster matrix
    for c1 in CONSONANTS_CANONICAL:
        for c2 in CONSONANTS_CANONICAL:
            cluster = f"{c1}{c2}a"
            cases.append((cluster, "iast", "siddham", False, False, False))
            cases.append((cluster, "iast", "devanagari", False, False, False))
            sidd = convert_script(cluster, "iast", "siddham", preserve_protected=False)
            cases.append((sidd, "siddham", "devanagari", False, False, False))

    # 4. 500 randomized Sanskrit phrases with avagrahas, quotes, line breaks, and punctuation
    rng = random.Random(20261215)
    atoms = [
        "te", "so", "ko", "'pi", "'ham", "'tra", "evaṃ", "mayā", "śrutaṃ",
        "'dharma'", "('saṃgha')", "prajñā", "hūṃ", "svāhā", "|", "||", "\n", "\r\n", "\r",
    ]
    for _ in range(500):
        phrase = " ".join(rng.choices(atoms, k=rng.randint(4, 10)))
        cases.append((phrase, "iast", "siddham", False, False, True))
        cases.append((phrase, "iast", "devanagari", False, False, True))
        sidd = convert_script(phrase, "iast", "siddham")
        cases.append((sidd, "siddham", "devanagari", False, False, True))
        cases.append((sidd, "siddham", "iast", False, False, True))

    return cases


def build_random_cases(count: int = 30000) -> list[tuple[str, str, str, bool, bool, bool]]:
    """Dense edge strings, a part of them with a Taishō citation in the middle."""
    rng = random.Random(5)
    letters = list("aāiīuūṛeokgṅcjñṭḍṇtdnpbmyrlvśṣshṃḥAIURMHTDNSGJzfxwq")
    marks = ["'", "\u2019", "\u2018", "\u02bc", "|", "||", ".", "..", ",", ":", ";", "!", "?", "(", ")", "[", "]",
             "\u3002", "\uff0c", "\u3001", "\uff08", "\uff09", "\u300c", "\u300d", "\u201c", "\u201d", " ", " ", "\n", "\t",
             CANDRABINDU_IAST, "1", "2", "\u00b2", "\u2460", "\u2081", "\u0967", "T", "n", "\u6c49", "\u0964", "\u0965", "\u3000"]
    out = []
    for _ in range(count):
        text = "".join(rng.choices(letters + marks, k=rng.randint(2, 12)))
        if rng.random() < 0.1:
            at = rng.randint(0, len(text))
            text = text[:at] + rng.choice([
                "T08n0251", "T20n1050a", "T18p0188c17", "T08n02512", "T08n0251_p0848c21", "T18n0861_001",
                "T39p0626a11-12", "T18p0188c29-0189a02", "T18p0188c17-a02", "T08n0251_0001", "T08n0251_p0848c21x"]) + text[at:]
        src = rng.choice(["iast", "hk", "slp1"])
        out.append((text, src, rng.choice(SUPPORTED_SCRIPTS), rng.random() < 0.2, rng.random() < 0.2, True))
    return out


def build_join_cases(cases: list[tuple[str, str, str, bool, bool, bool]]) -> list[tuple[str, str, str]]:
    """(text, src, dst) to convert with spaces joined over: the cases above that have a space, and phrases made for it."""
    rng = random.Random(28)
    out = [(text, src, dst) for text, src, dst, *_ in cases if any(gap in text for gap in " \u00a0\u3000")]
    words = (
        "namo bhagavat uṣṇīṣa oṃ ruru sphur jvala tiṣṭha tat sat phaṭ svāhā hūṃ namaḥ vāk ṛṣi samyak artha a i u e ai o au "
        "tad yathā evam mayā śrutam ekasmin samaye kḷpta ṝ | || 108 , 'pi T08n0251 `x` 吽 ॐ"
    ).split()
    gaps = [" ", " ", " ", "  ", "\u00a0", "\u3000", " \u00a0", "\n", "\r\n", "\t", ""]
    for _ in range(4000):
        iast = "".join(word + rng.choice(gaps) for word in rng.choices(words, k=rng.randint(2, 9)))
        src = rng.choice(SUPPORTED_SCRIPTS)
        text = iast if src == "iast" else convert_script(iast, "iast", src)
        out += [(text, src, dst) for dst in SUPPORTED_SCRIPTS]
    return out


def build_join_lectures(count: int = 300) -> list[str]:
    rng = random.Random(29)
    lines = [
        "# 佛顶", "namo bhagavat uṣṇīṣa", "oṃ ruru sphur jvala tiṣṭha", "tat sat |", "[IAST] phaṭ svāhā", "[HK] bhagavat uSNISa",
        "[SIDD] 𑖝𑖝𑖿 𑖭𑖝𑖿", "[ZH] 汉文", "> 校记 tat sat", "", "", "hūṃ phaṭ oṃ", "evam mayā śrutam ekasmin samaye", "tat\u3000sat 吽",
    ]
    return ["\n".join(rng.choices(lines, k=rng.randint(1, 10))) for _ in range(count)]


def build_lectures(count: int = 600) -> list[str]:
    rng = random.Random(11)
    lines = [
        "# 光明真言", "oṃ maṇipadme hūṃ ||", "gate gate pāragate", "vajra", "a", "hūṃ", "南无佛", "> 校记一则。",
        "[IAST] vajra", "[ZH] 汉文", "[NOTE] 一则", "[SIDD] 𑖮𑖳𑖽", "[DEVA] हूं", "हूं", "𑖮𑖳𑖽", "The Heart Sutra",
        "namo buddhāya |", "吽 hūṃ", "", "", "[HK] oM maNipadme hUM", "[hk] hUM ||", "[HK] 见T08n0251经 oM",
    ]
    return ["\n".join(rng.choices(lines, k=rng.randint(1, 14))) for _ in range(count)]


def build_scheme_lines(count: int = 6000) -> list[str]:
    """Romanized lines: regular words in each ASCII scheme, the same words with letters changed, English, citations."""
    rng = random.Random(15)
    out = [
        "oM maRipadme hUM", "oM amoGa vErocana mahAmudrA maRipadma jvala pravarttaya hUM", "oM maNipadme hUM ||",
        "a vi ra hUM khaM", "kSa", "jJa", "prajYA", "kfta", "satisfy", "OpenXML macOS McDonald", "OM MANI PADME HUM",
    ]
    extra = ["The", "Heart", "Sutra", "OpenXML", "T08n0251", "T18p0188c17-18", "||", ".", "1.2", "maNi", "XII"]
    letters = "aAiIuUfRNGYJSzwWqQKCTDPBMHEOeo"
    known = (
        "maṇi padme vajra prajñā bodhi bodhicittaṃ śūnyatā śāntiṃ hūṃ phaṭ kṣaḥ kṛtvā sarva svara śarīraṃ śiva dharma buddha "
        "sukha duḥkha maṇḍala guṇa koṭi puruṣa viśeṣa śrī hrīḥ jñāna saṃgha ghaṇṭā mahā deśe pañca pāṣāṇa ṣaṭ ṣoḍaśa eṣa tathāgata "
        "sādhu madhye krodha artha nātha sattva caitya gaurī śata praviśya dṛṣṭvā rakṣa oḍiyāna viṣaṃ niśā"
    ).split()
    for _ in range(count // 2):  # real words, in one scheme or the other from word to word
        words = [convert_script(rng.choice(known), "iast", rng.choice(["hk", "slp1", "slp1", "iast"])) for _ in range(rng.randint(1, 5))]
        out.append(" ".join(w[0].upper() + w[1:] if rng.random() < 0.1 else w for w in words))
    for _ in range(count):
        line = " ".join(
            "".join(rng.choice(CONSONANTS_CANONICAL) + rng.choice(VOWELS_CANONICAL) for _ in range(rng.randint(1, 4)))
            + rng.choice(["", "", "ṃ", "ḥ"])
            for _ in range(rng.randint(1, 5))
        )
        text = convert_script(line, "iast", rng.choice(["hk", "slp1"]))
        if rng.random() < 0.3:
            text = "".join(rng.choice(letters) if c.isalpha() and rng.random() < 0.15 else c for c in text)
        if rng.random() < 0.3:
            text = " ".join(rng.sample([*text.split(), rng.choice(extra)], k=len(text.split()) + 1))
        out.append(text)
    english = (
        "Palace Crystal Pali Palm Pala Kalu Gordon Gore Binder Danube Cedar Darma Bava Tarzan Phalanx Earthwork Frozen frozen modernize "
        "Standardized Pawn Jaw dozen Zazen Zurich Valdez zucchini MSc Buddha Dharma Bodhi WordPress Krakow Kazakh Baptist Press Book Text Society Guru"
    ).split()
    for _ in range(count // 2):  # English and names, alone, beside each other and beside Sanskrit, with and without bars
        words = [rng.choice(english) if rng.random() < 0.7 else convert_script(rng.choice(known), "iast", rng.choice(["hk", "slp1", "iast"]))
                 for _ in range(rng.randint(1, 4))]
        out.append(" ".join(words) + rng.choice(["", "", " ||", " |"]))
    return out


def build_checked_lectures(scheme_lines: list[str], count: int = 4000) -> list[str]:
    """Lectures whose lines begin and end in all sorts of ways. No line may be converted without having been checked."""
    rng = random.Random(21)
    forms = ["{}", "{} ||", "({}) ||", "1. {} ||", "[1] {} ||", '"{}" ||', "'{} ||", "- {} ||", "* {} ||", "\u2022 {} |", "|| {} ||", "| {} |",
             "\u0965 {} ||", "\u0964 {}", "{} \u0965", "({})", "2) {}", "[IAST] {}", "[HK] ({}) ||", "[HK] {}", "# {}", "> {}", "[ZH] {} ||", "唵 {} ||",
             "`唵` {} ||", "\u3000{} ||", "{}, {}.", "`{} ||", "{}` ||", "`{}` {} ||"]
    stray = ["\u0430", "\u0142", "\u0301", "\U0001d41a", "\u03b1", "\u00df", "\uff52", "\uff32"]  # Cyrillic, Greek and the like, easily taken for Latin letters

    def retype(line: str) -> str:
        """Letters, bars and daṇḍas as a Chinese IME or a copied passage may have them."""
        if rng.random() < 0.6:
            return line
        bar = rng.choice(["\uff5c\uff5c", "\u0965", "\U000115c3", "||"])
        chance = rng.choice([0, 0.1, 1])
        line = "".join(chr(ord(c) + 0xFEE0) if c.isascii() and c.isalpha() and rng.random() < chance else c for c in line.replace("||", bar))
        if rng.random() < 0.1:
            at = rng.randint(0, len(line))
            line = line[:at] + rng.choice(stray) + line[at:]
        return line

    return ["\n".join(retype(rng.choice(forms).replace("{}", rng.choice(scheme_lines))) for _ in range(rng.randint(1, 4))) for _ in range(count)]


def is_stray_letter(c: str) -> bool:
    """A letter that has no place among aksharas: one with upper and lower case, full-width ones included, or a combining mark."""
    return unicodedata.category(c) in ("Lu", "Ll", "Lt") or "\u0300" <= c <= "\u036f"


def python_readings(line: str) -> list:
    """What both programs must agree on: the faults counted in each reading, the order in which they are offered, the
    words that speak for either scheme, and those that would be misread as IAST; the last three again for a line that is
    known to be Sanskrit."""
    plain = scheme_check._blank_protected_spans(line)
    found = [scheme_check.reading_flaws(plain, "hk"), scheme_check.reading_flaws(plain, "slp1")]
    for sanskrit in (False, True):
        found.append([scheme for scheme, _ in scheme_check.ascii_readings(plain, sanskrit)])
        found += [list(words) for words in scheme_check.scheme_evidence(plain, sanskrit).values()]
        found.append(scheme_check._misread_words(plain, sanskrit))
    return found


def run_node_batch(
    cases: list,
    lectures: list[str],
    scheme_lines: list[str],
    checked: list[str],
    out_docx_path: Path,
    join_cases: list,
    join_lectures: list[str],
) -> dict:
    node_runner = f"""
const fs = require("fs");
const translit = require({json.dumps((PROJECT_ROOT / "src" / "translit.js").as_posix())});
const docxExp = require({json.dumps((PROJECT_ROOT / "src" / "docx_export.js").as_posix())});
const check = require({json.dumps((PROJECT_ROOT / "src" / "input_check.js").as_posix())});

async function main() {{
  const payload = JSON.parse(fs.readFileSync(0, "utf8"));
  const results = payload.cases.map(([txt, src, dst, prep, strip, prot]) =>
    translit.convertScript(txt, src, dst, {{
      prependSiddhamSign: prep,
      stripSiddhamSign: strip,
      preserveProtected: prot,
    }})
  );
  const joined = payload.joinCases.map(([txt, src, dst]) => translit.convertScript(txt, src, dst, {{ joinSpaces: true }}));
  const joinedLectures = payload.joinLectures.map((t, i) => docxExp.parseCollationText(t, {{
    autoDevanagari: true, autoSiddham: true, prependSiddhamSign: i % 2 === 1, joinSpaces: true }}));

  // Also test segmentByScript & parseCollationText & buildDocxBytes with embedded TTF
  const ttfB64 = fs.readFileSync({json.dumps(TTF_PATH.as_posix())}).toString("base64");
  const sampleDocText = [
    "# 般若波罗蜜多心经真言",
    "",
    "namo bhagavatyai āryaprajñāpāramitāyai ||",
    "tadyathā gate gate pāragate pārasaṃgate bodhi svāhā ||",
    "揭帝 揭帝 般罗揭帝 般罗僧揭帝 菩提 僧莎诃",
    "> 校记：唐玄奘译本 T08n0251。",
  ].join("\\n");

  const docxBytes = await docxExp.buildDocxBytes(sampleDocText, {{
    title: "梵汉对勘测试讲义",
    autoDevanagari: true,
    autoSiddham: true,
    prependSiddhamSign: true,
    embedSiddhamFont: true,
    siddhamFontBase64: ttfB64,
  }});
  fs.writeFileSync(payload.outDocx, Buffer.from(docxBytes));

  const segSample = docxExp.segmentByScript("𑖮𑖳𑖽 हूं hūṃ 吽（种子字）");
  const parsedBlocks = docxExp.parseCollationText(sampleDocText, {{
    autoDevanagari: true,
    autoSiddham: true,
    prependSiddhamSign: true,
  }});

  const lectures = payload.lectures.map((t, i) => docxExp.parseCollationText(t, {{
    autoDevanagari: true, autoSiddham: true, prependSiddhamSign: i % 2 === 1 }}));
  const segs = payload.lectures.map((t) => docxExp.segmentByScript(t));
  const readings = payload.schemeLines.map((t) => {{
    const judged = [false, true].map((sanskrit) => {{
      const r = check.asciiReadings(t, sanskrit);
      const found = check.schemeEvidence(t, sanskrit);
      return [r ? r.order : ["hk"], found.hk, found.slp1, check.misreadWords(t, sanskrit)];
    }});
    return [check.readingFlaws(t, "hk"), check.readingFlaws(t, "slp1"), ...judged[0], ...judged[1], check.looksAscii(t)];
  }});
  const checked = payload.checked.map((t) => {{
    const found = check.checkLectureLines(t, "iast", docxExp);
    return {{
      named: t.split("\\n").map((_ln, i) => Object.keys(found).filter((k) => k !== "plain" && found[k].includes(i)).join()),
      tracks: t.split("\\n").map((ln) => docxExp.trackOfLine(ln)),
      left: t.split("\\n").map((ln) => (check.lineScheme(ln, "iast") === "iast" ? check.lettersLeftInLine(ln, "iast").join(" ") : null)),
    }};
  }});
  const patterns = [check.COMMON_WORD_PARTS, check.HEAD_WORDS, check.ENGLISH_WORDS];
  process.stdout.write(JSON.stringify({{ results, joined, joinedLectures, segSample, parsedBlocks, lectures, segs, readings, checked, patterns }}));
}}
main().catch((e) => {{ console.error(e); process.exit(1); }});
"""
    proc = subprocess.run(
        ["node", "-e", node_runner],
        input=json.dumps({
            "cases": cases, "lectures": lectures, "schemeLines": scheme_lines, "checked": checked, "outDocx": out_docx_path.as_posix(),
            "joinCases": join_cases, "joinLectures": join_lectures,
        }),
        text=True,
        encoding="utf-8",
        capture_output=True,
        check=True,
    )
    return json.loads(proc.stdout)


def verify_docx_and_odttf(docx_path: Path) -> None:
    orig_ttf = TTF_PATH.read_bytes()
    orig_sha = hashlib.sha256(orig_ttf).hexdigest()

    with zipfile.ZipFile(docx_path, "r") as zf:
        names = set(zf.namelist())
        assert len(names) == len(zf.namelist()), "a part is stored twice; Word calls such a file damaged"
        expected_parts = {
            "[Content_Types].xml",
            "_rels/.rels",
            "word/document.xml",
            "word/_rels/document.xml.rels",
            "word/styles.xml",
            "word/settings.xml",
            "word/fontTable.xml",
            "word/_rels/fontTable.xml.rels",
            "word/fonts/NotoSansSiddham.odttf",
        }
        assert expected_parts.issubset(names), f"Missing parts: {expected_parts - names}"

        # Parse every XML part to guarantee well-formed XML 1.0
        for name in names:
            if name.endswith((".xml", ".rels")):
                ET.fromstring(zf.read(name))

        # Check four-slot font consistency in document.xml
        ns = {
            "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
            "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        }
        doc_root = ET.fromstring(zf.read("word/document.xml"))
        rfonts_els = doc_root.findall(".//w:rFonts", ns)
        assert len(rfonts_els) >= 5
        for rf in rfonts_els:
            slots = {
                rf.attrib.get(f"{{{ns['w']}}}{k}")
                for k in ("ascii", "hAnsi", "eastAsia", "cs")
            }
            assert len(slots) == 1, f"Mismatched 4 font slots: {rf.attrib}"

        # Verify fontTable.xml embedRegular fontKey and de-obfuscate ODTTF back to original TTF
        ft_root = ET.fromstring(zf.read("word/fontTable.xml"))
        embed_el = ft_root.find(".//w:font[@w:name='Noto Sans Siddham']/w:embedRegular", ns)
        assert embed_el is not None, "Missing w:embedRegular for Noto Sans Siddham"
        font_key = embed_el.attrib[f"{{{ns['w']}}}fontKey"]
        hex_str = font_key.strip("{}").replace("-", "")
        assert len(hex_str) == 32
        guid_bytes = bytes.fromhex(hex_str)
        rev_key = guid_bytes[::-1]

        odttf = bytearray(zf.read("word/fonts/NotoSansSiddham.odttf"))
        assert len(odttf) == len(orig_ttf)
        # Verify first 4 bytes ARE obfuscated (not raw 0x00010000 TrueType sfnt header)
        assert bytes(odttf[:4]) != orig_ttf[:4], "ODTTF header was not obfuscated!"
        for i in range(16):
            odttf[i] ^= rev_key[i]
            odttf[i + 16] ^= rev_key[i]
        restored_sha = hashlib.sha256(bytes(odttf)).hexdigest()
        assert restored_sha == orig_sha, "De-obfuscated ODTTF does not match original TTF SHA-256!"


def verify_codepoint_and_term_boundaries(dist_dir: Path) -> None:
    # Stored as code points so that this file passes its own scan
    prohibited_words = [
        "".join(map(chr, (0x0074, 0x0069, 0x0062, 0x0065, 0x0074))),
        "".join(map(chr, (0x85CF, 0x6587))),
        "".join(map(chr, (0x85CF, 0x8BED))),
        "".join(map(chr, (0x85CF, 0x4F20))),
        "".join(map(chr, (0x5A01, 0x5229))),
    ]

    suffixes = {".js", ".mjs", ".py", ".html", ".txt", ".md"}
    scan_files = [p for base in (PROJECT_ROOT / "src", PROJECT_ROOT / "assets", HERE, dist_dir) for p in base.rglob("*") if p.suffix in suffixes]
    assert len(scan_files) >= 12
    for fp in scan_files:
        content = fp.read_text(encoding="utf-8")
        low = content.lower()
        for pw in prohibited_words:
            assert pw not in low, f"Boundary violation '{pw}' found in {fp.name}"
        for idx, ch in enumerate(content):
            cp = ord(ch)
            assert not (0x0F00 <= cp <= 0x0FFF), f"Unexpected script U+{cp:04X} in {fp.name}:{idx}"
            assert not (0x0600 <= cp <= 0x06FF), f"Unexpected Arabic U+{cp:04X} in {fp.name}:{idx}"
            assert not (0x0C00 <= cp <= 0x0C7F), f"Unexpected Telugu U+{cp:04X} in {fp.name}:{idx}"
            if cp < 0x20:
                assert ch in ("\t", "\n", "\r"), f"Control char U+{cp:04X} in {fp.name}:{idx}"


def main() -> None:
    cases = build_cases() + build_random_cases()
    join_cases = build_join_cases(cases)
    join_lectures = build_join_lectures()
    lectures = build_lectures()
    scheme_lines = build_scheme_lines()
    checked = build_checked_lectures(scheme_lines)
    print(f"Prepared {len(cases):,} transliteration parity cases. Running Node vs Python v{PY_VERSION}...")

    tmp_docx = HERE / "_tmp_parity_check.docx"
    try:
        node_out = run_node_batch(cases, lectures + checked, scheme_lines, checked, tmp_docx, join_cases, join_lectures)
        js_results = node_out["results"]
        assert len(js_results) == len(cases)

        mismatches = []
        for idx, (case, js_val) in enumerate(zip(cases, js_results)):
            txt, src, dst, prep, strip, prot = case
            py_val = convert_script(
                txt,
                src,
                dst,
                prepend_siddham_sign=prep,
                strip_siddham_sign=strip,
                preserve_protected=prot,
            )
            if py_val != js_val:
                mismatches.append((idx, case, py_val, js_val))
                if len(mismatches) >= 10:
                    break

        if mismatches:
            for idx, case, py_val, js_val in mismatches:
                print(f"MISMATCH #{idx}: case={case!r}\n  PY={py_val!r}\n  JS={js_val!r}")
            sys.exit(1)

        print(f"PASS: {len(cases):,}/{len(cases):,} transliteration cases 100% identical to Python v{PY_VERSION}!")

        # The same with spaces joined over. Only Siddham made from another script may differ from the plain conversion.
        changed = 0
        for (txt, src, dst), js_val in zip(join_cases, node_out["joined"], strict=True):
            py_val = convert_script(txt, src, dst, join_spaces=True)
            assert py_val == js_val, f"Joined differs: {(txt, src, dst)!r}\n  PY={py_val!r}\n  JS={js_val!r}"
            if py_val != convert_script(txt, src, dst):
                assert dst == "siddham" and src != "siddham", f"Joined where nothing may change: {(txt, src, dst)!r}"
                assert py_val.count("\n") == convert_script(txt, src, dst).count("\n"), f"Lines lost: {txt!r}"
                changed += 1
        assert changed > 1000, changed
        print(f"PASS: {len(join_cases):,} cases with spaces joined over identical, {changed:,} of them changed by it, Siddham output only.")

        # Check segment_by_script parity
        py_segs = [
            {"scriptClass": s.script_class, "text": s.text}
            for s in segment_by_script("𑖮𑖳𑖽 हूं hūṃ 吽（种子字）")
        ]
        assert node_out["segSample"] == py_segs, f"Segment mismatch: {node_out['segSample']} vs {py_segs}"

        # Check parse_collation_text parity
        sample_doc = (
            "# 般若波罗蜜多心经真言\n\n"
            "namo bhagavatyai āryaprajñāpāramitāyai ||\n"
            "tadyathā gate gate pāragate pārasaṃgate bodhi svāhā ||\n"
            "揭帝 揭帝 般罗揭帝 般罗僧揭帝 菩提 僧莎诃\n"
            "> 校记：唐玄奘译本 T08n0251。"
        )
        py_blocks = [
            {"heading": b.heading, "lines": [{"track": ln.track, "text": ln.text} for ln in b.lines]}
            for b in parse_collation_text(
                sample_doc, auto_devanagari=True, auto_siddham=True, prepend_siddham_sign=True
            )
        ]
        assert node_out["parsedBlocks"] == py_blocks, "Collation block parser mismatch!"
        print("PASS: segmentByScript & parseCollationText 100% identical to Python exporter.py!")

        for i, (text, js_blocks, js_segs) in enumerate(zip(lectures + checked, node_out["lectures"], node_out["segs"], strict=True)):
            py_blocks = [
                {"heading": b.heading, "lines": [{"track": ln.track, "text": ln.text} for ln in b.lines]}
                for b in parse_collation_text(
                    text, auto_devanagari=True, auto_siddham=True, prepend_siddham_sign=i % 2 == 1
                )
            ]
            assert js_blocks == py_blocks, f"Lecture differs: {text!r}"
            assert js_segs == [{"scriptClass": x.script_class, "text": x.text} for x in segment_by_script(text)]
        print(f"PASS: {len(lectures) + len(checked)} random lectures parsed and segmented identically.")

        joined_rows = 0
        for i, (text, js_blocks) in enumerate(zip(join_lectures, node_out["joinedLectures"], strict=True)):
            rows = lambda **kw: [  # noqa: E731
                {"heading": b.heading, "lines": [{"track": ln.track, "text": ln.text} for ln in b.lines]}
                for b in parse_collation_text(text, auto_devanagari=True, auto_siddham=True, prepend_siddham_sign=i % 2 == 1, **kw)
            ]
            assert js_blocks == rows(join_spaces=True), f"Joined lecture differs: {text!r}"
            for with_join, without in zip((ln for b in js_blocks for ln in b["lines"]), (ln for b in rows() for ln in b["lines"]), strict=True):
                assert with_join == without or with_join["track"] == "siddham", f"Another row changed: {text!r}"
                joined_rows += with_join != without
        assert joined_rows > 300, joined_rows
        print(f"PASS: {len(join_lectures)} lectures with spaces joined over parsed identically; {joined_rows} Siddham rows changed, no other row.")

        patterns = [scheme_check._COMMON_RE.pattern, scheme_check._HEAD_WORD_RE.pattern, scheme_check._ENGLISH_RE.pattern]
        assert node_out["patterns"] == patterns, "The lists of frequent words differ"
        orders, kinds = set(), set()
        for line, js in zip(scheme_lines, node_out["readings"], strict=True):
            *js, warned = js
            assert js == python_readings(line), f"HK/SLP1 judgement differs: {line!r}\n  PY={python_readings(line)}\n  JS={js}"
            assert warned or not scheme_check.check_line(scheme_check._blank_protected_spans(line), "iast")[0], f"Only Python warns: {line!r}"
            orders.add(tuple(js[2]))
            kinds.add((bool(js[3]), bool(js[4])))
        assert orders == {("hk",), ("hk", "slp1"), ("slp1", "hk")}, orders
        assert len(kinds) == 4, kinds  # words of one scheme, of the other, of both, of none
        print(f"PASS: {len(scheme_lines)} HK/SLP1 lines: readings, order and evidence identical; the page warns wherever Python does.")

        # The two checks of a lecture before it is exported. A converted line that neither names has no Latin letters left
        named = silent = stay = 0
        for text, js in zip(checked, node_out["checked"], strict=True):
            # The page reads IAST letters in an [HK] line as IAST by itself, so there it has nothing to ask; Python reports them
            found = find_collation_conflicts(text)
            python = {c.line for c in found}
            by_page_too = {c.line for c in found if (c.selected, c.suggested) != ("hk", "iast")}
            letters = {c.line: c.left or ("" if c.readings else c.unread[0][1]) for c in found}
            named += len(by_page_too)
            for number, (line, kinds_named, track, left) in enumerate(zip(text.split("\n"), js["named"], js["tracks"], js["left"], strict=True), 1):
                assert kinds_named or number not in by_page_too, f"Only Python names line {number}: {text!r}"
                if track == "iast" and left is not None:
                    assert letters.get(number, "") == left, f"Other letters stay: {line!r}: {letters.get(number)!r} / {left!r}"
                    stay += bool(left)
                if track != "iast" or (kinds_named and number in python):
                    continue
                silent += 1
                for row in (ln for b in parse_collation_text(line) for ln in b.lines if ln.track in ("siddham", "devanagari")):
                    kept = any(map(is_stray_letter, scheme_check._blank_protected_spans(row.text)))
                    assert not kept or (kinds_named and number in python), f"Latin letters without a question: {line!r} -> {row.text!r}"
        assert named > 2000 and silent > 500 and stay > 500, (named, silent, stay)
        print(f"PASS: {len(checked)} lectures with numbers, brackets, bars and full-width letters: {named} lines named by both, no converted line escapes the check.")

        verify_docx_and_odttf(tmp_docx)
        print(
            f"PASS: OpenXML .docx ({tmp_docx.stat().st_size / 1024:.1f} KB) well-formed, 4-slot fonts verified, "
            "and ODTTF de-obfuscated SHA-256 matches NotoSansSiddham-Regular.ttf!"
        )

        with tempfile.TemporaryDirectory() as tmp:
            build.check(Path(tmp), build.assemble(Path(tmp)))
            page = (Path(tmp) / build.FOLDER / build.PAGE).read_text(encoding="utf-8")
            assert f"与 Python 版 v{PY_VERSION} 逐例对照。" in page, "The page names another Python version than the one it was compared with"
            verify_codepoint_and_term_boundaries(Path(tmp))
        print("PASS: Code-point & terminology boundary scan clean (0 violations).")
    finally:
        if tmp_docx.exists():
            tmp_docx.unlink()


if __name__ == "__main__":
    main()
