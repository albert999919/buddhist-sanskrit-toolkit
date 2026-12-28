// Page-only rules that have no Python counterpart. Run: node tests/test_modules.js
"use strict";
const assert = require("node:assert");
const T = require("../src/translit.js");
const I = require("../src/input_check.js");
const D = require("../src/docx_export.js");
const C = require("../src/image_card.js");

// Citations next to Han characters stay as they are, in every roman scheme.
for (const src of ["iast", "hk", "slp1"])
  for (const t of ["参见T08n0251。", "見T18p0188c17、", "T08n0251经", "（T20n1050）", "参照T08n0251_p0848c21行", "见T18n0861_001", "T39p0626a11-12、", "T18p0188c29-0189a02"])
    for (const dst of T.SUPPORTED_SCRIPTS) assert.strictEqual(T.convertScript(t, src, dst), t);

// Long input must not overflow the call stack.
assert.strictEqual(T.convertScript("oṃ ".repeat(50000), "iast", "iast").length, 150000);

// Keypad letters in HK / SLP1 read back as the letter on the key.
for (const key of ["ā", "ī", "ū", "ṛ", "ṝ", "ḷ", "ṅ", "ñ", "ṭ", "ḍ", "ṇ", "ś", "ṣ", "ṃ", "ḥ", "m̐", "|", "||"])
  for (const scheme of ["iast", "hk", "slp1"])
    assert.strictEqual(T.convertScript(I.mapKey(key, scheme), scheme, "iast"), key, key + " " + scheme);

// IAST letters inside HK / SLP1 text give the same result in every column.
const mixed = [["oṃ maṇipadme hūṃ", "hk"], ["hUṃ", "hk"], ["oṃ maṇipadme hUM", "hk"], ["hūṃ", "slp1"], ["Śrī", "hk"]];
for (const [t, s] of mixed) {
  const r = I.convertForPage(t, s, {});
  const again = T.convertAll(r.iast, "iast", {});
  assert.deepStrictEqual([r.siddham, r.devanagari, r.hk], [again.siddham, again.devanagari, again.hk], t);
  assert.ok(!/\p{Script=Latin}/u.test(r.siddham), t);
}
assert.strictEqual(I.convertForPage("ｈūṃ｜｜", "iast", {}).iast, "hūṃ||");

// Slips give a notice; correct text gives none.
const action = (t, s) => (I.checkInput(t, s) || { actions: [] }).actions[0] || {};
assert.strictEqual(action("hUM", "iast").source, "hk");
assert.strictEqual(action("ziva", "iast").source, "hk");
assert.strictEqual(action("हूं", "iast").source, "devanagari");
assert.strictEqual(action("hUM", "devanagari").source, "hk");
assert.strictEqual(action("om mani padme hum", "iast").text, "oṃ maṇi padme hūṃ");
assert.strictEqual(action("hum", "hk").text, "hUM");
assert.strictEqual(action("Namo buddhAya", "hk").text, "namo buddhAya");
for (const [t, s] of [["a vi ra hūṃ khaṃ ||", "iast"], ["Namo bhagavatyai āryaprajñāpāramitāyai ||", "iast"], ["oM vajrapANi hUM", "hk"],
  ["TIkA SaT RSi AH", "hk"], ["हूं", "devanagari"], ["vajra", "iast"], ["", "iast"], ["参见T08n0251。", "iast"], ["吽", "iast"]])
  assert.strictEqual(I.checkInput(t, s), null, t);

// HK and SLP1 read the same letters differently: both are offered with their readings, never HK alone.
const LIGHT_SLP1 = "oM amoGa vErocana mahAmudrA maRipadma jvala pravarttaya hUM";
for (const [t, want] of [
  ["oM maRipadme hUM", ["slp1 maṇipadme", "hk maṛipadme"]],
  [LIGHT_SLP1, ["slp1 amogha", "hk amoṅa"]],
  ["oM maNipadme hUM", ["hk maṇipadme", "slp1 maṅipadme"]],
  ["kSa", ["hk kṣa", "slp1 kśa"]],
  ["prajYA", ["slp1 prajñā", "hk prajYā（没有字母 Y）"]],
  ["vErocana", ["slp1 vairocana", "hk vErocana（没有字母 E）"]],
  ["kfta", ["slp1 kṛta", "hk kfta（没有字母 f）"]],
  ["puruza", ["slp1 puruṣa", "hk puruśa"]],
  ["vAza", ["hk vāśa", "slp1 vāṣa"]],
  ["hUM", ["hk "]],
  ["suKa", ["slp1 sukha", "hk suKa（没有字母 K）"]],
  ["budDa", ["slp1 buddha", "hk budḍa"]],
  ["maRqala", ["slp1 maṇḍala", "hk maṛqala（没有字母 q）"]],
  ["boDi", ["slp1 bodhi", "hk boḍi"]],
  ["gate ".repeat(33) + "oM maRipadme hUM", ["slp1 maṇipadme", "hk maṛipadme"]],
  ["kara".repeat(12) + "maRi", ["slp1 …rakaramaṇi", "hk …rakaramaṛi"]],
])
  for (const box of ["iast", "devanagari", "siddham"]) {
    if (box !== "iast" && !/[A-Z]/.test(t)) continue;
    assert.deepStrictEqual(I.checkInput(t, box).actions.map((a) => a.source + " " + (a.label.split("：")[1] || "")), want, t + " / " + box);
  }
// The right scheme is silent; the wrong one of the two is pointed out, and its letters are not lower-cased.
for (const t of ["oM maRipadme hUM", LIGHT_SLP1]) {
  assert.strictEqual(I.checkInput(t, "slp1"), null, t);
  assert.deepStrictEqual(I.checkInput(t, "hk").actions.map((a) => a.source), ["slp1"], t);
}
assert.strictEqual(I.checkInput("oM maNipadme hUM", "hk"), null);
assert.strictEqual(action("oM maNipadme hUM", "slp1").source, "hk");
{
  // One SLP1 line among HK lines is written out in IAST; the other lines stay as they are.
  const a = action("oM maNipadme hUM\noM maRipadme hUM", "hk");
  assert.strictEqual(a.text, "oM maNipadme hUM\noṃ maṇipadme hūṃ");
  assert.strictEqual(I.convertForPage(a.text, "hk", {}).iast, "oṃ maṇipadme hūṃ\noṃ maṇipadme hūṃ");
}
// HK and SLP1 words in one line: both are named with their readings, and no button would change the line.
const HK1 = "oM maNipadme hUM";
const SL1 = "oM maRipadme hUM";
for (const [t, a, b] of [[HK1 + " " + SL1, "maNipadme", "maRipadme"], ["kSa suKa", "kSa", "suKa"], [SL1 + " phaT", "phaT", "maRipadme"],
  ["bodhi boDi", "bodhi", "boDi"], ["gate ".repeat(50) + SL1 + " gate".repeat(50) + " phaT", "phaT", "maRipadme"], [HK1 + "\n" + SL1 + " phaT\n" + HK1, "phaT", "maRipadme"]]) {
  for (const s of t === "bodhi boDi" ? ["iast", "hk"] : ["iast", "hk", "slp1"]) {
    const n = I.checkInput(t, s);
    assert.ok(n.text.includes(`「${a}」像 HK`) && n.text.includes(`「${b}」像 SLP1`) && n.text.includes("分成两行"), s + " " + n.text);
    assert.deepStrictEqual(n.actions, [], t + " / " + s);
  }
  for (const s of ["devanagari", "siddham"]) {
    assert.deepStrictEqual(I.checkInput(t, s).actions, [], t + " / " + s);
    assert.ok(/没有转写.*分成两行/.test(I.checkInput(t, s).text));
  }
  for (const ln of [t, "[IAST] " + t, "[HK] " + t]) {
    if (t.includes("\n")) continue;
    assert.deepStrictEqual(I.checkLectureLines(ln, "iast", D), { mixed: [0], hk: [], slp1: [], left: [], doubts: [], capitals: [], plain: [] }, ln);
    assert.ok(I.describeMixedLine(ln, "iast", D).includes(`「${a}」像 HK`));
  }
}
// In different lines: each button changes the lines of one kind only, and both together leave plain IAST.
{
  const t = ["bodhi ||", HK1, "Namo buddhAya", "", SL1, "oṃ vajra", "oM hUM"].join("\r\n");
  const n = I.checkInput(t, "iast");
  assert.deepStrictEqual(n.actions.map((a) => a.label), ["把像 HK 的行改写成 IAST：maṇipadme", "把像 SLP1 的行改写成 IAST：maṇipadme"]);
  assert.strictEqual(n.actions[0].text, ["bodhi ||", "oṃ maṇipadme hūṃ", "namo buddhāya", "", SL1, "oṃ vajra", "oM hUM"].join("\r\n"));
  assert.strictEqual(n.actions[1].text, ["bodhi ||", HK1, "Namo buddhAya", "", "oṃ maṇipadme hūṃ", "oṃ vajra", "oM hUM"].join("\r\n"));
  const one = I.checkInput("namo buddha\n" + SL1, "iast"); // the plain line needs no rewriting
  assert.deepStrictEqual(one.actions.map((a) => a.text), ["namo buddha\noṃ maṇipadme hūṃ"]);
}
// The other scheme inside a line that also has IAST letters; plain words there are IAST and no evidence.
assert.strictEqual(action("oṃ maRipadme hūṃ", "hk").text || action("oṃ maRipadme hūṃ", "hk").source, "slp1");
assert.ok(I.checkInput("namo buddha bodhi hūṃ", "slp1").text.includes("已按 IAST 转写"));
assert.ok(!I.checkInput("oṃ namo buddha maRipadme hūṃ", "iast").text.includes("buddha")); // "buddha" is IAST here
assert.deepStrictEqual(I.schemeEvidence("oṃ namo buddha maNi maRipadme hūṃ"), { hk: ["maNi"], slp1: ["maRipadme"] });
// No whole-text switch while another line has words of the scheme in use, though it reads alike in both.
assert.strictEqual(action(SL1 + "\nbuddha", "hk").text, "oṃ maṇipadme hūṃ\nbuddha");
assert.strictEqual(action("kfta", "hk").source, "slp1");
assert.ok(I.checkInput("kfta", "hk").text.includes("HK 没有字母 f"));
assert.deepStrictEqual(["oM maNipadme hUM", "[HK] oM maRi", "mama Sata", "oM hUM"].map(I.lineLean), ["hk", "slp1", "", "any"]);
for (const t of ["The Heart Sutra, text of the edition", "OpenOffice", "iPhone", "iPad", "eBay", "workflow"]) assert.ok(!I.looksAscii(t), t);

assert.ok(I.checkInput("हूं ā", "devanagari") && I.checkInput("\u{115AE}\u{115B3}\u{115BD}ṃ", "siddham"));
assert.strictEqual(I.checkInput("हूं see p. 3", "devanagari"), null);

// IAST pasted while HK / SLP1 is selected: capitals at the head of a word carry no value.
for (const t of ["Namo bhagavatyai āryaprajñāpāramitāyai ||", "Mahāmudrā", "Tārā", "Avalokiteśvara", "Sukhāvatī", "Dharmakāya",
  "Guhyasamāja", "Ārya Tārā", "Om maṇipadme Hum", "Śrī Vajrapāṇi", "OṂ MAṆIPADME HŪṂ", "OṂ VAJRA HŪṂ", "Maha\u0304mudra\u0304"])
  for (const s of ["hk", "slp1"]) {
    const want = T.convertAll(t.normalize("NFC"), "iast", {});
    assert.deepStrictEqual(I.convertForPage(t, s, {}), want, t + " " + s);
    assert.ok(I.checkInput(t, s).text.includes("已按 IAST 转写"), t);
    if (s === "hk") assert.strictEqual(I.hkToIast(t), want.iast);
  }
// Both kinds side by side: each word is read in its own spelling.
for (const [t, want] of [["Mahāmudrā hUM", "mahāmudrā hūṃ"], ["oṃ AH hūṃ", "oṃ āḥ hūṃ"], ["hUṃ", "hūṃ"], ["kRṣNa", "kṛṣṇa"],
  ["zrī", "śrī"], ["Tārā zUnyatA", "tārā śūnyatā"]])
  assert.strictEqual(I.convertForPage(t, "hk", {}).iast, want, t);

// How a line is read depends on that line alone: adding lines never changes the ones already there.
const NAMO = "Namo bhagavatyai āryaprajñāpāramitāyai ||";
const LIGHT = "oṃ amogha vairocana mahāmudrā maṇipadma jvala pravarttaya hūṃ ||";
const SAMPLE = [NAMO, LIGHT, "oM maNipadme hUM", "hUM", "hūṃ", "a A i I u U", "A vi ra hUM khaM", "Arya", "Atha khalu", "Gate gate", "amogha vairocana",
  "oṃ vairocana hUM", "A hūṃ", "Arya hūṃ", "NamaH", "vAk. tat", "tato 'GguSTha", "'ham", "光明真言", "1. oṃ", "見T18p0188c17、", "maRipadme hUM", "BagavAn", ""];
for (const s of T.SUPPORTED_SCRIPTS)
  for (const a of SAMPLE) for (const b of SAMPLE) for (const sep of ["\n", "\r\n"]) {
    if (!a) continue;
    const [x, y, both] = [a, b, a + sep + b].map((t) => I.convertForPage(t, s, {}));
    for (const k of T.SUPPORTED_SCRIPTS) assert.strictEqual(both[k], x[k] + sep + y[k], [s, k, a, b].join(" / "));
  }
// HK / SLP1 text without IAST letters goes through the engine untouched, passages in backquotes included.
{
  const bits = ["a", "A", "hUM", "ai", "gh", "N", "Arya", "Atha", "~", "R", "`", "`x\ny`", "光", "1", ".", "||", "'", " ", " ", "\n", "\r\n", "T18n0861", "z", "~"];
  let x = 3;
  for (let k = 0; k < 20000; k++) {
    let t = "x";
    for (let i = 0; i < 10; i++) t += bits[(x = (x * 16807) % 2147483647) % bits.length];
    for (const s of ["hk", "slp1"]) assert.deepStrictEqual(I.convertForPage(t, s, {}), T.convertAll(t, s, {}), t);
  }
}

// Page 1 and page 2 readings of one line: [text, scheme chosen, scheme on the line itself ([HK])].
for (const [t, page, tagged] of [
  ["A", "ā", "ā"], ["A hUM", "ā hūṃ", "ā hūṃ"], ["A hūṃ", "a hūṃ", "ā hūṃ"], ["A vi ra hūṃ khaṃ", "a vi ra hūṃ khaṃ", "ā vi ra hūṃ khaṃ"], ["oṃ A hUM", "oṃ ā hūṃ", "oṃ ā hūṃ"], ["Arya hUM", "ārya hūṃ", "ārya hūṃ"], ["Arya hūṃ", "ārya hūṃ", "ārya hūṃ"],
  ["oṃ Aḥ hūṃ", "oṃ aḥ hūṃ", "oṃ āḥ hūṃ"], ["Rddhi rūpaṃ", "ṛddhi rūpaṃ", "ṛddhi rūpaṃ"], ["Atmā", "ātmā", "ātmā"], ["U~ ṃ", "ūm̐ ṃ", "ūm̐ ṃ"],
  [NAMO, NAMO.toLowerCase(), NAMO.toLowerCase()], ["Tārā Rūpaṃ", "tārā rūpaṃ", "tārā rūpaṃ"], ["Na ca rūpaṃ", "na ca rūpaṃ", "na ca rūpaṃ"],
  ["Sa ca rūpaṃ", "sa ca rūpaṃ", "sa ca rūpaṃ"], ["Tatra rūpaṃ", "tatra rūpaṃ", "tatra rūpaṃ"], ["Akāro mukhaṃ", "akāro mukhaṃ", "akāro mukhaṃ"],
  ["Atha khalu bhagavān", "atha khalu bhagavān", "ātha khalu bhagavān"], ["Iti buddhaḥ", "iti buddhaḥ", "īti buddhaḥ"],
]) {
  assert.strictEqual(I.convertForPage(t, "hk", {}).iast, page, t);
  assert.strictEqual(I.hkToIast(t), page, t);
  assert.strictEqual(I.hkToIast(t, true), tagged, "[HK] " + t);
  assert.strictEqual(D.parseCollationText("[HK] " + t, { hkToIast: I.hkToIast })[0].lines.pop().text, tagged, "[HK] " + t);
}
assert.strictEqual(I.convertForPage("oṃ amogha vairocana hUM", "slp1", {}).iast, "oṃ amogha vairocana hūṃ");

// A word with two readings always gets a notice; either button settles it, and the notice is then gone.
for (const [t, s, own, iast] of [["oṃ A hUM", "hk", "oṃ ā hūṃ", "oṃ a hūṃ"], ["Arya hūṃ", "hk", "ārya hūṃ", "arya hūṃ"],
  ["oṃ Aḥ hūṃ\noM vajra hUM", "hk", "oṃ āḥ hūṃ\noṃ vajra hūṃ", "oṃ aḥ hūṃ\noṃ vajra hūṃ"], ["Arya hūṃ", "slp1", "ārya hūṃ", "arya hūṃ"]]) {
  const n = I.checkInput(t, s);
  assert.ok(n.text.includes("两种读法"), n.text);
  [own, iast].forEach((want, i) => {
    assert.strictEqual(I.convertForPage(n.actions[i].text, s, {}).iast, want, t);
    assert.ok(!(I.checkInput(n.actions[i].text, s) || { text: "" }).text.includes("两种读法"), n.actions[i].text);
  });
}
for (const [t, own] of [["Atha khalu bhagavān", "ātha khalu bhagavān"], ["A hūṃ", "ā hūṃ"], ["A vi ra hūṃ khaṃ", "ā vi ra hūṃ khaṃ"]]) {
  const n = I.checkInput(t, "hk"); // all IAST: the switch comes first
  assert.ok(n.level === "info" && n.text.includes("两种读法") && n.actions[0].source === "iast" && I.convertForPage(n.actions[1].text, "hk", {}).iast === own, t);
}
// The offer to switch to IAST appears only where no line is HK / SLP1.
const offersIast = (t, s) => I.checkInput(t, s).actions.some((a) => a.source === "iast");
assert.ok(offersIast(NAMO, "hk") && offersIast(LIGHT, "slp1") && offersIast("Atha khalu\n" + NAMO, "hk") && offersIast("amogha vairocana\nhūṃ", "slp1"));
for (const t of [NAMO + "\noM maNipadme hUM", "a A i I u U\nhūṃ", "hūṃ\nArya", "oṃ vairocana hUM"]) assert.ok(!offersIast(t, "hk"), t);
assert.ok(!/各栏结果一致/.test(I.checkInput(LIGHT + "\nhUM", "slp1").text));
assert.ok(I.needsIastMode("Atha khalu\n" + NAMO, "hk") && I.needsIastMode("amogha vairocana\nhūṃ", "slp1"));
for (const t of [NAMO, "Arya\nhūṃ", "hūṃ\nhUM", "Atha khalu", "a vi ra\nhūṃ"]) assert.ok(!I.needsIastMode(t, "hk"), t);
assert.strictEqual(action("oM\nNamo buddhAya\nTārā", "hk").text, "oM\nnamo buddhAya\nTārā");
assert.strictEqual(action("amogha vairocana", "slp1").text, "amoGa vErocana");
assert.strictEqual(I.checkInput("oM maRipadme hUM", "slp1"), null);
for (const t of ["हूं hUM", "हूं hum"]) assert.ok(I.checkInput(t, "devanagari"), t);
assert.ok(I.checkInput("\u{115AE}\u{115B3}\u{115BD} hUM", "siddham"));
assert.strictEqual(I.checkInput("हूं T18n0861 `hUM` https://a.b/hUM", "devanagari"), null);

// Sentence-case capitals in HK / SLP1 are pointed out; words that do begin with ā ī ū ṛ ṭ ḍ ṣ are not.
for (const [t, s, want] of [["Ratnasambhava", "hk", "ratnasambhava"], ["Namo AmitAbhAya", "hk", "namo amitAbhAya"], ["Sarva", "hk", "sarva"],
  ["Svaha", "hk", "svaha"], ["DhAraNI", "hk", "dhAraNI"], ["Tryambaka", "hk", "tryambaka"], ["Namo buddhAya", "slp1", "namo buddhAya"]])
  assert.strictEqual(action(t, s).text, want, t);
for (const t of ["Arya Izvara Urdhva Atman", "RSi Rta Rddhi", "SaT SaDakSara SoDaza SaNmukha SThIvana SaM", "TIkA ThaM DAkinI Damaru DAka", "tato 'GguSTha", "Ga Ja Na GaM"])
  assert.strictEqual(I.checkInput(t, "hk"), null, t);

// Outputs keep step line by line; the opening sign stands before the first Siddham letter.
const SIGN = T.SIDDHAM_SIGN_INVOCATION;
const A = "\u{11580}";
for (const [t, s, want] of [
  [SIGN + "\n" + A, "siddham", [[SIGN + " " + A, true]]],
  ["\u200c\noṃ", "iast", [[SIGN + " \u{1158C}\u{115BD}", true]]],
  ["1. 光明真言\r\na\r\n\r\na", "iast", [["1. 光明真言", false], [SIGN + " " + A, true], ["", false], [A, true]]],
  ["光明真言：a", "iast", [["光明真言：" + SIGN + " " + A, true]]],
  [SIGN + " a", "iast", [[SIGN + " " + A, true]]],
  ["吽", "iast", [["吽", false]]],
  ["a\n||\n光明 ||", "iast", [[SIGN + " " + A, true], ["\u{115C3}", true], ["光明 \u{115C3}", false]]],
])
  assert.deepStrictEqual(I.outputLines(I.convertForPage(t, s, { prependSiddhamSign: true })).map((l) => [l.siddham, l.sanskrit]), want, t);
{
  const bits = ["a", "hUM", "ṃ", "光", "1", ".", "||", "'", " ", "\n", "\r\n", "\r", "\t", "\u200c", "\ufeff", SIGN, A, "अ", "`", "T18n0861", "M"];
  let x = 11;
  for (let k = 0; k < 20000; k++) {
    let t = "";
    for (let i = 0; i < 9; i++) t += bits[(x = (x * 16807) % 2147483647) % bits.length];
    for (const s of T.SUPPORTED_SCRIPTS)
      for (const l of I.outputLines(I.convertForPage(t, s, { prependSiddhamSign: k % 2 === 0 })))
        assert.ok([l.siddham, l.devanagari, l.iast].every((v) => typeof v === "string"));
  }
}

// Line breaks fall only between complete written units.
const ctx = { measureText: (t) => ({ width: Array.from(t).length * 10 }) };
const startsMark = /^[\p{M}\u{115AF}-\u{115C9}।॥|]/u;
const endsVirama = /[\u{115BF}्]$/u;
const cons = ["k", "kh", "g", "ṅ", "c", "j", "ñ", "ṭ", "ṇ", "t", "dh", "n", "p", "bh", "m", "y", "r", "l", "v", "ś", "ṣ", "s", "h"];
let seed = 7;
const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
for (let k = 0; k < 3000; k++) {
  let s = "";
  for (let i = 0; i < 12; i++) {
    for (let c = rnd(4); c > 0; c--) s += cons[rnd(cons.length)];
    s += ["a", "ā", "i", "ī", "u", "ū", "ṛ", "e", "ai", "o", "au"][rnd(11)] + ["", "", "ṃ", "ḥ", "m̐"][rnd(5)] + (rnd(9) === 0 ? " || " : "");
  }
  for (const dst of ["siddham", "devanagari", "iast"]) {
    const text = T.convertScript(s, "iast", dst);
    assert.strictEqual(C.splitBreakUnits(text).join(""), text);
    const lines = C.wrapTextLine(ctx, text, 90 + rnd(120));
    assert.strictEqual(lines.join("").replace(/\s/g, ""), text.replace(/\s/g, ""));
    for (const ln of lines.slice(1)) assert.ok(!startsMark.test(ln), JSON.stringify([text, ln]));
    for (const ln of lines.slice(0, -1)) assert.ok(!endsVirama.test(ln), JSON.stringify([text, ln]));
  }
}

// Word paste fragment: inline, font name present, no language tag, text escaped.
const frag = D.buildWordPasteFragment("\u{11580}\u{115BD}\n<b>");
assert.ok(frag.includes("Noto Sans Siddham") && frag.includes("<br>") && frag.includes("&lt;b&gt;") && !/lang=|<p|<div/.test(frag));

// Lecture lines.
const tracks = (t, mode) => D.parseCollationText(t, { romanInputScript: mode || "iast" }).map((b) => b.lines.map((l) => l.track).join("+")).join("/");
assert.strictEqual(tracks("[HK] hUM"), "siddham+devanagari+iast");
assert.strictEqual(tracks("[IAST] vajra"), "siddham+devanagari+iast");
assert.strictEqual(tracks("The Heart Sutra", "hk"), "chinese");
assert.ok(D.isUntaggedLatinLine("vajra") && !D.isUntaggedLatinLine("The Heart Sutra") && !D.isUntaggedLatinLine("[IAST] vajra"));
assert.strictEqual(tracks("siddhaM hAlAhalaM", "hk"), "siddham+devanagari+iast");
for (const [t, mode, want] of [
  ["oM maNipadme hUM", "iast", "hk"], ["a vi ra hUM khaM", "iast", "hk"], ["hUM", "iast", "hk"], ["tadyathA gate gate pAragate", "iast", "hk"],
  ["siddhaM hAlAhalaM natvA", "iast", "hk"], ["[IAST] oM maNipadme hUM", "iast", "hk"], ["[IAST] hUM", "hk", "hk"],
  ["vajra", "iast", "plain"], ["gate gate", "iast", "plain"], ["Namo ratnatrayAya", "hk", "capitals"], ["[HK] Namo buddhAya", "iast", "capitals"],
  ["oṃ maṇipadme hūṃ", "iast", ""], ["[HK] hUM", "iast", ""], ["Namo bhagavatyai āryaprajñāpāramitāyai ||", "hk", ""],
  ["[HK] A hūṃ", "iast", "doubts"], ["[HK] Arya hūṃ", "iast", "doubts"], ["[HK] Atha khalu bhagavān", "iast", "doubts"], ["Atha khalu bhagavān", "hk", "doubts"],
  ["oM maRipadme hUM", "iast", "hk"], ["[HK] oM maRipadme hUM", "iast", "slp1"], ["oM maRipadme hUM ||", "hk", "slp1"],
  ["[HK] Arya hUM", "iast", ""], ["[HK] A", "hk", ""], ["[HK] ā hūṃ", "iast", ""],
  ["The Heart Sutra", "iast", ""], ["The Heart Sutra", "hk", ""], ["# hUM", "iast", ""], ["揭帝 hUM", "iast", ""], ["> hUM", "iast", ""],
]) {
  const r = I.checkLectureLines(t, mode, D);
  assert.strictEqual(Object.keys(r).filter((k) => r[k].length).join(), want, t + " / " + mode);
}
assert.strictEqual(I.tagLine("[IAST] hUM", "HK"), "[HK] hUM");

// The lines that are checked are the lines that are converted, whatever stands before or around the words. Without a notice
// every row of the lecture has the right text, so it has no Latin letters between the aksharas either.
const kindsOf = (t, mode) => {
  const r = I.checkLectureLines(t, mode, D);
  return Object.keys(r).filter((k) => r[k].length).join();
};
const rowsOf = (iast) => [T.convertScript(iast, "iast", "siddham"), T.convertScript(iast, "iast", "devanagari"), iast];
const lectureRows = (t, mode) => [].concat(...D.parseCollationText(t, { romanInputScript: mode, hkToIast: I.hkToIast }).map((b) => b.lines.map((l) => l.text)));
{
  const words = [["phaT", "Paw", "phaṭ"], ["zAnti", "SAnti", "śānti"], ["kRSNa", "kfzRa", "kṛṣṇa"], ["maNDala", "maRqala", "maṇḍala"],
    ["ziva", "Siva", "śiva"], ["bhavati", "Bavati", "bhavati"], ["maNipadme", "maRipadme", "maṇipadme"], ["phala", "Pala", "phala"], ["dharma", "Darma", "dharma"]];
  const ends = ["", " |", " ||", " \uff5c", " \uff5c\uff5c", " \u0964", " \u0965", " \u{115C2}", " \u{115C3}"];
  // A name in full width or with some letter of it in full width, as a Chinese IME may leave it
  const wide = (t, at) => Array.from(t, (c, i) => (/[A-Za-z]/.test(c) && (at < 0 || i === at) ? String.fromCharCode(c.charCodeAt(0) + 0xfee0) : c)).join("");
  const widths = (w) => [w, wide(w, -1), ...Array.from(w, (_c, i) => wide(w, i)).filter((x) => x !== w)];
  const level = (rows) => rows.map((x) => I.normalizeRomanWidth(x).replace("\u2019", "'"));
  const isQuiet = (t, mode) => ["", "plain"].includes(kindsOf(t, mode));
  {
    let quiet = 0, asked = 0, left = 0;
    const judge = (t, mode, right) => {
      if (!isQuiet(t, mode)) return asked++;
      quiet++;
      const rows = lectureRows(t, mode);
      if (rows.length === 1 && rows[0] === t) return left++; // not converted: it stands as it was written
      assert.deepStrictEqual(level(rows), level(rowsOf(right)), "wrong without a notice: " + JSON.stringify([t, mode]));
    };
    for (const end of ends)
      for (const mode of ["iast", "hk"])
        for (const tag of ["", "[IAST] ", "[HK] "])
          for (const [hk, slp1, iast] of words) {
            const right = (x) => (x + end).trim();
            for (const w of [hk, slp1, iast].filter((x) => x !== "Siva")) for (const x of widths(w)) judge(tag + x + end, mode, right(iast));
            for (const [hk2, slp2, iast2] of words) {
              if ([slp1, slp2].includes("Siva")) continue;
              judge(tag + hk + " " + slp2 + end, mode, right(iast + " " + iast2));
              judge(tag + slp1 + " " + hk2 + end, mode, right(iast + " " + iast2));
            }
          }
    assert.ok(quiet > 2000 && asked > 5000 && left > 50, [quiet, asked, left].join());
  }
  const forms = ["@ ||", "(@) ||", "1. @ ||", "12) @ ||", "[1] @ ||", "[2a] @ ||", "\"@\" ||", "'@ ||", "\u2019@ ||", "- @ ||", "* @ ||", "\u2022 @ ||", "+ @ ||",
    "|| @ ||", "| @ |", "\u0965 @ ||", "\u0964 @ ||", "\u3000(@) ||", "\t1. @ ||", "... @ ||", "= @ ||", "& @ ||", "/ @ /||", "@ || 1 ||", "@ (1) ||"];
  let checked = 0, quiet = 0;
  for (const form of forms)
    for (const [hk, slp1, iast] of words)
      for (const [written, scheme] of [[hk, "hk"], [slp1, "slp1"], [iast, "iast"]])
        for (const mode of ["iast", "hk"])
          for (const tag of ["", "[IAST] ", "[HK] "])
            for (const before of ["", "[HK] phaT ||\n", "[IAST] phaṭ ||\n\n"]) {
              const t = before + tag + form.replace("@", written);
              // HK lines come out with one form of the bars and the avagraha; that is no matter of reading
              const want = level((before ? rowsOf("phaṭ ||") : []).concat(rowsOf(form.replace("@", iast).trim())));
              const got = level(lectureRows(t, mode));
              checked++;
              if (["", "plain"].includes(kindsOf(t, mode))) {
                quiet++;
                if (scheme === "slp1" && written === "Siva") continue; // Siva may be a name; SLP1 writes no aspirate there
                assert.deepStrictEqual(got, want, "wrong without a notice: " + JSON.stringify([t, mode]));
              }
            }
  assert.ok(quiet > 4000 && checked - quiet > 4000, [checked, quiet].join());
}
for (const [t, mode, want] of [
  ["(Paw) ||", "iast", "hk"], ["1. Paw ||", "iast", "hk"], ["1. oM maNipadme hUM ||", "iast", "hk"], ["[HK] phaT ||\n1. Paw ||", "iast", "hk"],
  ["1. phaT Paw ||", "iast", "mixed"], ["(oM maRipadme hUM) ||", "hk", "slp1"], ["(Namo ratnatrayAya) ||", "hk", "capitals"], ["1. [x] ||", "iast", "left"],
  ["1. kSa hUM", "iast", "hk"], ["(kSa hUM)", "iast", "hk"], ["[1] kSa hUM", "iast", "hk"], ["kSa \u0965", "iast", "hk"], ["1. vajra", "iast", "plain"],
  ["1. oṃ maṇipadme hūṃ ||", "iast", ""], ["(1) bodhisattva ||", "iast", ""], ["1. The Heart Sutra", "iast", ""], ["# (Paw) ||", "iast", ""],
  ["> 1. Paw ||", "iast", ""], ["1. 唵 Paw ||", "iast", ""], ["[ZH] 1. Paw ||", "iast", ""], ["1. `Paw` ||", "iast", ""], ["---", "iast", ""], ["12.", "iast", ""],
  ["(T08n0251, p. 848)", "iast", ""], ["https://zA.example/Paw", "iast", ""], ["", "iast", ""],
])
  assert.strictEqual(kindsOf(t, mode), want, t + " / " + mode);
// Names and English are not taken for SLP1 because of a capital at their head. In a line that is set as Sanskrit, or beside
// other SLP1 words, such a word is asked about after all, also once a plain line has been tagged.
for (const t of ["Palace", "Crystal Palace", "1. Crystal Palace", "Pali", "Pali Text Society", "Palm", "Pala", "Gordon", "Binder", "Danube", "Cedar", "Kalu", "Tarzan", "Phalanx",
  "Earthwork", "Frozen", "Modernized", "Pawn", "Dozen", "Jaw", "Zurich 1999", "Kazakhstan", "zucchini", "Anesthetized", "MSc", "Valdez"])
  for (const mode of ["iast", "hk"]) {
    // With HK selected a capital that has a value there is asked about, for a name as well: G is ṅ
    const hasValue = mode === "hk" && /(?<![A-Za-z])[GJTD]/.test(t);
    assert.ok(["", "plain", ...(mode === "hk" ? ["capitals", "doubts"] : []), ...(hasValue ? ["slp1"] : [])].includes(kindsOf(t, mode)), t + " / " + mode + ": " + kindsOf(t, mode));
    // Page 1 converts everything, so it does name letters that IAST lacks (z, w, x, f)
    if (!/[zwxf]/i.test(t)) assert.ok(hasValue || !((I.checkInput(t, mode) || {}).actions || []).some((a) => /^(hk|slp1)$/.test(a.source)), t + " / " + mode);
  }
for (const t of ["Gordon", "Danube", "Darma"]) {
  const name = I.convertForPage(t, "hk", {}).iast;
  assert.ok(/^[ṅḍ]/.test(name) && I.checkInput(t, "hk").text.includes(name), t); // what the capital has made of it is shown
  assert.strictEqual(kindsOf(t, "hk"), "slp1", t);
  assert.ok(I.mayBeName(t, "hk", D) && !I.mayBeName(t + " maRi", "hk", D), t);
}
for (const [t, want] of [["Pala ||", "hk"], [I.tagLine("Pala", "IAST"), "hk"], ["Pala maRi", "hk"], ["Pala maNi", "hk"], ["Pala maNi ||", "mixed"], ["Pāli Pala ||", ""]]) assert.strictEqual(kindsOf(t, "iast"), want, t);
// Beside an HK word it is a mixture where the line is known to be Sanskrit; elsewhere it may be a name
assert.deepStrictEqual(["Pala maNi ||", "Pala maNi"].map((t) => I.schemeEvidence(t)), [{ hk: ["maNi"], slp1: ["Pala"] }, { hk: ["maNi"], slp1: [] }]);
assert.deepStrictEqual([I.schemeEvidence("Pala"), I.schemeEvidence("Pala", true)], [{ hk: [], slp1: [] }, { hk: [], slp1: ["Pala"] }]);
for (const t of ["Paw", "Bavati", "ziva", "praviSati", "BAvayet"]) assert.ok(I.isMisreadAsIast(t) && kindsOf(t, "iast") === "hk", t);
// Full-width letters and daṇḍas are checked and converted in their ordinary form, in lines that are converted; others stay as written
for (const [t, mode, want] of [
  ["[IAST] vajｒa ||", "iast", ["𑖪𑖕𑖿𑖨 𑗃", "वज्र ॥", "vajra ||"]], ["[ＨＫ] hＵM \u0965", "iast", ["𑖮𑖳𑖽 𑗃", "हूं ॥", "hūṃ ||"]], ["vajra \u{115C3}", "hk", ["𑖪𑖕𑖿𑖨 𑗃", "वज्र ॥", "vajra ||"]],
  ["ＡＢＣ", "iast", ["ＡＢＣ"]], ["[ZH] ｖａ ॥", "iast", ["ｖａ ॥"]], ["नमः ॥", "iast", ["नमः ॥"]], ["南无ＡＢ", "iast", ["南无ＡＢ"]],
  ["[IAST] `ｒ` vajra", "iast", ["`ｒ` 𑖪𑖕𑖿𑖨", "`ｒ` वज्र", "`ｒ` vajra"]],
]) {
  assert.deepStrictEqual(lectureRows(t, mode), want, t);
  assert.ok(["", "plain"].includes(kindsOf(t, mode)), t);
}
assert.strictEqual(kindsOf("[HK] maＲi ||", "iast"), "slp1");
assert.strictEqual(I.lowerLineCapitals("[HK] Ｎamo buddhAya"), "[HK] namo buddhAya");
// Cased letters of other alphabets are named: U+0430 is Cyrillic. Han characters may stand in a line.
for (const t of ["[IAST] v\u0430jra ||", "[HK] v\u0430jra ||", "v\u0430jra ||", "[IAST] \u{1d41a} ||"]) assert.strictEqual(kindsOf(t, "iast"), "left", t);
assert.strictEqual(kindsOf("[IAST] vajra 金刚 ||", "iast"), "");
// A notice about the spelling also names the letters that would stay if the line is left as it is
assert.ok(I.describeLettersLeft(["[IAST] kSa gaxa ||", "ziva ||"], "iast", D).includes("IAST 没有字母 x z"));
assert.ok(I.describeMixedLine("[HK] ziva Paw ||", "iast", D).includes("HK 没有字母 w"));
for (const t of ["[HK] Vajra ||", "gaxa", "[IAST] kSa ||"]) assert.strictEqual(I.describeLettersLeft([t], "iast", D), "", t); // V comes out as v, prose is not converted
assert.ok(I.checkInput("kSa gaxa", "iast").text.includes("没有字母 x"));
// Z has no value in HK or SLP1, so both read these words alike
for (const t of ["Ziva", "Zabda ||", "oṃ Ziva"]) assert.ok(/「Z[a-z]+」像是普通键盘（HK）写法.*没有字母 Z/.test(I.checkInput(t, "iast").text), t);
// No text makes a check fail, and no letters stay among the aksharas without a notice
{
  const bits = [..."aAiIuUfFxXeEoOkKgGNcCjJYwWqQRtTdDnpPbBmyrlLvSzshMHVZ", "dh", "Z", "ziv", "Dar", "maR", "maN", "ṇ", "ā", "ṃ", "ｒ", "Ｒ", "\u0430", "ł", "\u0301", "~",
    " ", " ", " ", " ||", " \u0965", "|", "1", ".", "`", "金", "[HK] ", "[IAST] ", "\n"];
  let x = 29, seen = {}, silent = 0;
  for (let k = 0; k < 60000; k++) {
    let t = ["", "", "[HK] ", "[IAST] "][k % 4];
    for (let i = 0; i < 2 + (k % 9); i++) t += bits[(x = (x * 16807) % 2147483647) % bits.length];
    for (const s of ["iast", "hk", "slp1", "siddham"]) I.checkInput(t, s);
    for (const mode of ["iast", "hk"]) {
      const r = I.checkLectureLines(t, mode, D);
      const lines = t.split("\n");
      for (const kind of Object.keys(r)) if (r[kind].length) seen[kind] = (seen[kind] || 0) + 1;
      for (const i of r.mixed) assert.ok(I.describeMixedLine(lines[i], mode, D).includes("分成两行"));
      for (const i of r.slp1) assert.ok(I.asciiReadings(I.lineBody(lines[i]), I.isSetAsSanskrit(lines[i], mode, D)), JSON.stringify([lines[i], mode])); // ui.js shows both
      if (r.doubts.length) I.describeLectureDoubts(r.doubts.map((i) => lines[i]));
      const named = new Set([].concat(...["mixed", "hk", "slp1", "left", "doubts", "capitals"].map((kind) => r[kind])));
      lines.forEach((ln, i) => {
        if (named.has(i)) return;
        silent++;
        const rows = D.parseCollationText(ln, { romanInputScript: mode, hkToIast: I.hkToIast }).flatMap((b) => b.lines);
        for (const row of rows) {
          if ((row.track !== "siddham" && row.track !== "devanagari") || rows.length === 1) continue;
          const plain = T.splitProtected(row.text).map((p) => (p.isProtected ? " " : p.text)).join("");
          assert.ok(!/[\p{Script=Latin}\p{Lu}\p{Ll}]/u.test(plain), "letters without a notice: " + JSON.stringify([ln, mode, row.text]));
        }
      });
    }
  }
  assert.ok(silent > 20000 && ["mixed", "hk", "slp1", "left", "doubts", "capitals", "plain"].every((kind) => seen[kind] > 50), JSON.stringify([silent, seen]));
}
// Letters are named for the scheme the line is read in: x is ḷ in SLP1
assert.deepStrictEqual([I.lettersLeftInLine("[IAST] kxpta ||", "hk"), I.lineScheme("[IAST] kxpta ||", "hk"), T.convertScript("kxpta", "slp1", "iast")], [["x"], "iast", "kḷpta"]);
// Only the two tags are taken off: [1] belongs to the text
assert.deepStrictEqual(["[1] kSa ||", "[HK] [1] kSa ||", " [iast] kSa"].map(I.lineBody), ["[1] kSa ||", "[1] kSa ||", "kSa"]);
assert.strictEqual(I.slp1LineToIast("[HK] " + LIGHT_SLP1 + " ||"), "[IAST] oṃ amogha vairocana mahāmudrā maṇipadma jvala pravarttaya hūṃ ||");
assert.strictEqual(I.lowerLineCapitals("[HK] Namo buddhAya"), "[HK] namo buddhAya");
assert.deepStrictEqual(["own", "iast"].map((k) => I.settleLectureLine("[HK] A hūṃ", k)), ["[HK] ā hūṃ", "[HK] a hūṃ"]);
assert.deepStrictEqual(I.checkLectureLines("Atha khalu ||\nhūṃ ||", "hk", D).doubts, [0]); // beside an IAST line
assert.deepStrictEqual(I.checkLectureLines("Atha khalu ||\nhUM ||", "hk", D).doubts, []);

// HK, SLP1 and IAST lines together, in every page mode: as long as words of two kinds stand in the text no button reads all of it in one
// scheme, and whichever way through the buttons is taken, every line ends up right or is still asked about.
{
  const words = ["phaṭ", "prajñā", "śānti", "kṛṣṇa", "maṇḍala", "bhavati", "svabhāva", "guṇa", "ghaṇṭā", "puruṣa"];
  const in_ = (w, s) => T.convertScript(w, "iast", s);
  const todo = [];
  words.forEach((a, i) => {
    const c = words[(i + 3) % words.length], d = words[(i + 5) % words.length];
    for (const lines of [[[a, "hk"], [c, "slp1"]], [[c, "slp1"], [a, "hk"], [d, "iast"]], [[a, "hk"], [a, "slp1"]], [[d, "iast"], [a, "slp1"]]])
      for (const mode of ["iast", "hk", "slp1", "siddham"]) todo.push([lines.map(([w, s]) => in_(w, s) + " ||").join("\n"), mode, lines.map(([w]) => w + " ||").join("\n")]);
  });
  const seen = new Set();
  let stopped = 0;
  while (todo.length) {
    const [text, mode, right] = todo.pop();
    if (seen.has(mode + text)) continue;
    seen.add(mode + text);
    const note = I.checkInput(text, mode);
    const actions = (note && note.actions) || [];
    const ev = text.split("\n").map((ln) => I.schemeEvidence(ln));
    if (ev.some((e) => e.hk.length) && ev.some((e) => e.slp1.length)) assert.ok(!actions.some((a) => a.source), "reads all in one scheme: " + JSON.stringify([text, mode]));
    if (!note && mode !== "siddham") {
      stopped++;
      assert.strictEqual(I.convertForPage(text, mode, {}).iast, right, "wrong without a notice: " + JSON.stringify([text, mode]));
    }
    for (const a of actions) {
      const read = /：([^（]*)/.exec(a.label);
      if (read && !right.includes(read[1].replace(" ||", "").trim())) continue; // the reader sees on the button that this is not the word
      todo.push([a.text === undefined ? text : a.text, a.source || mode, right]);
    }
  }
  assert.ok(seen.size > 250 && stopped > 30, [seen.size, stopped].join());
}

// The compatibility setting is written with and without an embedded font.
// Spaces joined over: a word-final consonant is written in one akṣara with the next word, in Siddham only.
const JOIN_TEXT = "namo bhagavat uṣṇīṣa oṃ ruru sphur jvala tiṣṭha";
const JOIN_APART = "𑖡𑖦𑖺 𑖥𑖐𑖪𑖝𑖿 𑖄𑖬𑖿𑖜𑖱𑖬 𑖌𑖽 𑖨𑖲𑖨𑖲 𑖭𑖿𑖣𑖲𑖨𑖿 𑖕𑖿𑖪𑖩 𑖝𑖰𑖬𑖿𑖙";
const JOIN_DONE = "𑖡𑖦𑖺 𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬 𑖌𑖽 𑖨𑖲𑖨𑖲 𑖭𑖿𑖣𑖲𑖨𑖿𑖕𑖿𑖪𑖩 𑖝𑖰𑖬𑖿𑖙";
{
  const join = (t, src = "iast", dst = "siddham") => T.convertScript(t, src, dst, { joinSpaces: true });
  const plain = (t, src = "iast", dst = "siddham") => T.convertScript(t, src, dst);
  assert.strictEqual(plain(JOIN_TEXT), JOIN_APART); // without the option: as every version before
  assert.strictEqual(T.convertScript(JOIN_TEXT, "iast", "siddham", { joinSpaces: false }), JOIN_APART);
  assert.strictEqual(join(JOIN_TEXT), JOIN_DONE);
  assert.strictEqual(join("bhagavat uṣṇīṣa"), "𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬"); // tu
  assert.strictEqual(join("sphur jvala"), "𑖭𑖿𑖣𑖲𑖨𑖿𑖕𑖿𑖪𑖩"); // rjva
  assert.strictEqual(join("tat hūṃ"), "𑖝𑖝𑖿𑖮𑖳𑖽"); // t + h, not th
  for (const t of ["oṃ ruru", "sarva artha", "namaḥ samanta", "hūṃ phaṭ", "bhagavat\nuṣṇīṣa", "bhagavat\r\nuṣṇīṣa", "bhagavat | uṣṇīṣa",
    "bhagavat || uṣṇīṣa", "bhagavat, uṣṇīṣa", "bhagavat (uṣṇīṣa)", "bhagavat 108", "bhagavat\tuṣṇīṣa", "bhagavat T08n0251 a", "bhagavat `uṣṇīṣa`",
    "bhagavat 吽 a", "bhagavat 'pi", "bhagavat ", " bhagavat"])
    assert.strictEqual(join(t), plain(t), JSON.stringify(t));
  for (const gap of ["  ", "\u00a0", "\u3000", " \u00a0\u3000"]) assert.strictEqual(join("bhagavat" + gap + "uṣṇīṣa"), join("bhagavat uṣṇīṣa"));
  for (const dst of ["iast", "devanagari", "hk", "slp1"]) assert.strictEqual(join(JOIN_TEXT, "iast", dst), plain(JOIN_TEXT, "iast", dst), dst);
  assert.strictEqual(join(JOIN_APART, "siddham"), JOIN_APART); // Siddham that was typed stays as its writer spaced it
  assert.strictEqual(join(plain(JOIN_TEXT, "iast", "devanagari"), "devanagari"), JOIN_DONE);
  const tokens = T.tokenize("tat u", "iast");
  assert.strictEqual(T.joinAcrossSpaces(tokens).length, tokens.length - 1);
  assert.strictEqual(tokens.length, 5); // the list handed in is left alone

  // On the page: all five columns from one text, and only the Siddham one differs.
  const off = I.convertForPage(JOIN_TEXT, "iast", {});
  const on = I.convertForPage(JOIN_TEXT, "iast", { joinSpaces: true });
  assert.deepStrictEqual([off.siddham, on.siddham], [JOIN_APART, JOIN_DONE]);
  for (const k of ["devanagari", "iast", "hk", "slp1"]) assert.strictEqual(on[k], off[k], k);
  assert.strictEqual(on.iast, JOIN_TEXT); // what was typed is shown as typed
  // HK and SLP1 are read line by line, IAST letters among them included; the opening sign still goes first.
  assert.strictEqual(I.convertForPage("namo bhagavat uSNISa oM ruru sphur jvala tiSTha", "hk", { joinSpaces: true }).siddham, JOIN_DONE);
  assert.strictEqual(I.convertForPage("namo Bagavat uzRIza oM ruru sPur jvala tizWa", "slp1", { joinSpaces: true }).siddham, JOIN_DONE);
  assert.strictEqual(I.convertForPage(JOIN_TEXT, "hk", { joinSpaces: true }).siddham, JOIN_DONE);
  assert.strictEqual(I.convertForPage("bhagavat uSNISa", "hk", { joinSpaces: true, prependSiddhamSign: true }).siddham, SIGN + " 𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬");
  assert.strictEqual(I.convertForPage(JOIN_APART, "siddham", { joinSpaces: true }).siddham, JOIN_APART);
  // Every line stays a line: picture, Word copy and export pair the columns by line number.
  const lines = I.convertForPage("bhagavat\nuṣṇīṣa tat sat\n\nphaṭ svāhā", "iast", { joinSpaces: true });
  assert.deepStrictEqual(lines.siddham.split("\n"), [plain("bhagavat"), plain("uṣṇīṣa tatsat"), "", plain("phaṭsvāhā")]);
  assert.deepStrictEqual(I.outputLines(lines).map((l) => l.iast), ["bhagavat", "uṣṇīṣa tat sat", "", "phaṭ svāhā"]);
  // The check of the input does not depend on the option.
  assert.strictEqual(I.checkInput(JOIN_TEXT, "iast"), null);

  // A lecture: only the Siddham row made here is joined; a row typed in Siddham stays.
  const rows = (t, o) => [].concat(...D.parseCollationText(t, o).map((b) => b.lines.map((l) => [l.track, l.text])));
  assert.deepStrictEqual(rows(JOIN_TEXT, {})[0], ["siddham", JOIN_APART]);
  assert.deepStrictEqual(rows(JOIN_TEXT, { joinSpaces: true })[0], ["siddham", JOIN_DONE]);
  assert.deepStrictEqual(rows(JOIN_TEXT, { joinSpaces: true }).slice(1), rows(JOIN_TEXT, {}).slice(1));
  assert.deepStrictEqual(rows("[SIDD] " + JOIN_APART + "\n" + JOIN_TEXT, { joinSpaces: true })[0], ["siddham", JOIN_APART]);
  assert.deepStrictEqual(rows("bhagavat uSNISa", { joinSpaces: true, romanInputScript: "hk", hkToIast: I.hkToIast })[0], ["siddham", "𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬"]);
  assert.deepStrictEqual(rows(JOIN_TEXT, { joinSpaces: true, prependSiddhamSign: true })[0], ["siddham", SIGN + " " + JOIN_DONE]);
}

(async () => {
  for (const font of [null, new Uint8Array(64)]) {
    const z = Buffer.from(await D.buildDocxBytes("oṃ", { siddhamFontBytes: font, embedSiddhamFont: Boolean(font) }));
    const names = []; // from the central directory
    for (let at = z.readUInt32LE(z.length - 6); z.readUInt32LE(at) === 0x02014b50; ) {
      const n = z.readUInt16LE(at + 28);
      names.push(z.toString("utf8", at + 46, at + 46 + n));
      at += 46 + n + z.readUInt16LE(at + 30) + z.readUInt16LE(at + 32);
    }
    assert.strictEqual(new Set(names).size, names.length, "a part is stored twice: " + names);
    assert.ok(names.includes("word/settings.xml"));
    assert.strictEqual(names.includes("word/fontTable.xml"), Boolean(font));
  }
  // The exported file reads HK lines the same way as the preview does.
  const { docxText } = await import("./browser/docx_text.mjs");
  const { sameRows } = await import("./browser/rows.mjs");
  const opts = { romanInputScript: "hk", hkToIast: I.hkToIast, title: "T" };
  const PRAJNA = ["𑖡𑖦𑖺 𑖥𑖐𑖪𑖝𑖿𑖧𑖹 𑖁𑖨𑖿𑖧𑖢𑖿𑖨𑖕𑖿𑖗𑖯𑖢𑖯𑖨𑖦𑖰𑖝𑖯𑖧𑖹 𑗃", "नमो भगवत्यै आर्यप्रज्ञापारमितायै ॥"];
  for (const [t, iast] of [["Namo bhagavatyai āryaprajñāpāramitāyai ||", "Namo"], ["[HK] Namo bhagavatyai āryaprajñāpāramitāyai ||", "Namo"],
    ["1. namo bhagavatyai AryaprajJApAramitAyai ||", "1. namo"]]) {
    const want = [...PRAJNA, "namo bhagavatyai āryaprajñāpāramitāyai ||"];
    if (iast.startsWith("1.")) ["1. ", "१. ", "1. "].forEach((n, i) => (want[i] = n + want[i]));
    const body = docxText(Buffer.from(await D.buildDocxBytes(t, opts))).split("\n");
    assert.deepStrictEqual([body[0], body.pop()], ["T", ""]);
    assert.ok(sameRows(body.slice(1), want), JSON.stringify([body, want]));
    assert.ok(sameRows(lectureRows(t, "hk"), want), JSON.stringify(lectureRows(t, "hk")));
  }
  // The exported file has the Siddham row as the preview shows it, joined or not.
  for (const [joinSpaces, want] of [[false, JOIN_APART], [true, JOIN_DONE]]) {
    const body = docxText(Buffer.from(await D.buildDocxBytes(JOIN_TEXT, { title: "T", joinSpaces }))).split("\n");
    assert.ok(body.includes(want) && body.includes(JOIN_DONE) === joinSpaces && body.includes(JOIN_TEXT), JSON.stringify(body));
  }
  console.log("PASS: page-only rules");
})();
