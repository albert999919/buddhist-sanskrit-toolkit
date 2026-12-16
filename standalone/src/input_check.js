/**
 * Input checks for the standalone page. Pure functions, no DOM.
 *
 * - keypad letters follow the selected input scheme (ū -> U in HK, ṃ -> M in HK / SLP1 ...)
 * - HK / SLP1 input is read line by line. How a line is read depends on that line and the chosen scheme only, so
 *   adding a line never changes the ones already there; IAST words inside it are read as IAST
 * - a capital at the head of a word may be a long vowel (HK "A") or just start a sentence. Where both are possible
 *   the page says how it was read and offers the other reading
 * - likely slips (wrong scheme selected, missing diacritics, capitals in HK) produce a notice with a
 *   one-click correction; the text itself is never changed without that click
 * - HK and SLP1 share most letters but not the sounds (R is ṛ in one, ṇ in the other). Where the two readings differ
 *   the notice offers both, each with its reading in IAST (same rules as scheme_check.py in the Python package)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./translit.js"));
  } else {
    root.BSTInputCheck = factory(root.BSTTranslit);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (T) {
  "use strict";

  const SCRIPT_LABEL = {
    iast: "IAST",
    hk: "HK（普通键盘）",
    devanagari: "天城体",
    siddham: "悉昙体",
    slp1: "SLP1",
  };

  const RE_DEVA = /[\u0904-\u0939\u0958-\u0961]/;
  const RE_SIDD = /[\u{11580}-\u{115AE}\u{115D8}-\u{115DB}]/u;
  const RE_LATIN = /\p{Script=Latin}/u;
  const RE_LEADING_BLANK = /^[\s\u200b-\u200d\u2060\ufeff]+/;
  const RE_LEADING_BLANK_OR_SIGN = /^[\s\u200b-\u200d\u2060\ufeff\u{115C1}]+/u;
  const RE_FIRST_SIDDHAM = /["'“‘(（「『]*[\u{11580}-\u{115AE}\u{115D8}-\u{115DB}]/u;
  const RE_IAST_ONLY = /[āīūṛṝḷḹṅñṭḍṇśṣṃḥṁĀĪŪṚṜḶḸṄÑṬḌṆŚṢṂḤṀ]|[mM]\u0310|[rRlL]\u0325/;
  // A capital that HK gives a value, standing inside a word: hUM, maNi, zUnyatA
  const RE_HK_INNER_CAP = /[a-zāīūṛṝḷḹṅñṭḍṇśṣ][AIURMHTDNGJS]/;
  const RE_WORD = /[\p{Script=Latin}\p{M}]+/gu;
  const RE_READ_WORD = /[\p{Script=Latin}\p{M}~]+/gu; // ~ is the HK / SLP1 candrabindu
  const RE_IAST_LETTER = new RegExp(RE_IAST_ONLY.source, "g");
  const RE_HK_NO_VALUE_CAP = /[BCEFKLOPQVWXYZ]/g;
  // Capitals that only mark the start of a sentence or a name. ṃ ḥ ṅ ṇ ñ never begin a Sanskrit word, ṛ is
  // never followed by a vowel, and ṣ begins only ṣaṭ, ṣoḍaśa and the like. ṭ ḍ ā ī ū do begin words (TIkA,
  // DAkinI, Arya), so for those only well-known words are listed. Not touched: a letter after an avagraha
  // (tato 'GguSTha) and single syllables (ka kha ga gha Ga).
  const RE_SLIP_INITIAL = {
    hk: new RegExp(
      "(^|[^\\p{L}\\p{M}'\u2019\u02bc])(" +
        "[MHGNJ](?=\\p{L})(?![aA][MH]?(?!\\p{L}))|R(?=[aeiouAEIOU])|[TD](?=[bcdgjklmnprstvwy])" +
        "|S(?=\\p{L})(?!T|a[TDNS]|oD|(?:[aAiIuUeo]|ai|au)[MH]?(?!\\p{L}))" +
        "|T(?=ath|ady|atr|asy|asm|[Aa]r[Aae]|antra|attva|ej)|D(?=harm|hAr|hAt|hyA|ev|Ana|az|iv|ur)" +
        "|A(?=mitAbh|mitabh|mogh|kSobhy|valokit|cala)|I(?=ndra)|U(?=gra)" +
        ")",
      "gu"
    ),
    slp1: /(^|[^\p{L}\p{M}'\u2019\u02bc])([MHNYR](?=\p{L})(?![aA][MH]?(?!\p{L})))/gu,
  };

  // First letters that have a value of their own in the scheme but may also just start a sentence.
  const RE_EITHER_INITIAL = { hk: /^[AIUTD]/, slp1: /^[AIUEOFXKGCJWQTDPBS]/ };
  // Words that make sense only with the long vowel or the cerebral: Arya, Atman, Damaru.
  const RE_LONG_INITIAL =
    /^(?:Ary|Atm|Adi(?!t)|Anand|Ac[aāA]ry|Ak[āA][śsz]|Alay|Ayu[srṣḥSH]|I[śz][vāA]|Urdhv|Damar|Domb)/;
  const RE_BARE_VOWEL = /^[AIU][MHṃḥṁ]?$/; // A, AH: as good a word with the short vowel as with the long one
  const RE_SLP1_DIGRAPH = /[kgcjtdpb]h|a[iu]/gi;

  // plain spelling -> [IAST, HK]. `strong` entries are flagged even when other words carry diacritics.
  const COMMON_FORMS = {
    om: ["oṃ", "oM", true],
    hum: ["hūṃ", "hUM", true],
    hrih: ["hrīḥ", "hrIH", true],
    bhrum: ["bhrūṃ", "bhrUM", true],
    svaha: ["svāhā", "svAhA", true],
    ah: ["āḥ", "AH", false],
    vam: ["vaṃ", "vaM", false],
    ram: ["raṃ", "raM", false],
    kham: ["khaṃ", "khaM", false],
    mani: ["maṇi", "maNi", false],
    manipadme: ["maṇipadme", "maNipadme", false],
    manipadma: ["maṇipadma", "maNipadma", false],
    mahamudra: ["mahāmudrā", "mahAmudrA", false],
    tadyatha: ["tadyathā", "tadyathA", false],
    paragate: ["pāragate", "pAragate", false],
    parasamgate: ["pārasaṃgate", "pArasaMgate", false],
    prajna: ["prajñā", "prajJA", false],
    prajnaparamita: ["prajñāpāramitā", "prajJApAramitA", false],
    vajrapani: ["vajrapāṇi", "vajrapANi", false],
    tathagata: ["tathāgata", "tathAgata", false],
    sunyata: ["śūnyatā", "zUnyatA", false],
    dharani: ["dhāraṇī", "dhAraNI", false],
    avalokitesvara: ["avalokiteśvara", "avalokitezvara", false],
  };

  const IAST_KEY_TO_HK = {
    ā: "A", ī: "I", ū: "U", ṛ: "R", ṝ: "RR", ḷ: "lR", ṅ: "G", ñ: "J", ṭ: "T", ḍ: "D",
    ṇ: "N", ś: "z", ṣ: "S", ṃ: "M", ḥ: "H", "m\u0310": "~",
  };
  const IAST_KEY_TO_SLP1 = {
    ā: "A", ī: "I", ū: "U", ṛ: "f", ṝ: "F", ḷ: "x", ṅ: "N", ñ: "Y", ṭ: "w", ḍ: "q",
    ṇ: "R", ś: "S", ṣ: "z", ṃ: "M", ḥ: "H", "m\u0310": "~",
  };

  function mapKey(key, scheme) {
    const map = scheme === "hk" ? IAST_KEY_TO_HK : scheme === "slp1" ? IAST_KEY_TO_SLP1 : null;
    return map && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : key;
  }

  /** Full-width Latin letters and bars typed through a Chinese IME, and Indic dandas, in roman input. */
  function normalizeRomanWidth(text) {
    return String(text)
      .replace(/[\uFF21-\uFF3A\uFF41-\uFF5A\uFF5C]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/[\u0965\u{115C3}]/gu, "||")
      .replace(/[\u0964\u{115C2}]/gu, "|");
  }

  function plainText(text) {
    return T.splitProtected(text)
      .filter((p) => !p.isProtected)
      .map((p) => p.text)
      .join(" ")
      .normalize("NFC");
  }

  function mapPlain(text, fn) {
    return T.splitProtected(text)
      .map((p) => (p.isProtected ? p.text : fn(p.text)))
      .join("");
  }

  // ---------------------------------------------------------------- HK or SLP1

  const VOWELS = new Set("a ā i ī u ū ṛ ṝ ḷ ḹ e ai o au".split(" "));
  const STOPS = new Set("k g c j ṭ ḍ t d p b".split(" "));
  const DENTALS = new Set("t th d dh n".split(" "));
  const DENTAL_STOPS = new Set("t th d dh".split(" "));
  const RETROFLEX_STOPS = new Set("ṭ ṭh ḍ ḍh".split(" "));
  const RE_ASCII_WORD = /^[A-Za-z~]+$/;
  // Spellings that only SLP1 has: vErocana, prajYA, paYca; kfta, dfzwi without any capital
  const RE_SLP1_WORD = /^[aAiIuUfFxXeEoOkKgGNcCjJYwWqQRtTdDnpPbBmyrlLvSzshMH~]+$/;
  const RE_SLP1_CAP = /[kgcjtdnpbmyrlvszh][EO](?!S$)|jY|[aAiIuUeofF]Y[cCjJ]/;
  const RE_SLP1_ASPIRATE =
    /(?:[aAiIuUfFeEoOMN][KGCJWQTDPB]|kK|gG|cC|jJ|wW|qQ|tT|dD|pP|bB|[gb]D|dB|[rl][KGTDPB]|[nm][TDPB]|Y[CJ]|s[KTP])(?=[aAiIuUfFeEoOyrv])/; // suKa, kaWa
  const RE_SLP1_SMALL = /[kgvmpbtdBDjhs][fF][tdnkgcjpbmvzhRwWqQSTDNGKCJPBHM]|z[wWR]/;

  // oM, saMgha, hUM, also after a capital: devEH
  const RE_INNER_CAPITAL = /[A-Za-z][MH](?![aAiIuUReo])|[kgGcjJTDNtdnpbmyrlvzSsh][AIU]/;

  const hasInnerCapital = (w) => /[a-z]/.test(w) && /[A-Z]/.test(w.slice(1));
  const asciiWords = (plain) => (plain.match(RE_READ_WORD) || []).filter((w) => RE_ASCII_WORD.test(w));

  /**
   * Count what Sanskrit does not have when `word` is read in `scheme`: "maRi" as HK is "maṛi". A capital at the head
   * of the word is not counted: it may only start a sentence. Keep in step with `_word_flaws` in scheme_check.py.
   */
  function wordFlaws(word, scheme) {
    const tokens = T.tokenize(word, scheme, { preserveProtected: false });
    const at = (i) => (i >= 0 && i < tokens.length ? tokens[i].value : "");
    let flaws = 0;
    tokens.forEach((tok, i) => {
      if (i === 0 && /^[A-Z]/.test(word)) return;
      const prev = at(i - 1);
      const after = at(i + 1);
      const v = tok.value;
      let bad = false;
      if (tok.kind === "other") bad = hasInnerCapital(word) || RE_SLP1_SMALL.test(word);
      else if (tok.kind === "vowel") bad = VOWELS.has(prev) || (i > 0 && tokens[i - 1].kind === "mark");
      else if (v === "ṅ" || v === "ñ") bad = VOWELS.has(after) && !["ṅ", "ñ", "j", "c"].includes(prev);
      else if (v === "h") bad = STOPS.has(prev);
      else if (v === "ṣ") {
        const ok = after === "ṭ" || after === "ṭh" || ((after === "a" || after === "o") && ["ṭ", "ḍ", "ṇ", "ṣ"].includes(at(i + 2)));
        bad = (i === 0 && !ok) || DENTAL_STOPS.has(after) || after === "ś";
      } else if (v === "ś") bad = prev === "k" || DENTAL_STOPS.has(after) || RETROFLEX_STOPS.has(after) || after === "s" || after === "ṣ";
      else if (DENTALS.has(v)) bad = RETROFLEX_STOPS.has(after);
      if (bad) flaws++;
    });
    return flaws;
  }

  function readingFlaws(plain, scheme) {
    const seen = new Map();
    return asciiWords(plain).reduce((n, w) => {
      if (!seen.has(w)) seen.set(w, wordFlaws(w, scheme));
      return n + seen.get(w);
    }, 0);
  }

  /** The text in IAST, words without IAST letters read in `scheme`. */
  function previewIast(text, scheme) {
    return mapPlain(text, (t) =>
      t.normalize("NFC").replace(RE_READ_WORD, (w) => (RE_ASCII_WORD.test(w) ? T.convertScript(w, scheme, "iast") : w))
    );
  }

  /**
   * Read HK / SLP1 spelling both ways. `word` is the first word that differs, one with a capital if possible; `hk` and
   * `slp1` are its readings; `order` has the likelier scheme first. null if every word is the same in both, as in "oM hUM".
   */
  function asciiReadings(text) {
    const plain = plainText(text);
    const words = asciiWords(plain);
    for (const word of words.filter(hasInnerCapital).concat(words)) {
      const hk = T.convertScript(word, "hk", "iast");
      const slp1 = T.convertScript(word, "slp1", "iast");
      if (hk === slp1) continue;
      const order = readingFlaws(plain, "slp1") < readingFlaws(plain, "hk") ? ["slp1", "hk"] : ["hk", "slp1"];
      return { word, hk, slp1, order };
    }
    return null;
  }

  /** True if some word can hardly be IAST: its capitals (or kf, zw ...) stand where only HK or SLP1 puts them. */
  function looksAscii(text) {
    const plain = plainText(text);
    if (RE_HK_INNER_CAP.test(plain)) return true;
    return asciiWords(plain).some(
      (w) =>
        RE_SLP1_WORD.test(w) &&
        ((hasInnerCapital(w) && RE_INNER_CAPITAL.test(w)) ||
          (/^[a-z]/.test(w) && (RE_SLP1_CAP.test(w) || RE_SLP1_SMALL.test(w) || (RE_SLP1_ASPIRATE.test(w) && !/^[ie][A-Z]/.test(w)))))
    );
  }

  const cutWord = (w) => (Array.from(w).length > 24 ? Array.from(w).slice(0, 23).join("") + "…" : w);

  /** One button per scheme the text may be written in. */
  function schemeActions(text) {
    const r = asciiReadings(text);
    if (!r) return [{ label: "改按 HK 转写", source: "hk" }];
    return r.order.map((s) => ({ label: `改按 ${s.toUpperCase()} 转写：${cutWord(r[s])}`, source: s }));
  }

  const CHOOSE_READING = "普通键盘写法有 HK 与 SLP1 两种，同一个字母读音不同，请看读音选一种。";

  /** HK lines among SLP1 input or the reverse: they fail in the scheme chosen and are clean in the other one. */
  function readsBetterAs(line, scheme) {
    const plain = plainText(line);
    const other = scheme === "hk" ? "slp1" : "hk";
    const bad = asciiWords(plain).filter((w) => /^[a-z]/.test(w) && hasInnerCapital(w) && wordFlaws(w, scheme));
    return bad.length && !RE_IAST_ONLY.test(plain) && !readingFlaws(plain, other) ? { word: bad[0], other } : null;
  }

  function lowerPlain(t, scheme) {
    return (scheme === "hk" ? t.replace(RE_HK_NO_VALUE_CAP, (c) => c.toLowerCase()) : t).replace(
      RE_SLIP_INITIAL[scheme],
      (_m, pre, c) => pre + c.toLowerCase()
    );
  }

  function lowerCapitals(text, scheme) {
    return mapPlain(text, (t) => lowerPlain(t, scheme));
  }

  /** True if the word can only be meant as HK / SLP1. */
  function isSchemeWord(word, scheme) {
    if (word.includes("~")) return true;
    if (word === word.toUpperCase() && RE_IAST_ONLY.test(word)) return false; // HŪṂ
    if (scheme === "hk" && /^R(?![aāiīuūeoAIU])/.test(word)) return true; // no word starts with r + consonant
    return /[^][A-Z]/.test(word) || (scheme === "slp1" ? /[fqwxz]/i : /z/i).test(word);
  }

  function schemeToIast(word, scheme) {
    return T.convertScript(
      word.replace(RE_IAST_LETTER, (c) => T.convertScript(c, "iast", scheme)),
      scheme,
      "iast"
    );
  }

  /**
   * How one word of HK / SLP1 input is meant if IAST letters stand around it:
   *   "own"     a capital inside it, or a letter IAST does not have: HK / SLP1
   *   "either"  only its first letter is a capital, and that has a value in the scheme too ("A", "Atha")
   *   "iast"    anything else; a capital then only starts the sentence ("Namo", "Tārā")
   */
  function judgeWord(raw, isSlip, scheme) {
    const w = raw.normalize("NFC");
    if (isSchemeWord(w, scheme)) return { kind: "own", own: schemeToIast(w, scheme) };
    const word = { kind: "iast", raw: w, long: RE_LONG_INITIAL.test(w), bare: RE_BARE_VOWEL.test(w) };
    if (isSlip || !RE_EITHER_INITIAL[scheme].test(w)) return word;
    if (!word.long && !word.bare && (RE_IAST_ONLY.test(w) || (scheme === "slp1" && w.search(RE_SLP1_DIGRAPH) >= 0))) return word;
    const form = COMMON_FORMS[w.toLowerCase()];
    if (form && form[2]) return word; // Om, Svaha: offered as a common form
    word.own = schemeToIast(w, scheme);
    word.iast = T.convertScript(w, "iast", "iast");
    if (word.own !== word.iast) word.kind = "either";
    return word;
  }

  /** Replace the words outside protected passages; `fn` gets the word and whether it has a misused capital. */
  function mapWords(text, scheme, fn) {
    return mapPlain(text, (t) => {
      const lowered = lowerPlain(t, scheme);
      return t.replace(RE_READ_WORD, (m, at) => fn(m, lowered.slice(at, at + m.length) !== m));
    });
  }

  /**
   * Read one line of HK / SLP1 input. Without IAST letters it goes to the engine as it is. With them every word is
   * written out in IAST first; an "either" word follows the scheme if the line itself says so (`tagged`: [HK]), if
   * only that gives a Sanskrit word (Arya), or, for a bare vowel, if the line has HK / SLP1 words as well. Pasted
   * IAST such as "A vi ra hūṃ khaṃ" keeps its short vowel. The word is listed in `doubts` in any case.
   * A line without IAST letters lists its "either" words too, for a page that also has IAST lines.
   */
  function readLine(raw, scheme, tagged) {
    const plain = plainText(raw);
    const hasIast = RE_IAST_ONLY.test(plain);
    const line = { raw, text: raw, source: scheme, hasIast, hasScheme: false, slips: false, doubts: [] };
    if (hasIast && plain === plain.toUpperCase()) {
      line.source = "iast"; // OṂ VAJRA HŪṂ
      return line;
    }
    const beside = (plain.match(RE_READ_WORD) || []).some((w) => isSchemeWord(w, scheme));
    const text = mapWords(raw, scheme, (m, isSlip) => {
      const w = judgeWord(m, isSlip, scheme);
      if (w.kind === "own" || (!hasIast && w.kind === "either" && (w.long || w.bare))) line.hasScheme = true;
      if (isSlip && (w.kind === "own" || !hasIast)) line.slips = true;
      if (w.kind === "own") return w.own;
      if (w.kind === "iast") return m;
      const read = !hasIast || tagged || w.long || (w.bare && beside) ? w.own : w.iast;
      line.doubts.push({ word: w.raw, own: w.own, iast: w.iast, read });
      return read;
    });
    if (hasIast) {
      line.text = text;
      line.source = "iast";
    } else if (line.hasScheme) {
      line.doubts = [];
    }
    return line;
  }

  /** The line with its doubtful words written out in IAST, in the reading chosen: "own" or "iast". */
  function settleDoubts(line, scheme, which) {
    if (!line.doubts.length) return line.raw;
    return mapWords(line.raw, scheme, (m, isSlip) => {
      const w = judgeWord(m, isSlip, scheme);
      return w.kind === "either" ? w[which] : m;
    });
  }

  /** Cut HK / SLP1 input into lines. A protected passage that runs over a line end stays in one piece. */
  function readLines(text, scheme) {
    const lines = [];
    let cur = "";
    const end = (sep) => {
      lines.push(Object.assign(readLine(cur, scheme, false), { sep }));
      cur = "";
    };
    for (const part of T.splitProtected(text)) {
      if (part.isProtected) cur += part.text;
      else
        part.text.split(/(\r\n|\r|\n)/).forEach((bit, i) => {
          if (i % 2) end(bit);
          else cur += bit;
        });
    }
    end("");
    return lines;
  }

  function hkToIast(text, tagged) {
    const line = readLine(normalizeRomanWidth(text), "hk", Boolean(tagged));
    return T.convertScript(line.text, line.source, "iast");
  }

  /** Lines without any IAST letter that read differently as HK / SLP1, in a text that otherwise is IAST. */
  function linesUnlikeIast(lines) {
    if (!lines.some((l) => l.hasIast) || lines.some((l) => l.hasScheme)) return [];
    return lines.filter(
      (l) => !l.hasIast && T.convertScript(l.raw, l.source, "iast") !== T.convertScript(l.raw, "iast", "iast")
    );
  }

  /** True for a pasted IAST text that HK / SLP1 would misread in some lines, so that the scheme should change. */
  function needsIastMode(rawText, scheme) {
    return (scheme === "hk" || scheme === "slp1") && linesUnlikeIast(readLines(normalizeRomanWidth(rawText), scheme)).length > 0;
  }

  function hasSpecialLetters(text, scheme) {
    const plain = plainText(text);
    return RE_IAST_ONLY.test(plain) || (scheme === "hk" && /[AIURMHTDNGJS~]/.test(plain));
  }

  function commonFormHits(text, scheme, hasSpecial) {
    const plain = plainText(text);
    const hits = [];
    const words = plain.match(RE_WORD) || [];
    for (const w of words) {
      const key = w.toLowerCase();
      if (w !== key && (scheme === "hk" || (/[^][A-Z]/.test(w) && w !== w.toUpperCase()))) continue;
      if (!Object.prototype.hasOwnProperty.call(COMMON_FORMS, key)) continue;
      const entry = COMMON_FORMS[key];
      if (hasSpecial && !entry[2]) continue;
      if (!hits.some((h) => h.from === w)) hits.push({ from: w, to: entry[scheme === "hk" ? 1 : 0] });
    }
    return hits;
  }

  function applyCommonForms(text, scheme, hasSpecial) {
    const hits = commonFormHits(text, scheme, hasSpecial);
    const table = {};
    for (const h of hits) table[h.from] = h.to;
    return mapPlain(text, (t) =>
      t.replace(RE_WORD, (w) =>
        Object.prototype.hasOwnProperty.call(table, w) ? table[w] : w
      )
    );
  }

  function uniq(arr) {
    return arr.filter((x, i) => arr.indexOf(x) === i);
  }

  function unconvertedLetters(text, source) {
    const out = [];
    for (const part of T.splitProtected(text)) {
      if (part.isProtected) continue;
      for (const tok of T.tokenize(part.text, source, { preserveProtected: false })) {
        if (tok.kind === "other" && RE_LATIN.test(tok.value)) out.push(tok.value);
      }
    }
    return uniq(out);
  }

  /**
   * Return `null` or `{ level, text, actions: [{ label, source?, text? }] }`.
   * An action either selects another input scheme or replaces the text.
   */
  function checkInput(rawText, source) {
    const text = source === "devanagari" || source === "siddham" ? String(rawText) : normalizeRomanWidth(rawText);
    const plain = plainText(text);
    if (!plain.trim()) return null;
    const hasDeva = RE_DEVA.test(plain);
    const hasSidd = RE_SIDD.test(plain);
    const hasLatin = RE_LATIN.test(plain);

    const other =
      hasDeva && source !== "devanagari" ? "devanagari" : hasSidd && source !== "siddham" ? "siddham" : "";
    if (other) {
      return {
        level: "warn",
        text: `框内有${SCRIPT_LABEL[other]}文字，而「输入方式」现为 ${SCRIPT_LABEL[source]}，这些字不会转写。`,
        actions: [{ label: `改按${SCRIPT_LABEL[other]}转写`, source: other }],
      };
    }

    if (source === "devanagari" || source === "siddham") {
      const own = source === "devanagari" ? hasDeva : hasSidd;
      if (!own && hasLatin) {
        const ascii = !RE_IAST_ONLY.test(plain) && looksAscii(text);
        return {
          level: "warn",
          text: `框内是罗马字母，而「输入方式」现为${SCRIPT_LABEL[source]}，因此没有转写。`,
          actions: ascii ? schemeActions(text) : [{ label: "改按 IAST 转写", source: "iast" }],
        };
      }
      if (own && (RE_IAST_ONLY.test(plain) || looksAscii(text) || commonFormHits(text, "iast", true).length)) {
        return {
          level: "warn",
          text: `${SCRIPT_LABEL[source]}里夹有罗马字母，这些字母没有转写。请改成${SCRIPT_LABEL[source]}字母，或分开转写。`,
          actions: [],
        };
      }
      return null;
    }

    if (source !== "iast") return checkSchemeInput(text, source);

    if (looksAscii(text)) {
      const both = asciiReadings(text);
      const inner = (plain.match(/[A-Za-zāīūṛṝḷḹṅñṭḍṇśṣṃḥ~]+/g) || []).filter((w) => RE_HK_INNER_CAP.test(w))[0];
      const sample = cutWord(both ? both.word : inner);
      return {
        level: "warn",
        text:
          `「${sample}」像是普通键盘${both ? "" : "（HK）"}写法。IAST 不分大小写，照现在的输入方式会读成「${sample.toLowerCase()}」，` +
          "长音与带点字母都会丢失。" + (both ? CHOOSE_READING : ""),
        actions: schemeActions(text),
      };
    }
    const hits = commonFormHits(text, source, hasSpecialLetters(text, source));
    if (hits.length) {
      return {
        level: "warn",
        text: commonFormText(hits),
        actions: [{ label: "换成通行写法", text: applyCommonForms(text, source, hasSpecialLetters(text, source)) }],
      };
    }
    const left = unconvertedLetters(text, source);
    if (left.length) {
      const wantsHk = left.every((c) => c === "z" || c === "Z");
      return {
        level: "warn",
        text: leftoverText(left, source) + (wantsHk ? "在 HK 写法里 z 代表 ś，在 SLP1 写法里代表 ṣ。" : ""),
        actions: wantsHk ? schemeActions(text) : [],
      };
    }
    return null;
  }

  function commonFormText(hits) {
    return (
      "有几个词缺长音或带点字母，转出的梵字会与通行写法不同。通行写法：" +
      hits.slice(0, 6).map((h) => `${h.from} → ${h.to}`).join("，") +
      "。"
    );
  }

  function leftoverText(letters, source) {
    return `${SCRIPT_LABEL[source]} 里没有这些字母，已原样保留：${letters.slice(0, 8).join(" ")}。`;
  }

  /** One sentence about words with two readings, and the spelling of either reading. */
  function describeDoubts(doubts) {
    const seen = [];
    const some = doubts.filter((d) => seen.indexOf(d.word) < 0 && seen.push(d.word));
    const show = (key) => some.slice(0, 4).map((d) => d[key]).join("、") + (some.length > 4 ? " 等" : "");
    return {
      text: `「${show("word")}」词首的大写有两种读法，现在读作 ${show("read")}。`,
      own: show("own"),
      iast: show("iast"),
    };
  }

  function firstDigraphWord(raw) {
    return (plainText(raw).match(RE_WORD) || []).filter((w) => w.search(RE_SLP1_DIGRAPH) >= 0)[0] || "";
  }

  /** The offer to write kh, ai ... with the single letters of SLP1, or null if no line has any. */
  function digraphAction(lines, rejoin) {
    const word = lines.filter((l) => !l.hasIast).map((l) => firstDigraphWord(l.raw)).filter(Boolean)[0];
    if (!word) return null;
    const fix = (t) => t.replace(RE_SLP1_DIGRAPH, (c) => T.convertScript(c, "iast", "slp1"));
    return { label: `换成 SLP1 写法：${fix(word)}`, text: rejoin((l) => (l.hasIast ? l.raw : mapPlain(l.raw, fix))) };
  }

  /** The notice for HK / SLP1 input. Every line is judged in its own reading. */
  function checkSchemeInput(text, source) {
    const name = source.toUpperCase();
    const lines = readLines(text, source);
    const anyIast = lines.some((l) => l.hasIast);
    const allIast = anyIast && !lines.some((l) => l.hasScheme);
    const toIastMode = { label: "输入方式改为 IAST", source: "iast" };
    const rejoin = (fn) => lines.map((l) => fn(l) + l.sep).join("");

    const unlike = linesUnlikeIast(lines);
    if (unlike.length) {
      const raw = Array.from(unlike[0].raw.trim()).slice(0, 24).join("");
      return {
        level: "warn",
        text:
          `框内像是 IAST 写法，但有的行没有 ā ṃ 之类的字母，这些行现在按 ${name} 读，` +
          `「${raw}」读成 ${T.convertScript(raw, source, "iast")}。整篇若是 IAST，请改输入方式。`,
        actions: [toIastMode],
      };
    }

    // Before anything about capitals: lower-casing SLP1 letters would lose them (vErocana -> verocana).
    const foreign = lines.map((l) => (l.hasIast ? null : readsBetterAs(l.raw, source)));
    const first = foreign.findIndex(Boolean);
    const otherNotice = () => {
      const { word, other } = foreign[first];
      const whole = lines.every((l, i) => foreign[i] || (!l.hasIast && !asciiReadings(l.raw)));
      const read = cutWord(T.convertScript(word, other, "iast"));
      return {
        level: "warn",
        text:
          `「${cutWord(word)}」按 ${name} 读成 ${cutWord(T.convertScript(word, source, "iast"))}，不像梵文；` +
          `按 ${other.toUpperCase()} 读成 ${read}。请核对原文用的是哪一种写法。`,
        actions: [
          whole
            ? { label: `改按 ${other.toUpperCase()} 转写：${read}`, source: other }
            : { label: `把这样的行改写成 IAST：${read}`, text: lines.map((l, i) => (foreign[i] ? previewIast(l.raw, other) : l.raw) + l.sep).join("") },
        ],
      };
    };
    if (first >= 0 && source === "hk") return otherNotice();

    const lead = allIast ? `框内是 IAST 写法（有 ā ṃ 之类的字母），已按 IAST 转写，没有按 ${name} 读。` : "";
    const doubts = anyIast ? lines.reduce((all, l) => all.concat(l.doubts), []) : [];
    if (doubts.length) {
      const d = describeDoubts(doubts);
      const asOwn = { label: `照 ${name} 读：${d.own}`, text: rejoin((l) => settleDoubts(l, source, "own")) };
      if (allIast && doubts.every((x) => x.read === x.iast)) {
        return { level: "info", text: lead + d.text, actions: [toIastMode, asOwn] };
      }
      const asIast = { label: `只是句首大写：${d.iast}`, text: rejoin((l) => settleDoubts(l, source, "iast")) };
      return { level: "warn", text: lead + d.text, actions: [asOwn, asIast] };
    }

    if (lines.some((l) => l.slips)) {
      return {
        level: "warn",
        text:
          source === "hk"
            ? "HK 写法区分大小写：大写字母代表长音、带点字母或随韵，句首与专名都用小写，例如 oM、namo、hUM、maNipadme。"
            : "SLP1 写法区分大小写：大写字母另有读法，句首与专名都用小写，例如 oM、namo、hUM、maRipadme。",
        actions: [{ label: "把误用的大写改成小写", text: rejoin((l) => (l.slips ? lowerCapitals(l.raw, source) : l.raw)) }],
      };
    }

    if (first >= 0) {
      const notice = otherNotice();
      const digraphs = digraphAction(lines, rejoin);
      if (digraphs) notice.actions.push(digraphs);
      return notice;
    }

    const special = hasSpecialLetters(text, source);
    const formScheme = (l) => (l.hasIast ? "iast" : source);
    const hits = lines.reduce((all, l) => {
      const found = formScheme(l) === "slp1" ? [] : commonFormHits(l.raw, formScheme(l), special);
      return all.concat(found.filter((h) => !all.some((x) => x.from === h.from && x.to === h.to)));
    }, []);
    if (hits.length) {
      return {
        level: "warn",
        text: lead + commonFormText(hits),
        actions: [
          {
            label: "换成通行写法",
            text: rejoin((l) => (formScheme(l) === "slp1" ? l.raw : applyCommonForms(l.raw, formScheme(l), special))),
          },
        ],
      };
    }

    if (source === "slp1") {
      const pairs = lines.filter((l) => !l.hasIast && plainText(l.raw).search(RE_SLP1_DIGRAPH) >= 0);
      if (pairs.length) {
        const word = firstDigraphWord(pairs[0].raw);
        return {
          level: "warn",
          text:
            `SLP1 的送气音与 ai、au 都只用一个字母，例如 gh 写 G，ai 写 E。` +
            `「${word}」现在照字面读成 ${T.convertScript(word, "slp1", "devanagari")}。`,
          actions: [digraphAction(lines, rejoin)],
        };
      }
    }

    for (const l of lines) {
      const left = unconvertedLetters(l.text, l.source);
      if (left.length) return { level: "warn", text: lead + leftoverText(left, l.source), actions: [] };
    }
    if (allIast) return { level: "info", text: lead, actions: [toIastMode] };
    if (anyIast) {
      return {
        level: "info",
        text: `框内夹有 IAST 写法（有 ā ṃ 之类的字母），这些词照 IAST 读，其余照 ${name} 读。请核对下面的 IAST 一栏。`,
        actions: [],
      };
    }
    return null;
  }

  /**
   * convertAll for the page: same engine, with HK / SLP1 input read by `readLines`. Empty lines at the start are
   * dropped, and the opening sign goes before the first Siddham letter, so that a Chinese title does not take it.
   */
  function convertForPage(rawText, source, options) {
    let res;
    if (source === "hk" || source === "slp1") {
      const lines = readLines(normalizeRomanWidth(rawText).replace(RE_LEADING_BLANK, ""), source);
      const parts = lines.map((l) => T.convertAll(l.text, l.source, {}));
      res = {};
      for (const script of T.SUPPORTED_SCRIPTS) res[script] = parts.map((r, i) => r[script] + lines[i].sep).join("");
    } else {
      const text = source === "iast" ? normalizeRomanWidth(rawText) : String(rawText);
      res = T.convertAll(text.replace(source === "siddham" ? RE_LEADING_BLANK_OR_SIGN : RE_LEADING_BLANK, ""), source, {});
    }
    if (options && options.prependSiddhamSign && !res.siddham.includes(T.SIDDHAM_SIGN_INVOCATION)) {
      res.siddham = res.siddham.replace(RE_FIRST_SIDDHAM, T.SIDDHAM_SIGN_INVOCATION + " $&");
    }
    return res;
  }

  /** Outputs of `convertForPage` line by line; `sanskrit` is false where nothing was transliterated. */
  function outputLines(res) {
    const cut = (s) => s.split(/\r\n|\r|\n/);
    const sidd = cut(res.siddham);
    const deva = cut(res.devanagari);
    return cut(res.iast).map((iast, i) => {
      const kinds = T.tokenize(iast, "iast").map((t) => t.kind);
      return {
        siddham: sidd[i].trim(),
        devanagari: deva[i].trim(),
        iast: iast.trim(),
        sanskrit:
          kinds.some((k) => k === "vowel" || k === "cons" || k === "mark") ||
          (kinds.includes("punct") && !/\p{Script=Han}/u.test(iast)),
      };
    });
  }

  const RE_LINE_TAG = /^\s*\[(iast|hk)\]\s*/i;

  /** The letters of a lecture line after its tag, as `readLine` sees them. */
  function readLectureLine(line) {
    const m = RE_LINE_TAG.exec(line);
    const tag = m ? m[0] : "";
    return { tag, read: readLine(normalizeRomanWidth(line.slice(tag.length)), "hk", Boolean(m)) };
  }

  /**
   * Line numbers of a lecture that need a word with the reader:
   * `hk` HK or SLP1 spelling read as IAST, `slp1` SLP1 spelling read as HK, `doubts` HK lines with a capital that has two readings,
   * `capitals` HK lines with sentence-case capitals, `plain` untagged letters.
   */
  function checkLectureLines(text, mode, Docx) {
    const out = { hk: [], slp1: [], doubts: [], capitals: [], plain: [] };
    const lines = text.split("\n");
    const isSanskrit = (ln) =>
      Docx.parseCollationText(ln, { romanInputScript: mode, hkToIast }).some((b) => b.lines.some((l) => l.track === "iast"));
    const besideIast = mode === "hk" && lines.some((ln) => /^\s*\p{Script=Latin}/u.test(ln) && RE_IAST_ONLY.test(plainText(ln)));
    lines.forEach((ln, i) => {
      const m = RE_LINE_TAG.exec(ln);
      const body = m ? ln.slice(m[0].length) : ln;
      if (!m && !/^\s*[\p{Script=Latin}~]/u.test(ln)) return;
      const scheme = m ? m[1].toLowerCase() : mode;
      const untagged = !m && Docx.isUntaggedLatinLine(ln, mode);
      if (!m && !untagged && !isSanskrit(ln)) return;
      if (scheme === "iast" && looksAscii(body)) {
        out.hk.push(i);
      } else if (scheme === "hk" && readsBetterAs(body, "hk")) {
        out.slp1.push(i);
      } else if (untagged) {
        out.plain.push(i);
      } else if (scheme === "hk") {
        const { read } = readLectureLine(ln);
        if (read.doubts.length && (read.hasIast || (besideIast && !m))) out.doubts.push(i);
        else if (read.slips) out.capitals.push(i);
      }
    });
    return out;
  }

  function describeLectureDoubts(lines) {
    return describeDoubts(lines.reduce((all, ln) => all.concat(readLectureLine(ln).read.doubts), []));
  }

  function settleLectureLine(line, which) {
    const { tag, read } = readLectureLine(line);
    return tag + settleDoubts(read, "hk", which);
  }

  function tagLine(line, tag) {
    return `[${tag}] ` + line.replace(RE_LINE_TAG, "").trim();
  }

  /** A lecture line written out in IAST, its letters read as SLP1. */
  function slp1LineToIast(line) {
    return tagLine(previewIast(normalizeRomanWidth(line.replace(RE_LINE_TAG, "")), "slp1"), "IAST");
  }

  function lowerLineCapitals(line) {
    const m = RE_LINE_TAG.exec(line);
    const tag = m ? m[0] : "";
    return tag + lowerCapitals(line.slice(tag.length), "hk");
  }

  return {
    SCRIPT_LABEL,
    mapKey,
    normalizeRomanWidth,
    asciiReadings,
    readingFlaws,
    looksAscii,
    hkToIast,
    checkInput,
    needsIastMode,
    convertForPage,
    outputLines,
    checkLectureLines,
    describeLectureDoubts,
    settleLectureLine,
    tagLine,
    slp1LineToIast,
    lowerLineCapitals,
  };
});
