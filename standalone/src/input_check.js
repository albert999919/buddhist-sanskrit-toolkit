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
 *   the notice offers both, each with its reading in IAST (same rules as scheme_check.py in the Python package). A
 *   line with words of both kinds gets no button, since either reading would spoil part of it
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
  // What must not stay among the aksharas: Latin letters and their marks, and cased letters of other kinds, which are easily
  // taken for Latin ones (U+0430 is Cyrillic). Han characters have no case and may well stand in a line.
  const RE_STRAY_LETTER = /[\p{Script=Latin}\p{Lu}\p{Ll}\p{Lt}\u0300-\u036f~]/u;
  const RE_BAR = /[|\uff5c\u0964\u0965\u{115C2}\u{115C3}]/u; // bars and daṇḍas close a line of Sanskrit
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

  const setOf = (list) => new Set(list.split(" "));
  const VOWELS = setOf("a ā i ī u ū ṛ ṝ ḷ ḹ e ai o au");
  const STOPS = setOf("k g c j ṭ ḍ t d p b");
  const ASPIRATES = setOf("kh gh ch jh ṭh ḍh th dh ph bh");
  const RETROFLEX_STOPS = setOf("ṭ ṭh ḍ ḍh");
  // What may follow these consonants besides a vowel, a mark or the end of the word
  const FOLLOWERS = {
    ṅ: setOf("k kh g gh ṅ n m h ś ṣ s"),
    ñ: setOf("c ch j jh ñ ś"),
    ṇ: setOf("ṭ ṭh ḍ ḍh ṇ m y v h"),
    ś: setOf("c ch n m y r l v ś"),
    ṣ: setOf("k kh ṭ ṭh ṇ p ph m y v ṣ"),
  };
  const BEFORE_RETROFLEX = setOf("ṭ ḍ ṇ ṣ k"); // what may stand before ṭ ṭh ḍ ḍh besides a vowel or a mark
  // Parts of frequent words, in IAST, letter for letter as in scheme_check.py
  const RE_COMMON = new RegExp(
      "^(?:khaṃ$|math[aā]|ath[aāo]|kath[aā]|yath|tathā|eṣ[aāo]|ṣaḍ|ṣaṇ|ṣaṣṭ|ṣaṭ(?:$|[ckptsṭ])|śar(?:aṇ|īr)|śat(?:ru|ā|e|aṃ|ena)|śaṅk|śast|śanai|śaṃk|śāṃ|śo[bckṣ]|śīr|śīt|śve|śuc(?:[aāi])|śur|śuk|dhī|ḍām|ḍomb|oḍ[iy]|paṭ(?:[āuoṭh]|a(?!n)|e(?:$|ṣ|na))|naṭ(?:[eo]$|ī|a(?:$|[ḥṃmksyr]))|ghor|chāy)" +
      "|b[ou]dh|dharm|dhar[aāo]|dhār|dhātu|dhyā|dhūp|dhruv|dhvaj|sādh|[sāa]mādh|vidh|adhi|adho|adhv|nidh|madhy|medh|mūrdh|krodh|rudh[iry]|badh|dadh|sudh|sidh|udh[aāv]|yudh|vadh" +
      "|bhagav|bhūt|bhūm|bhāv|khād|tathāg|[iy]athā|sarvath|anyath|prath|caturth|arth|mithy|pṛth|nāth|gāth|vīth|rath[aāe]|amogh|megh|ghoṣ|ghaṇṭ|vighn|saṃgh|jaṅgh|ghāt|ghṛt" +
      "|^bhav|bhakt|bhadr|bhairav|bhikṣ|^bhaya|^bhīt|^bhīm|^bhaga[ḥmṃnv]|^bhed[aeio]|^bhind|^bhuvan|^bhasm|^bhoj|^bhr[aā]m|^bhāry|^bhagn|^bhūy|bhrān" +
      "|^khalu|^khinn|^khed[ao]|^khāh|^khyā|^kharv|^khavajr|^khecar|^dhan[auv]|^dhyey|^dhūm|^dhvaṃs|^dhīr|^dhaval|^ched|^ghasmar|^jhag" +
      "|tāthāg|dhipat|paridh|pidh|vyādh|[ait]dhā$|kath(?:y|it)|keś[iī]|mahiṣ|aśok|ratneś|kramaś|śāśvat|śabar|śyām|viśra[mn]|paraśu|aṃśu|viṇmūtr|triṣu|īrṣy|kalmaṣ|niṣp|nairṛt" +
      "|chind|chatr|phal|phaṭ|sphar|sphur|vairoc|maitr|[aā]iv|prajñ|jñ|maṇ[iḍ]|guṇ|karuṇ|paṭal|paṭṭ|paṭā|paṭh|pāṭh|pīṭh|nāṭ(?:y|ay)|kūṭ|koṭ(?:[īy]|i(?!tṣ)|a[kry])|kuṭ|puṭ" +
      "|ghaṭ|jaṭ(?:[āīh]|i[lk]|in(?!g)|a(?:$|[mṃḥ]))|lāṭ|vikaṭ|kaṭ[āe]|varaṭak|karoṭ|sphuṭ|truṭ|vaṣaṭ|[aā]uṣaṭ|ḍāk|cūḍ|krīḍ|pīḍ|nāḍ[iī]|garuḍ|khaḍg|ṣoḍaś|jhaṭ|(?:^|[^a])tāḍ|jaḍ|gūḍh|dṛḍh|mūḍh|rūḍh|līḍh|gāḍh" +
      "|śūny|śānt|śārip|śakt|śiv|śaśi|śir[ao]|śīl|śīrṣ|śatr|śabd|śāk|śās|śaraṇ|śuddh|śubh|śodh(?!aṣ)|śūl|śmaś|śākh|śikh|śaṅkh|śvās|śraddh|śrāv|śrut|śrot|śrī|śre|ślok|śṛṇ|śṛṅ" +
      "|kāś|deś|(?:^|[^dr])veś[aāeoy]|dveṣ|śvar|kliś|viṃś|triṃś|diś(?:[aāyo]|i(?!n))|(?:^|[^inory])diśe$|diśet|praviś|āviś|āveś|upaviś|aviśet|viśv|viśāl|viśār|viśat|aśv|pārśv|darś|sparś|paśy|paśu|pāś[aāeo]|nāś|naś[yt]|vaś[aāīoye]|(?:^|[^a])kuś[aāo]|akuśal|keś[aāeo]|kośa|kleś" +
      "|īśv|īśa|raśm|(?:^|[^h])yaś[aā]|daś[aāy]|[āor]daśe|kalaś|aiśān|niśc|aniśa(?:$|[ṃḥm])|niśam|niśā|saṃś|aśeṣ|upaśam|praśam|praśas|piśāc|[aāiuoṃ]śc|[aā]naś" +
      "|eṣā[mṃ]|eṣ[uv]$|viṣam|viśeṣ|śeṣ|puruṣ|doṣ(?:[aā]|e[ṇṣ])|(?:^|[^r])doṣo|[aiu]doṣe|roṣ(?:[ā]|a(?:$|[ṇṃḥhksvmy])|it|e[ṇṣ])|toṣ|poṣ[aāy]|tuṣ[ṭykpuāaiv]|duṣ|puṣ[ṭpkmyāaeiṇ]|yoṣ|bhāṣ|bhūṣ|bhīṣ|bhiṣ|abhiṣ|harṣ|varṣ|karṣ(?:[aāiīuoṇṭ]|y[aāo])|niṣ(?:īd|edh|ev|aṇ|ād|y)|kaṣāy|kāṣāy|pāṣāṇ|īṣat|uṣṇ" +
      "|[^v]iṣy|bhaviṣ|^viṣ(?:a[myṃḥk]|āṇ|āp)|nirviṣ|preṣ(?:[aāy]|it)|pratyūṣ|[kdmghsv]ṛ[ṣśtd]|nṛty|gṛh|kṣ"
  );
  // Frequent words told by the capital at their head alone, which SLP1 writes for an aspirate (`_HEAD_WORD_RE` there): Paw,
  // Bavati, Bagavan. Other words of that shape may be names or English: Palace, Pali, Gordon, Binder.
  const RE_HEAD_WORD = new RegExp(
    "^(?:phaṭ(?:$|ṭ|iti)|jhaṭit|bhav(?:at[iu]|ant[iuo]|asi$|e[td]$|edi|eyam|eyu|iṣy)|bhagava[tn]|bhuvan[aāe]|bhakṣ|bhikṣ|bhiṣikt" +
      "|dharm(?:o$|e[ṇṣ]|asy|oday|a[bcdgjklmnprstv].{3})|dhruvam|dhyey|dhvaja|khaḍg|ghoṣ(?:a$|ay|e[ṇn])|ghaṭ(?:a$|ay|asy|e[ṣn])|ghṛt|chind(?:a$|ay|ant|et$)|bhinda$|phalena$)"
  );
  // English words and names that would pass for HK or SLP1, mostly because of a z (`_ENGLISH_RE` there): Kazakh would be kaśakh
  const RE_ENGLISH = new RegExp(
    "^(?:bAe$|mSc$|exFAT$|anesthetiz|chedzoy|cuzco|ghazvanid|kazakh|khazar|khazis?$|kolkhoz|morbidezza|nazcan?$|podhoretz|rhizocephal|vaduz$|valdez|victoza|ziv$|zucchett|zucchin|zukerman|zukor|zurich)"
  );
  const isEnglish = (word) => RE_ENGLISH.test(word[0].toLowerCase() + word.slice(1));
  const RE_ASPIRATE = /[kbdjṭḍ]h|cch|sth/; // frequent in Sanskrit, rare in English
  const RE_ASCII_WORD = /^[A-Za-z~]+$/;
  const RE_HK_WORD = /^[aAiIuURekgGcjJTDNtdnpbmyrlvzSshMHo~]+$/;
  // Spellings that only SLP1 has: vErocana, prajYA, paYca; kfta, dfzwi, rakza without any capital
  const RE_SLP1_WORD = /^[aAiIuUfFxXeEoOkKgGNcCjJYwWqQRtTdDnpPbBmyrlLvSzshMH~]+$/;
  const RE_SLP1_CAP = /[kgcjtdnpbmyrlvszh][EO](?!S$)|jY|[aAiIuUeofF]Y[cCjJ]/;
  const RE_SLP1_ASPIRATE =
    /(?:[aAiIuUfFeEoOMN][KGCJWQTDPB]|kK|gG|cC|jJ|wW|qQ|tT|dD|pP|bB|[gb]D|dB|[rl][KGTDPB]|[nm][TDPB]|Y[CJ]|s[KTP])(?=[aAiIuUfFeEoOyrv])/; // suKa, kaWa
  const RE_SLP1_SMALL = /[kgvmpbtdBDjhs][fF][tdnkgcjpbmvzhRwWqQSTDNGKCJPBHM]|z[wWR]|kz/;
  // Capitals inside a word that begins with a small letter (`_LOWER_WORD_CAPITAL_RE` there): kSa, maNi, varNa, phaT, maRqala
  const RE_LOWER_WORD_CAPITAL = new RegExp(
    "kS|j[JY]|G(?=[kg])|J(?=[cj])|N(?=[TDkg])|Y(?=[cj])|S(?=[TN])" +
      "|z[RwW]|r[NR](?=[aAiIuUeo])|[aAiIuUeoRfE][NR](?=[aAiIuUeoEO])" +
      "|[kgtdpbmhvszjn]R(?=[kgcjtdnpbmyvszTDNGJSMH])" +
      "|[kgcjtdnpbmyrlvszh][EO](?!S\\b)" +
      "|R(?=[wWqQ])|[gd]R(?=h)|[aAiIuUeof]S(?=[pkmyv]|[cC][aAiIuUeoy])" +
      "|[aAiIuUeo]S(?=[aAiIuUeo][MHms]?$|ay[aAe])" +
      "|[aiuAIU]T(?=$|T|h[aAiIuUey])|D(?=g[aAe])"
  );

  // oM, saMgha, hUM, also after a capital: devEH
  const RE_INNER_CAPITAL = /[A-Za-z][MH](?![aAiIuUReo])|[kgGcjJTDNtdnpbmyrlvzSsh][AIU]|^[KCPB][AIU](?=[a-z])/;

  const hasInnerCapital = (w) => /[a-z]/.test(w) && /[A-Z]/.test(w.slice(1));
  const asciiWords = (plain) => (plain.match(RE_READ_WORD) || []).filter((w) => RE_ASCII_WORD.test(w));

  /** True if a word can hardly be IAST. Keep in step with `_is_ascii_scheme_word` in scheme_check.py. */
  function isAsciiSchemeWord(w) {
    if (isEnglish(w)) return false;
    const small = /^[a-z]/.test(w);
    const slp1 = RE_SLP1_WORD.test(w);
    if (small && slp1 && (RE_SLP1_SMALL.test(w) || (RE_SLP1_ASPIRATE.test(w) && !/^[ie][A-Z]/.test(w)))) return true;
    if (!hasInnerCapital(w)) return false;
    if (!RE_HK_WORD.test(w) && (!slp1 || (/^[A-Z]/.test(w) && /[A-Z]{3}|[AIUEO]{2}$/.test(w.slice(1))))) return false;
    return RE_INNER_CAPITAL.test(w) || (small && RE_LOWER_WORD_CAPITAL.test(w));
  }

  /**
   * Count what Sanskrit does not have when `word` is read in `scheme`: "maRi" as HK is "maṛi". A capital at the head
   * of the word is not counted: it may only start a sentence. Keep in step with `_word_flaws` in scheme_check.py.
   */
  function wordFlaws(word, scheme) {
    const tokens = T.tokenize(word, scheme, { preserveProtected: false });
    const at = (i) => (i >= 0 && i < tokens.length ? tokens[i].value : "");
    const isCons = (i) => i >= 0 && i < tokens.length && tokens[i].kind === "cons";
    let flaws = 0;
    tokens.forEach((tok, i) => {
      if (i === 0 && /^[A-Z]/.test(word)) return;
      const prev = at(i - 1);
      const after = at(i + 1);
      const v = tok.value;
      let bad = false;
      if (tok.kind === "other") bad = hasInnerCapital(word) || RE_SLP1_SMALL.test(word);
      else if (tok.kind === "vowel") bad = VOWELS.has(prev) || (i > 0 && tokens[i - 1].kind === "mark");
      else if (v === "h") bad = STOPS.has(prev) || ASPIRATES.has(prev);
      else if (ASPIRATES.has(v) && (STOPS.has(after) || ASPIRATES.has(after))) bad = true;
      else if (RETROFLEX_STOPS.has(v)) bad = isCons(i - 1) && !BEFORE_RETROFLEX.has(prev);
      else if (Object.prototype.hasOwnProperty.call(FOLLOWERS, v)) {
        if (v === "ṅ" || v === "ñ") bad = VOWELS.has(after) && !["ṅ", "ñ", "j", "c"].includes(prev);
        else if (v === "ṇ") bad = after === "h" && isCons(i - 1);
        else if (v === "ś") bad = prev === "k";
        else if (i === 0) {
          bad = !(after === "ṭ" || after === "ṭh" || ((after === "a" || after === "o") && ["ṭ", "ḍ", "ṇ", "ṣ"].includes(at(2))));
        }
        bad = bad || (isCons(i + 1) && !FOLLOWERS[v].has(after));
      }
      if (bad) flaws++;
    });
    return flaws;
  }

  const familiar = (iast) => (RE_COMMON.test(iast) ? 2 : RE_ASPIRATE.test(iast) ? 1 : 0);

  /**
   * A word in IAST. A capital that only stands at its head may just start a sentence (Sarva, This), so it is lowered,
   * unless it is an aspirate of SLP1 that makes a frequent word of it: "Bavati" is bhavati. As `_meant` in scheme_check.py
   */
  function meant(word, scheme) {
    const read = (w) => T.convertScript(w, scheme, "iast");
    if (!/^[^A-Z]+$/.test(word.slice(1))) return read(word);
    const plain = read(word.toLowerCase());
    if (scheme === "slp1" && /^[KGCJWQTDPB]/.test(word) && familiar(plain) < 2 && familiar(read(word)) === 2) return read(word);
    return plain;
  }

  function judgeSchemeWord(word) {
    const [hk, slp1] = ["hk", "slp1"].map((s) => wordFlaws(word, s));
    const none = { hk, slp1, only: "" };
    if (word.length < 3 || word === word.toUpperCase() || (hk && slp1) || isEnglish(word)) return none;
    const [hkKnown, slp1Known] = ["hk", "slp1"].map((s) => familiar(meant(word, s)));
    let only;
    if (!hk && !slp1) {
      if ((hkKnown === 2) === (slp1Known === 2)) return none;
      only = hkKnown === 2 ? "hk" : "slp1";
    } else {
      only = slp1 ? "hk" : "slp1";
      // The aspirate of an SLP1 word may be no more than its first letter: WordPress
      const known = slp1 ? hkKnown : slp1Known < 2 && /^[A-Z]/.test(word) ? 0 : slp1Known;
      if (!known && !isAsciiSchemeWord(word)) return none;
    }
    // Phalanx and Earthwork have letters that HK lacks; the B of Buddha may just start a sentence
    return hasOther(word[0].toLowerCase() + word.slice(1), only) ? none : { hk, slp1, only };
  }

  const hasOther = (word, scheme) => T.tokenize(word, scheme, { preserveProtected: false }).some((t) => t.kind === "other");

  /**
   * True if nothing but the capital at its head speaks for SLP1 (Pala, phala) and the word may as well be a name or English
   * (Palace, Pali). Such a word counts only beside other SLP1 words or in a line set as Sanskrit. As `_is_head_only` there.
   */
  function judgeHeadOnly(word, only) {
    if (only !== "slp1" || !/^[KGCJWQTDPB][^A-Z]*$/.test(word)) return false;
    return familiar(T.convertScript(word.toLowerCase(), "slp1", "iast")) < 2 && !RE_HEAD_WORD.test(T.convertScript(word, "slp1", "iast"));
  }

  const RE_COMMON_ALL = new RegExp(RE_COMMON.source, "g");
  const RE_CAMEL_CASE = /^(?:[A-Z][a-z]{2,}){2,}$/; // DevaDatta, GuhyaSamaja
  /**
   * True if a word would come out wrong as IAST. Every check of text read as IAST asks this question, so that no line is
   * reported in one place and passed over in another. Keep in step with `_is_misread_as_iast` in scheme_check.py.
   *
   * That is a word that can hardly be IAST, and one that makes sense in HK or SLP1 only, if IAST lacks some of its letters
   * (ziva, Paw) or if a frequent word appears in that scheme only (praviSati, BAvayet). "bodhi" is the same in all of
   * them, and names such as bodhiSattva and DevaDatta are left alone. `headWords` adds the words that need support from
   * their line.
   */
  function judgeAsIast(w, only, headOnly) {
    if (isAsciiSchemeWord(w)) return true;
    if (!only || headOnly) return false;
    if (hasOther(w, "iast")) return true;
    const known = w.toLowerCase().match(RE_COMMON_ALL) || [];
    return !RE_CAMEL_CASE.test(w) && (meant(w, only).match(RE_COMMON_ALL) || []).some((p) => !known.includes(p));
  }

  const judged = new Map(); // the same words come back with every key typed
  /**
   * Flaws of the word in either scheme; `only` is the scheme it makes sense in if it does so in one only; `misread` is
   * set if it would come out wrong as IAST, `headOnly` if it needs support from its line for that.
   */
  function wordJudgement(word) {
    let j = judged.get(word);
    if (!j) {
      if (judged.size > 20000) judged.clear();
      j = judgeSchemeWord(word);
      j.headOnly = judgeHeadOnly(word, j.only);
      j.misread = judgeAsIast(word, j.only, j.headOnly);
      judged.set(word, j);
    }
    return j;
  }

  const isMisreadAsIast = (w) => wordJudgement(w).misread;

  /** The words of a text that would come out wrong as IAST, as `_misread_words` in scheme_check.py. */
  function misreadWords(text, sanskrit) {
    const supported = headWords(text, sanskrit);
    return asciiWords(plainText(text)).filter((w) => isMisreadAsIast(w) || supported.includes(w));
  }

  /**
   * The words told by the capital at their head alone (Pala) that count after all: beside other SLP1 words, and in a line
   * known to be Sanskrit, by its bars or because the caller says so; in neither case beside IAST letters.
   */
  function headWords(text, sanskrit) {
    if (!asciiWords(plainText(text)).some((w) => wordJudgement(w).headOnly)) return [];
    const found = cutLines(text).map((l) => {
      const plain = plainText(l.raw);
      const words = asciiWords(plain);
      const besideSlp1 = words.some((w) => wordJudgement(w).only === "slp1" && !wordJudgement(w).headOnly);
      if (RE_IAST_ONLY.test(plain) || !(sanskrit || RE_BAR.test(plain) || besideSlp1)) return [];
      return words.filter((w) => wordJudgement(w).headOnly);
    });
    return uniq([].concat(...found));
  }

  /**
   * Words of a line that make sense in HK only and those that do in SLP1 only, as `scheme_evidence` in scheme_check.py.
   * Beside IAST letters a plain word such as "bodhi" is IAST; only words that would be misread as IAST count there.
   * `sanskrit`: see `headWords`.
   */
  function schemeEvidence(text, sanskrit) {
    const plain = plainText(text);
    const words = uniq(asciiWords(plain)).filter((w) => !wordJudgement(w).headOnly && (!RE_IAST_ONLY.test(plain) || isMisreadAsIast(w)));
    const of = (scheme) => words.filter((w) => wordJudgement(w).only === scheme);
    return { hk: of("hk"), slp1: of("slp1").concat(headWords(text, sanskrit)) };
  }

  /**
   * True if the first letter of a word told by its capital alone has a value in HK. HK makes "ḍarma" of Darma and "ṅordon" of
   * Gordon, which is wrong for a name as well, so there the word is asked about. As `_read_as_sanskrit` there.
   */
  const readAsSanskrit = (text) => asciiWords(plainText(text)).some((w) => /^[GJTD]/.test(w) && wordJudgement(w).headOnly);

  function readingFlaws(plain, scheme) {
    return asciiWords(plain).reduce((n, w) => n + wordJudgement(w)[scheme], 0);
  }

  /**
   * A line in IAST, words without IAST letters read in `scheme`. Capitals that only start a sentence are lowered. Beside
   * IAST letters "vai" and "buddha" are IAST already; read as SLP1 they would become "vaï" and "budd-ha".
   */
  function rewriteInIast(text, scheme) {
    const besideIast = RE_IAST_ONLY.test(plainText(text));
    const isIast = (w) => besideIast && scheme === "slp1" && w.search(RE_SLP1_DIGRAPH) >= 0 && !isMisreadAsIast(w);
    return mapPlain(lowerCapitals(text, scheme), (t) =>
      t.normalize("NFC").replace(RE_READ_WORD, (w) => (RE_ASCII_WORD.test(w) && !isIast(w) ? T.convertScript(w, scheme, "iast") : w))
    );
  }

  const MAX_SHOWN_WORD = 24;
  function cutWord(w, at) {
    const all = Array.from(w);
    if (all.length <= MAX_SHOWN_WORD) return w;
    const start = Math.max(0, (at || 0) - 8);
    const end = start + MAX_SHOWN_WORD - 1;
    return (start ? "…" : "") + all.slice(start, end).join("") + (end < all.length ? "…" : "");
  }

  /** Letters of a word that the scheme does not have and that would stay in the result: f in HK. */
  const lettersLeft = (word, scheme) =>
    uniq(T.tokenize(word, scheme, { preserveProtected: false }).filter((t) => t.kind === "other").map((t) => t.value)).join(" ");

  /**
   * Read HK / SLP1 spelling both ways. `word` is the first word that differs, one with a capital if possible; `hk` and
   * `slp1` are its readings for display: long ones are cut where they begin to differ, letters that the scheme does not
   * have are named. `order` has the likelier scheme first. null if every word is the same in both, as in "oM hUM".
   */
  function asciiReadings(text, sanskrit) {
    const plain = plainText(text);
    const words = asciiWords(plain);
    for (const word of words.filter(hasInnerCapital).concat(words)) {
      const [hk, slp1] = ["hk", "slp1"].map((s) => Array.from(T.convertScript(word, s, "iast")));
      if (hk.join("") === slp1.join("")) continue;
      const differ = hk.findIndex((c, i) => c !== slp1[i]);
      const show = (read, scheme) => {
        const left = lettersLeft(word, scheme);
        return cutWord(read.join(""), differ < 0 ? hk.length : differ) + (left ? `（没有字母 ${left}）` : "");
      };
      const found = schemeEvidence(text, sanskrit);
      const balance = found.slp1.length - found.hk.length || readingFlaws(plain, "hk") - readingFlaws(plain, "slp1");
      return { word, hk: show(hk, "hk"), slp1: show(slp1, "slp1"), order: balance > 0 ? ["slp1", "hk"] : ["hk", "slp1"] };
    }
    return null;
  }

  /** True if some word would come out wrong as IAST: its letters stand where only HK or SLP1 puts them. */
  function looksAscii(text, sanskrit) {
    const plain = plainText(text);
    if (RE_HK_INNER_CAP.test(plain) || headWords(text, sanskrit).length) return true;
    return asciiWords(plain).some(
      (w) =>
        isMisreadAsIast(w) ||
        (RE_SLP1_WORD.test(w) &&
          ((hasInnerCapital(w) && RE_INNER_CAPITAL.test(w)) ||
            (/^[a-z]/.test(w) && (RE_SLP1_CAP.test(w) || RE_SLP1_SMALL.test(w) || (RE_SLP1_ASPIRATE.test(w) && !/^[ie][A-Z]/.test(w))))))
    );
  }

  /** One button per scheme the text may be written in. */
  function schemeActions(text) {
    const r = asciiReadings(text);
    if (!r) return [{ label: "改按 HK 转写", source: "hk" }];
    return r.order.map((s) => ({ label: `改按 ${s.toUpperCase()} 转写：${r[s]}`, source: s }));
  }

  /**
   * The same for a text that has IAST as well, so that no one scheme fits all of it: the buttons write out the lines that
   * are not IAST. Lines whose words speak for the same scheme as the first one, or that read alike in both, go together.
   */
  function lineActions(text) {
    const lines = cutLines(text);
    const ascii = lines.map((l) => looksAscii(l.raw));
    const leans = lines.map((l) => lineLean(l.raw));
    const at = lines.findIndex((l, i) => ascii[i] && leans[i] !== "any");
    const first = at < 0 ? ascii.indexOf(true) : at;
    const r = asciiReadings(lines[first].raw);
    const own = (i) => i === first || (ascii[i] && (leans[i] === "any" || (leans[i] && leans[i] === leans[first])));
    return (r ? r.order : ["hk"]).map((s) => ({
      label: `把这样的行按 ${s.toUpperCase()} 改写成 IAST` + (r ? `：${r[s]}` : ""),
      text: lines.map((l, i) => (own(i) ? rewriteInIast(l.raw, s) : l.raw) + l.sep).join(""),
    }));
  }

  const CHOOSE_READING = "普通键盘写法有 HK 与 SLP1 两种，同一个字母读音不同，请看读音选一种。";

  /** 「phaT」像 HK 写法，读 phaṭ；「maRipadme」像 SLP1 写法，读 maṇipadme */
  function describeMixture(found) {
    return ["hk", "slp1"]
      .map((s) => `「${cutWord(found[s][0])}」像 ${s.toUpperCase()} 写法，读 ${cutWord(T.convertScript(found[s][0], s, "iast"))}`)
      .join("；");
  }

  /**
   * A line with words that fit HK only and words that fit SLP1 only: whichever is chosen, some of them come out wrong.
   * A rare or misprinted word may be misjudged; `otherwise` says what to do then.
   */
  function mixedLineText(where, found, otherwise) {
    return `${where}混有两种写法：${describeMixture(found)}。整行照哪一种读都会错，请先把它们分成两行。${otherwise}`;
  }

  /** kh, ai ... written with the single letters of SLP1 */
  const joinDigraphs = (t) => t.replace(RE_SLP1_DIGRAPH, (c) => T.convertScript(c, "iast", "slp1"));

  /**
   * Words of the other scheme in a line read as `scheme`: `word` is the first one, `found` is set if the line has words
   * of this scheme too. Words that only have dh, ai and the like for the single letters of SLP1 have a notice of their own.
   */
  function foreignWords(raw, scheme) {
    const other = scheme === "hk" ? "slp1" : "hk";
    const found = schemeEvidence(raw, scheme === "hk" && readAsSanskrit(raw));
    if (scheme === "slp1") found.hk = found.hk.filter((w) => T.convertScript(w, "hk", "iast") !== T.convertScript(joinDigraphs(w), "slp1", "iast"));
    if (!found[other].length) return null;
    return { word: found[other][0], other, found: found[scheme].length ? found : null };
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

  /** Cut a text into lines. A protected passage that runs over a line end stays in one piece. */
  function cutLines(text) {
    const lines = [];
    let cur = "";
    const end = (sep) => {
      lines.push({ raw: cur, sep });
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

  const readLines = (text, scheme) => cutLines(text).map(({ raw, sep }) => Object.assign(readLine(raw, scheme, false), { sep }));

  function hkToIast(text, tagged) {
    const line = readLine(T.normalizeRomanWidth(text), "hk", Boolean(tagged));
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
    return (scheme === "hk" || scheme === "slp1") && linesUnlikeIast(readLines(T.normalizeRomanWidth(rawText), scheme)).length > 0;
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
        if (tok.kind === "other" && RE_STRAY_LETTER.test(tok.value)) out.push(tok.value);
      }
    }
    return uniq(out);
  }

  /**
   * The notice for text read as IAST that has HK words and SLP1 words, or null. Neither scheme fits the whole text. If
   * they stand in different lines, each kind of line can be written out in IAST by itself.
   */
  function checkMixture(text) {
    const lines = cutLines(text);
    const found = lines.map((l) => schemeEvidence(l.raw));
    const all = { hk: [], slp1: [] };
    for (const f of found) for (const s of ["hk", "slp1"]) all[s].push(...f[s]);
    if (!all.hk.length || !all.slp1.length) return null;
    const at = found.findIndex((f) => f.hk.length && f.slp1.length);
    if (at >= 0) return { level: "warn", text: mixedLineText(`第 ${at + 1} 行`, found[at], "若确是同一种写法，请在「输入方式」里直接选定。"), actions: [] };
    const actions = [];
    for (const s of ["hk", "slp1"]) {
      const own = lines.map((l, i) => found[i][s].length > 0 && looksAscii(l.raw));
      const first = own.indexOf(true);
      if (first < 0) continue; // "bodhi" needs no rewriting
      const word = found[first][s].find(isMisreadAsIast) || found[first][s][0];
      actions.push({
        label: `把像 ${s.toUpperCase()} 的行改写成 IAST：${cutWord(T.convertScript(word, s, "iast"))}`,
        text: lines.map((l, i) => (own[i] ? rewriteInIast(l.raw, s) : l.raw) + l.sep).join(""),
      });
    }
    return {
      level: "warn",
      text: `框内混有两种写法：${describeMixture(all)}。整篇照哪一种读都会错，请分别改写。`,
      actions,
    };
  }

  /**
   * Return `null` or `{ level, text, actions: [{ label, source?, text? }] }`.
   * An action either selects another input scheme or replaces the text.
   */
  function checkInput(rawText, source) {
    const text = source === "devanagari" || source === "siddham" ? String(rawText) : T.normalizeRomanWidth(rawText);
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
        const why = `框内是罗马字母，而「输入方式」现为${SCRIPT_LABEL[source]}，因此没有转写。`;
        const ascii = looksAscii(text);
        const mixture = ascii && checkMixture(text);
        if (mixture) return Object.assign(mixture, { text: why + mixture.text });
        return {
          level: "warn",
          text: why,
          actions: ascii && !RE_IAST_ONLY.test(plain) ? schemeActions(text) : [{ label: "改按 IAST 转写", source: "iast" }],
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
      const mixture = checkMixture(text);
      if (mixture) return mixture;
      const both = asciiReadings(text);
      const inner = (plain.match(/[A-Za-zāīūṛṝḷḹṅñṭḍṇśṣṃḥ~]+/g) || []).filter((w) => RE_HK_INNER_CAP.test(w))[0];
      const word = both ? both.word : inner || misreadWords(text)[0]; // Ziva reads alike in both until its Z is a small letter
      const now = T.convertScript(T.convertScript(word, "iast", "devanagari"), "devanagari", "iast");
      return {
        level: "warn",
        text:
          `「${cutWord(word)}」像是普通键盘${both ? "" : "（HK）"}写法。IAST 不分大小写，照现在的输入方式会读成「${cutWord(now)}」，` +
          "长音与带点字母都会丢失。" + (both ? CHOOSE_READING : "") + staysText(unconvertedLetters(text, "iast"), "iast"),
        actions: RE_IAST_ONLY.test(plain) ? lineActions(text) : schemeActions(text),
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

  /** For a notice about something else: the letters that stay as well if the text is left as it is. */
  function staysText(letters, scheme) {
    return letters.length ? `照现在的读法，${scheme.toUpperCase()} 没有字母 ${letters.slice(0, 8).join(" ")}，会原样留下。` : "";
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

  /** The offer to write kh, ai ... with the single letters of SLP1, or null if no line has any. HK lines are left out. */
  function digraphAction(lines, rejoin, foreign) {
    const own = (l, i) => !l.hasIast && !foreign[i];
    const word = lines.filter(own).map((l) => firstDigraphWord(l.raw)).filter(Boolean)[0];
    if (!word) return null;
    return { label: `换成 SLP1 写法：${joinDigraphs(word)}`, text: rejoin((l, i) => (own(l, i) ? mapPlain(l.raw, joinDigraphs) : l.raw)) };
  }

  /** The notice for HK / SLP1 input. Every line is judged in its own reading. */
  function checkSchemeInput(text, source) {
    const name = source.toUpperCase();
    const lines = readLines(text, source);
    const anyIast = lines.some((l) => l.hasIast);
    const allIast = anyIast && !lines.some((l) => l.hasScheme);
    const toIastMode = { label: "输入方式改为 IAST", source: "iast" };
    const rejoin = (fn) => lines.map((l, i) => fn(l, i) + l.sep).join("");

    const foreign = lines.map((l) => foreignWords(l.raw, source));
    const unlike = foreign.some(Boolean) ? [] : linesUnlikeIast(lines);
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
    const mixedAt = foreign.findIndex((f) => f && f.found);
    const first = foreign.findIndex(Boolean);
    const otherNotice = () => {
      if (mixedAt >= 0) return { level: "warn", text: mixedLineText(`第 ${mixedAt + 1} 行`, foreign[mixedAt].found, `若确是 ${name} 写法，不必理会。`), actions: [] };
      const { word, other } = foreign[first];
      const whole = lines.every((l, i) => foreign[i] || (!l.hasIast && !asciiReadings(l.raw) && !schemeEvidence(l.raw)[source].length));
      const read = cutWord(T.convertScript(word, other, "iast"));
      const now = T.convertScript(word, source, "iast");
      const left = lettersLeft(word, source);
      return {
        level: "warn",
        text:
          `「${cutWord(word)}」按 ${name} 读成 ${cutWord(now)}${left ? `（${name} 没有字母 ${left}）` : ""}，不像梵文；` +
          `按 ${other.toUpperCase()} 读成 ${read}。请核对原文用的是哪一种写法。`,
        actions: [
          whole
            ? { label: `改按 ${other.toUpperCase()} 转写：${read}`, source: other }
            : { label: `把这样的行改写成 IAST：${read}`, text: rejoin((l, i) => (foreign[i] ? rewriteInIast(l.raw, other) : l.raw)) },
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
      const digraphs = mixedAt < 0 && digraphAction(lines, rejoin, foreign);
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
          actions: [digraphAction(lines, rejoin, foreign)],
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
   * `options.joinSpaces` joins a word-final consonant to the next word in the Siddham output (`T.joinAcrossSpaces`).
   */
  function convertForPage(rawText, source, options) {
    const engine = { joinSpaces: Boolean(options && options.joinSpaces) };
    let res;
    if (source === "hk" || source === "slp1") {
      const lines = readLines(T.normalizeRomanWidth(rawText).replace(RE_LEADING_BLANK, ""), source);
      const parts = lines.map((l) => T.convertAll(l.text, l.source, engine));
      res = {};
      for (const script of T.SUPPORTED_SCRIPTS) res[script] = parts.map((r, i) => r[script] + lines[i].sep).join("");
    } else {
      const text = source === "iast" ? T.normalizeRomanWidth(rawText) : String(rawText);
      res = T.convertAll(text.replace(source === "siddham" ? RE_LEADING_BLANK_OR_SIGN : RE_LEADING_BLANK, ""), source, engine);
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

  /**
   * A lecture line cut after its [IAST] or [HK]: `scheme` is "" without one, `rest` the text as it stands, `body` the letters
   * as they are checked and converted. Other brackets belong to the text: [1].
   */
  function cutLine(line) {
    const m = RE_LINE_TAG.exec(T.normalizeRomanWidth(line));
    const tag = m ? line.slice(0, m[0].length) : "";
    const rest = line.slice(tag.length);
    return { tag, scheme: m ? m[1].toLowerCase() : "", rest, body: T.normalizeRomanWidth(rest) };
  }

  /** A lecture line without its tag, as it is read. */
  const lineBody = (line) => cutLine(line).body;

  /** The letters of a lecture line after its tag, as `readLine` sees them. */
  function readLectureLine(line) {
    const { tag, body } = cutLine(line);
    return { tag, read: readLine(body, "hk", Boolean(tag)) };
  }

  /**
   * Line numbers of a lecture that need a word with the reader:
   * `mixed` HK and SLP1 words in one line, `hk` HK or SLP1 spelling read as IAST, `slp1` SLP1 spelling read as HK,
   * `left` lines with letters that the scheme they are read in does not have, which would stand among the Siddham letters,
   * `doubts` HK lines with a capital that has two readings, `capitals` HK lines with sentence-case capitals, `plain`
   * untagged letters.
   *
   * Which lines are converted is for `Docx.trackOfLine` to say, whatever they begin with: a bracket, a number, a bar. Prose
   * is not converted; a sentence of it is named only if two of its words, or half of them, look like keyboard spelling.
   */
  function checkLectureLines(text, mode, Docx) {
    const known = (ln) => isSetAsSanskrit(ln, mode, Docx);
    const out = { mixed: [], hk: [], slp1: [], left: [], doubts: [], capitals: [], plain: [] };
    const lines = text.split("\n");
    const tracks = lines.map((ln) => Docx.trackOfLine(ln, { romanInputScript: mode, hkToIast }));
    const isRoman = (i) => tracks[i] === "iast" || tracks[i] === "prose";
    const besideIast = mode === "hk" && lines.some((ln, i) => isRoman(i) && !cutLine(ln).tag && RE_IAST_ONLY.test(plainText(ln)));
    lines.forEach((ln, i) => {
      if (!isRoman(i)) return;
      const { tag, body } = cutLine(ln);
      const scheme = lineScheme(ln, mode);
      const prose = tracks[i] === "prose";
      const untagged = prose && Docx.isUntaggedLatinLine(ln, mode);
      const ascii = scheme === "iast" && looksAscii(body, known(ln));
      const found = schemeEvidence(body, known(ln));
      if (prose && !untagged) {
        const words = scheme === "iast" ? misreadWords(body) : found.slp1;
        if (!words.length || (uniq(words).length < 2 && 2 * words.length < (plainText(body).match(/\p{L}+/gu) || []).length)) return;
      }
      if (found.hk.length && found.slp1.length && (ascii || scheme === "hk")) {
        out.mixed.push(i);
      } else if (ascii) {
        out.hk.push(i);
      } else if (scheme === "hk" && found.slp1.length) {
        out.slp1.push(i);
      } else if (untagged) {
        out.plain.push(i);
      } else {
        const read = scheme === "hk" ? readLectureLine(ln).read : { doubts: [], slips: false };
        if (read.doubts.length && (read.hasIast || (besideIast && !tag))) out.doubts.push(i);
        else if (read.slips) out.capitals.push(i);
        else if (lettersLeftInLine(ln, mode).length) out.left.push(i);
      }
    });
    return out;
  }

  /**
   * True if a lecture line is set as Sanskrit, so that every word of it is converted: it has a tag, bars, IAST letters or the
   * like. With HK selected for the page a capital that has a value there is enough, also that of a name: Gordon.
   */
  const isSetAsSanskrit = (line, mode, Docx) => Docx.trackOfLine(line, { romanInputScript: mode, hkToIast }) === "iast";

  /** True if a line is asked about for nothing but capitals at the head of its words, so that it may as well be English. */
  function mayBeName(line, mode, Docx) {
    const found = schemeEvidence(lineBody(line), isSetAsSanskrit(line, mode, Docx));
    return !found.hk.length && found.slp1.length > 0 && found.slp1.every((w) => wordJudgement(w).headOnly);
  }

  /** The scheme that the words of a lecture line speak for: "hk", "slp1", "" if they do not tell, "any" if it makes no difference. */
  function lineLean(line, sanskrit) {
    const body = lineBody(line);
    const found = schemeEvidence(body, sanskrit);
    return found.hk.length ? "hk" : found.slp1.length ? "slp1" : asciiReadings(body, sanskrit) ? "" : "any";
  }

  /** The scheme a lecture line is read in: that of its tag, or else the one selected for the page. */
  function lineScheme(line, mode) {
    return cutLine(line).scheme || mode;
  }

  /** Letters of a lecture line that the scheme it is read in does not have, and that stay as they are: x in IAST. */
  function lettersLeftInLine(line, mode) {
    const { read } = readLectureLine(line);
    // The lines are converted from their IAST, where the V of "Vajra" is none of them
    return unconvertedLetters(lineScheme(line, mode) === "hk" ? T.convertScript(read.text, read.source, "iast") : read.raw, "iast");
  }

  /** The letters that stay if these lines are left as they are, in words, "" if there are none. Prose is not converted. */
  function describeLettersLeft(lines, mode, Docx) {
    const left = lines.map((ln) => (isSetAsSanskrit(ln, mode, Docx) ? lettersLeftInLine(ln, mode) : []));
    const schemes = uniq(lines.filter((_ln, i) => left[i].length).map((ln) => lineScheme(ln, mode)));
    return schemes.map((s) => staysText(uniq([].concat(...left.filter((_l, i) => lineScheme(lines[i], mode) === s))), s)).join("");
  }

  function describeMixedLine(line, mode, Docx) {
    const ways = lineScheme(line, mode) === "hk" ? "若确是 HK 写法，可以不改。" : "若确是 HK 写法，请自己在行首标上 [HK]。";
    const found = schemeEvidence(lineBody(line), isSetAsSanskrit(line, mode, Docx));
    return mixedLineText("", found, ways) + describeLettersLeft([line], mode, Docx);
  }

  function describeLectureDoubts(lines) {
    return describeDoubts(lines.reduce((all, ln) => all.concat(readLectureLine(ln).read.doubts), []));
  }

  function settleLectureLine(line, which) {
    const { tag, read } = readLectureLine(line);
    return tag + settleDoubts(read, "hk", which);
  }

  function tagLine(line, tag) {
    return `[${tag}] ` + cutLine(line).rest.trim();
  }

  /** A lecture line written out in IAST, its letters read as SLP1. */
  function slp1LineToIast(line) {
    return tagLine(rewriteInIast(lineBody(line), "slp1"), "IAST");
  }

  function lowerLineCapitals(line) {
    const { tag, body } = cutLine(line);
    return tag + lowerCapitals(body, "hk");
  }

  return {
    SCRIPT_LABEL,
    mapKey,
    normalizeRomanWidth: T.normalizeRomanWidth,
    COMMON_WORD_PARTS: RE_COMMON.source,
    HEAD_WORDS: RE_HEAD_WORD.source,
    ENGLISH_WORDS: RE_ENGLISH.source,
    misreadWords,
    asciiReadings,
    readingFlaws,
    schemeEvidence,
    isMisreadAsIast,
    looksAscii,
    hkToIast,
    checkInput,
    needsIastMode,
    convertForPage,
    outputLines,
    checkLectureLines,
    isSetAsSanskrit,
    mayBeName,
    lineBody,
    lineScheme,
    lineLean,
    lettersLeftInLine,
    describeLettersLeft,
    describeMixedLine,
    describeLectureDoubts,
    settleLectureLine,
    tagLine,
    slp1LineToIast,
    lowerLineCapitals,
  };
});
