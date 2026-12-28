/**
 * Multi-script bidirectional transliteration for Buddhist Sanskrit (JS port of translit.py v0.1.3).
 *
 * Supported scripts:
 * - iast: International Alphabet of Sanskrit Transliteration (with ISO 15919 normalization & aï/aü hiatus)
 * - devanagari: Devanāgarī (Unicode U+0900..U+097F)
 * - siddham: Siddham / Siddhaṃātṛkā (Unicode U+11580..U+115FF)
 * - hk: Harvard-Kyoto ASCII transliteration
 * - slp1: Sanskrit Library Phonetic (SLP1, Cologne Digital Sanskrit Lexicon standard)
 *
 * Code-point safety: All iteration over strings that may contain supplementary-plane characters
 * (such as Siddham U+11580..U+115FF) operates on Unicode code-point arrays (`Array.from(str)`),
 * never splitting UTF-16 surrogate pairs.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BSTTranslit = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SUPPORTED_SCRIPTS = ["iast", "devanagari", "siddham", "hk", "slp1"];
  const SUPPORTED_SET = new Set(SUPPORTED_SCRIPTS);

  const SIDDHAM_SIGN_INVOCATION = "\u{115C1}"; // 𑗁 SIDDHAM SIGN SIDDHAM

  const VOWELS_CANONICAL = [
    "ai",
    "au",
    "a",
    "ā",
    "i",
    "ī",
    "u",
    "ū",
    "ṛ",
    "ṝ",
    "ḷ",
    "ḹ",
    "e",
    "o",
  ];

  const CONSONANTS_CANONICAL = [
    "kh",
    "gh",
    "ch",
    "jh",
    "ṭh",
    "ḍh",
    "th",
    "dh",
    "ph",
    "bh",
    "k",
    "g",
    "ṅ",
    "c",
    "j",
    "ñ",
    "ṭ",
    "ḍ",
    "ṇ",
    "t",
    "d",
    "n",
    "p",
    "b",
    "m",
    "y",
    "r",
    "l",
    "v",
    "ś",
    "ṣ",
    "s",
    "h",
  ];

  const CANDRABINDU_IAST = "m\u0310"; // m̐

  // Protected spans in mixed academic prose: inline code `...`, URLs, Taishō citations
  // `\b` here has ASCII semantics, so a citation that directly follows or precedes a Han character
  // ("参见T08n0251。") stays protected. Python v0.1.3 uses Unicode `\b` and transliterates it; the
  // difference is intentional and is registered in tests/test_dual_engine_parity.py.
  // Page, column and line as in T18p0188c17, also as a range: p0188c17-18, p0188c17-a02, p0188c17-0189a02
  const CITED_LINES = "p\\d{4}[abc]\\d{2}(?:-(?:p?\\d{4}(?=[abc]))?[abc]?\\d{2})?";
  const PROTECTED_SPAN_RE = new RegExp(
    "(`[^`]+`|https?:\\/\\/\\S+|\\bT\\d{2}(?:n\\d{4}[a-zA-Z]?(?:_(?:\\d{3}|" + CITED_LINES + "))?|" + CITED_LINES + ")\\b)",
    "g"
  );

  // Paired single-quoted span detector matching Python _PAIRED_SINGLE_QUOTE_RE:
  // (?:^|(?<=[\s(\[{]))['\u2018\u2019](\S(?:[^'\u2018\u2019\r\n]*?\S)?)['\u2018\u2019](?=$|[\s.,;:!?|)\]}])
  // Without re.MULTILINE, Python `^` is index 0 and `$` is end of string or just before a final \n.
  const PY_SPACE_EXTRA = new Set(["\u001c", "\u001d", "\u001e", "\u001f", "\u0085"]);

  function isPySpace(ch) {
    if (!ch) return false;
    return /^\s$/u.test(ch) || PY_SPACE_EXTRA.has(ch);
  }

  function isPyAlpha(ch) {
    if (!ch) return false;
    return /^\p{Alphabetic}$/u.test(ch);
  }

  // Python str.isdigit(): decimal digits plus superscripts, subscripts and circled digits.
  const PY_DIGIT_RE =
    /^[\p{Nd}\u{B2}-\u{B3}\u{B9}\u{1369}-\u{1371}\u{19DA}\u{2070}\u{2074}-\u{2079}\u{2080}-\u{2089}\u{2460}-\u{2468}\u{2474}-\u{247C}\u{2488}-\u{2490}\u{24EA}\u{24F5}-\u{24FD}\u{24FF}\u{2776}-\u{277E}\u{2780}-\u{2788}\u{278A}-\u{2792}\u{10A40}-\u{10A43}\u{10E60}-\u{10E68}\u{11052}-\u{1105A}\u{1F100}-\u{1F10A}]$/u;

  function isAsciiDigit(ch) {
    return ch >= "0" && ch <= "9";
  }

  const HK_TO_CANONICAL = {
    lRR: ["vowel", "ḹ"],
    lR: ["vowel", "ḷ"],
    RR: ["vowel", "ṝ"],
    ai: ["vowel", "ai"],
    au: ["vowel", "au"],
    a: ["vowel", "a"],
    A: ["vowel", "ā"],
    i: ["vowel", "i"],
    I: ["vowel", "ī"],
    u: ["vowel", "u"],
    U: ["vowel", "ū"],
    R: ["vowel", "ṛ"],
    e: ["vowel", "e"],
    o: ["vowel", "o"],
    kh: ["cons", "kh"],
    gh: ["cons", "gh"],
    ch: ["cons", "ch"],
    jh: ["cons", "jh"],
    Th: ["cons", "ṭh"],
    Dh: ["cons", "ḍh"],
    th: ["cons", "th"],
    dh: ["cons", "dh"],
    ph: ["cons", "ph"],
    bh: ["cons", "bh"],
    k: ["cons", "k"],
    g: ["cons", "g"],
    G: ["cons", "ṅ"],
    c: ["cons", "c"],
    j: ["cons", "j"],
    J: ["cons", "ñ"],
    T: ["cons", "ṭ"],
    D: ["cons", "ḍ"],
    N: ["cons", "ṇ"],
    t: ["cons", "t"],
    d: ["cons", "d"],
    n: ["cons", "n"],
    p: ["cons", "p"],
    b: ["cons", "b"],
    m: ["cons", "m"],
    y: ["cons", "y"],
    r: ["cons", "r"],
    l: ["cons", "l"],
    v: ["cons", "v"],
    z: ["cons", "ś"],
    S: ["cons", "ṣ"],
    s: ["cons", "s"],
    h: ["cons", "h"],
    M: ["mark", "ṃ"],
    H: ["mark", "ḥ"],
    "~": ["mark", CANDRABINDU_IAST],
    "||": ["punct", "||"],
    "|": ["punct", "|"],
    "'": ["punct", "'"],
  };

  const CANONICAL_TO_HK = {};
  for (const [k, v] of Object.entries(HK_TO_CANONICAL)) {
    CANONICAL_TO_HK[v[1]] = k;
  }

  const SLP1_TO_CANONICAL = {
    a: ["vowel", "a"],
    A: ["vowel", "ā"],
    i: ["vowel", "i"],
    I: ["vowel", "ī"],
    u: ["vowel", "u"],
    U: ["vowel", "ū"],
    f: ["vowel", "ṛ"],
    F: ["vowel", "ṝ"],
    x: ["vowel", "ḷ"],
    X: ["vowel", "ḹ"],
    e: ["vowel", "e"],
    E: ["vowel", "ai"],
    o: ["vowel", "o"],
    O: ["vowel", "au"],
    k: ["cons", "k"],
    K: ["cons", "kh"],
    g: ["cons", "g"],
    G: ["cons", "gh"],
    N: ["cons", "ṅ"],
    c: ["cons", "c"],
    C: ["cons", "ch"],
    j: ["cons", "j"],
    J: ["cons", "jh"],
    Y: ["cons", "ñ"],
    w: ["cons", "ṭ"],
    W: ["cons", "ṭh"],
    q: ["cons", "ḍ"],
    Q: ["cons", "ḍh"],
    R: ["cons", "ṇ"],
    t: ["cons", "t"],
    T: ["cons", "th"],
    d: ["cons", "d"],
    D: ["cons", "dh"],
    n: ["cons", "n"],
    p: ["cons", "p"],
    P: ["cons", "ph"],
    b: ["cons", "b"],
    B: ["cons", "bh"],
    m: ["cons", "m"],
    y: ["cons", "y"],
    r: ["cons", "r"],
    l: ["cons", "l"],
    v: ["cons", "v"],
    S: ["cons", "ś"],
    z: ["cons", "ṣ"],
    s: ["cons", "s"],
    h: ["cons", "h"],
    M: ["mark", "ṃ"],
    H: ["mark", "ḥ"],
    "~": ["mark", CANDRABINDU_IAST],
    "..": ["punct", "||"],
    ".": ["punct", "|"],
    "||": ["punct", "||"],
    "|": ["punct", "|"],
    "'": ["punct", "'"],
  };

  const CANONICAL_TO_SLP1 = {
    a: "a",
    ā: "A",
    i: "i",
    ī: "I",
    u: "u",
    ū: "U",
    ṛ: "f",
    ṝ: "F",
    ḷ: "x",
    ḹ: "X",
    e: "e",
    ai: "E",
    o: "o",
    au: "O",
    k: "k",
    kh: "K",
    g: "g",
    gh: "G",
    ṅ: "N",
    c: "c",
    ch: "C",
    j: "j",
    jh: "J",
    ñ: "Y",
    ṭ: "w",
    ṭh: "W",
    ḍ: "q",
    ḍh: "Q",
    ṇ: "R",
    t: "t",
    th: "T",
    d: "d",
    dh: "D",
    n: "n",
    p: "p",
    ph: "P",
    b: "b",
    bh: "B",
    m: "m",
    y: "y",
    r: "r",
    l: "l",
    v: "v",
    ś: "S",
    ṣ: "z",
    s: "s",
    h: "h",
    ṃ: "M",
    ḥ: "H",
    [CANDRABINDU_IAST]: "~",
    "||": "||",
    "|": "|",
    "'": "'",
  };

  // Devanāgarī tables
  const DEVA_VIRAMA = "\u094d";
  const DEVA_NUKTA = "\u093c";
  const DEVA_INDEP_VOWELS = {
    a: "\u0905",
    ā: "\u0906",
    i: "\u0907",
    ī: "\u0908",
    u: "\u0909",
    ū: "\u090a",
    ṛ: "\u090b",
    ṝ: "\u0960",
    ḷ: "\u090c",
    ḹ: "\u0961",
    e: "\u090f",
    ai: "\u0910",
    o: "\u0913",
    au: "\u0914",
  };
  const DEVA_VOWEL_SIGNS = {
    a: "",
    ā: "\u093e",
    i: "\u093f",
    ī: "\u0940",
    u: "\u0941",
    ū: "\u0942",
    ṛ: "\u0943",
    ṝ: "\u0944",
    ḷ: "\u0962",
    ḹ: "\u0963",
    e: "\u0947",
    ai: "\u0948",
    o: "\u094b",
    au: "\u094c",
  };
  const DEVA_CONSONANTS = {
    k: "\u0915",
    kh: "\u0916",
    g: "\u0917",
    gh: "\u0918",
    ṅ: "\u0919",
    c: "\u091a",
    ch: "\u091b",
    j: "\u091c",
    jh: "\u091d",
    ñ: "\u091e",
    ṭ: "\u091f",
    ṭh: "\u0920",
    ḍ: "\u0921",
    ḍh: "\u0922",
    ṇ: "\u0923",
    t: "\u0924",
    th: "\u0925",
    d: "\u0926",
    dh: "\u0927",
    n: "\u0928",
    p: "\u092a",
    ph: "\u092b",
    b: "\u092c",
    bh: "\u092d",
    m: "\u092e",
    y: "\u092f",
    r: "\u0930",
    l: "\u0932",
    v: "\u0935",
    ś: "\u0936",
    ṣ: "\u0937",
    s: "\u0938",
    h: "\u0939",
  };
  const DEVA_MARKS = {
    [CANDRABINDU_IAST]: "\u0901",
    ṃ: "\u0902",
    ḥ: "\u0903",
  };
  const DEVA_PUNCT = {
    "|": "\u0964",
    "||": "\u0965",
    "'": "\u093d",
  };
  const DEVA_DIGITS = {};
  for (let d = 0; d < 10; d++) {
    DEVA_DIGITS[String(d)] = String.fromCodePoint(0x0966 + d);
  }

  // Siddham tables (Unicode U+11580..U+115FF)
  const SIDD_VIRAMA = "\u{115BF}";
  const SIDD_NUKTA = "\u{115C0}";
  const SIDD_INDEP_VOWELS = {
    a: "\u{11580}",
    ā: "\u{11581}",
    i: "\u{11582}",
    ī: "\u{11583}",
    u: "\u{11584}",
    ū: "\u{11585}",
    ṛ: "\u{11586}",
    ṝ: "\u{11587}",
    ḷ: "\u{11588}",
    ḹ: "\u{11589}",
    e: "\u{1158A}",
    ai: "\u{1158B}",
    o: "\u{1158C}",
    au: "\u{1158D}",
  };
  const SIDD_ALT_INDEP_VOWELS = {
    "\u{115D8}": "i",
    "\u{115D9}": "i",
    "\u{115DA}": "ī",
    "\u{115DB}": "u",
  };
  const SIDD_VOWEL_SIGNS = {
    a: "",
    ā: "\u{115AF}",
    i: "\u{115B0}",
    ī: "\u{115B1}",
    u: "\u{115B2}",
    ū: "\u{115B3}",
    ṛ: "\u{115B4}",
    ṝ: "\u{115B5}",
    e: "\u{115B8}",
    ai: "\u{115B9}",
    o: "\u{115BA}",
    au: "\u{115BB}",
  };
  const SIDD_ALT_VOWEL_SIGNS = {
    "\u{115DC}": "u",
    "\u{115DD}": "ū",
  };
  const SIDD_CONSONANTS = {
    k: "\u{1158E}",
    kh: "\u{1158F}",
    g: "\u{11590}",
    gh: "\u{11591}",
    ṅ: "\u{11592}",
    c: "\u{11593}",
    ch: "\u{11594}",
    j: "\u{11595}",
    jh: "\u{11596}",
    ñ: "\u{11597}",
    ṭ: "\u{11598}",
    ṭh: "\u{11599}",
    ḍ: "\u{1159A}",
    ḍh: "\u{1159B}",
    ṇ: "\u{1159C}",
    t: "\u{1159D}",
    th: "\u{1159E}",
    d: "\u{1159F}",
    dh: "\u{115A0}",
    n: "\u{115A1}",
    p: "\u{115A2}",
    ph: "\u{115A3}",
    b: "\u{115A4}",
    bh: "\u{115A5}",
    m: "\u{115A6}",
    y: "\u{115A7}",
    r: "\u{115A8}",
    l: "\u{115A9}",
    v: "\u{115AA}",
    ś: "\u{115AB}",
    ṣ: "\u{115AC}",
    s: "\u{115AD}",
    h: "\u{115AE}",
  };
  const SIDD_MARKS = {
    [CANDRABINDU_IAST]: "\u{115BC}",
    ṃ: "\u{115BD}",
    ḥ: "\u{115BE}",
  };
  const SIDD_PUNCT = {
    "|": "\u{115C2}",
    "||": "\u{115C3}",
    "'": "'",
  };
  const SIDD_DIGITS = {};
  for (let d = 0; d < 10; d++) {
    SIDD_DIGITS[String(d)] = String(d);
  }

  function invertMap(obj, skipEmpty) {
    const rev = {};
    for (const [k, v] of Object.entries(obj)) {
      if (skipEmpty && !v) continue;
      rev[v] = k;
    }
    return rev;
  }

  const DEVA_REV_INDEP = invertMap(DEVA_INDEP_VOWELS, false);
  const DEVA_REV_SIGN = invertMap(DEVA_VOWEL_SIGNS, true);
  const DEVA_REV_CONS = Object.assign(invertMap(DEVA_CONSONANTS, false), { "\u0933": "l" }); // ळ fallback
  const DEVA_REV_MARK = invertMap(DEVA_MARKS, false);
  const DEVA_REV_PUNCT = invertMap(DEVA_PUNCT, false);
  const DEVA_REV_DIGIT = invertMap(DEVA_DIGITS, false);

  const SIDD_REV_INDEP = Object.assign(invertMap(SIDD_INDEP_VOWELS, false), SIDD_ALT_INDEP_VOWELS);
  const SIDD_REV_SIGN = Object.assign(invertMap(SIDD_VOWEL_SIGNS, true), SIDD_ALT_VOWEL_SIGNS);
  const SIDD_REV_CONS = invertMap(SIDD_CONSONANTS, false);
  const SIDD_REV_MARK = invertMap(SIDD_MARKS, false);
  const SIDD_REV_PUNCT = {
    "\u{115C2}": "|",
    "\u{115C3}": "||",
  };

  const ISO15919_REPLACEMENTS = [
    ["r\u0325\u0304", "ṝ"],
    ["R\u0325\u0304", "Ṝ"],
    ["l\u0325\u0304", "ḹ"],
    ["L\u0325\u0304", "Ḹ"],
    ["r\u0325", "ṛ"],
    ["R\u0325", "Ṛ"],
    ["l\u0325", "ḷ"],
    ["L\u0325", "Ḷ"],
    ["ē", "e"],
    ["Ē", "E"],
    ["ō", "o"],
    ["Ō", "O"],
    ["ṁ", "ṃ"],
    ["Ṁ", "ṃ"],
  ];

  function normalizeIso15919ToIast(text) {
    let norm = String(text).normalize("NFC");
    for (const [src, dst] of ISO15919_REPLACEMENTS) {
      if (norm.includes(src)) {
        norm = norm.split(src).join(dst);
      }
    }
    return norm;
  }

  const QUOTE_CHARS = new Set(["'", "\u2018", "\u2019"]);
  const QUOTE_OPEN_PREV = new Set(["(", "[", "{"]);
  const QUOTE_CLOSE_NEXT = new Set([".", ",", ";", ":", "!", "?", "|", ")", "]", "}"]);

  /**
   * Code-point exact port of Python `_find_paired_quote_positions`:
   * `(?:^|(?<=[\s(\[{]))['\u2018\u2019](\S(?:[^'\u2018\u2019\r\n]*?\S)?)['\u2018\u2019](?=$|[\s.,;:!?|)\]}])`
   * Operates directly on `cps` (Array.from(text)) so astral code points never shift indices.
   */
  function findPairedQuotePositions(cps) {
    const positions = new Set();
    const n = cps.length;
    let i = 0;
    while (i < n) {
      const ch = cps[i];
      if (!QUOTE_CHARS.has(ch)) {
        i++;
        continue;
      }
      const prevOk = i === 0 || isPySpace(cps[i - 1]) || QUOTE_OPEN_PREV.has(cps[i - 1]);
      if (!prevOk || i + 2 >= n || isPySpace(cps[i + 1])) {
        i++;
        continue;
      }
      // The closing quote is the first position j where the character before it is non-space and the one after
      // it may follow a quotation. Characters strictly inside may not be quotes or line breaks, but the last
      // one may be a quote, because the pattern ends with `\S`.
      let matchedClose = -1;
      for (let j = i + 2; j < n; j++) {
        if (
          QUOTE_CHARS.has(cps[j]) &&
          !isPySpace(cps[j - 1]) &&
          (j + 1 === n || isPySpace(cps[j + 1]) || QUOTE_CLOSE_NEXT.has(cps[j + 1]))
        ) {
          matchedClose = j;
          break;
        }
        const inner = cps[j - 1];
        if (j - 1 >= i + 2 && (QUOTE_CHARS.has(inner) || inner === "\r" || inner === "\n")) break;
      }
      if (matchedClose !== -1) {
        positions.add(i);
        positions.add(matchedClose);
        i = matchedClose + 1;
      } else {
        i++;
      }
    }
    return positions;
  }

  const SKT_DIAC_SET = new Set(Array.from("āīūṛṝḷḹṅñṭḍṇśṣ"));
  const AVAGRAHA_PREV_SET = new Set(["e", "o", "ā", "a", "|", "।", "॥"]);

  function isAvagrahaAt(cps, pos, quotePositions) {
    const ch = cps[pos];
    if (ch === "\u02bc") {
      return true;
    }
    if (ch !== "'" && ch !== "\u2019") {
      return false;
    }
    if (quotePositions.has(pos)) {
      return false;
    }
    let k = pos - 1;
    while (k >= 0 && isPySpace(cps[k])) {
      k--;
    }
    const prevNonspace = k >= 0 ? cps[k].toLowerCase() : "";
    const nextCh = pos + 1 < cps.length ? cps[pos + 1].toLowerCase() : "";
    const nextIsSktLetter = Boolean(nextCh && (isPyAlpha(nextCh) || SKT_DIAC_SET.has(nextCh)));
    if (!nextIsSktLetter) {
      return false;
    }
    if (k < 0 || AVAGRAHA_PREV_SET.has(prevNonspace)) {
      return true;
    }
    const prevCh = pos > 0 ? cps[pos - 1].toLowerCase() : "";
    return isPySpace(prevCh);
  }

  function makeToken(kind, value) {
    return { kind, value };
  }

  const VOWEL_KEYS_SORTED = [...VOWELS_CANONICAL].sort((a, b) => b.length - a.length);
  const CONS_KEYS_SORTED = [...CONSONANTS_CANONICAL].sort((a, b) => b.length - a.length);
  const HK_KEYS_SORTED = Object.keys(HK_TO_CANONICAL).sort((a, b) => b.length - a.length);
  const SLP1_KEYS_SORTED = Object.keys(SLP1_TO_CANONICAL).sort((a, b) => b.length - a.length);

  function cpsStartsWith(cps, pos, targetStr) {
    // targetStr in IAST/HK/SLP1 keys consists strictly of BMP single code points (or m + \u0310 = 2 code points)
    const tLen = targetStr.length;
    if (pos + tLen > cps.length) return false;
    for (let k = 0; k < tLen; k++) {
      if (cps[pos + k] !== targetStr[k]) return false;
    }
    return true;
  }

  function tokenizeIast(text) {
    const s = normalizeIso15919ToIast(text);
    const cps = Array.from(s);
    const quotePositions = findPairedQuotePositions(cps);
    const tokens = [];
    let i = 0;
    const n = cps.length;

    while (i < n) {
      const ch = cps[i];
      if (ch === "\u200c" || ch === "\u200d") {
        i++;
        continue;
      }
      if (ch === "\u0950") {
        tokens.push(makeToken("vowel", "o"));
        tokens.push(makeToken("mark", "ṃ"));
        i++;
        continue;
      }
      if (ch === "|" && i + 1 < n && cps[i + 1] === "|") {
        tokens.push(makeToken("punct", "||"));
        i += 2;
        continue;
      }
      if (ch === "|") {
        tokens.push(makeToken("punct", "|"));
        i++;
        continue;
      }
      if (isAvagrahaAt(cps, i, quotePositions)) {
        tokens.push(makeToken("punct", "'"));
        i++;
        continue;
      }
      if (
        (ch === "m" || ch === "M") &&
        i + 1 < n &&
        cps[i + 1] === "\u0310"
      ) {
        tokens.push(makeToken("mark", CANDRABINDU_IAST));
        i += 2;
        continue;
      }

      const lowCh = ch.toLowerCase();
      if (lowCh === "ï") {
        tokens.push(makeToken("vowel", "i"));
        i++;
        continue;
      }
      if (lowCh === "ü") {
        tokens.push(makeToken("vowel", "u"));
        i++;
        continue;
      }
      if (
        ch === ":" &&
        i > 0 &&
        i + 1 < n &&
        cps[i - 1].toLowerCase() === "a" &&
        (cps[i + 1].toLowerCase() === "i" || cps[i + 1].toLowerCase() === "u")
      ) {
        i++;
        continue;
      }

      const lowSlice = cps
        .slice(i, i + 3)
        .join("")
        .toLowerCase();
      if (lowSlice.startsWith("ṃ")) {
        tokens.push(makeToken("mark", "ṃ"));
        i++;
        continue;
      }
      if (lowSlice.startsWith("ḥ")) {
        tokens.push(makeToken("mark", "ḥ"));
        i++;
        continue;
      }
      if (isAsciiDigit(ch)) {
        tokens.push(makeToken("digit", ch));
        i++;
        continue;
      }

      let matched = false;
      for (const vk of VOWEL_KEYS_SORTED) {
        if (lowSlice.startsWith(vk)) {
          tokens.push(makeToken("vowel", vk));
          i += vk.length;
          matched = true;
          break;
        }
      }
      if (matched) continue;

      for (const ck of CONS_KEYS_SORTED) {
        if (lowSlice.startsWith(ck)) {
          tokens.push(makeToken("cons", ck));
          i += ck.length;
          matched = true;
          break;
        }
      }
      if (matched) continue;

      tokens.push(makeToken("other", ch));
      i++;
    }
    return tokens;
  }

  function tokenizeHk(text) {
    const cps = Array.from(text);
    const quotePositions = findPairedQuotePositions(cps);
    const tokens = [];
    let i = 0;
    const n = cps.length;

    while (i < n) {
      const ch = cps[i];
      if (isAsciiDigit(ch)) {
        tokens.push(makeToken("digit", ch));
        i++;
        continue;
      }
      if (ch === "'" || ch === "\u2019" || ch === "\u02bc") {
        if (isAvagrahaAt(cps, i, quotePositions)) {
          tokens.push(makeToken("punct", "'"));
        } else {
          tokens.push(makeToken("other", ch));
        }
        i++;
        continue;
      }
      if (
        ch === ":" &&
        i > 0 &&
        i + 1 < n &&
        cps[i - 1] === "a" &&
        (cps[i + 1] === "i" || cps[i + 1] === "u")
      ) {
        i++;
        continue;
      }
      if (cpsStartsWith(cps, i, "lR") && !cpsStartsWith(cps, i, "lRR")) {
        const prevIsVowel = tokens.length > 0 && tokens[tokens.length - 1].kind === "vowel";
        if (prevIsVowel) {
          tokens.push(makeToken("cons", "l"));
          tokens.push(makeToken("vowel", "ṛ"));
          i += 2;
          continue;
        }
      }
      let matched = false;
      for (const k of HK_KEYS_SORTED) {
        if (k === "'") continue;
        if (cpsStartsWith(cps, i, k)) {
          const [kind, val] = HK_TO_CANONICAL[k];
          tokens.push(makeToken(kind, val));
          i += k.length;
          matched = true;
          break;
        }
      }
      if (!matched) {
        tokens.push(makeToken("other", ch));
        i++;
      }
    }
    return tokens;
  }

  function tokenizeSlp1(text) {
    const cps = Array.from(text);
    const quotePositions = findPairedQuotePositions(cps);
    const tokens = [];
    let i = 0;
    const n = cps.length;

    while (i < n) {
      const ch = cps[i];
      if (isAsciiDigit(ch)) {
        tokens.push(makeToken("digit", ch));
        i++;
        continue;
      }
      // Protect decimal points between digits
      if (
        ch === "." &&
        i > 0 &&
        i + 1 < n &&
        PY_DIGIT_RE.test(cps[i - 1]) &&
        PY_DIGIT_RE.test(cps[i + 1])
      ) {
        tokens.push(makeToken("other", "."));
        i++;
        continue;
      }
      if (ch === "'" || ch === "\u2019" || ch === "\u02bc") {
        if (isAvagrahaAt(cps, i, quotePositions)) {
          tokens.push(makeToken("punct", "'"));
        } else {
          tokens.push(makeToken("other", ch));
        }
        i++;
        continue;
      }
      let matched = false;
      for (const k of SLP1_KEYS_SORTED) {
        if (k === "'") continue;
        if (cpsStartsWith(cps, i, k)) {
          const [kind, val] = SLP1_TO_CANONICAL[k];
          tokens.push(makeToken(kind, val));
          i += k.length;
          matched = true;
          break;
        }
      }
      if (!matched) {
        tokens.push(makeToken("other", ch));
        i++;
      }
    }
    return tokens;
  }

  function tokenizeAbugida(text, opts) {
    const {
      virama,
      nukta,
      revIndep,
      revSign,
      revCons,
      revMark,
      revPunct,
      revDigit,
      parseAsciiAvagraha = false,
    } = opts;
    const cps = Array.from(text);
    const quotePositions = parseAsciiAvagraha ? findPairedQuotePositions(cps) : new Set();
    const tokens = [];
    let i = 0;
    const n = cps.length;

    while (i < n) {
      const ch = cps[i];
      if (ch === "\u200c" || ch === "\u200d" || ch === nukta) {
        i++;
        continue;
      }
      if (
        parseAsciiAvagraha &&
        (ch === "'" || ch === "\u2019" || ch === "\u02bc") &&
        !quotePositions.has(i)
      ) {
        const nextCh = i + 1 < n ? cps[i + 1] : "";
        if (nextCh && (Object.prototype.hasOwnProperty.call(revCons, nextCh) || Object.prototype.hasOwnProperty.call(revIndep, nextCh))) {
          tokens.push(makeToken("punct", "'"));
          i++;
          continue;
        }
      }
      if (ch === "\u0950") {
        tokens.push(makeToken("vowel", "o"));
        tokens.push(makeToken("mark", "ṃ"));
        i++;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(revCons, ch)) {
        tokens.push(makeToken("cons", revCons[ch]));
        let step = 1;
        if (i + step < n && cps[i + step] === nukta) {
          step++;
        }
        if (i + step < n && cps[i + step] === virama) {
          i += step + 1;
        } else if (i + step < n && Object.prototype.hasOwnProperty.call(revSign, cps[i + step])) {
          tokens.push(makeToken("vowel", revSign[cps[i + step]]));
          i += step + 1;
        } else {
          tokens.push(makeToken("vowel", "a"));
          i += step;
        }
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(revIndep, ch)) {
        tokens.push(makeToken("vowel", revIndep[ch]));
        i++;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(revMark, ch)) {
        tokens.push(makeToken("mark", revMark[ch]));
        i++;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(revPunct, ch)) {
        tokens.push(makeToken("punct", revPunct[ch]));
        i++;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(revDigit, ch)) {
        tokens.push(makeToken("digit", revDigit[ch]));
        i++;
        continue;
      }
      if (isAsciiDigit(ch)) {
        tokens.push(makeToken("digit", ch));
        i++;
        continue;
      }
      tokens.push(makeToken("other", ch));
      i++;
    }
    return tokens;
  }

  function tokenizeRaw(text, script) {
    if (script === "iast") return tokenizeIast(text);
    if (script === "hk") return tokenizeHk(text);
    if (script === "slp1") return tokenizeSlp1(text);
    if (script === "devanagari") {
      return tokenizeAbugida(text, {
        virama: DEVA_VIRAMA,
        nukta: DEVA_NUKTA,
        revIndep: DEVA_REV_INDEP,
        revSign: DEVA_REV_SIGN,
        revCons: DEVA_REV_CONS,
        revMark: DEVA_REV_MARK,
        revPunct: DEVA_REV_PUNCT,
        revDigit: DEVA_REV_DIGIT,
        parseAsciiAvagraha: false,
      });
    }
    // Normalize Unicode NFD Siddham two-part vowels (U+115B8+U+115AF -> U+115BA, U+115B9+U+115AF -> U+115BB)
    const siddNorm = text
      .normalize("NFC")
      .split("\u{115B8}\u{115AF}")
      .join("\u{115BA}")
      .split("\u{115B9}\u{115AF}")
      .join("\u{115BB}");
    return tokenizeAbugida(siddNorm, {
      virama: SIDD_VIRAMA,
      nukta: SIDD_NUKTA,
      revIndep: SIDD_REV_INDEP,
      revSign: SIDD_REV_SIGN,
      revCons: SIDD_REV_CONS,
      revMark: SIDD_REV_MARK,
      revPunct: SIDD_REV_PUNCT,
      revDigit: {},
      parseAsciiAvagraha: true,
    });
  }

  /** Split text into plain parts and protected spans (inline code, URLs, Taishō citations). */
  function splitProtected(text) {
    const src = String(text === undefined || text === null ? "" : text);
    const parts = [];
    let cursor = 0;
    let m;
    PROTECTED_SPAN_RE.lastIndex = 0;
    while ((m = PROTECTED_SPAN_RE.exec(src)) !== null) {
      if (m.index > cursor) parts.push({ text: src.slice(cursor, m.index), isProtected: false });
      parts.push({ text: m[0], isProtected: true });
      cursor = m.index + m[0].length;
    }
    if (cursor < src.length) parts.push({ text: src.slice(cursor), isProtected: false });
    return parts;
  }

  /**
   * Write full-width letters and bars, typed through a Chinese IME, and daṇḍas as they are typed in roman text: "vajｒa ॥"
   * is "vajra ||". Code spans, URLs and citations stay. The engine does not do this by itself; whoever checks a text before
   * converting it has to check and convert the same letters. As `normalize_roman_width` in translit.py.
   */
  function normalizeRomanWidth(text) {
    return splitProtected(text)
      .map((p) =>
        p.isProtected
          ? p.text
          : p.text
              .replace(/[\uFF21-\uFF3A\uFF41-\uFF5A\uFF5C]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
              .replace(/[\u0965\u{115C3}]/gu, "||")
              .replace(/[\u0964\u{115C2}]/gu, "|")
      )
      .join("");
  }

  function tokenize(text, sourceScript, options = {}) {
    const { preserveProtected = true, stripSiddhamSign = false } = options;
    const script = String(sourceScript || "")
      .toLowerCase()
      .trim();
    if (!SUPPORTED_SET.has(script)) {
      throw new Error(`Unsupported source script '${sourceScript}'.`);
    }

    let src = String(text === undefined || text === null ? "" : text);
    if (stripSiddhamSign && src.includes(SIDDHAM_SIGN_INVOCATION)) {
      // Same as Python re.MULTILINE `^`. Written without lookbehind: Safari before 16.4 cannot parse one.
      src = src.replace(/(^|\n)\u{115C1}[ \t]*/gu, "$1");
    }

    if (preserveProtected && (script === "iast" || script === "hk" || script === "slp1")) {
      const tokens = [];
      for (const part of splitProtected(src)) {
        if (part.isProtected) {
          tokens.push(makeToken("other", part.text));
          continue;
        }
        // Append one by one: spreading a long array into push() overflows the call stack.
        for (const tok of tokenizeRaw(part.text, script)) tokens.push(tok);
      }
      return tokens;
    }

    return tokenizeRaw(src, script);
  }

  function renderAbugida(tokens, opts) {
    const { virama, indepVowels, vowelSigns, consonants, marks, punct, digits } = opts;
    const out = [];
    let i = 0;
    const n = tokens.length;
    while (i < n) {
      const tok = tokens[i];
      if (tok.kind === "cons") {
        out.push(consonants[tok.value]);
        if (i + 1 < n && tokens[i + 1].kind === "vowel") {
          const v = tokens[i + 1].value;
          if (Object.prototype.hasOwnProperty.call(vowelSigns, v)) {
            out.push(vowelSigns[v]);
            i += 2;
          } else {
            out.push(virama);
            out.push(indepVowels[v]);
            i += 2;
          }
        } else {
          out.push(virama);
          i += 1;
        }
      } else if (tok.kind === "vowel") {
        out.push(indepVowels[tok.value]);
        i += 1;
      } else if (tok.kind === "mark") {
        out.push(marks[tok.value]);
        i += 1;
      } else if (tok.kind === "punct") {
        out.push(Object.prototype.hasOwnProperty.call(punct, tok.value) ? punct[tok.value] : tok.value);
        i += 1;
      } else if (tok.kind === "digit") {
        out.push(Object.prototype.hasOwnProperty.call(digits, tok.value) ? digits[tok.value] : tok.value);
        i += 1;
      } else {
        out.push(tok.value);
        i += 1;
      }
    }
    return out.join("");
  }

  // The spaces a writer leaves between words: the ASCII space, the no-break space, and the full-width space of a Chinese IME
  const WORD_SPACES = new Set([" ", "\u00a0", "\u3000"]);

  /**
   * Drop the spaces between a word that ends in a consonant and the letter that begins the next word.
   *
   * A manuscript writes `bhagavat uṣṇīṣa` with `t` and `u` in one akṣara, `tu`, and `sphur jvala` with the conjunct
   * `rjva`; a word-final consonant never stands alone under a virāma there. Only this is joined: spaces after a vowel,
   * anusvāra or visarga stay, and so do line breaks, daṇḍas, digits, other punctuation and protected spans, since none
   * of them is a letter to join to. No sandhi is applied: `sarva artha` keeps its space and both of its `a`.
   */
  function joinAcrossSpaces(tokens) {
    const out = [];
    let i = 0;
    const n = tokens.length;
    while (i < n) {
      const tok = tokens[i];
      out.push(tok);
      i += 1;
      if (tok.kind !== "cons") continue;
      let j = i;
      while (j < n && tokens[j].kind === "other" && WORD_SPACES.has(tokens[j].value)) j += 1;
      if (j > i && j < n && (tokens[j].kind === "cons" || tokens[j].kind === "vowel")) i = j;
    }
    return out;
  }

  /** `joinSpaces` applies to Siddham only: see `joinAcrossSpaces`. */
  function renderTokens(tokens, targetScript, options = {}) {
    const { prependSiddhamSign = false, joinSpaces = false } = options;
    const script = String(targetScript || "")
      .toLowerCase()
      .trim();
    if (!SUPPORTED_SET.has(script)) {
      throw new Error(`Unsupported target script '${targetScript}'.`);
    }

    if (script === "iast") {
      const outIast = [];
      for (let idx = 0; idx < tokens.length; idx++) {
        const t = tokens[idx];
        if (
          t.kind === "vowel" &&
          (t.value === "i" || t.value === "u") &&
          idx > 0 &&
          tokens[idx - 1].kind === "vowel" &&
          tokens[idx - 1].value === "a"
        ) {
          outIast.push(t.value === "i" ? "ï" : "ü");
        } else {
          outIast.push(t.value);
        }
      }
      return outIast.join("");
    }

    if (script === "hk") {
      const outHk = [];
      for (let idx = 0; idx < tokens.length; idx++) {
        const t = tokens[idx];
        if (
          t.kind === "vowel" &&
          (t.value === "i" || t.value === "u") &&
          idx > 0 &&
          tokens[idx - 1].kind === "vowel" &&
          tokens[idx - 1].value === "a"
        ) {
          outHk.push(`:${t.value}`);
        } else if (t.kind === "vowel" || t.kind === "cons" || t.kind === "mark" || t.kind === "punct") {
          outHk.push(CANONICAL_TO_HK[t.value]);
        } else {
          outHk.push(t.value);
        }
      }
      return outHk.join("");
    }

    if (script === "slp1") {
      return tokens
        .map((t) =>
          t.kind === "vowel" || t.kind === "cons" || t.kind === "mark" || t.kind === "punct"
            ? CANONICAL_TO_SLP1[t.value]
            : t.value
        )
        .join("");
    }

    if (script === "devanagari") {
      return renderAbugida(tokens, {
        virama: DEVA_VIRAMA,
        indepVowels: DEVA_INDEP_VOWELS,
        vowelSigns: DEVA_VOWEL_SIGNS,
        consonants: DEVA_CONSONANTS,
        marks: DEVA_MARKS,
        punct: DEVA_PUNCT,
        digits: DEVA_DIGITS,
      });
    }

    const rendered = renderAbugida(joinSpaces ? joinAcrossSpaces(tokens) : tokens, {
      virama: SIDD_VIRAMA,
      indepVowels: SIDD_INDEP_VOWELS,
      vowelSigns: SIDD_VOWEL_SIGNS,
      consonants: SIDD_CONSONANTS,
      marks: SIDD_MARKS,
      punct: SIDD_PUNCT,
      digits: SIDD_DIGITS,
    });
    const trimmedStart = rendered.replace(/^[\s\u001c-\u001f\u0085]+/u, "");
    if (prependSiddhamSign && trimmedStart.length > 0 && !trimmedStart.startsWith(SIDDHAM_SIGN_INVOCATION)) {
      return `${SIDDHAM_SIGN_INVOCATION} ${rendered}`;
    }
    return rendered;
  }

  const isSiddham = (script) => String(script || "").toLowerCase().trim() === "siddham";

  /**
   * `joinSpaces` writes a word-final consonant in one akṣara with the next word (`joinAcrossSpaces`). It changes Siddham
   * output only, and leaves text that was Siddham to begin with as its writer spaced it.
   */
  function convertScript(text, sourceScript = "iast", targetScript = "siddham", options = {}) {
    const {
      prependSiddhamSign = false,
      stripSiddhamSign = false,
      preserveProtected = true,
      joinSpaces = false,
    } = options;
    const tokens = tokenize(text, sourceScript, {
      preserveProtected,
      stripSiddhamSign,
    });
    return renderTokens(tokens, targetScript, {
      prependSiddhamSign,
      joinSpaces: joinSpaces && !isSiddham(sourceScript),
    });
  }

  function convertAll(text, sourceScript = "iast", options = {}) {
    const { prependSiddhamSign = false, preserveProtected = true, joinSpaces = false } = options;
    const stripSign = isSiddham(sourceScript);
    const tokens = tokenize(text, sourceScript, {
      preserveProtected,
      stripSiddhamSign: stripSign,
    });
    return {
      siddham: renderTokens(tokens, "siddham", { prependSiddhamSign, joinSpaces: joinSpaces && !stripSign }),
      devanagari: renderTokens(tokens, "devanagari"),
      iast: renderTokens(tokens, "iast"),
      hk: renderTokens(tokens, "hk"),
      slp1: renderTokens(tokens, "slp1"),
    };
  }

  return {
    SUPPORTED_SCRIPTS,
    SIDDHAM_SIGN_INVOCATION,
    CANDRABINDU_IAST,
    normalizeIso15919ToIast,
    splitProtected,
    normalizeRomanWidth,
    tokenize,
    joinAcrossSpaces,
    renderTokens,
    convertScript,
    convertAll,
  };
});
