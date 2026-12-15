import unittest

from buddhist_sanskrit_toolkit.scheme_check import describe_conflicts, find_scheme_conflicts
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

    def test_description_is_bilingual_and_short(self) -> None:
        self.assertEqual(describe_conflicts([]), "")
        zh, en = describe_conflicts(find_scheme_conflicts("\n".join(["hūṃ"] * 5), "hk")).splitlines()
        self.assertIn("第 1 行", zh)
        self.assertIn("另有 2 行", zh)
        self.assertIn("looks like IAST", en)


if __name__ == "__main__":
    unittest.main()
