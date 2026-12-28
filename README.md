# Buddhist Sanskrit Toolkit (梵典津梁)

[![CI](https://github.com/albert999919/buddhist-sanskrit-toolkit/actions/workflows/ci.yml/badge.svg)](https://github.com/albert999919/buddhist-sanskrit-toolkit/actions/workflows/ci.yml)
[![Python 3.10–3.14](https://img.shields.io/badge/python-3.10--3.14-blue.svg)](./pyproject.toml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

[中文文档 (Chinese Documentation)](./README.zh-CN.md)

**Buddhist Sanskrit Toolkit (`bst`)** is a zero-dependency Python computational philology toolkit and offline web workbench built for scholars translating **Sanskrit Buddhist manuscripts and critical editions into Chinese**.

## Just Want to Use It? Download the Standalone Page

**[Download bst-standalone.zip](https://github.com/albert999919/buddhist-sanskrit-toolkit/releases/download/v0.1.6/bst-standalone.zip)** (about 220 KB, for desktop computers; the interface is in Chinese)

1. Extract the whole ZIP.
2. Double-click `梵典津梁_双击即用版.html`. It opens in your browser.

No Python and no internet connection needed. Viewing Siddham, making pictures and exporting Word files (the Siddham font is embedded by default) need no extra font. To paste Siddham into a Word document of your own, install the font from the ZIP first.

**Or use it online**: <https://foshan-zhenhai.ai.studio/>, with nothing to download. It does what the standalone page does. Conversion runs in your browser and the Sanskrit you type is not uploaded; the site adds a guestbook at the foot of the page, and what is posted there is sent to the site.

- The page covers script conversion, pictures and Word handouts. The IAST linter, meter analysis and terminology audit are in the Python package below.
- In Siddham a word-final consonant is joined to the next word by default (the box 「空格处自动连写」): in `bhagavat uṣṇīṣa` the `t` and `u` become `tu`. Unticked, the result is that of earlier versions; see item 8 under Known Limitations.
- Tested on Windows 11 with Chrome, Edge and Microsoft Word. Windows 10, macOS, Firefox, Safari and WPS have not been tested; phone file previews cannot run the page. Conversion on the online page has been tried in Chrome on a desktop computer; display, saving pictures and downloads in phone browsers and in WeChat have not been tried on real devices, and whether its address can be reached directly from mainland China has not been tested (if it cannot, use the download). The same file can also be put on a web server of your own; see [`standalone/README.md`](./standalone/README.md).
- The "Source code" archives on the release page are for developers.
- Source and tests of the page are in [`standalone/`](./standalone/).

The rest of this document describes the Python package.

## Positioning & How It Differs from Generic Transliteration Libraries

General-purpose transliteration libraries such as `Aksharamukha` or `indic-transliteration` focus on broad character-to-character script mapping. **`buddhist-sanskrit-toolkit` addresses the downstream philological workflow specific to Sanskrit-Chinese Buddhist textual scholarship**:

1. **Taishō-Referenced Tang-Song Terminology Guard (`bst term`)**: Audits Chinese and bilingual drafts against 45 graded rules anchored in the Tang and Song Chinese Buddhist canon (Xuanzang, Śubhakarasiṃha, Vajrabodhi, Amoghavajra, Yijing, Dharmapāla). Built-in rules distinguish `attested` canonical terms (citing representative Taishō Tripiṭaka scripture titles or `T` numbers), `style_preference` conventions, and `modern_proposed` renderings, with Traditional/Simplified Chinese normalization, cross-word context exclusions, conditional alignment checks, and intra-document translation-stratum consistency hints.
2. **Markdown- & Prose-Safe IAST Linter (`bst lint`)**: Audits mixed Sanskrit-Chinese-English scholarly drafts without corrupting Markdown code spans, URLs, CLI flags, English prose, or Chinese apparatus notes in default mode. Character normalization (`ṁ` → `ṃ`, NFC) is safe by default, while editorial `-m`/`-ṃ` sandhi and compound-casing rewrites are opt-in with `--diff`, `--dry-run`, and non-overwriting `.bak` backups.
3. **Multi-Script Chandas Meter & Collation Analyzer (`bst meter`)**: Evaluates verse prosody identically across IAST, Devanāgarī, Unicode Siddham, Harvard-Kyoto, and SLP1 (supporting both 4-line quarter-verse and 2-line half-verse layouts), covering Anuṣṭubh (*Pathyā* & 4 *Vipulā* variants), 21 *gaṇa*-derived *Samavṛtta* meters, Upajāti, and 8-*gaṇa* Āryā, with an optional Buddhist Hybrid Sanskrit (`--bhs`) mode.
4. **Native Four-Slot Multi-Font OpenXML `.docx` Exporter (`bst export`)**: Compiles multi-track (Siddham + Devanāgarī + IAST + Chinese + apparatus notes) drafts directly into well-formed `.docx` files with zero third-party packages, binding all four OpenXML font slots consistently per script run (`Times New Roman`, `SimSun`, `Noto Sans Siddham`, `Noto Serif Devanagari`).

## Installation

Requires **Python 3.10+** (zero external runtime dependencies):

```bash
git clone https://github.com/albert999919/buddhist-sanskrit-toolkit.git
cd buddhist-sanskrit-toolkit
pip install -e .
```

## Quick Start

### 1. Local Offline Web Workbench

```bash
bst web
```
*(Windows users can also double-click `start_web_workbench.bat`. Binds strictly to `127.0.0.1:8765` with Host/Origin and payload limits.)*

### 2. Command-Line Interface

```bash
# 1. Multi-script conversion (IAST <-> Siddham / Devanāgarī / HK / SLP1)
bst convert "oṃ maṇipadme hūṃ ||" -s iast -t siddham --siddham-sign
# In Siddham, join a word-final consonant to the next word (t + u = tu; off by default)
bst convert "namo bhagavat uṣṇīṣa" --join-spaces

# 2. Audit IAST draft and preview unified diff before modifying
bst lint -f examples/audit_demo_draft.md
bst lint -f examples/audit_demo_draft.md --fix-sandhi --fix-case --diff

# 3. Analyze Sanskrit verse prosody in any of the 5 supported scripts
bst meter -f examples/vajracchedika_meter.txt
bst meter -f examples/vajracchedika_meter.txt --bhs

# 4. Audit Chinese / bilingual translation terminology against Tang-Song canon attestations
bst term -f examples/audit_demo_draft.md
bst term --list

# 5. Export multi-track (Siddham + Devanāgarī + IAST + Chinese) .docx or .html
bst export -f examples/prajnaparamita_hrdaya.md -o out/heart_sutra_collation.docx --siddham-sign
```

### 3. End-to-End Scholarly Workflow Showcase

Given a raw bilingual collation draft (`draft.md`):

```markdown
# Prajñāpāramitāhṛdaya Excerpt

tadyathā gate gate pāragate pārasaṃgate bodhi svāhā ||
即说咒曰：揭帝，揭帝，般罗揭帝，般罗僧揭帝，菩提，僧莎诃。
> Apparatus: Koryŏ canon witness T08n0251 (p. 848c21-c22).
```

Running `bst export -f draft.md -o heart_sutra.docx --siddham-sign` automatically generates a multi-track Word document with isolated OpenXML font slots:

- **Siddham Track** (`Noto Sans Siddham`): `𑗁 𑖝𑖟𑖿𑖧𑖞𑖯 𑖐𑖝𑖸 𑖐𑖝𑖸 𑖢𑖯𑖨𑖐𑖝𑖸 𑖢𑖯𑖨𑖭𑖽𑖐𑖝𑖸 𑖤𑖺𑖠𑖰 𑖭𑖿𑖪𑖯𑖮𑖯 𑗃`
- **Devanāgarī Track** (`Noto Serif Devanagari`): `तद्यथा गते गते पारगते पारसंगते बोधि स्वाहा ॥`
- **IAST Track** (`Times New Roman`, italic): *tadyathā gate gate pāragate pārasaṃgate bodhi svāhā ||*
- **Chinese Track** (`SimSun` / 宋体): `即说咒曰：揭帝，揭帝，般罗揭帝，般罗僧揭帝，菩提，僧莎诃。`
- **Apparatus Track** (`SimSun` + `Times New Roman`, indented): `【校记】Apparatus: Koryŏ canon witness T08n0251 (p. 848c21-c22).`

### 4. Python API

```python
from buddhist_sanskrit_toolkit import (
    convert_script,
    lint_iast,
    fix_iast,
    analyze_verse,
    audit_terminology,
    export_docx,
)

siddham = convert_script("namo ratnatrayāya ||", "iast", "siddham", prepend_siddham_sign=True)
normalized = fix_iast("evaṁ śrutaṃ |")  # Safe NFC + ṁ->ṃ only by default
meter = analyze_verse(
    "tārakā timiraṃ dīpo māyāvaśyāya budbudam |\n"
    "svapnaṃ ca vidyud abhraṃ ca evaṃ draṣṭavya saṃskṛtam ||"
)
matches = audit_terminology("於壇城中結大手印，禮敬金剛上師。")
```

## Font Setup & Rendering Notes

`.docx` and `.html` documents generated by the Python package reference standard scholarly fonts without embedding font binaries (the standalone page embeds the Siddham font in its `.docx` files by default):

- **Latin / IAST**: `Times New Roman` (pre-installed on Windows and macOS)
- **Chinese (CJK)**: `SimSun` / 宋体 (pre-installed on Windows)
- **Unicode Siddham (`U+11580..U+115FF`)**: Install [Noto Sans Siddham](https://fonts.google.com/noto/specimen/Noto+Sans+Siddham) so Word and browsers render Siddham conjunct ligatures rather than placeholder boxes or wrongly stacked letters. "复制到 Word" (copy for Word) in the workbench carries this font name; plain-text copies do not.
- **Devanāgarī (`U+0900..U+097F`)**: Install [Noto Serif Devanagari](https://fonts.google.com/noto/specimen/Noto+Serif+Devanagari) (HTML view automatically falls back to Windows `Nirmala UI` if Noto is absent). Word replaces a missing font with one of its own choice; for a `.docx` that will be read on computers without Noto, export with `--deva-font "Nirmala UI"`, which comes with Windows. The workbench offers the same choice and starts with Nirmala UI.

## Known Limitations & Encoding Conventions

1. **Canonical Round-Trip Scope**: Round-trip equivalence holds for lowercase canonical Sanskrit orthography across IAST, Devanāgarī, Siddham, and SLP1. Siddham made with spaces joined over is outside it, see item 8. Uppercase IAST folds to lowercase on round-trip (`Buddha` → `buddha`); Devanāgarī `ॐ` (`U+0950`) normalizes to `oṃ` (`ओं`); Siddham alternate vowel glyphs (`U+115D8..U+115DD`) normalize to standard codepoints; ISO 15919 inputs (`r̥`, `ē`, `ō`) normalize one-way to IAST; Harvard-Kyoto (`hk`) has an inherent ambiguity between consonant `l` + vocalic `R` (`ṛ`) and vocalic `lR` (`ḷ`) after consonants.
2. **Inline English Prose in `convert_script` and `--fix-sandhi`**: `convert_script` protects backtick code spans, URLs, and Taishō citations (`T08n0251`), while unquoted plain Latin annotations on a Sanskrit line will be mapped phonetically (wrap inline English notes in backticks `` `...` `` to protect them). `bst lint` is prose-safe by default; the opt-in `--fix-sandhi` flag is intended for pure Sanskrit text lines.
3. **Wrong Input Scheme**: The converter does not guess; letters unknown to the selected scheme pass through unchanged. When text read as HK or SLP1 contains IAST letters, or text read as IAST looks like HK or SLP1, the workbench lists those lines and asks before converting, while `bst convert`, `bst meter` and `bst export` only warn on stderr (output and exit code stay the same). HK and SLP1 share most letters but read them differently (`R` is `ṛ` in HK and `ṇ` in SLP1), so the warning shows both readings where they differ, the likelier one first; the choice is yours. If words of both kinds are found, in one line or in different ones, the warning names them and the workbench does not offer to convert the whole text in any one scheme, IAST included: put them on separate lines and convert each kind by itself. All of this rests on spelling and on a short list of frequent words, so it can miss a mixture or misjudge a rare or misprinted word; in the latter case select the scheme yourself and choose to keep it. A word whose only capital is its first letter may just as well be a name or English. In text read as IAST it is reported if SLP1 makes one of a few very frequent words of it (`Paw`, `Bavati`); others (`Darma`, `Pala`, but also `Palace`) only in a line that has a bar (`|`, `॥`) or another SLP1 word, or that an export draft sets as Sanskrit because of a tag or a word such as `namo` or `iti`, and never beside IAST letters; some never at all (`Siva`, `Sata`). In text read as HK it is reported as well if HK changes its first letter (`Darma` is read as `ḍarma`, `Gordon` as `ṅordon`). A word without any capital is reported if IAST lacks one of its letters (`ziva`, `deza`). Before an export, letters that do not exist in the scheme a line is read in (the `x` of `gaxa` in an `[IAST]` line) are named as well, because they would stay between the aksharas. Full-width letters and daṇḍas in romanized lines are read as ordinary letters and bars by the workbench, `bst meter` and `bst export`; `bst convert` passes them through. If you choose to keep the text as it is, it is converted or exported exactly so. Every converted line is checked, but the check is a best effort: no warning does not mean that the text is right, so please check the result. In HK every capital counts, also at the beginning of a sentence: `[HK] Namo` is read as `ṇamo`, and only the standalone page points this out. In export drafts, Harvard-Kyoto lines need the `[HK]` tag, SLP1 lines must be converted to IAST first, and English lines are certain to stay as they are with the `[ZH]` tag.
4. **Hiatus Disambiguation (`aï` / `aü`)**: Adjacent independent vowels `a + i` and `a + u` in Devanāgarī/Siddham (e.g., `प्रउग`, `अइ`) render to IAST with diaeresis (`praüga`, `aï`) and to HK with colon (`pra:uga`, `a:i`) so they do not collapse into diphthongs `ai`/`au` on round-trip.
5. **Unicode Siddham Vocalic `ḷ` / `ḹ` Convention**: Codepoints `U+115B6` and `U+115B7` are unassigned in the Unicode Siddham block. Post-consonantal vocalic `ḷ`/`ḹ` (e.g., `kḷpta`) are encoded via `SIDDHAM SIGN VIRAMA (U+115BF)` + independent `SIDDHAM LETTER VOCALIC L/LL (U+11588/U+11589)`.
6. **Vedic Accents & Rare Signs**: Vedic pitch accents (*udātta*, *anudātta*, *svarita*), *jihvāmūlīya*, and *upadhmānīya* are outside the current classical/Buddhist Sanskrit phoneme table and pass through unchanged.
7. **Verse Layout & Apparatus Conventions**: Meter analysis (`bst meter`) supports 4-line quarter-verse (*pāda*) layouts and 2-line half-verse (*ardhaśloka*) layouts; per-pāda syllable-count anomaly localization requires verses split by line breaks or *daṇḍas* (a full 4-pāda stanza written on a single line without *daṇḍas* is not auto-segmented). Lines starting with `>` are treated as philological apparatus notes (skipped during terminology scanning and formatted as indented apparatus paragraphs on export). Explicit track tags `[IAST]`, `[HK]` (converted to IAST first), `[DEVA]`, `[SIDD]`, `[ZH]`, and `[NOTE]` are supported in `bst export`.
8. **Joining over spaces (the box 「空格处自动连写」, `--join-spaces`, `join_spaces=True`)**: Siddham output only. After a word that ends in a consonant the space is dropped and the consonant is written in one akṣara with the first letter of the next word (`bhagavat uṣṇīṣa`: `tu`), in a conjunct if that letter is a consonant (`sphur jvala`: `rjva`), so that no virāma is left at the end of the word. Spaces after a vowel, `ṃ` or `ḥ` stay (`oṃ ruru`); nothing is joined over a line break, `|`, `||`, a digit, other punctuation, a backtick span or a Taishō citation; no sandhi is applied (`sarva artha` stays). The no-break space and the full-width space count as spaces, a tab does not. The workbench and the standalone page have the box ticked by default, and unticked they give the result of 0.1.5; the command line and the Python functions do not join unless asked. Input that is Siddham already is left as it is. Three things to know: converted back to IAST, joined Siddham does not return the spaces (`bhagavatuṣṇīṣa`), and a final stop joined to `h` reads back as an aspirate (`tat hūṃ` gives `tathūṃ`); a seed syllable written alone after a word that ends in a consonant is joined as well (`buddhānām a vi ra`: `ma`; `phaṭ svāhā`: `ṭsvā`), so break the line, put a `|`, or untick the box where that is not wanted; whether a conjunct stacks into one akṣara depends on the font: in the Noto Sans Siddham that comes with the page all 1,089 pairs of the 33 consonants do (measured by width in Chrome); other Siddham fonts were not tried.

## Running Tests

```bash
python -m unittest discover -s tests -v
```

The standalone page has its own tests, see [`standalone/README.md`](./standalone/README.md).

## Origin & Acknowledgments

This toolkit grew out of daily independent research on Sanskrit Buddhist manuscripts, critical editions, and classical Chinese scriptural translations. Canonical Chinese terminology attestations are verified against the Taishō Shinshū Daizōkyō digital corpus maintained by the Chinese Buddhist Electronic Text Association (CBETA). Throughout the research and engineering workflow, OpenAI models and Codex provided substantial assistance in refining Sanskrit phonological edge cases, multi-script prosody verification, and cross-platform regression testing; encouraged by open-source community initiatives, this working philological toolchain has been packaged and released as a free public resource for Buddhist studies and Sanskrit scholars worldwide, with ongoing maintenance and corpus expansion.

## Citation & License

Citation metadata is provided in [CITATION.cff](./CITATION.cff). Released under the [MIT License](./LICENSE).
