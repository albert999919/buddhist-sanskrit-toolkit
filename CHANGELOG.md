# Changelog

## [0.1.0] - 2026-12-14

### Added
- Bidirectional multi-script transliteration across IAST (with ISO 15919 normalization and `aï`/`aü` hiatus disambiguation), Devanāgarī, Unicode Siddham (`U+11580..U+115FF`), Harvard-Kyoto, and SLP1.
- Context-aware philological IAST linter (`bst lint`) with safe-by-default character normalization, opt-in `-m`/`-ṃ` sandhi and compound-casing modes, `--diff`/`--dry-run` previews, and automatic `.bak` backups.
- Multi-script Chandas prosody analyzer (`bst meter`) covering Anuṣṭubh (Pathyā & 4 Vipulās), 21 `gaṇa`-generated Samavṛtta templates, Upajāti, strict 8-gaṇa Āryā verification, and BHS permissive mode.
- Taishō-attested Tang-Song Chinese terminology guard (`bst term`) with 42 graded rules, Traditional/Simplified Chinese normalization, context exclusions, conditional Sanskrit-Chinese alignment, and translation-stratum consistency hints.
- Zero-dependency OpenXML `.docx` and self-contained `.html` collation exporter (`bst export`) with strict four-slot font bindings (`Times New Roman`, `SimSun`, `Noto Sans Siddham`, `Noto Serif Devanagari`).
- Local offline bilingual web workbench (`bst web`) with localhost Host/Origin and payload size safeguards.
