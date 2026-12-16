import unittest

from pathlib import Path

from buddhist_sanskrit_toolkit.scheme_check import ascii_readings, describe_conflicts, find_scheme_conflicts
from buddhist_sanskrit_toolkit.translit import convert_script

IAST = "oṃ amogha vairocana mahāmudrā maṇipadma jvala pravarttaya hūṃ ||"


class TestSchemeCheck(unittest.TestCase):
    def test_wrong_selection_is_reported_with_its_line(self) -> None:
        for selected in ("hk", "slp1"):
            found = find_scheme_conflicts(f"namo\r\n{IAST}\rnamo", selected)
            self.assertEqual([(c.line, c.suggested) for c in found], [(2, "iast")])
            self.assertIn("mahāmudrā", found[0].tokens)
        for text in ("oM maNipadme hUM", "saMgha", "namaH", "zrI", "duHkha", convert_script(IAST, "iast", "hk")):
            with self.subTest(text=text):
                self.assertEqual([c.suggested for c in find_scheme_conflicts(text, "iast")], ["hk"])
        # Decomposed letters and candrabindu count as IAST letters too
        for text in ("hu\u0304m\u0323", "hum\u0310", "kr\u0325ta"):
            self.assertEqual(len(find_scheme_conflicts(text, "hk")), 1)

    def test_matching_text_and_foreign_words_stay_silent(self) -> None:
        for scheme in ("iast", "hk", "slp1"):
            self.assertEqual(find_scheme_conflicts(convert_script(IAST, "iast", scheme), scheme), [])
        for text in ("Namo Buddhāya", "OM MANI PADME HUM", "bodhiSattva McDonald", "The Heart Sutra", "汉文 T08n0251", ""):
            self.assertEqual(find_scheme_conflicts(text, "iast"), [], text)
        for text in ("见 `hūṃ` oM", "https://example.org/hūṃ oM", "汉文 hUM"):
            self.assertEqual(find_scheme_conflicts(text, "hk"), [], text)
        for scheme in ("devanagari", "siddham"):
            self.assertEqual(find_scheme_conflicts("oṃ hUM", scheme), [])

    def test_slp1_is_never_sent_to_harvard_kyoto_alone(self) -> None:
        for slp1, iast in (
            ("oM maRipadme hUM ||", "oṃ maṇipadme hūṃ ||"),
            ("oM amoGa vErocana mahAmudrA maRipadma jvala pravarttaya hUM ||", IAST),
        ):
            self.assertEqual(convert_script(iast, "iast", "slp1").replace("..", "||"), slp1)
            (found,) = find_scheme_conflicts(slp1, "iast")
            self.assertEqual(found.readings[0], ("slp1", iast))  # the likelier one comes first
            self.assertEqual([s for s, _ in found.readings], ["slp1", "hk"])
            self.assertEqual(find_scheme_conflicts(slp1, "slp1"), [])
            # Reading it as HK is reported as well, and the reverse
            self.assertEqual([c.suggested for c in find_scheme_conflicts(slp1, "hk")], ["slp1"])
        (found,) = find_scheme_conflicts("oM maNipadme hUM", "iast")
        self.assertEqual(found.readings, (("hk", "oṃ maṇipadme hūṃ"), ("slp1", "oṃ maṅipadme hūṃ")))
        self.assertEqual([c.suggested for c in find_scheme_conflicts("oM maNipadme hUM", "slp1")], ["hk"])
        self.assertEqual(ascii_readings("oM hUM"), (("hk", "oṃ hūṃ"),))  # alike in both

    def test_the_right_reading_is_always_among_those_shown(self) -> None:
        examples = Path(__file__).resolve().parents[1] / "examples"
        lines = [IAST, "śūnyatā bodhicittaṃ jñānaṃ kṛṣṇaḥ", "āryāvalokiteśvaro bodhisattvaḥ", "ākāśadhātuḥ", "guṇa", "koṭi"]
        for name in ("prajnaparamita_hrdaya.md", "vajracchedika_meter.txt"):
            for line in (examples / name).read_text(encoding="utf-8").splitlines():
                if "ā" in line and not any("\u4e00" <= c <= "\u9fff" for c in line):
                    lines.append(line)
        self.assertGreater(len(lines), 10)
        for line in lines:
            for scheme in ("hk", "slp1"):
                text = convert_script(line, "iast", scheme)
                with self.subTest(text=text):
                    self.assertEqual(find_scheme_conflicts(text, scheme), [])
                    for c in find_scheme_conflicts(text, "iast"):
                        want = convert_script(text, scheme, "iast").strip()
                        shown = [t.replace("..", "||").replace(".", "|") for _, t in c.readings]
                        self.assertIn(want.replace(".", "|"), shown)

    def test_capitals_inside_a_word(self) -> None:
        for text in ("kSa", "jJa", "maNi", "oṃ maNipadme hūṃ", "maGgala", "paJca", "kaNTha", "kRta", "varNa", "kfzRa", "prajYA", "gOrI", "kfta",
                     "phaT", "puSpa", "doSa", "gRhNa", "paThati", "khaDga",  # HK
                     "suKa", "boDi", "budDa", "arTa", "aBiDarma", "kaWa", "maRqala", "gfhRa", "paSyati", "praveSayet"):
            with self.subTest(text=text):
                self.assertEqual(len(find_scheme_conflicts(text, "iast")), 1)
        names = ("McDonald DevOps OpenXML OpenAI macOS LaTeX GitHub JavaScript iPhone iPad eBay workflow VajraRatna guhyaSamaja "
                 "vajraDhara bodhiSattva OM MANI PADME HUM")
        for scheme in ("iast", "slp1"):
            self.assertEqual(find_scheme_conflicts(names, scheme), [])

    def test_long_words_and_lines_are_cut(self) -> None:
        (found,) = find_scheme_conflicts("hūṃ" * 1200, "hk")
        self.assertLessEqual(max(map(len, found.tokens)), 48)
        self.assertLessEqual(len(found.text), 160)
        self.assertLess(len(describe_conflicts([found])), 400)
        self.assertLess(len(describe_conflicts(find_scheme_conflicts("maRi" * 1200, "iast"))), 800)

    def test_description_is_bilingual_and_short(self) -> None:
        self.assertEqual(describe_conflicts([]), "")
        zh, en = describe_conflicts(find_scheme_conflicts("\n".join(["hūṃ"] * 5), "hk")).splitlines()
        self.assertIn("第 1 行", zh)
        self.assertIn("另有 2 行", zh)
        self.assertIn("looks like IAST", en)
        zh, en = describe_conflicts(find_scheme_conflicts("oM maRipadme hUM", "iast")).splitlines()
        self.assertIn("SLP1 读作 oṃ maṇipadme hūṃ，HK 读作 oṃ maṛipadme hūṃ", zh)
        self.assertIn("looks like Harvard-Kyoto (HK) or SLP1", en)


if __name__ == "__main__":
    unittest.main()
