import unicodedata
import unittest

import random
import re

from buddhist_sanskrit_toolkit.translit import (
    SIDD_VIRAMA,
    SIDDHAM_SIGN_INVOCATION,
    SUPPORTED_SCRIPTS,
    convert_script,
    join_across_spaces,
    normalize_roman_width,
    render_tokens,
    tokenize,
)


class TestTransliteration(unittest.TestCase):
    SAMPLE_SENTENCES = [
        "evamadhyeṣito bhagavān |",
        "jñānamaṇḍalaṃ nirmiṇoti ||",
        "oṃ āḥ hūṃ hrīḥ kṣiṃ jrīṃ ṣkaṃ svāhā ||",
        "prajñāpāramitāyāṃ kḷptaḥ ṝṣīṇām te 'pi hūm\u0310 |",
    ]

    def test_roundtrip_all_scripts(self) -> None:
        for sentence in self.SAMPLE_SENTENCES:
            for target in SUPPORTED_SCRIPTS:
                with self.subTest(sentence=sentence, target=target):
                    converted = convert_script(sentence, "iast", target)
                    self.assertEqual(converted == sentence, target == "iast")
                    back = convert_script(converted, target, "iast")
                    self.assertEqual(back, sentence)

    def test_multiple_avagrahas_on_same_line_never_swallowed_as_quotes(self) -> None:
        # Multiple word-initial avagrahas on one line must all become ऽ
        d1 = convert_script("so 'ham iti ko 'pi", "iast", "devanagari")
        self.assertEqual(d1.count("ऽ"), 2)
        self.assertEqual(d1, "सो ऽहम् इति को ऽपि")

        d2 = convert_script("namo 'stu te namo 'stu te ’pi", "iast", "devanagari")
        self.assertEqual(d2.count("ऽ"), 3)

        # Meanwhile actual paired English quotes remain quotes while avagraha converts
        d3 = convert_script("'dharma' iti te ’pi so ʼham", "iast", "devanagari")
        self.assertIn("'धर्म'", d3)
        self.assertEqual(d3.count("ऽ"), 2)

        # Excerpt-initial and cross-newline avagrahas round-trip back to ऽ
        for deva_av in ("ऽहम्", "ते\nऽपि"):
            rt_iast = convert_script(deva_av, "devanagari", "iast")
            self.assertEqual(convert_script(rt_iast, "iast", "devanagari"), deva_av)

    def test_hiatus_vowel_roundtrip_disambiguation(self) -> None:
        for deva, expected_iast in [("प्रउग", "praüga"), ("अइ", "aï")]:
            iast = convert_script(deva, "devanagari", "iast")
            self.assertEqual(iast, expected_iast)
            self.assertEqual(convert_script(iast, "iast", "devanagari"), deva)
            hk = convert_script(deva, "devanagari", "hk")
            self.assertEqual(convert_script(hk, "hk", "devanagari"), deva)

    def test_protected_citations_and_code_spans(self) -> None:
        mixed = "namo buddhāya `bst --version` T08n0251 T18p0004a26"
        deva = convert_script(mixed, "iast", "devanagari")
        self.assertTrue(deva.startswith("नमो बुद्धाय "), deva)
        self.assertIn("`bst --version`", deva)
        self.assertIn("T08n0251", deva)
        self.assertIn("T18p0004a26", deva)

    def test_citations_next_to_han_characters_are_protected(self) -> None:
        for text in ("见T08n0251经", "参见T18p0188c17。", "T20n1050云", "T08n0251", "（T08n0251a）", "T08n0251、T18p0004a26"):
            for src in ("iast", "hk", "slp1"):
                for dst in ("devanagari", "siddham", "iast", "hk", "slp1"):
                    with self.subTest(text=text, src=src, dst=dst):
                        self.assertEqual(convert_script(text, src, dst), text)
        # Not citations: part of a longer identifier, too many digits, fullwidth digits
        # CBETA line heads, fascicle numbers and line ranges
        for text in ("参照T08n0251_p0848c21行", "见T18n0861_001", "T18n0861_001。", "T08n0220a_p0001a05", "T39p0626a11-12、",
                     "T18p0188c17-a02", "T18p0188c29-0189a02", "T08n0251_p0848c21-c23行"):
            for source in ("iast", "hk", "slp1"):
                for target in SUPPORTED_SCRIPTS:
                    self.assertEqual(convert_script(text, source, target), text, (text, source, target))
        for text in ("T08n0251_xy", "T08n0251_0001", "T08n0251_p0848c21x", "xT08n0251_001"):
            self.assertNotEqual(convert_script(text, "iast", "devanagari"), text)
        for text in ("xT08n0251y", "T08n02512", "T０8n0251"):
            self.assertNotEqual(convert_script(text, "iast", "devanagari"), text)
        self.assertEqual(convert_script("见 `oṃ` oṃ", "iast", "devanagari"), "见 `oṃ` ओं")
        self.assertNotEqual(convert_script("见T08n0251", "iast", "devanagari", preserve_protected=False), "见T08n0251")

    def test_full_width_letters_and_dandas(self) -> None:
        for text, want in (
            ("vajｒa ॥", "vajra ||"), ("ｖａｊｒａ｜ＡＺａｚ", "vajra|AZaz"), ("a । a \U000115c2 a \U000115c3", "a | a | a ||"),
            ("`ｒ ॥` https://a.b/ｒ ｒ", "`ｒ ॥` https://a.b/ｒ r"), ("１（！）。［ˉ", "１（！）。［ˉ"), ("", ""),
        ):
            self.assertEqual(normalize_roman_width(text), want)
            self.assertEqual(normalize_roman_width(want), want)
        self.assertEqual(convert_script("ｒ", "iast", "devanagari"), "ｒ")  # the converter itself passes unknown letters through

    def test_slp1_decimal_numbers_preserved(self) -> None:
        iast = convert_script("1.2 dharmaH ..", "slp1", "iast")
        self.assertEqual(iast, "1.2 dharmaḥ ||")

    def test_iso15919_and_hk_postvocalic_lr(self) -> None:
        self.assertEqual(convert_script("r̥ṣi ēvaṃ ōṃ", "iast", "devanagari"), "ऋषि एवं ओं")
        self.assertEqual(convert_script("klRpta alRta", "hk", "iast"), "kḷpta alṛta")

    def test_siddham_no_unassigned_codepoints_and_sign_strip(self) -> None:
        sidd = convert_script("kḷptaḥ kḹptaḥ", "iast", "siddham", prepend_siddham_sign=True)
        self.assertTrue(sidd.startswith(SIDDHAM_SIGN_INVOCATION))
        self.assertNotIn("\U000115B6", sidd)
        self.assertNotIn("\U000115B7", sidd)
        for ch in sidd:
            if not ch.isspace():
                self.assertNotEqual(unicodedata.category(ch), "Cn", f"Unassigned char U+{ord(ch):05X}")
        self.assertEqual(
            convert_script(sidd, "siddham", "iast", strip_siddham_sign=True),
            "kḷptaḥ kḹptaḥ",
        )

    def test_devanagari_sacred_om_and_digits(self) -> None:
        iast = convert_script("ॐ नमः शिवाय ॥ १०८ ॥", "devanagari", "iast")
        self.assertEqual(iast, "oṃ namaḥ śivāya || 108 ||")

    def test_siddham_nfd_vowels_avagraha_triangle_and_sign_newline(self) -> None:
        # P1-02: Unicode NFD Siddham two-part vowels (o = e+aa, au = ai+aa)
        light_mantra = "oṃ amogha vairocana mahāmudrā maṇipadma jvala pravarttaya hūṃ ||"
        sidd_nfc = convert_script(light_mantra, "iast", "siddham")
        sidd_nfd = unicodedata.normalize("NFD", sidd_nfc)
        self.assertEqual(convert_script(sidd_nfd, "siddham", "iast"), light_mantra)
        self.assertEqual(
            convert_script(unicodedata.normalize("NFD", convert_script("ko kau namo", "iast", "siddham")), "siddham", "iast"),
            "ko kau namo",
        )

        # P1-03: Devanagari -> Siddham -> Devanagari avagraha preservation
        deva_av = "ऽहम् सो ऽहम् इति को ऽपि"
        via_sidd = convert_script(convert_script(deva_av, "devanagari", "siddham"), "siddham", "devanagari")
        self.assertEqual(via_sidd, deva_av)

        # P2: Stripping Siddham invocation sign must preserve trailing blank lines
        sidd_with_blank = f"{SIDDHAM_SIGN_INVOCATION} \n\n{convert_script('namo', 'iast', 'siddham')}"
        self.assertEqual(convert_script(sidd_with_blank, "siddham", "iast", strip_siddham_sign=True), "\n\nnamo")


class TestJoinAcrossSpaces(unittest.TestCase):
    """A word-final consonant is written in one akṣara with the next word; Siddham output only."""

    SENTENCE = "namo bhagavat uṣṇīṣa oṃ ruru sphur jvala tiṣṭha"

    @staticmethod
    def joined(text: str, source: str = "iast", target: str = "siddham", **kw: bool) -> str:
        return convert_script(text, source, target, join_spaces=True, **kw)

    def test_final_consonant_joins_the_next_vowel_or_consonant(self) -> None:
        # t + u is one akṣara, tu: no virāma, no independent u
        self.assertEqual(self.joined("bhagavat uṣṇīṣa"), "𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬")
        self.assertEqual(self.joined("bhagavat uṣṇīṣa"), convert_script("bhagavatuṣṇīṣa", "iast", "siddham"))
        # r + jva is one conjunct, and no virāma is left at the end of a word
        self.assertEqual(self.joined("sphur jvala"), "𑖭𑖿𑖣𑖲𑖨𑖿𑖕𑖿𑖪𑖩")
        self.assertEqual(
            self.joined(self.SENTENCE), "𑖡𑖦𑖺 𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬 𑖌𑖽 𑖨𑖲𑖨𑖲 𑖭𑖿𑖣𑖲𑖨𑖿𑖕𑖿𑖪𑖩 𑖝𑖰𑖬𑖿𑖙"
        )
        self.assertNotIn(SIDD_VIRAMA + " ", self.joined(self.SENTENCE))

    def test_without_the_option_nothing_changes(self) -> None:
        before = "𑖡𑖦𑖺 𑖥𑖐𑖪𑖝𑖿 𑖄𑖬𑖿𑖜𑖱𑖬 𑖌𑖽 𑖨𑖲𑖨𑖲 𑖭𑖿𑖣𑖲𑖨𑖿 𑖕𑖿𑖪𑖩 𑖝𑖰𑖬𑖿𑖙"
        self.assertEqual(convert_script(self.SENTENCE, "iast", "siddham"), before)
        self.assertEqual(convert_script(self.SENTENCE, "iast", "siddham", join_spaces=False), before)
        self.assertEqual(render_tokens(tokenize(self.SENTENCE, "iast"), "siddham"), before)

    def test_spaces_after_vowel_anusvara_and_visarga_stay(self) -> None:
        for text in ("oṃ ruru", "namo bhagavate", "namaḥ samanta", "hūṃ phaṭ", "hūm\u0310 a", "a vi ra hūṃ khaṃ"):
            self.assertEqual(self.joined(text), convert_script(text, "iast", "siddham"), text)

    def test_no_sandhi_is_applied(self) -> None:
        self.assertEqual(self.joined("sarva artha"), convert_script("sarva artha", "iast", "siddham"))
        self.assertEqual(convert_script(self.joined("sarva artha"), "siddham", "iast"), "sarva artha")
        # joined letters are written as they stand: a stays short
        self.assertEqual(convert_script(self.joined("tat artha"), "siddham", "iast"), "tatartha")

    def test_line_breaks_dandas_and_other_signs_are_not_joined_over(self) -> None:
        for text in (
            "bhagavat\nuṣṇīṣa", "bhagavat\r\nuṣṇīṣa", "bhagavat \n uṣṇīṣa", "bhagavat | uṣṇīṣa", "bhagavat || uṣṇīṣa",
            "bhagavat |uṣṇīṣa", "bhagavat| uṣṇīṣa", "bhagavat, uṣṇīṣa", "bhagavat (uṣṇīṣa)", "bhagavat 108", "bhagavat 1 a",
            "bhagavat\tuṣṇīṣa", "bhagavat T08n0251 a", "bhagavat `uṣṇīṣa`", "bhagavat 吽 a", "bhagavat 'pi", "bhagavat ",
            " bhagavat", "phaṭ",
        ):
            self.assertEqual(self.joined(text), convert_script(text, "iast", "siddham"), repr(text))
        # the sign ॐ is read as o + ṃ, a vowel like any other
        self.assertEqual(self.joined("phaṭ ॐ"), self.joined("phaṭ oṃ"))

    def test_several_spaces_and_the_spaces_of_word_processors_and_chinese_input(self) -> None:
        want = self.joined("bhagavat uṣṇīṣa")
        for gap in ("  ", "   ", "\u00a0", "\u3000", " \u00a0\u3000"):
            self.assertEqual(self.joined(f"bhagavat{gap}uṣṇīṣa"), want, repr(gap))

    def test_every_romanization_and_devanagari_give_the_same(self) -> None:
        want = self.joined(self.SENTENCE)
        self.assertEqual(self.joined("namo bhagavat uSNISa oM ruru sphur jvala tiSTha", "hk"), want)
        self.assertEqual(self.joined("namo Bagavat uzRIza oM ruru sPur jvala tizWa", "slp1"), want)
        self.assertEqual(self.joined(convert_script(self.SENTENCE, "iast", "devanagari"), "devanagari"), want)
        # typed through a Chinese IME: full-width letters, which the caller folds first, and a full-width space
        self.assertEqual(self.joined(normalize_roman_width("ｂｈａｇａｖａｔ\u3000uṣṇīṣa")), self.joined("bhagavat uṣṇīṣa"))

    def test_only_siddham_output_changes_and_siddham_input_stays(self) -> None:
        for target in ("iast", "devanagari", "hk", "slp1"):
            for source, text in (("iast", self.SENTENCE), ("hk", "phaT svAhA"), ("slp1", "Pawsvaha tat u")):
                self.assertEqual(self.joined(text, source, target), convert_script(text, source, target), (source, target))
        written = convert_script(self.SENTENCE, "iast", "siddham")
        self.assertEqual(self.joined(written, "siddham"), written)
        self.assertEqual(self.joined(written, "Siddham "), written)

    def test_with_the_opening_sign_and_back_to_iast(self) -> None:
        self.assertEqual(
            self.joined("bhagavat uṣṇīṣa", prepend_siddham_sign=True), f"{SIDDHAM_SIGN_INVOCATION} 𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬"
        )
        # the spaces that were joined over are not in the Siddham, so they do not come back
        self.assertEqual(
            convert_script(self.joined(self.SENTENCE), "siddham", "iast"), "namo bhagavatuṣṇīṣa oṃ ruru sphurjvala tiṣṭha"
        )

    def test_same_as_taking_the_spaces_out_of_the_romanized_text(self) -> None:
        # A second way to say the rule, on the letters instead of the tokens: a space after a consonant letter and
        # before any Sanskrit letter goes. ṃ, ḥ and the candrabindu are not consonant letters. A zero-width non-joiner
        # is put in its place, which the reader of IAST skips: "tat hūṃ" is t + h, never the one letter th.
        gap = re.compile(r"(?<=[kgṅcjñṭḍṇtdnpbmyrlvśṣsh])[ \u00a0\u3000]+(?=[aāiīuūṛṝḷḹeokgṅcjñṭḍṇtdnpbmyrlvśṣsh])")
        rng = random.Random(20261228)
        words = (
            "namo bhagavat uṣṇīṣa oṃ ruru sphur jvala tiṣṭha tat sat phaṭ svāhā hūṃ namaḥ vāk ṛṣi samyak artha a i u e ai o au "
            "tad yathā evam mayā śrutam ekasmin samaye kḷpta ṝ | || 108 , \n"
        ).split(" ")
        for _ in range(3000):
            text = "".join(w + rng.choice([" ", " ", " ", "  ", "\u00a0", "\u3000", "\n", ""]) for w in rng.choices(words, k=8))
            self.assertEqual(self.joined(text), convert_script(gap.sub("\u200c", text), "iast", "siddham"), repr(text))
            # lines stay lines, and the letters are the same ones in the same order
            plain = convert_script(text, "iast", "siddham")
            self.assertEqual(self.joined(text).count("\n"), plain.count("\n"))
            self.assertEqual(convert_script(self.joined(text), "siddham", "slp1").replace(" ", "").replace("\u00a0", "").replace("\u3000", ""),
                             convert_script(plain, "siddham", "slp1").replace(" ", "").replace("\u00a0", "").replace("\u3000", ""))

    def test_final_stop_before_h_is_a_conjunct_not_an_aspirate(self) -> None:
        self.assertEqual(self.joined("tat hūṃ"), "𑖝𑖝𑖿𑖮𑖳𑖽")
        self.assertNotEqual(self.joined("tat hūṃ"), convert_script("tathūṃ", "iast", "siddham"))
        self.assertEqual(self.joined("tat hUM", "hk"), self.joined("tat hūṃ"))

    def test_tokens_are_not_changed_in_place(self) -> None:
        tokens = tokenize("tat u", "iast")
        kept = list(tokens)
        self.assertEqual("".join(t.value for t in join_across_spaces(tokens)), "tatu")
        self.assertEqual(tokens, kept)


if __name__ == "__main__":
    unittest.main()
