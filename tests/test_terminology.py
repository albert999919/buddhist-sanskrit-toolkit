import hashlib
from pathlib import Path
import subprocess
import unittest

from buddhist_sanskrit_toolkit.terminology import audit_terminology, load_terminology

REPO_ROOT = Path(__file__).resolve().parents[1]

# The only binary file in the repository. It is checked by its SHA-256 instead of being read as text; any other
# file that is not UTF-8 text still fails the scan below.
_SIDDHAM_FONT = REPO_ROOT / "standalone" / "assets" / "NotoSansSiddham-Regular.ttf"
_SIDDHAM_FONT_SHA256 = "a384592b36df5a2f283610c93703bcfb72e6fd86bd2e0a699da1eff91b247e88"

# Disallowed words encoded via codepoint tuples so zero banned surface strings exist anywhere in the repo
_DISALLOWED_SEQS: tuple[tuple[int, ...], ...] = (
    (84, 105, 98, 101, 116, 97, 110),
    (116, 105, 98, 101, 116, 97, 110),
    (36716, 35793),
    (20498, 28748),
    (22238, 35793),
    (27745, 26579),
    (115, 101, 99, 111, 110, 100, 97, 114, 121),
    (99, 97, 108, 113, 117, 101),
    (38750, 26805, 35821, 38899, 35793),
    (38750, 26805, 35821, 38899, 20041),
    (110, 111, 110, 45, 83, 97, 110, 115, 107, 114, 105, 116, 105, 99),
)


def _is_whitelisted_codepoint(cp: int) -> bool:
    """Strict Unicode block whitelist for all repository text files (excluding U+FE70..FEFF)."""
    if cp in (0x09, 0x0A, 0x0D):
        return True
    if 0x20 <= cp <= 0x7E:  # Basic ASCII
        return True
    if 0x00A0 <= cp <= 0x036F or 0x1E00 <= cp <= 0x1EFF:  # Latin Extended & Combining Diacritics (IAST)
        return True
    if 0x0900 <= cp <= 0x097F:  # Devanāgarī
        return True
    if 0x2000 <= cp <= 0x27FF:  # General punctuation, arrows, prosodic symbols (⏑, —, √)
        return True
    if (
        (0x3000 <= cp <= 0x9FFF)
        or (0xF900 <= cp <= 0xFAFF)
        or (0xFE30 <= cp <= 0xFE4F)
        or (0xFF00 <= cp <= 0xFFEF)
        or (0x20000 <= cp <= 0x323AF)
    ):  # CJK & fullwidth punctuation
        return True
    if 0x11580 <= cp <= 0x115FF:  # Unicode Siddham
        return True
    return False


def _collect_tracked_text_files() -> list[Path]:
    """Use `git ls-files -z` when available so `.venv` is ignored and non-ASCII filenames are never escaped."""
    git_dir = REPO_ROOT / ".git"
    if git_dir.exists():
        try:
            proc = subprocess.run(
                ["git", "ls-files", "-z"],
                cwd=REPO_ROOT,
                capture_output=True,
                check=True,
            )
            rel_paths = [chunk.decode("utf-8") for chunk in proc.stdout.split(b"\x00") if chunk]
            return [REPO_ROOT / rel for rel in rel_paths if (REPO_ROOT / rel).is_file()]
        except Exception:
            pass

    excluded_dirs = {".git", ".venv", "venv", ".tox", ".nox", ".pytest_cache", "__pycache__", "out", "build", "dist"}
    text_exts = {".py", ".json", ".md", ".txt", ".toml", ".cff", ".yml", ".bat", ".in", ".js", ".mjs", ".html"}
    exact_names = {"LICENSE", ".gitignore", ".gitattributes", _SIDDHAM_FONT.name}
    return [
        p
        for p in REPO_ROOT.rglob("*")
        if p.is_file()
        and not (set(p.parts) & excluded_dirs)
        and not any(part.endswith(".egg-info") for part in p.parts)
        and (p.suffix.lower() in text_exts or p.name in exact_names)
    ]


class TestTangTerminology(unittest.TestCase):
    def test_schema_whitelist_codepoints_and_zero_banned_words_across_all_repo_files(self) -> None:
        rules = load_terminology()
        self.assertEqual(len(rules), 45)
        for r in rules:
            self.assertIn(r.preferred_zh, r.accepted_zh, f"{r.rule_id} preferred_zh missing from accepted_zh")
            if r.attestation == "attested":
                self.assertTrue(r.citation.strip(), f"{r.rule_id} missing citation")

        banned_words = ["".join(chr(c) for c in seq) for seq in _DISALLOWED_SEQS]
        all_files = _collect_tracked_text_files()
        self.assertGreaterEqual(len(all_files), 29)
        tracked_names = {p.name for p in all_files}
        self.assertIn("LICENSE", tracked_names)
        self.assertIn(".gitignore", tracked_names)

        for fpath in all_files:
            if fpath == _SIDDHAM_FONT:
                continue  # see test_bundled_font_is_the_licensed_original
            txt = fpath.read_text(encoding="utf-8")
            rel = str(fpath.relative_to(REPO_ROOT))
            with self.subTest(file=rel):
                for idx, ch in enumerate(txt):
                    cp = ord(ch)
                    self.assertTrue(
                        _is_whitelisted_codepoint(cp),
                        f"Non-whitelisted character U+{cp:04X} ({ch!r}) at index {idx} in {rel}",
                    )
                for bword in banned_words:
                    self.assertNotIn(bword, txt, f"Disallowed term U+{ord(bword[0]):04X}... found in {rel}")

    def test_bundled_font_is_the_licensed_original(self) -> None:
        if not _SIDDHAM_FONT.parent.is_dir():
            self.skipTest("source distribution without the standalone page")
        font = _SIDDHAM_FONT.read_bytes()
        self.assertEqual(hashlib.sha256(font).hexdigest(), _SIDDHAM_FONT_SHA256)
        ofl = (_SIDDHAM_FONT.parent / "OFL.txt").read_text(encoding="utf-8")
        self.assertIn("SIL OPEN FONT LICENSE Version 1.1", ofl)
        # The copyright line of the licence is the one stored in the font itself
        self.assertIn(ofl.splitlines()[0].encode("utf-16-be"), font)

    def test_no_cross_word_or_alignment_false_positives(self) -> None:
        legitimate = (
            "《佛母大孔雀明王经》云：般若是诸佛母，虚空行母天咸来集会。\n"
            "尔时世尊坐于座上师子之座，天人最上师，以上师说为准，堂上师僧归命无上师。\n"
            "目连欲度母，救度母亲，僧人救度母女二人，度母及姊，持诵智度母。\n"
            "譬如去年，为善去恶，如来灭后如去、不如去。\n"
            "众多玛瑙，不坏誓愿，有大智慧尊者舍利弗，随喜金刚萨埵，欢喜金刚手。\n"
            "肚子咕噜作响，班杂刺绣鞋履，亲手印造经像，应前往印度。\n"
            "持诵心咒，入金刚总持三昧，林间蜂声嗡嗡，香火供养不绝。"
        )
        matches = audit_terminology(legitimate, check_bilingual_alignment=True, check_consistency=True)
        self.assertEqual([m for m in matches if m.severity in ("error", "warning")], [])

        stratum_clean = "上文言三摩地与三昧耶，下文言苾刍与比丘尼。"
        self.assertEqual(audit_terminology(stratum_clean, check_consistency=True), [])

        bilingual_ok = (
            "tārakā timiraṃ dīpo | ekasmin samaye bhagavān arhati nimantrayati prabhāmaṇḍalam |\n"
            "星宿与翳障灯烛；一时世尊堪受延请放光轮。\n"
            "tena khalu punaḥ samayena ekaṃ samayaṃ ghaṭakapālāni kapālinaḥ abhisamayaḥ mukhamaṇḍalam bhūmaṇḍalam |\n"
            "尔时复于一时见诸瓦片外道现观面轮地轮。"
        )
        self.assertEqual(audit_terminology(bilingual_ok, check_bilingual_alignment=True), [])

    def test_positive_inflected_and_compound_alignment_table(self) -> None:
        positive_cases = [
            ("bodhisattvaḥ āha |", "TANG023", "菩萨"),
            ("bodhisattvacaryāṃ carati |", "TANG023", "菩萨"),
            ("vajrasattvaṃ namāmi |", "TANG022", "金刚萨埵"),
            ("vajrasattvasamādhiḥ |", "TANG022", "金刚萨埵"),
            ("ācāryasya vacanam |", "TANG006", "阿阇梨"),
            ("vajrācāryeṇa dattaḥ |", "TANG006", "阿阇梨"),
            ("mahāmaṇḍalam paśyati |", "TANG001", "曼荼罗"),
            ("jñānamaṇḍalaṃ praviśati |", "TANG001", "曼荼罗"),
            ("mahāmudrāṃ badhnāti |", "TANG003", "大印"),
            ("mahāmudrāsiddhiḥ |", "TANG003", "大印"),
            ("abhiṣekavidhiḥ |", "TANG020", "灌顶"),
            ("tathāgato 'rhan samyaksaṃbuddhaḥ |", "TANG012", "阿罗汉"),
            ("namo arhatām |", "TANG012", "阿罗汉"),
            ("namo arhantaṃ |", "TANG012", "阿罗汉"),
            ("samayaṃ rakṣati |", "TANG005", "三昧耶"),
            ("samayavajraḥ |", "TANG005", "三昧耶"),
            ("homam ārabhate |", "TANG002", "护摩"),
            ("namas tārāyai |", "TANG008", "多罗"),
            ("sarvaḍākinīnām |", "TANG014", "荼吉尼"),
            ("śrīherukasya |", "TANG019", "呬噜迦"),
            ("caṇḍālīṃ bhāvayet |", "TANG016", "旃荼利"),
            ("vajradhātumaṇḍalam |", "TANG001", "曼荼罗"),
            ("maṇḍalapraveśaḥ |", "TANG001", "曼荼罗"),
            ("mahāsamayaḥ |", "TANG005", "三昧耶"),
            ("guhyamantro 'yam |", "TANG021", "真言"),
            ("mahāmantraḥ vidyāmantram |", "TANG021", "真言"),
            ("ekasmin samaye samayaṃ rakṣati |", "TANG005", "三昧耶"),
            ("mantrapadāni |", "TANG021", "真言"),
            ("mudrābandhaḥ |", "TANG004", "印"),
        ]
        for skt_line, expected_id, expected_pref in positive_cases:
            with self.subTest(skt=skt_line):
                res = audit_terminology(f"{skt_line}\n此处省译。", check_bilingual_alignment=True)
                self.assertTrue(
                    any(m.rule_id == expected_id and m.preferred_zh == expected_pref for m in res),
                    f"Expected {expected_id} ({expected_pref}) for '{skt_line}', got {res}",
                )

    def test_traditional_chinese_draft_detection(self) -> None:
        trad_draft = "嗡！於壇城中結大手印，禮敬金剛上師與金剛勇識、瑪哈嘎拉、飲血尊。"
        matches = audit_terminology(trad_draft, check_bilingual_alignment=False)
        matched_surfaces = {m.matched_text for m in matches}
        for expected in ("嗡", "壇城", "大手印", "金剛上師", "金剛勇識", "瑪哈嘎拉", "飲血尊"):
            self.assertIn(expected, matched_surfaces)

    def test_conditional_devi_rule_and_consistency_check(self) -> None:
        cond_draft = "tatra devī āha |\n尔时佛母言。"
        m1 = audit_terminology(cond_draft, check_bilingual_alignment=False)
        self.assertTrue(any(m.rule_id == "TANG009" for m in m1))

        valid_matr = "tatra buddhamātṛ devī āha |\n尔时佛母天女言。"
        m2 = audit_terminology(valid_matr, check_bilingual_alignment=False)
        self.assertFalse(any(m.rule_id == "TANG009" for m in m2))

        mixed_strata = "上卷译作观自在菩萨。\n下卷又译作观世音菩萨。"
        m3 = audit_terminology(mixed_strata, check_bilingual_alignment=False, check_consistency=True)
        self.assertTrue(any(m.rule_id == "CST001" for m in m3))

    def test_split_rule_precision_and_traditional_svaha(self) -> None:
        m_abhi = audit_terminology("abhicāraṃ karoti |\n施行诛法。")
        self.assertTrue(any(m.matched_text == "诛法" and m.preferred_zh == "降伏" for m in m_abhi))

        m_nis = audit_terminology("oṃ niśumbha hūṃ |\n真言曰尼苏巴。")
        self.assertTrue(any(m.matched_text == "尼苏巴" and m.preferred_zh == "儞逊婆" for m in m_nis))

        m_jnana = audit_terminology("tatra jñānasattvaḥ |\n此处省译。")
        self.assertTrue(any(m.rule_id == "TANG024B" and m.preferred_zh == "智萨埵" for m in m_jnana))

        m_tara = audit_terminology("namas tārāyai |\n礼敬度母及其眷属。")
        self.assertTrue(any(m.rule_id == "TANG008" and m.preferred_zh == "多罗" for m in m_tara))
        self.assertEqual(audit_terminology("oṃ bodhi svāhā ||\n唵，菩提，娑婆訶。"), [])
        self.assertEqual(audit_terminology("oṃ bodhi svāhā ||\n唵，菩提，娑嚩訶。"), [])
        self.assertEqual(audit_terminology("oṃ bodhi svāhā ||\n唵，菩提，莎婆訶。"), [])
        # NFD decomposed Sanskrit input & upper-dot oṁ alignment, plus fullwidth-spaced Six-Syllable Mantra (T1050)
        import unicodedata
        nfd_skt = unicodedata.normalize("NFD", "oṁ vajrācārya mahāmudrāṃ maṇḍale |")
        nfd_hits = {m.rule_id for m in audit_terminology(nfd_skt + "\n> 校记不阻断对齐。\n此处省译。")}
        self.assertTrue({"TANG001", "TANG003", "TANG006", "TANG013"}.issubset(nfd_hits))
        self.assertEqual(
            audit_terminology("oṃ maṇipadme hūṃ ||\n唵　麽抳　鉢訥銘　吽。"),
            [],
        )


if __name__ == "__main__":
    unittest.main()
