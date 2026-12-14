# Changelog

## [0.1.1] - 2026-12-14

### Fixed
- Verified and refined Taishō Tripitaka (CBETA) volume/page citations across `TANG001`, `TANG005`, `TANG014`, `TANG018A`, `TANG018B`, `TANG030`, `TANG033`, and `TANG038`, and added canonical `svāhā` transcriptions (`娑嚩诃`, `莎婆诃`) to `accepted_zh`.
- Expanded Sanskrit compound and sandhi alignment patterns (`vajradhātumaṇḍalam`, `maṇḍalapraveśaḥ`, `mahāsamayaḥ`, `mantro`, `guhyamantraḥ`, `mudrābandhaḥ`) while excluding canonical temporal formulas (`tena khalu punaḥ samayena`, `ekaṃ samayaṃ`) and non-ritual potsherd compounds (`ghaṭakapālāni`, `kapālinaḥ`).
- Enforced CommonMark 4.5 backtick info-string rule in `bst lint` so inline triple-backtick spans at line start (e.g. ```` ```evaṁ``` iti ````) do not open an unclosed block fence.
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
