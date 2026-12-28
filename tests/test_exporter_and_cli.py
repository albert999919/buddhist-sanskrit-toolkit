from contextlib import redirect_stderr, redirect_stdout
from http.client import HTTPConnection
import io
import json
from pathlib import Path
import tempfile
import threading
import unittest
import xml.etree.ElementTree as ET
import zipfile

from buddhist_sanskrit_toolkit.cli import main
from buddhist_sanskrit_toolkit.exporter import export_docx, export_html, find_collation_conflicts, parse_collation_text
from buddhist_sanskrit_toolkit.web import WorkbenchHandler, _ExclusiveThreadingHTTPServer, _parse_bool

W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class TestExporterWebAndCLI(unittest.TestCase):
    def test_docx_openxml_element_order_four_slot_fonts_and_xml_sanitization(self) -> None:
        sample = (
            "# 心经对勘节选\r\n\r\n"
            "tadyathā gate gate pāragate pārasaṃgate bodhi svāhā ||\r\n"
            "“即说咒曰”：揭帝·揭帝\x00\x08\x1f……\r\n"
            "> 校记：测试非法控制字符剥离与中文弯引号归入宋体。\r\n"
        )
        with tempfile.TemporaryDirectory() as tmp:
            docx_path = export_docx(sample, Path(tmp) / "test.docx", prepend_siddham_sign=True)
            with zipfile.ZipFile(docx_path, "r") as zf:
                doc_xml = zf.read("word/document.xml").decode("utf-8")

            root = ET.fromstring(doc_xml)
            for ppr in root.iter(f"{W_NS}pPr"):
                tags = [child.tag.split("}")[-1] for child in list(ppr)]
                if "spacing" in tags and "ind" in tags:
                    self.assertLess(tags.index("spacing"), tags.index("ind"))

            self.assertIn(
                'w:ascii="Noto Serif Devanagari" w:hAnsi="Noto Serif Devanagari" '
                'w:eastAsia="Noto Serif Devanagari" w:cs="Noto Serif Devanagari"',
                doc_xml,
            )
            self.assertIn('w:eastAsia="SimSun"', doc_xml)
            self.assertIn('w:ascii="Times New Roman"', doc_xml)

            html_path = export_html(sample, Path(tmp) / "test.html")
            self.assertIn("揭帝", html_path.read_text(encoding="utf-8"))

    def test_explicit_4char_zh_prefix_and_crlf_interleaved_order(self) -> None:
        tagged = "[IAST] namo buddhāya |\r\n[ZH] 归命佛陀。\r\n[NOTE] 显式标签测试。"
        blocks = parse_collation_text(tagged, auto_devanagari=False, auto_siddham=False)
        self.assertEqual(len(blocks), 1)
        self.assertEqual([(t.track, t.text) for t in blocks[0].lines], [
            ("iast", "namo buddhāya |"),
            ("chinese", "归命佛陀。"),
            ("note", "显式标签测试。"),
        ])

        # Note line containing a Siddham glyph must not suppress body auto-Siddham generation
        note_sidd = "[NOTE] 校记引𑖀字\n[IAST] namo buddhāya |"
        blk_ns = parse_collation_text(note_sidd, auto_devanagari=True, auto_siddham=True)
        self.assertEqual([t.track for t in blk_ns[0].lines], ["note", "siddham", "devanagari", "iast"])

    def test_hk_tag_is_converted_to_iast_first(self) -> None:
        full = [("siddham", "𑖌𑖽 𑖦𑖜𑖰𑖢𑖟𑖿𑖦𑖸 𑖮𑖳𑖽"), ("devanagari", "ओं मणिपद्मे हूं"), ("iast", "oṃ maṇipadme hūṃ")]
        for tail, shown in (("", ("", "", "")), (" ||", (" 𑗃", " ॥", " ||"))):
            blocks = parse_collation_text(f"[HK] oM maNipadme hUM{tail}")
            self.assertEqual([(t.track, t.text) for t in blocks[0].lines], [(k, v + s) for (k, v), s in zip(full, shown)])
        self.assertEqual([t.text for t in parse_collation_text("[hk] hUM")[0].lines], ["𑖮𑖳𑖽", "हूं", "hūṃ"])
        mixed = parse_collation_text("[IAST] hūṃ\n[HK] hUM 见T08n0251经\n[ZH] 吽")[0].lines
        self.assertEqual([t.text for t in mixed if t.track == "iast"], ["hūṃ", "hūṃ 见T08n0251经"])
        # A hand-set track still switches off the automatic one
        self.assertEqual([t.track for t in parse_collation_text("[SIDD] 𑖮𑖳𑖽\n[HK] hUM")[0].lines], ["siddham", "devanagari", "iast"])

        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "draft.md"
            src.write_text("[HK] oM maNipadme hUM\n唵 摩抳 钵讷铭 吽", encoding="utf-8")
            for ext, part in (("docx", "word/document.xml"), ("html", None)):
                out = Path(tmp) / f"out.{ext}"
                err = io.StringIO()
                with redirect_stderr(err):
                    self.assertEqual(main(["export", "-f", str(src), "-o", str(out)]), 0)
                self.assertEqual(err.getvalue(), "")
                if part:
                    with zipfile.ZipFile(out) as zf:
                        body = zf.read(part).decode("utf-8")
                else:
                    body = out.read_text(encoding="utf-8")
                for text in ("ओं मणिपद्मे हूं", "oṃ maṇipadme hūṃ", "𑖌𑖽 𑖦𑖜𑖰𑖢𑖟𑖿𑖦𑖸 𑖮𑖳𑖽"):
                    self.assertIn(text, body)
                self.assertNotIn("[HK]", body)

    def test_full_width_letters_are_read_as_ordinary_ones(self) -> None:
        rows = ["𑖪𑖕𑖿𑖨 𑗃", "वज्र ॥", "vajra ||"]
        for text in ("[IAST] vajｒa ||", "vajｒa ॥", "[ＨＫ] ｖａｊｒａ ｜｜", "[HK] vajra \U000115c3", "vajra \U000115c3"):
            self.assertEqual([t.text for t in parse_collation_text(text)[0].lines], rows, text)
            self.assertEqual(find_collation_conflicts(text), [], text)
        # The check reads the same letters as the conversion
        self.assertEqual([(c.suggested, c.tokens) for c in find_collation_conflicts("[HK] maＲi ||")], [("slp1", ("maRi",))])
        self.assertEqual([c.unread for c in find_collation_conflicts("[IAST] v\u0430jra ||")], [(("iast", "\u0430"),)])  # Cyrillic
        # What is not converted is printed as it was written
        for text, want in (("[ZH] ｖａ ॥", "ｖａ ॥"), ("ＡＢＣ", "ＡＢＣ"), ("नमः ॥", "नमः ॥"), ("[DEVA] नमः ॥ ａ", "नमः ॥ ａ"), ("> ａ ॥", "ａ ॥"), ("佛ＡＢ", "佛ＡＢ")):
            self.assertEqual([t.text for t in parse_collation_text(text)[0].lines], [want], text)
        with tempfile.TemporaryDirectory() as tmp:
            page = export_html("[IAST] vajｒa ||\n\n[ZH] ｖa ॥", Path(tmp) / "a.html").read_text("utf-8")
        for want in (*rows, "ｖa ॥"):
            self.assertIn(want, page)
        self.assertNotIn("ｒ", page)
        # "vaj" is a heavy syllable, whichever way its letters were typed
        for text in ("vajra ||", "vajｒa ॥"):
            with redirect_stdout(io.StringIO()) as shown, redirect_stderr(io.StringIO()) as warned:
                self.assertEqual(main(["meter", text]), 0)
            self.assertIn("(2 syl, 3 mātrā): — ⏑  |  vajra", shown.getvalue())
            self.assertEqual(warned.getvalue(), "")

    def test_draft_lines_in_the_wrong_scheme_are_reported(self) -> None:
        draft = (
            "# oM hUM\n"
            "oM maNipadme hUM ||\n"
            "oM maNipadme hUM\n"
            "[HK] oṃ maṇipadme hūṃ\n"
            "[IAST] hUM\n"
            "> oM hUM\n"
            "[HK] oM hUM\n"
            "oṃ maṇipadme hūṃ ||\n"
            "The Heart Sutra by Mr McDonald\n"
            "吽 hUM\n"
        )
        found = find_collation_conflicts(draft)
        self.assertEqual([(c.line, c.selected, c.suggested) for c in found],
                         [(2, "iast", "hk"), (3, "iast", "hk"), (4, "hk", "iast"), (5, "iast", "hk")])

    def test_untagged_mantras_and_slp1_lines_are_reported(self) -> None:
        light = "oM amogha vairocana mahAmudrA maNipadma jvala pravarttaya hUM"
        for text in ("a vi ra hUM khaM", light):
            for tail in ("", " ||"):
                with self.subTest(text=text + tail):
                    self.assertEqual([c.suggested for c in find_collation_conflicts(text + tail)], ["hk"])
                    self.assertEqual(find_collation_conflicts(f"[HK] {text}{tail}"), [])
        self.assertEqual([c.suggested for c in find_collation_conflicts("[HK] oM maRipadme hUM\n[IAST] oM maRipadme hUM")],
                         ["slp1", "slp1"])
        (found,) = find_collation_conflicts("[HK] oM maRipadme hUM phaT")
        self.assertEqual([w for _, w, _ in found.mixed], ["phaT", "maRipadme"])
        for text in ("The HUM syllable and the pH value", "See OpenXML, macOS and the README"):
            self.assertEqual(find_collation_conflicts(text), [], text)

    def test_docx_opens_outside_compatibility_mode_with_the_font_named(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src, out = Path(tmp) / "draft.md", Path(tmp) / "out.docx"
            src.write_text("[HK] oM maNipadme hUM", encoding="utf-8")
            for extra, font in (([], "Noto Serif Devanagari"), (["--deva-font", "Nirmala UI"], "Nirmala UI"),
                                (["--deva-font", 'A"<&B'], "A&quot;&lt;&amp;B")):
                self.assertEqual(main(["export", "-f", str(src), "-o", str(out), *extra]), 0)
                with zipfile.ZipFile(out) as zf:
                    names = zf.namelist()
                    self.assertEqual(len(names), len(set(names)))
                    parts = {n: zf.read(n).decode("utf-8") for n in names}
                for xml in parts.values():
                    ET.fromstring(xml)
                self.assertIn('w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"',
                              parts["word/settings.xml"])
                self.assertIn("/word/settings.xml", parts["[Content_Types].xml"])
                self.assertIn("settings.xml", parts["word/_rels/document.xml.rels"])
                self.assertIn(f'w:cs="{font}"', parts["word/document.xml"])

    def test_cli_warns_on_stderr_and_keeps_stdout_and_exit_code(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "out.txt"
            for text, scheme, expect in (("oṃ", "hk", True), ("hUM", "iast", True), ("hUM", "hk", False), ("hūṃ", "iast", False)):
                err = io.StringIO()
                with redirect_stderr(err):
                    self.assertEqual(main(["convert", text, "-s", scheme, "-t", "devanagari", "-o", str(out)]), 0)
                self.assertEqual("Warning" in err.getvalue(), expect, text)
                self.assertNotIn("Warning", out.read_text(encoding="utf-8"))

    def test_cli_bom_preservation_non_overwriting_bak_and_bad_custom_schema(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            draft = Path(tmp) / "draft.txt"
            orig_bytes = b"\xef\xbb\xbfeva\xe1\xb9\x81\rmay\xc4\x81 |\r\n"  # UTF-8 BOM + standalone \r + CRLF
            draft.write_bytes(orig_bytes)

            # First --in-place creates .bak with original bytes and preserves BOM + standalone \r + CRLF
            self.assertEqual(main(["lint", "-f", str(draft), "--in-place"]), 0)
            bak = Path(tmp) / "draft.txt.bak"
            self.assertEqual(bak.read_bytes(), orig_bytes)
            first_fixed = draft.read_bytes()
            self.assertTrue(first_fixed.startswith(b"\xef\xbb\xbf"))
            self.assertIn(b"eva\xe1\xb9\x83\rmay\xc4\x81 |\r\n", first_fixed)

            # Second --in-place (after injecting another ṁ) must NOT overwrite original .bak!
            draft.write_bytes(b"\xef\xbb\xbfo\xe1\xb9\x81 |\r\n")
            self.assertEqual(main(["lint", "-f", str(draft), "--in-place"]), 0)
            self.assertEqual(bak.read_bytes(), orig_bytes)

            # Bad custom terminology schema (string instead of list / invalid regex) returns exit code 2
            bad_rules = Path(tmp) / "bad_rules.json"
            bad_rules.write_text(
                json.dumps([{
                    "id": "X1",
                    "sanskrit_iast": "x",
                    "sanskrit_patterns": ["[unclosed"],
                    "preferred_zh": "甲",
                    "accepted_zh": ["甲"],
                    "forbidden_zh": ["乙"],
                    "severity": "warning",
                    "rationale_zh": "a",
                    "rationale_en": "b",
                }]),
                encoding="utf-8",
            )
            self.assertEqual(main(["term", "测试", "--custom", str(bad_rules)]), 2)

            self.assertEqual(main(["export", "-f", str(draft), "-o", str(Path(tmp) / "bad.pdf")]), 2)
            self.assertEqual(main(["lint", "-f", str(Path(tmp) / "missing.txt")]), 2)
            # Passing a directory or out-of-range port cleanly returns exit code 2
            self.assertEqual(main(["lint", "-f", str(tmp)]), 2)
            self.assertEqual(main(["web", "--port", "65536", "--no-browser"]), 2)

    def test_web_security_host_origin_and_boolean_parsing(self) -> None:
        self.assertFalse(_parse_bool("false", True))
        self.assertTrue(_parse_bool("true", False))

        server = _ExclusiveThreadingHTTPServer(("127.0.0.1", 0), WorkbenchHandler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            conn = HTTPConnection("127.0.0.1", port, timeout=5)
            conn.request("GET", "/api/rules", headers={"Host": "evil.example.com"})
            resp = conn.getresponse()
            resp.read()
            self.assertEqual(resp.status, 403)
            conn.close()

            conn2 = HTTPConnection("127.0.0.1", port, timeout=5)
            conn2.request(
                "POST",
                "/api/lint",
                body=b'{"text":"dharmam |"}',
                headers={
                    "Host": f"127.0.0.1:{port}",
                    "Content-Type": "application/json",
                    "Origin": "https://evil.example.com",
                },
            )
            resp2 = conn2.getresponse()
            resp2.read()
            self.assertEqual(resp2.status, 403)
            conn2.close()

            conn3 = HTTPConnection("127.0.0.1", port, timeout=5)
            conn3.request(
                "POST",
                "/api/lint",
                body='{"text":"evaṃ |", "apply_fix": "false"}'.encode("utf-8"),
                headers={"Host": f"127.0.0.1:{port}", "Content-Type": "application/json"},
            )
            resp3 = conn3.getresponse()
            body3 = resp3.read().decode("utf-8")
            self.assertEqual(resp3.status, 200)
            self.assertNotIn("fixed_text", body3)
            self.assertIn('"truncated": false', body3)
            conn3.close()

            # Different localhost port Origin must also be rejected as cross-origin
            conn4 = HTTPConnection("127.0.0.1", port, timeout=5)
            conn4.request(
                "POST",
                "/api/lint",
                body=b'{"text":"dharmam |"}',
                headers={
                    "Host": f"127.0.0.1:{port}",
                    "Content-Type": "application/json",
                    "Origin": f"http://127.0.0.1:{port + 1}",
                },
            )
            resp4 = conn4.getresponse()
            resp4.read()
            self.assertEqual(resp4.status, 403)
            conn4.close()

            # Conflicting romanization is reported next to the results; the results themselves do not change
            def ask(path: str, payload: dict) -> dict:
                c = HTTPConnection("127.0.0.1", port, timeout=5)
                c.request("POST", path, body=json.dumps(payload).encode("utf-8"),
                          headers={"Host": f"127.0.0.1:{port}", "Content-Type": "application/json"})
                data = json.loads(c.getresponse().read().decode("utf-8"))
                c.close()
                return data

            wrong = ask("/api/translit", {"text": "oṃ maṇipadme hūṃ", "source": "hk"})
            self.assertEqual((wrong["conflict_total"], wrong["conflicts"][0]["suggested"]), (1, "iast"))
            right = ask("/api/translit", {"text": "oM maNipadme hUM", "source": "hk"})
            self.assertEqual((right["conflict_total"], right["devanagari"]), (0, "ओं मणिपद्मे हूं"))
            wide = ask("/api/translit", {"text": "vajｒa ॥", "source": "iast"})
            self.assertEqual((wide["conflict_total"], wide["siddham"], wide["iast"]), (0, "𑖪𑖕𑖿𑖨 𑗃", "vajra ||"))
            self.assertEqual(ask("/api/translit", {"text": "maＲi", "source": "hk"})["conflicts"][0]["suggested"], "slp1")
            self.assertEqual(ask("/api/export-check", {"text": "[IAST] kSa gaxa ||"})["conflicts"][0]["left"], "x")
            self.assertEqual(ask("/api/export-check", {"text": "[HK] oM hUM"})["conflict_total"], 0)
            self.assertEqual(ask("/api/export-check", {"text": "oM hUM ||"})["conflict_total"], 1)
            many = ask("/api/translit", {"text": "hūṃ\n" * 30, "source": "hk"})
            self.assertEqual((many["conflict_total"], len(many["conflicts"])), (30, 8))
            # The schemes to choose from, and whether one of them fits the whole text
            for text, source, offers in (
                ("oM maRipadme hUM", "iast", [("slp1", True), ("hk", True)]),
                ("oM maNipadme hUM", "iast", [("hk", True), ("slp1", True)]),
                ("oṃ maṇipadme hūṃ\noM maNipadme hUM", "iast", [("hk", False), ("slp1", False)]),
                ("oṃ maṇipadme hūṃ", "hk", [("iast", True)]),
                ("oṃ maṇipadme hūṃ\noM maNipadme hUM", "hk", [("iast", False)]),
                ("oM maRipadme hUM\nkSa jJa", "iast", [("slp1", False), ("hk", False)]),
                ("oM maNipadme hUM oM maRipadme hUM", "iast", [("slp1", False), ("hk", False)]),
                ("kSa suKa", "iast", [("hk", False), ("slp1", False)]),
                ("Darma ziva ||", "iast", [("hk", False), ("slp1", False)]),
                ("Darma ziva", "hk", [("hk", False), ("slp1", False)]),
                ("Gordon", "hk", [("slp1", True)]),
                ("oM maRipadme hUM phaT", "iast", [("slp1", False), ("hk", False)]),
                ("oM maRipadme hUM phaT", "slp1", [("slp1", False), ("hk", False)]),
                ("oM maRipadme hUM\nkSa jJa", "slp1", [("hk", False)]),
                ("oM maRipadme hUM\nhUM", "hk", [("slp1", True)]),
                ("oM maNipadme hUM", "hk", []),
            ):
                data = ask("/api/translit", {"text": text, "source": source})
                self.assertEqual([(s["scheme"], s["fits_all"]) for s in data["schemes"]], offers, (text, source))
                # With words of both kinds the answer says where the first of each stands
                self.assertEqual(len(data["mixed"]), 2 if offers and not any(f for _, f in offers) and "ṃ" not in text else 0)
            # HK and SLP1 in one text: no scheme fits all of it, IAST neither, whichever was selected; IAST alone can still be chosen back
            for text in ("oṃ\nziva Paw ||", "oṃ\nziva ||\nPaw ||", "oṃ ziva Paw ||", "ziva maRi", "phaT ||\nPaw ||"):
                for source in ("iast", "hk", "slp1"):
                    data = ask("/api/translit", {"text": text, "source": source})
                    self.assertTrue(data["conflict_total"], (text, source))
                    self.assertEqual({m["scheme"] for m in data["mixed"]}, {"hk", "slp1"}, (text, source))
                    self.assertFalse(any(s["fits_all"] for s in data["schemes"]), (text, source, data["schemes"]))
            for source in ("hk", "slp1"):
                data = ask("/api/translit", {"text": "oṃ maṇipadme hūṃ\nbodhisattva ||", "source": source})
                self.assertEqual([s["scheme"] for s in data["schemes"] if s["fits_all"]], ["iast"], source)
            # Before an export every line that would be read wrongly, or keep Latin letters between the aksharas, is named
            for text, line in (("[HK] phaT ||\n\nPaw ||", 3), ("[HK] phaT ||\n\n[HK] Paw ||", 3), ("oṃ ziva ||", 1), ("[IAST] gaxa ||", 1)):
                self.assertEqual([c["line"] for c in ask("/api/export-check", {"text": text})["conflicts"]], [line], text)
            for text in ("[HK] phaT ||\n\n[IAST] phaṭ ||", "bodhisattva ||", "[HK] phaT ||\n\n见 https://zA.example/Paw 与 T18n0861"):
                self.assertEqual(ask("/api/export-check", {"text": text})["conflict_total"], 0, text)
            # The lines that are checked are the lines that are converted, whatever they begin with
            for text in ("(Paw) ||", "1. Paw ||", "[1] kSa ||", "\u0965 kSa ||", "\u0964 1. kSa |", "'Paw ||", "| kSa |", "kSa \u0965", "(kSa hUM)", "1. oM maNipadme hUM"):
                self.assertEqual(ask("/api/export-check", {"text": text})["conflict_total"], 1, text)
                self.assertEqual([c["line"] for c in ask("/api/export-check", {"text": f"[HK] phaT ||\n{text}"})["conflicts"]], [2], text)
            for text, line in (("gate `x\nPaw ||\ny` gate", 2), ("```\nPaw ||\n```", 2), ("https://example.org/\nPaw ||", 2)):  # converted line by line
                self.assertEqual([c["line"] for c in ask("/api/export-check", {"text": text})["conflicts"]], [line], text)
            for text in ("# (Paw) ||", "> 1. Paw ||", "1. 唵 Paw ||", "`唵` Paw ||", "[ZH] (Paw) ||", "Crystal Palace", "1. Pali Text Society", "(1) bodhisattva ||"):
                self.assertEqual(ask("/api/export-check", {"text": text})["conflict_total"], 0, text)
            far = ask("/api/translit", {"text": "oM maRipadme hUM\n" * 30 + "phaT", "source": "iast"})
            self.assertEqual([(m["scheme"], m["line"], m["word"]) for m in far["mixed"]], [("slp1", 1, "maRipadme"), ("hk", 31, "phaT")])
            last = ask("/api/translit", {"text": "oM maRipadme hUM\n" * 30 + "maRi maNi", "source": "iast"})
            self.assertEqual(last["conflicts"][0]["line"], 31)  # a mixed line comes first, however long the list
            meter = ask("/api/meter", {"text": "tArakA timiraM dIpo mAyAvazyAya budbudam |", "source_script": "iast"})
            self.assertIn("Harvard-Kyoto", meter["collation_warnings_zh"][0])

            # Second instance binding to the exact same port must fail cleanly rather than silently sharing
            self.assertEqual(main(["web", "--port", str(port), "--no-browser"]), 2)
        finally:
            server.shutdown()
            server.server_close()

    def test_join_spaces_in_export_cli_and_workbench(self) -> None:
        text = "namo bhagavat uṣṇīṣa oṃ ruru sphur jvala tiṣṭha"
        apart = "𑖡𑖦𑖺 𑖥𑖐𑖪𑖝𑖿 𑖄𑖬𑖿𑖜𑖱𑖬 𑖌𑖽 𑖨𑖲𑖨𑖲 𑖭𑖿𑖣𑖲𑖨𑖿 𑖕𑖿𑖪𑖩 𑖝𑖰𑖬𑖿𑖙"
        joined = "𑖡𑖦𑖺 𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬 𑖌𑖽 𑖨𑖲𑖨𑖲 𑖭𑖿𑖣𑖲𑖨𑖿𑖕𑖿𑖪𑖩 𑖝𑖰𑖬𑖿𑖙"
        deva = "नमो भगवत् उष्णीष ओं रुरु स्फुर् ज्वल तिष्ठ"

        # The lecture: only the Siddham line made here is joined; every other line, and Siddham that was typed, stay
        rows = lambda t, **kw: [(ln.track, ln.text) for b in parse_collation_text(t, **kw) for ln in b.lines]  # noqa: E731
        self.assertEqual(rows(text), [("siddham", apart), ("devanagari", deva), ("iast", text)])
        self.assertEqual(rows(text, join_spaces=False), rows(text))
        self.assertEqual(rows(text, join_spaces=True), [("siddham", joined), ("devanagari", deva), ("iast", text)])
        self.assertEqual(rows("[HK] bhagavat uSNISa", join_spaces=True)[0], ("siddham", "𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬"))
        self.assertEqual(rows(f"[SIDD] {apart}\n{text}", join_spaces=True)[0], ("siddham", apart))
        self.assertEqual(
            rows(text, join_spaces=True, prepend_siddham_sign=True)[0], ("siddham", "\U000115c1 " + joined)
        )

        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "draft.md"
            src.write_bytes(text.encode("utf-8"))
            for flags, want in (([], apart), (["--join-spaces"], joined)):
                for name in ("out.html", "out.docx"):
                    out = Path(tmp) / name
                    self.assertEqual(main(["export", "-f", str(src), "-o", str(out), *flags]), 0)
                    if name.endswith(".docx"):
                        with zipfile.ZipFile(out) as zf:
                            body = "".join(t.text or "" for t in ET.fromstring(zf.read("word/document.xml")).iter(f"{W_NS}t"))
                    else:
                        body = out.read_text(encoding="utf-8")
                    self.assertIn(want, body, (flags, name))
                    self.assertIn(deva, body)
                    self.assertEqual(joined in body, bool(flags), (flags, name))
                out = Path(tmp) / "out.txt"
                self.assertEqual(main(["convert", text, *flags, "-o", str(out)]), 0)
                self.assertEqual(out.read_text(encoding="utf-8"), want)
                self.assertEqual(main(["convert", text, "-t", "devanagari", *flags, "-o", str(out)]), 0)
                self.assertEqual(out.read_text(encoding="utf-8"), deva)
            for fn in (export_html, export_docx):
                made = fn(text, Path(tmp) / ("api" + (".html" if fn is export_html else ".docx")), join_spaces=True)
                self.assertTrue(made.exists())

        server = _ExclusiveThreadingHTTPServer(("127.0.0.1", 0), WorkbenchHandler)
        port = server.server_address[1]
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            def post(path: str, payload: dict) -> bytes:
                c = HTTPConnection("127.0.0.1", port, timeout=5)
                c.request("POST", path, body=json.dumps(payload).encode("utf-8"),
                          headers={"Host": f"127.0.0.1:{port}", "Content-Type": "application/json"})
                data = c.getresponse().read()
                c.close()
                return data

            # A request without the field, as an older page sends it, is answered as before
            plain = json.loads(post("/api/translit", {"text": text, "source": "iast"}))
            off = json.loads(post("/api/translit", {"text": text, "source": "iast", "join_spaces": False}))
            on = json.loads(post("/api/translit", {"text": text, "source": "iast", "join_spaces": True}))
            self.assertEqual((plain["siddham"], off["siddham"], on["siddham"]), (apart, apart, joined))
            for script in ("devanagari", "iast", "hk", "slp1"):
                self.assertEqual(on[script], plain[script], script)
            hk = json.loads(post("/api/translit", {"text": "bhagavat uSNISa", "source": "hk", "join_spaces": True,
                                                   "prepend_siddham_sign": True}))
            self.assertEqual(hk["siddham"], "\U000115c1 𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬")
            typed = json.loads(post("/api/translit", {"text": apart, "source": "siddham", "join_spaces": True}))
            self.assertEqual(typed["siddham"], apart)
            for payload, want in (({}, apart), ({"join_spaces": True}, joined)):
                page = post("/api/export", {"text": text, "format": "html", **payload}).decode("utf-8")
                self.assertIn(want, page)
                self.assertEqual(joined in page, bool(payload))
            # Both pages offer the choice, ticked, and send it
            html = self._get(port, "/")
            for field in ('id="tr-join" checked', 'id="tm-join" checked', "join_spaces: now.join", "'tr-join'", "'tm-join'"):
                self.assertIn(field, html, field)
        finally:
            server.shutdown()
            server.server_close()

    @staticmethod
    def _get(port: int, path: str) -> str:
        c = HTTPConnection("127.0.0.1", port, timeout=5)
        c.request("GET", path, headers={"Host": f"127.0.0.1:{port}"})
        data = c.getresponse().read().decode("utf-8")
        c.close()
        return data


if __name__ == "__main__":
    unittest.main()
