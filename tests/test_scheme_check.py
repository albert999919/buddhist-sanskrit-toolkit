import unittest

from pathlib import Path

from buddhist_sanskrit_toolkit.exporter import find_collation_conflicts
from buddhist_sanskrit_toolkit.scheme_check import (
    _is_misread_as_iast, ascii_readings, describe_conflicts, find_scheme_conflicts, first_evidence, leftover_conflict, scheme_evidence,
)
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
                    found = find_scheme_conflicts(text, "iast")
                    self.assertEqual(len(found), 1)
                    want = convert_script(text, scheme, "iast").strip()
                    shown = [t.replace("..", "||").replace(".", "|") for _, t in found[0].readings]
                    self.assertIn(want.replace(".", "|"), shown)

    def test_capitals_inside_a_word(self) -> None:
        for text in ("kSa", "jJa", "maNi", "oṃ maNipadme hūṃ", "maGgala", "paJca", "kaNTha", "kRta", "varNa", "kfzRa", "prajYA", "gOrI", "kfta",
                     "phaT", "puSpa", "doSa", "gRhNa", "paThati", "khaDga",  # HK
                     "suKa", "boDi", "budDa", "arTa", "aBiDarma", "kaWa", "maRqala", "gfhRa", "paSyati", "praveSayet"):
            with self.subTest(text=text):
                self.assertEqual(len(find_scheme_conflicts(text, "iast")), 1)
        names = ("McDonald DevOps OpenXML OpenAI macOS LaTeX GitHub JavaScript iPhone iPad eBay workflow VajraRatna guhyaSamaja "
                 "OM MANI PADME HUM")
        for scheme in ("iast", "slp1"):
            self.assertEqual(find_scheme_conflicts(names, scheme), [])
        self.assertEqual(find_scheme_conflicts("vajraDhara bodhiSattva", "iast"), [])
        self.assertEqual(find_scheme_conflicts("vajraDhara bodhiSattva", "slp1")[0].suggested, "hk")  # vajradhhara there

    def test_two_schemes_in_one_line(self) -> None:
        hk, slp1 = "oM maNipadme hUM", "oM maRipadme hUM"
        for text, words in (
            (f"{hk} {slp1}", ("maNipadme", "maRipadme")), ("kSa suKa", ("kSa", "suKa")), (f"{slp1} phaT", ("phaT", "maRipadme")),
            ("prajJA prajYA", ("prajJA", "prajYA")), ("zUnyatA SUnyatA", ("zUnyatA", "SUnyatA")), ("bodhi boDi", ("bodhi", "boDi")),
            ("kRtvA kftvA", ("kRtvA", "kftvA")), (f"{slp1} || {hk} ||", ("maNipadme", "maRipadme")),
            ("gate " * 60 + slp1 + " gate" * 60 + " " + hk, ("maNipadme", "maRipadme")),
        ):
            for selected in ("iast", "hk", "slp1"):
                with self.subTest(text=text[:60], selected=selected):
                    (found,) = find_scheme_conflicts(text, selected)
                    self.assertEqual([(s, w) for s, w, _ in found.mixed], list(zip(("hk", "slp1"), words)))
                    self.assertEqual(sorted(s for s, _ in found.readings), ["hk", "slp1"])
                    for lang, hint in zip(describe_conflicts([found]).splitlines(), ("请分成两行", "please separate them"), strict=True):
                        self.assertTrue(hint in lang and words[0] in lang and words[1] in lang, lang)
        # One scheme only, or words that do not tell: no mixture
        for text in (hk, slp1, "oM hUM", "mama Sata", "Sarva Siva Svara", "oM vajrapuSpe hUM"):
            evidence = scheme_evidence(text)
            self.assertFalse(evidence["hk"] and evidence["slp1"], (text, evidence))
        self.assertEqual(scheme_evidence("oṃ namo buddha maNi maRipadme hūṃ"), {"hk": ("maNi",), "slp1": ("maRipadme",)})
        self.assertEqual(find_scheme_conflicts("oṃ namo buddha maRipadme hūṃ", "iast")[0].mixed, ())  # "buddha" is IAST here
        # English around a mantra is no evidence
        for text in ("Sarva Svara Sanskrit", "The This Thus There method path romanized Romanized recognized BUT ADVISED"):
            self.assertEqual(scheme_evidence(text), {"hk": (), "slp1": ()})
        # Words of mantras tell the schemes apart one by one
        words = ("maṇi phaṭ kṣaḥ khaṃ śāntiṃ puṣṭiṃ matha kathaṃ bhagavān bodhi buddha buddhāya sukha duḥkha prajñā śūnyatā uṣṇīṣa jñāna kṛtvā "
                 "amogha vairocana tathāgata ākarṣaya āveśa samādhi maṇḍala guṇa puruṣa svabhāvaśuddhaḥ akṣobhya ghaṇṭe śāriputra")
        for word in words.split():
            for scheme in ("hk", "slp1"):
                text = convert_script(word, "iast", scheme)
                with self.subTest(text=text, scheme=scheme):
                    self.assertEqual(scheme_evidence(text)[scheme], (text,))
        self.assertEqual([(p["scheme"], p["line"], p["word"]) for p in first_evidence(f"gate\n{slp1}\n{slp1}\n{hk}")],
                         [("slp1", 2, "maRipadme"), ("hk", 4, "maNipadme")])

    def test_words_that_would_be_read_wrongly_as_iast(self) -> None:
        # One test decides both whether a word speaks for a scheme beside IAST letters and whether its line needs attention
        for word in ("Paw", "ziva", "phaT", "maRi", "Bavati", "Bagavan", "Darmezu", "praviSati", "BAvayet", "SAntiM", "kSa"):
            self.assertTrue(_is_misread_as_iast(word), word)
        # Right as it stands, or no Sanskrit: never to be rewritten
        for word in ("bodhi", "buddha", "Bodhi", "bodhiSattva", "vajra", "bhavati", "McDonald", "DevaDatta", "GuhyaSamaja", "This", "Guru",
                     "Book", "Tibet", "Buddha", "Dharma", "Peking", "Kashmir", "Press"):
            self.assertFalse(_is_misread_as_iast(word), word)
        # Whichever scheme is selected, a text with words of both kinds is reported, beside IAST letters too
        for text in ("phaT ||\nPaw ||", "oṃ\nziva Paw ||", "oṃ\nziva ||\nPaw ||", "oṃ ziva Paw ||", "ziva maRi"):
            self.assertEqual({p["scheme"] for p in first_evidence(text)}, {"hk", "slp1"}, text)
            for selected in ("iast", "hk", "slp1"):
                self.assertTrue(find_scheme_conflicts(text, selected), (text, selected))

    def test_names_and_english_are_left_alone(self) -> None:
        # A capital at the head of a word is no evidence of SLP1 by itself, nor are z and w in English
        english = ("Palace", "Crystal Palace", "Palestine", "Pali", "Pali Text Society", "Palm", "Pala", "Gordon", "Binder", "Binding",
                   "Danube", "Cedar", "Kalu Rinpoche", "Tarzan", "Phalanx", "Earthwork", "Frozen", "frozen", "Modernize", "modernized",
                   "Standardizing", "Pawn", "pawnbroker", "Dozen", "Jaw", "Zazen", "Cinderella", "WordPress", "Zurich", "Kazakhstan", "zucchini", "anesthetized", "MSc", "Valdez")
        for text in english:
            self.assertEqual(find_scheme_conflicts(text, "iast"), [], text)
            self.assertEqual(find_collation_conflicts(text), [], text)
            # HK gives the first letter of these a value, so there they come out wrong as names too: ṅordon
            changed = text in ("Gordon", "Danube", "Tarzan", "Jaw")
            self.assertEqual([c.suggested for c in find_scheme_conflicts(text, "hk")], ["slp1"] if changed else [], text)
        # In a line set as Sanskrit, or beside other SLP1 words, such a word is asked about after all
        for text in ("Pala ||", "Pala maRi", "Pala Kalu |"):
            (found,) = find_scheme_conflicts(text, "iast")
            self.assertEqual((found.suggested, "Pala" in found.tokens), ("slp1", True), text)
        for text in ("[IAST] Pala", "[HK] Pala", "(Pala) ||", "Pala ||"):
            self.assertEqual([c.line for c in find_collation_conflicts(text)], [1], text)
        # Beside an HK word it is a mixture in a line of Sanskrit, elsewhere it may be a name; beside IAST letters it is IAST
        self.assertEqual(scheme_evidence("Pala maNi ||"), {"hk": ("maNi",), "slp1": ("Pala",)})
        self.assertEqual(scheme_evidence("Pala maNi"), {"hk": ("maNi",), "slp1": ()})
        for text, selected in (("Darma ziva ||", "iast"), ("Darma ziva ||", "hk"), ("Darma ziva", "hk")):
            (found,) = find_scheme_conflicts(text, selected)
            self.assertEqual([(s, w) for s, w, _ in found.mixed], [("hk", "ziva"), ("slp1", "Darma")], (text, selected))
        (found,) = find_collation_conflicts("[HK] Darma ziva")
        self.assertEqual(len(found.mixed), 2)
        for bar in ("|", "||", "\uff5c", "\uff5c\uff5c", "\u0964", "\u0965", "\U000115c2", "\U000115c3"):
            for text in (f"Darma {bar}", f"1. Darma {bar}", f"[IAST] Darma {bar}", f"[HK] Darma {bar}"):
                self.assertEqual([c.suggested for c in find_collation_conflicts(text)], ["slp1"], text)
            for selected in ("iast", "hk"):
                self.assertEqual([c.suggested for c in find_scheme_conflicts(f"Darma {bar}", selected)], ["slp1"], (bar, selected))
        self.assertEqual(find_scheme_conflicts("Pala āgama ||", "iast"), [])
        self.assertEqual((scheme_evidence("Pala")["slp1"], scheme_evidence("Pala", sanskrit=True)["slp1"]), ((), ("Pala",)))

    def test_letters_left_as_they_are(self) -> None:
        found = leftover_conflict(3, "gaxa ||", "iast")
        self.assertEqual((found.line, found.readings, found.unread), (3, (), (("iast", "x"),)))
        zh, en = describe_conflicts([found]).splitlines()
        self.assertIn("x", zh)
        self.assertIn("第 3 行", zh)
        self.assertIn("x", en)
        # x is ḷ in SLP1, so the letter is named for the scheme the line is read in, not for Sanskrit at large
        self.assertIn("IAST 没有字母 x", zh)
        self.assertIn("IAST has no x", en)
        self.assertNotRegex(zh + en, "不是梵文|not used for Sanskrit")
        self.assertEqual(convert_script("kxpta", "slp1", "iast"), "kḷpta")
        for text, selected in (("oṃ maṇipadme hūṃ ||", "iast"), ("oM maNipadme hUM ||", "hk"), ("kfta Pala", "slp1"), ("汉文 T08n0251", "iast")):
            self.assertIsNone(leftover_conflict(1, text, selected), text)
        # Letters of other alphabets that look Latin, and only those that really stay: the V of Vajra is v
        for text, left in (("v\u0430jra ||", "\u0430"), ("va\uff52a", "\uff52"), ("gaxa \U0001d41a", "x \U0001d41a")):
            self.assertEqual(leftover_conflict(1, text, "iast").unread, (("iast", left),), text)
            self.assertIsNotNone(leftover_conflict(1, text, "hk"), text)
        self.assertIsNone(leftover_conflict(1, "Vajra vajra \u91d1\u521a", "hk"))

    def test_letters_left_beside_another_question(self) -> None:
        for text, left, mixed in (
            ("[IAST] kSa gaxa ||", "x", False), ("[HK] oṃ ziva Paw ||", "w", True), ("[HK] oṃ Paw ||", "w", False), ("[HK] ziva Paw ||", "w", True),
            ("[IAST] kSa ||", "", False), ("[HK] oṃ ziva ||", "", False),
        ):
            (found,) = find_collation_conflicts(text)
            self.assertEqual((found.left, bool(found.mixed)), (left, mixed), text)
            zh, en = describe_conflicts([found]).splitlines()
            self.assertEqual((f"没有字母 {left}，不改就会原样留下" in zh, f"has no {left}, which will be left as it is" in en), (bool(left),) * 2, text)
            self.assertEqual(("请分成两行" in zh, "please separate them" in en), (mixed, mixed), text)
        # The same line still says that it has IAST letters, although it is read as HK
        (found,) = find_collation_conflicts("[HK] oṃ ziva Paw ||")
        self.assertEqual((found.suggested, found.tokens), ("iast", ("oṃ",)))
        self.assertIn("另有 IAST 字母（oṃ）", describe_conflicts([found]))

    def test_letters_that_a_scheme_does_not_have(self) -> None:
        (found,) = find_scheme_conflicts("kfta", "iast")
        self.assertEqual((found.readings, found.unread), ((("slp1", "kṛta"), ("hk", "kfta")), (("hk", "f"),)))
        zh, en = describe_conflicts([found]).splitlines()
        self.assertIn("HK 没有字母 f", zh)
        self.assertIn("HK has no f", en)
        self.assertEqual([c.suggested for c in find_scheme_conflicts("kfta", "hk")], ["slp1"])
        self.assertEqual(find_scheme_conflicts("kfta", "slp1"), [])

    def test_previews_show_where_the_readings_differ(self) -> None:
        for before, after in ((33, 0), (33, 90), (300, 300), (0, 90)):
            (found,) = find_scheme_conflicts("gate " * before + "oM maRipadme hUM" + " gate" * after, "iast")
            readings = dict(found.readings)
            for text in (readings["slp1"], describe_conflicts([found])):
                self.assertIn("maṇipadme", text)
            for text in (readings["hk"], describe_conflicts([found])):
                self.assertIn("maṛipadme", text)
            self.assertIn("maRipadme", found.text)
            self.assertLessEqual(max(map(len, (found.text, *readings.values()))), 160)

    def test_long_words_and_lines_are_cut(self) -> None:
        (found,) = find_scheme_conflicts("hūṃ" * 1200, "hk")
        self.assertLessEqual(max(map(len, found.tokens)), 48)
        self.assertLessEqual(len(found.text), 160)
        self.assertIn("hūṃ", describe_conflicts([found]))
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
