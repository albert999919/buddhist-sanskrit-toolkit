import unittest

from buddhist_sanskrit_toolkit.meter import (
    SAMAVRTTA_PATTERNS,
    SAMAVRTTA_SPECS,
    analyze_verse,
    build_gana_pattern,
    syllabify_pada,
)
from buddhist_sanskrit_toolkit.translit import SUPPORTED_SCRIPTS, convert_script


class TestChandasMeter(unittest.TestCase):
    VAJRACCHEDIKA_VERSE = (
        "tārakā timiraṃ dīpo māyāvaśyāya budbudam |\n"
        "svapnaṃ ca vidyud abhraṃ ca evaṃ draṣṭavya saṃskṛtam ||"
    )

    def test_all_five_scripts_and_autodetect_produce_identical_analysis(self) -> None:
        baseline = analyze_verse(self.VAJRACCHEDIKA_VERSE, source_script="iast")
        self.assertEqual(baseline.meter_name, "Anuṣṭubh (Śloka)")
        self.assertTrue(baseline.is_valid)
        self.assertEqual([p.syllable_count for p in baseline.padas], [8, 8, 8, 8])

        for script in SUPPORTED_SCRIPTS:
            encoded = convert_script(self.VAJRACCHEDIKA_VERSE, "iast", script)
            res = analyze_verse(encoded, source_script=script)
            with self.subTest(script=script):
                self.assertEqual(res.meter_name, baseline.meter_name)
                self.assertEqual(res.is_valid, baseline.is_valid)
                self.assertEqual([p.pattern for p in res.padas], [p.pattern for p in baseline.padas])

        # Undeclared Devanagari input auto-detected even with trailing Latin verse number
        deva_with_num = convert_script(self.VAJRACCHEDIKA_VERSE, "iast", "devanagari") + " ॥ Vaj 32a ॥"
        deva_auto = analyze_verse(deva_with_num)
        self.assertEqual(deva_auto.meter_name, "Anuṣṭubh (Śloka)")
        self.assertTrue(deva_auto.is_valid)

        diacritic_num = self.VAJRACCHEDIKA_VERSE + " || Śikṣ 12.4 ||"
        self.assertEqual(analyze_verse(diacritic_num).meter_name, "Anuṣṭubh (Śloka)")
        self.assertEqual(analyze_verse(self.VAJRACCHEDIKA_VERSE + " || 1a || [1a]").meter_name, "Anuṣṭubh (Śloka)")

        # P1-06: Classical even-pāda ra-gaṇa (s2-4 GLG) rejected in strict mode, permitted in BHS mode
        even_ragana = (
            "tārakā timiraṃ dīpo |\n"
            "ka kā ka kā ka kā ka kā ||"
        )
        self.assertFalse(analyze_verse(even_ragana, bhs_mode=False).is_valid)
        self.assertTrue(analyze_verse(even_ragana, bhs_mode=True).is_valid)

    def test_all_21_samavrtta_templates_match_gana_specs(self) -> None:
        self.assertEqual(len(SAMAVRTTA_PATTERNS), 21)
        self.assertEqual(SAMAVRTTA_PATTERNS["Rathoddhatā"][1], "GLGLLLGLGLG")
        self.assertEqual(SAMAVRTTA_PATTERNS["Hariṇī"][1], "LLLLLGGGGGLGLLGLG")
        for name, (_zh, spec) in SAMAVRTTA_SPECS.items():
            self.assertEqual(SAMAVRTTA_PATTERNS[name][1], build_gana_pattern(spec))

    def test_15_to_17_syllable_long_meters_and_two_line_half_stanza_layouts(self) -> None:
        # Synthetic prosodic examples for Mālinī (15) and Hariṇī (17)
        malini_pada = "kamala nayana kāntaṃ bodhisattvāya vande"
        res_m = analyze_verse(f"{malini_pada} |\n{malini_pada} ||")
        self.assertEqual(res_m.meter_name, "Mālinī")
        self.assertTrue(res_m.is_valid)

        harini_pada = "namati satataṃ śāntaṃ vīraṃ munīndram anuttaram"
        res_h = analyze_verse(f"{harini_pada} |\n{harini_pada} ||")
        self.assertEqual(res_h.meter_name, "Hariṇī")
        self.assertTrue(res_h.is_valid)

        # Two-pāda-per-line half-stanza layout (e.g. Meghadūta 1.1 Mandākrāntā 17+17 = 34 syllables/line)
        meghaduta_1 = (
            "kaścit kāntāvirahaguruṇā svādhikārapramattaḥ śāpenāstaṃgamitamahimā varṣabhogyeṇa bhartuḥ |\n"
            "yakṣaś cakre janakatanayāsnānapuṇyodakeṣu snigdhacchāyātaruṣu vasatiṃ rāmagiryāśrameṣu ||"
        )
        res_megha = analyze_verse(meghaduta_1)
        self.assertEqual(res_megha.meter_name, "Mandākrāntā")
        self.assertEqual([p.syllable_count for p in res_megha.padas], [17, 17, 17, 17])
        self.assertTrue(res_megha.is_valid)

    def test_two_line_ardhasloka_lacuna_and_bhs_mode_difference(self) -> None:
        # Half-stanza layout where line 2 drops 1 syllable (16 + 15 syllables)
        corrupted_2line = (
            "tārakā timiraṃ dīpo māyāvaśyāya budbudam |\n"
            "svapnaṃ vidyud abhraṃ ca evaṃ draṣṭavya saṃskṛtam ||"
        )
        strict_res = analyze_verse(corrupted_2line, bhs_mode=False)
        self.assertEqual(strict_res.meter_name, "Anuṣṭubh (Śloka)")
        self.assertEqual([p.syllable_count for p in strict_res.padas], [8, 8, 7, 8])
        self.assertFalse(strict_res.is_valid)

        bhs_res = analyze_verse(corrupted_2line, bhs_mode=True)
        self.assertTrue(bhs_res.is_valid)

    def test_strict_sloka_rejects_all_light_and_s4_laghu_vipula(self) -> None:
        # All-light 'ka ka ka ka ka ka ka ka' violates both s2-3 != LL and Na-vipulā s4 == G
        bad_sloka = "ka ka ka ka ka ka ka ka |\nka kā ka ka ka kā ka ka ||"
        res_strict = analyze_verse(bad_sloka, bhs_mode=False)
        self.assertEqual(res_strict.meter_name, "Anuṣṭubh (Śloka)")
        self.assertFalse(res_strict.is_valid)

    def test_unspaced_ardhasloka_splits_at_syllable_midpoint(self) -> None:
        continuous = (
            "tārakātimiraṃdīpomāyāvaśyāyabudbudam |\n"
            "svapnaṃcavidyudabhraṃcaevaṃdraṣṭavyasaṃskṛtam || 32a ||"
        )
        res = analyze_verse("# 金刚经末偈\n" + continuous)
        self.assertEqual(res.meter_name, "Anuṣṭubh (Śloka)")
        self.assertEqual([p.syllable_count for p in res.padas], [8, 8, 8, 8])
        self.assertTrue(res.is_valid)

    def test_panini_che_ca_only_ch_not_jh(self) -> None:
        # 'na chidyate': 'na' before 'ch' is Guru (Pāṇini 6.1.73)
        self.assertEqual([s.weight for s in syllabify_pada("na chidyate")], ["G", "G", "L", "G"])
        # 'na jhaṣaḥ': 'jh' is a single aspirate stop, not subject to che ca -> 'na' stays Laghu
        self.assertEqual([s.weight for s in syllabify_pada("na jhaṣaḥ")], ["L", "L", "G"])
        # 'tatra prāpya': natural akṣara display
        syls_tp = syllabify_pada("tatra prāpya")
        self.assertEqual([s.text for s in syls_tp], ["ta", "tra", "prā", "pya"])

    def test_unmatched_11_syllable_and_arya_verification(self) -> None:
        all_light_11 = "kamala nayana caraṇa mama"
        res = analyze_verse(f"{all_light_11} | {all_light_11} ||")
        self.assertFalse(res.is_valid)
        self.assertEqual(res.meter_name, "Unclassified")

        # Synthetic 8-gaṇa Āryā stanza
        h1 = "śāntaṃ guruṃ mahāntaṃ dhīraṃ vīraṃ namāmi vande tvām"
        h2 = "śāntaṃ guruṃ mahāntaṃ dhīraṃ vīraṃ ca vande tvām"
        res_arya = analyze_verse(f"{h1} |\n{h2} ||")
        self.assertEqual(res_arya.meter_name, "Āryā")
        self.assertTrue(res_arya.is_valid)


if __name__ == "__main__":
    unittest.main()
