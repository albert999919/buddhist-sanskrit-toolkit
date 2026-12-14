from pathlib import Path
import unicodedata
import unittest

from buddhist_sanskrit_toolkit.linter import fix_iast, lint_iast

REPO_ROOT = Path(__file__).resolve().parents[1]


class TestIASTLinter(unittest.TestCase):
    def test_readmes_and_examples_never_corrupted_by_fix(self) -> None:
        for rel in (
            "README.md",
            "README.zh-CN.md",
            "CHANGELOG.md",
            "CONTRIBUTING.md",
            "SECURITY.md",
            "examples/prajnaparamita_hrdaya.md",
        ):
            content = (REPO_ROOT / rel).read_text(encoding="utf-8")
            with self.subTest(file=rel):
                fixed = fix_iast(content, fix_sandhi=True, lowercase_compounds=True)
                self.assertEqual(fixed, content)

    def test_standalone_cr_line_endings_never_drop_content(self) -> None:
        self.assertEqual(fix_iast("evaṁ\r"), "evaṃ\r")
        self.assertEqual(fix_iast("evaṁ\rmayā\r"), "evaṃ\rmayā\r")
        self.assertEqual(fix_iast("evaṁ\n\rmayā"), "evaṃ\n\rmayā")

    def test_english_sentence_with_sanskrit_diacritics_uncorrupted_under_fix_sandhi(self) -> None:
        prose = "Translated from Mahāyāna manuscripts with them in palm leaves."
        self.assertEqual(fix_iast(prose, fix_sandhi=True, lowercase_compounds=True), prose)

    def test_nfc_stable_combining_sequences_and_pure_nfd_detection(self) -> None:
        # ISO 15919 r̥ (r + U+0325) is NFC-stable and must not trigger IAST002
        self.assertEqual([i for i in lint_iast("r\u0325ṣi") if i.rule_id == "IAST002"], [])

        # Pure NFD Sanskrit line without precomposed chars (s\u0301a\u0304ntih\u0323 -> śāntiḥ)
        pure_nfd = "s\u0301a\u0304ntih\u0323"
        issues = lint_iast(pure_nfd)
        self.assertIn("IAST002", {i.rule_id for i in issues})
        self.assertEqual(fix_iast(pure_nfd), "śāntiḥ")

        # Nested 4-backtick outer fence containing inner 3-backtick line must remain untouched
        nested_fence = "````text\n```\nevaṁ\n````\n"
        self.assertEqual(lint_iast(nested_fence), [])
        self.assertEqual(fix_iast(nested_fence), nested_fence)

    def test_chinese_apparatus_note_discussing_anusvara_untouched(self) -> None:
        note = "> 词尾 gambhīrāṃ 后接辅音故作随韵 -ṃ，句末作唇鼻音 -m（「-ṃ」与「-m」之别）。"
        self.assertEqual(lint_iast(note), [])
        self.assertEqual(fix_iast(note, fix_sandhi=True, lowercase_compounds=True), note)

    def test_linebreak_inside_ardhasloka_is_not_treated_as_pause(self) -> None:
        two_line = "yaḥ pratītyasamutpādaṃ\nprapañcopaśamaṃ śivam |"
        self.assertEqual(lint_iast(two_line), [])
        self.assertEqual(fix_iast(two_line, fix_sandhi=True), two_line)

    def test_rule_based_bija_and_mantra_line_exemptions(self) -> None:
        mantras = (
            "a vi ra hūṃ khaṃ |\n"
            "a ā aṃ aḥ |\n"
            "hāṃ māṃ |\n"
            "namaḥ sarvajñāya siddhaṃ |\n"
            "OṂ ĀḤ HŪṂ ||"
        )
        self.assertEqual(lint_iast(mantras), [])
        self.assertEqual(fix_iast(mantras, fix_sandhi=True, lowercase_compounds=True), mantras)

    def test_safe_default_fix_vs_opt_in_sandhi(self) -> None:
        sample = "evaṁ dharmaṃ āryaṃ｜"
        self.assertEqual(fix_iast(sample), "evaṃ dharmaṃ āryaṃ|")
        self.assertEqual(fix_iast(sample, fix_sandhi=True), "evaṃ dharmam āryam|")

    def test_homorganic_orthography_and_crlf_preservation(self) -> None:
        text = "buddham śaraṇam gacchāmi |\r\nsaṃghaṃ namāmi |\r\n"
        fixed = fix_iast(text, fix_sandhi=True, orthography="homorganic")
        self.assertEqual(fixed, "buddhaṃ śaraṇaṅ gacchāmi |\r\nsaṅghaṃ namāmi |\r\n")
        self.assertEqual(fix_iast(fixed, fix_sandhi=True, orthography="homorganic"), fixed)

    def test_english_acronyms_ignored_and_nfd_exact_column(self) -> None:
        self.assertEqual(lint_iast("GitHub OCR XIII BHS OpenXML"), [])
        nfd_line = "namo " + unicodedata.normalize("NFD", "mahāMudrā")
        issues = lint_iast(nfd_line)
        nfd_issue = next(i for i in issues if i.rule_id == "IAST002")
        self.assertGreater(nfd_issue.column, 5)
        self.assertIn("IAST005", {i.rule_id for i in issues})
        # Line-initial inline triple-backtick span and nested inner backticks (CommonMark 6.1) + 4-space fence close (4.5)
        inline_triple = "```evaṁ``` iti |\nevaṁ mayā śrutam |"
        self.assertEqual(fix_iast(inline_triple), "```evaṁ``` iti |\nevaṃ mayā śrutam |")
        nested_inline = "``` test ` evaṁ ` test ``` evaṁ |"
        self.assertEqual(fix_iast(nested_inline), "``` test ` evaṁ ` test ``` evaṃ |")
        apparatus = "> 校记原文作 evaṁ，今作 evaṃ。"
        self.assertEqual(fix_iast(apparatus), apparatus)
        self.assertEqual(lint_iast(apparatus), [])
        indented_close = "```\n    ```\nevaṁ |\n```\nevaṁ |"
        self.assertEqual(fix_iast(indented_close), "```\n    ```\nevaṁ |\n```\nevaṃ |")


if __name__ == "__main__":
    unittest.main()
