# Changelog

## [0.1.6] - 2026-12-28

### Added
- **Joining over spaces in Siddham (`translit.py`, `exporter.py`, `cli.py`, `web.py`, standalone page)**: A word-final consonant is written in one akṣara with the next word. In `bhagavat uṣṇīṣa` the `t` and `u` become `tu`; in `sphur jvala` the `r` goes into the conjunct `rjva`; no virāma is left at the end of the word. Spaces after a vowel, `ṃ` or `ḥ` stay (`oṃ ruru`). Nothing is joined over a line break, `|`, `||`, a digit, other punctuation or a protected span, and no sandhi is applied (`sarva artha` stays). Only Siddham output changes: the text typed, the other four scripts, and text that is Siddham already are left alone. The no-break space and the full-width space count as spaces, a tab does not.
  - The workbench (pages 1 and 4) and the standalone page (both pages) have a box 「空格处自动连写」, ticked by default. Unticked, the result is that of 0.1.5. Pictures, the copy for Word and the exported Word files follow the box.
  - `convert_script`, `render_tokens`, `parse_collation_text`, `export_docx` and `export_html` take `join_spaces`, `bst convert` and `bst export` take `--join-spaces`, and `/api/translit` and `/api/export` take `join_spaces`. All default to off, so existing calls give the same output as before.
  - Known consequences, also listed in the README: converted back to IAST, joined Siddham does not return the spaces (`bhagavatuṣṇīṣa`), and a final stop joined to `h` reads back as an aspirate (`tat hūṃ` gives `tathūṃ`); a seed syllable written alone after a word that ends in a consonant is joined to it (`buddhānām a vi ra`: `ma`).
- **The standalone page from a web address (standalone page)**: The same file can be put on a web server as it is. Opened from an address, the heading no longer speaks of double-clicking a file, and the note shown when the page cannot start also says how to leave an in-app browser. On phones the text boxes no longer capitalise the first letter, which Harvard-Kyoto input depends on, and fields are 16px so that iOS does not zoom in. Inside WeChat, where a page cannot save files, the picture preview can be saved by a long press and the notices after a download name the way out. Phone browsers and WeChat have not been tried on real devices; this was checked in desktop Chrome at phone width and with the WeChat browser name.

### Changed
- **Version named on the standalone page**: The page says which version of the Python package its rules are compared with, and the parity test fails if that is not the current one.

### Tests
- Unit tests for the examples above in `tests/`, page rules in `standalone/tests/test_modules.js`, and in `test_dual_engine_parity.py` every case that has a space is converted again with joining, together with 4,000 phrases made for it, from and into all five scripts, and 300 lectures: both engines agree, and only Siddham output made from another script differs from the plain conversion.

The standalone page is edition 第三版 and contains everything above that names it.

## [0.1.5] - 2026-12-16

### Fixed
- **SLP1 taken for Harvard-Kyoto (`scheme_check.py`, standalone page)**: `oM maRipadme hUM` was offered as HK only, which gives the wrong `maṛipadme`. Where the two readings differ, both are now shown in IAST, the likelier one first, and nothing is changed until one is chosen. Text read as HK that only makes sense as SLP1, or the reverse, is reported too.
- **HK and SLP1 mixed in one text (`scheme_check.py`, standalone page)**: Words are now judged one by one, by the sounds that Sanskrit allows and a short list of frequent words. If some fit HK only and others SLP1 only (`oM maNipadme hUM oM maRipadme hUM`, `kSa suKa`, `oM maRipadme hUM phaT`), the two words are named and there is no button that would convert the whole text, or a whole mixed line, in one scheme, IAST included. On page 1 of the standalone page, HK lines and SLP1 lines are rewritten by separate buttons. A lecture line that does not tell is asked about by itself.
- **One test for lines that need attention (`scheme_check.py`, `exporter.py`, standalone page)**: A line is reported when it has a word that would be read wrongly as IAST, the same test that tells HK and SLP1 apart. `Paw`, `ziva`, `Bavati` and `BAvayet` are therefore asked about after the other lines have been settled, and beside words with IAST letters. In a lecture, one function decides which lines are converted, and every one of these is checked, whatever it begins or ends with (`1. Paw ||`, `(Paw) ||`, `॥ kSa ||`, `Darma ॥`). Headings, notes and untagged lines with Chinese characters are not converted and not checked. `bodhi` and `bodhiSattva` are left alone.
- **Names and English (`scheme_check.py`, standalone page)**: A capital at the head of a word is not enough to take it for SLP1. Read as IAST, `Palace`, `Pali` and `Gordon` are asked about only in a line that has a bar (`|`, `॥`) or another SLP1 word, or that a lecture sets as Sanskrit because of a tag or a word such as `namo` or `iti`, and not beside IAST letters; `Paw` and a few other frequent words (`Bavati`, `Bagavan`) always. Read as HK, names such as `Gordon` and `Danube` are asked about too, since HK makes `ṅordon` and `ḍanube` of them. The checks of text read as IAST do not take a few English words with `z`, such as `Zurich` and `zucchini`, for HK; page 1 of the standalone page converts them all the same and names the `z`, which IAST does not have. English lines of a lecture are left as they are for certain if they begin with `[ZH]`.
- **Letters between aksharas (`exporter.py`, standalone page)**: A line that would keep letters which the scheme it is read in does not have, such as `x` in `[IAST] gaxa`, is named before the export, letters of other alphabets that look Latin included. If the line is asked about for its spelling, the same question names the letters.
- **Full-width letters and daṇḍas (`translit.py`, `exporter.py`, `web.py`, `cli.py`, standalone page)**: Full-width letters and bars, as a Chinese IME may type them, and the daṇḍas of Devanāgarī and Siddham are read as ordinary ones, by the check and the conversion alike. In a lecture `[IAST] vajｒa ||` kept the `ｒ` among the aksharas without a word, and `bst meter` took the first syllable of `vajｒa` for a light one. Lines that are not converted are printed as they were written, and `bst convert` still passes these letters through.
- **Previews (`scheme_check.py`, standalone page)**: Long lines and words are cut where the two readings differ, so that both remain distinguishable. Letters that a scheme does not have (`f` of `kfta` in HK) are named, and `kfta` is reported when read as HK.
- **Missed warnings**: Words with a capital inside, in HK (`kSa`, `phaT`, `maNipadme`) or SLP1 (`suKa`, `maRqala`), and untagged mantras without a closing double bar are now reported. The Python package leaves names such as `McDonald`, `OpenXML` and `macOS` alone; the standalone page may still ask about them.
- **Workbench confirmations (`web.py`)**: A question is tied to the text and settings it was asked about. When either changes, the question is withdrawn and its old buttons do nothing; after changing the scheme the text is checked again.
- **Late answers in the workbench (`web.py`)**: On every page an answer of the server is shown only if the text and settings are still the ones it was asked about. Results of a text that has been edited are greyed out and cannot be copied. An export is not saved if the draft was edited while it was being checked or written, and of two exports in the same format only the later one is. Word and HTML have separate questions, each with its own button, so a late answer about one never replaces the button of the other. Questions and errors of the export no longer replace the audit table.
- **Sentence capitals (standalone page)**: Rewriting a line in IAST no longer turns `Namo` into `ṇamo` or `ṅamo`.
- **Taishō citations (`translit.py`, standalone page)**: CBETA line heads, fascicle numbers and line ranges (`T08n0251_p0848c21`, `T18n0861_001`, `T39p0626a11-12`) are protected as a whole.
- **Word export (`exporter.py`)**: The `.docx` no longer opens in the compatibility mode of Word 2007.
- **Source package (`MANIFEST.in`)**: `.gitignore` is included, so the tests pass in an unpacked source package. CI now checks this.

### Added
- **Leaving a lecture line as it is (standalone page)**: Questions about a line that looks like HK or SLP1, that mixes the two, or that has letters its scheme does not have, come with a button that begins with 「不改」; questions about capitals do not. If a mixed line and other lines are named together, each has its own. The button settles only the lines it speaks of, as long as they stand in the text with the same scheme selected; a line that occurs twice is asked about twice.
- **Choice of Devanāgarī font for Word**: `bst export --deva-font NAME`, the `devanagari_font` argument of `export_docx`, and a menu in the workbench, which starts with Nirmala UI. The default of the command and of the function stays Noto Serif Devanagari.
- **Browser test of the workbench (`standalone/tests/run_workbench.py`)**, run by CI in Chrome on Windows.

The standalone page is edition 第二版三修 and contains the changes marked with its name, the citation fix and the added SLP1 words; it was not affected by the others.

## [0.1.4] - 2026-12-16

### Added
- **Standalone page (`standalone/`)**: A single offline HTML page that needs no Python: script conversion with line-by-line HK/IAST detection, Siddham pictures, and Word handouts with the Siddham font embedded. This release ships edition 第二版二修 as `bst-standalone.zip`; sources, font, licences, build script and tests now live in this repository, and CI checks its engine against the Python package.
- **`[HK]` tag in `bst export`**: A line tagged `[HK]` is converted to IAST and then gets the same Siddham, Devanāgarī and IAST tracks as an `[IAST]` line.
- **Copy for Word in the workbench**: "复制到 Word" puts the font name Noto Sans Siddham on the clipboard together with the text, so conjuncts stack correctly in Word when that font is installed. The plain-text copy remains.
- **Scheme warnings (`scheme_check.py`)**: IAST letters in text read as HK or SLP1, and Harvard-Kyoto spelling in text read as IAST, are reported. The workbench lists the lines and asks before converting or exporting; `bst convert`, `bst meter` and `bst export` warn on stderr, with unchanged output and exit codes.

### Fixed
- **Transliteration (`translit.py`)**: Taishō citations directly next to Han characters (`参见T08n0251经`) are now protected; Unicode word-boundary rules had let them be transliterated.
- **Workbench (`web.py`)**: Siddham and Devanāgarī results keep their line breaks on screen; when the browser refuses to copy, the button says that the text is selected for manual copying.

## [0.1.3] - 2026-12-14

### Fixed
- **Web Workbench (`web.py`)**: Enforced exclusive localhost port binding on Windows (`SO_EXCLUSIVEADDRUSE` with `allow_reuse_address = False`) so launching `start_web_workbench.bat` or `bst web` twice on an occupied port exits cleanly with a bilingual guidance message instead of silently sharing the socket.
- **Preset & Metadata (`web.py`, `CITATION.cff`)**: Aligned the five-syllable mantra quick-preset label with Tang canonical scripture terminology (`毘卢遮那五字真言`, *T18n0861*) and fixed YAML key syntax in `CITATION.cff`.

## [0.1.2] - 2026-12-14

### Added
- Built-in **IAST Diacritic Click Keypad** (`ā ī ū ṛ ṝ ḷ ṅ ñ ṭ ḍ ṇ ś ṣ ṃ ḥ m̐ | ||`), collapsible **Harvard-Kyoto (HK) ASCII Keyboard Cheat-Sheet**, quick mantra presets (Garbhadhātu 5-syllable mantra, Mantra of Light, Six-Syllable Mantra, Heart Sutra mantra), and one-click copy buttons in the local offline web workbench (`bst web`).
- Added `MANIFEST.in` so source distributions (`sdist`) bundle `tests/`, `examples/`, and community documentation for reproducible offline test execution.

### Fixed
- **Transliteration (`translit.py`)**: Normalized Unicode NFD Siddham two-part vowels (`U+115B8+U+115AF` -> `U+115BA`, `U+115B9+U+115AF` -> `U+115BB`) prior to decoding; preserved `avagraha` across Devanāgarī <-> Siddham round-trips; limited Siddham invocation-sign stripping to leading horizontal whitespace so following blank lines remain intact.
- **IAST Linter (`linter.py`)**: Skipped `>` critical apparatus notes and non-Sanskrit prose lines in both default lint and fix paths; enforced CommonMark 4.5 (0-3 space fence indentation) and CommonMark 6.1 (exact backtick-run length matching for nested inline code spans).
- **Chandas Meter (`meter.py`)**: Added classical even-pāda `ra-gaṇa` (`s2-4 = GLG`) rejection in strict Anuṣṭubh mode (with `--bhs` permissive override); fixed leading-digit colophon stripping (`|| 1a ||`, `[1a]`) and dynamic midpoint syllable notes for 17+17 half-verses.
- **Terminology Guard (`terminology.py`, `tang_terminology.json`)**: Normalized Sanskrit lines via `normalize_iso15919_to_iast` (restoring 100% NFD and `oṁ` recall); restored `mahāmantra`/`vidyāmantra` recall while excluding `abhisamaya`/`mukhamaṇḍala`/`bhūmaṇḍala`; applied local span masking for temporal formulas (`ekasmin samaye samayaṃ rakṣati`); separated `TANG001` Taishō citations (`T39p0625b04` and `T39p0626a11-12`); skipped `>` apparatus lines during alignment lookup; allowed fullwidth-spaced canonical mantra transcriptions (`T20n1050`); enforced raw JSON `preferred_zh in accepted_zh` validation; switched repo scan to `git ls-files -z`.
- **Exporter & CLI (`exporter.py`, `cli.py`)**: Excluded standalone Devanāgarī punctuation from blocking auto-Devanāgarī track generation; supported single-syllable bīja lines; wrote binary UTF-8 output to prevent doubled `\r\r\n` on Windows.

## [0.1.1] - 2026-12-14

### Fixed
- Verified and refined Taishō Tripitaka (CBETA) volume/page citations across `TANG001`, `TANG005`, `TANG014`, `TANG018A`, `TANG018B`, `TANG030`, `TANG033`, and `TANG038`, and added canonical `svāhā` transcriptions (`娑嚩诃`, `莎婆诃`) to `accepted_zh`.
- Expanded Sanskrit compound and sandhi alignment patterns (`vajradhātumaṇḍalam`, `maṇḍalapraveśaḥ`, `mahāsamayaḥ`, `guhyamantro`, `mantrapadāni`, `mudrābandhaḥ`) while excluding canonical temporal formulas (`tena khalu punaḥ samayena`, `ekaṃ samayaṃ`) and potsherd terms (`ghaṭakapālāni`, `kapālinaḥ`).
- Enforced CommonMark 4.5 backtick info-string rule in `bst lint` so inline triple-backtick spans at line start do not open an unclosed block fence.
- Extended `bst meter` colophon stripping to support IAST diacritic abbreviations (e.g. `॥ Śikṣ 12 ॥`, `|| Laṅk 2.1 ||`).
- Treated curly apostrophes (`U+2018`/`U+2019`) as script-neutral in `bst export` so Latin `avagraha` sequences (`te ’pi`) inherit `Times New Roman` rather than falling back to CJK `SimSun`, and returned explicit HTTP `400` on negative `Content-Length` headers in `bst web`.

## [0.1.0] - 2026-12-14

### Added
- Bidirectional multi-script transliteration across IAST (with ISO 15919 normalization and `aï`/`aü` hiatus disambiguation), Devanāgarī, Unicode Siddham (`U+11580..U+115FF`), Harvard-Kyoto, and SLP1.
- Context-aware philological IAST linter (`bst lint`) with safe-by-default character normalization, opt-in `-m`/`-ṃ` sandhi and compound-casing modes, `--diff`/`--dry-run` previews, and automatic `.bak` backups.
- Multi-script Chandas prosody analyzer (`bst meter`) covering Anuṣṭubh (Pathyā & 4 Vipulās), 21 `gaṇa`-generated Samavṛtta templates, Upajāti, strict 8-gaṇa Āryā verification, and BHS permissive mode.
- Taishō-attested Tang-Song Chinese terminology guard (`bst term`) with 45 graded rules, Traditional/Simplified Chinese normalization, context exclusions, conditional Sanskrit-Chinese alignment, and translation-stratum consistency hints.
- Zero-dependency OpenXML `.docx` and self-contained `.html` collation exporter (`bst export`) with strict four-slot font bindings (`Times New Roman`, `SimSun`, `Noto Sans Siddham`, `Noto Serif Devanagari`).
- Local offline bilingual web workbench (`bst web`) with localhost Host/Origin and payload size safeguards.
