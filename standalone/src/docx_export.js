/**
 * Pure JavaScript OpenXML (.docx) exporter with four-slot philological font bindings
 * and ECMA-376 §17.8.1 embedded TrueType Siddham font (.odttf) support.
 *
 * Four-slot font bindings (matching Python exporter.py v0.1.3):
 * - Latin / IAST: Times New Roman
 * - Chinese (CJK & fullwidth punctuation): SimSun (宋体)
 * - Unicode Siddham (U+11580..U+115FF): Noto Sans Siddham (embedded inside .docx by default)
 * - Devanāgarī (U+0900..U+097F): Nirmala UI, which ships with Windows 8 and later. (The Python edition binds
 *   Noto Serif Devanagari; without that font Word falls back to Kokila, which is visibly smaller. An altName
 *   entry in fontTable.xml does not change this in Word 16.0.)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./translit.js"));
  } else {
    root.BSTDocxExport = factory(root.BSTTranslit);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (BSTTranslit) {
  "use strict";

  const FONT_LATIN = "Times New Roman";
  const FONT_CJK = "SimSun";
  const FONT_SIDDHAM = "Noto Sans Siddham";
  const FONT_DEVA = "Nirmala UI";
  // Noto Sans Siddham already carries deep descenders, so its paragraphs use single spacing.
  const SIDDHAM_LINE = 240;

  const EMBED_FONT_GUID = "{6A8E4B52-3C19-4D7A-9E21-8F05C4D3B2A1}";

  const CHINESE_PUNCT_SET = new Set(
    Array.from("“”·…—–《》〈〉「」『』【】〔〕（）［］｛｝、。，；：！？")
  );

  const IAST_DIACRITICS_SET = new Set(
    Array.from("āīūṛṝḷḹṅñṭḍṇśṣṃḥṁĀĪŪṚṜḶḸṄÑṬḌṆŚṢṂḤṀ")
  );

  const ENGLISH_ONLY_WORDS = new Set([
    "the", "and", "for", "from", "with", "into", "this", "that", "are", "was", "were",
    "have", "has", "had", "not", "can", "will", "would", "should", "could", "them",
    "their", "there", "these", "those", "when", "where", "which", "while", "install",
    "python", "license", "output", "input", "file", "line", "text", "toolkit", "sanskrit",
    "siddham", "devanagari", "chinese", "buddhist", "edition", "manuscript", "verse", "note",
  ]);

  const ENGLISH_STOPWORDS = new Set([
    ...ENGLISH_ONLY_WORDS,
    "is", "to", "of", "in", "on", "or", "by", "as", "at", "be", "use", "via", "all", "only",
  ]);

  const SANSKRIT_LEXICAL_MARKERS = new Set([
    "namo", "namaḥ", "svāhā", "bhagavān", "bhagavate", "tathāgata", "bodhi", "bodhisattva",
    "buddha", "buddham", "dharma", "dharmam", "saṅgha", "saṃgha", "śaraṇam", "gacchāmi",
    "evam", "evaṃ", "śrutam", "āha", "iti", "tadyathā", "phaṭ", "hūṃ", "oṃ",
  ]);

  /**
   * Strip XML 1.0 illegal control characters, lone UTF-16 surrogates, and U+FFFE/U+FFFF.
   */
  function sanitizeXmlText(text) {
    const cps = Array.from(String(text === undefined || text === null ? "" : text));
    const out = [];
    for (const ch of cps) {
      const cp = ch.codePointAt(0);
      if (
        cp <= 0x08 ||
        cp === 0x0b ||
        cp === 0x0c ||
        (cp >= 0x0e && cp <= 0x1f) ||
        (cp >= 0xd800 && cp <= 0xdfff) ||
        cp === 0xfffe ||
        cp === 0xffff
      ) {
        continue;
      }
      out.push(ch);
    }
    return out.join("");
  }

  function xmlEscape(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function classifyChar(ch) {
    if (
      ch === " " ||
      ch === "\t" ||
      ch === "\u200c" ||
      ch === "\u200d" ||
      ch === "\u2018" ||
      ch === "\u2019"
    ) {
      return null;
    }
    const cp = ch.codePointAt(0);
    if (cp >= 0x11580 && cp <= 0x115ff) {
      return "siddham";
    }
    if (cp >= 0x0900 && cp <= 0x097f) {
      return "devanagari";
    }
    if (
      CHINESE_PUNCT_SET.has(ch) ||
      (cp >= 0x2e80 && cp <= 0x2fdf) ||
      (cp >= 0x3000 && cp <= 0x303f) ||
      (cp >= 0x3100 && cp <= 0x33ff) ||
      (cp >= 0x3400 && cp <= 0x4dbf) ||
      (cp >= 0x4e00 && cp <= 0x9fff) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x20000 && cp <= 0x323af)
    ) {
      return "cjk";
    }
    return "latin";
  }

  function segmentByScript(text) {
    const clean = sanitizeXmlText(text);
    if (!clean) return [];
    const cps = Array.from(clean);

    let firstCls = "latin";
    for (const c of cps) {
      const cls = classifyChar(c);
      if (cls !== null) {
        firstCls = cls;
        break;
      }
    }

    const segments = [];
    let currCls = firstCls;
    let buf = [];

    for (const ch of cps) {
      const cls = classifyChar(ch);
      const effCls = cls === null ? currCls : cls;
      if (effCls === currCls || buf.length === 0) {
        currCls = effCls;
        buf.push(ch);
      } else {
        segments.push({ scriptClass: currCls, text: buf.join("") });
        currCls = effCls;
        buf = [ch];
      }
    }
    if (buf.length > 0) {
      segments.push({ scriptClass: currCls, text: buf.join("") });
    }
    return segments;
  }

  function hasCjk(text) {
    for (const ch of Array.from(text)) {
      const cp = ch.codePointAt(0);
      if ((cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf)) {
        return true;
      }
    }
    return false;
  }

  function hasDiacritics(text) {
    for (const ch of Array.from(text)) {
      if (IAST_DIACRITICS_SET.has(ch)) return true;
    }
    const nfc = text.normalize("NFC");
    if (nfc !== text) {
      for (const ch of Array.from(nfc)) {
        if (IAST_DIACRITICS_SET.has(ch)) return true;
      }
    }
    return false;
  }

  function classifyLineAsSanskrit(unmaskedLine) {
    const stripped = String(unmaskedLine || "").trim();
    if (!stripped) return false;
    if (
      stripped.startsWith("#") ||
      stripped.startsWith("```") ||
      stripped.startsWith("~~~") ||
      stripped.startsWith("|---") ||
      stripped.startsWith("<!--")
    ) {
      return false;
    }
    if (hasCjk(stripped)) return false;

    const matches = stripped.match(/[A-Za-zĀāĪīŪūṚṛṜṝḶḷḸḹṄṅÑñṬṭḌḍṆṇŚśṢṣṂṃḤḥṀṁ]+/g);
    if (!matches || matches.length === 0) return false;
    const words = matches.map((w) => w.toLowerCase());

    for (const w of words) {
      if (ENGLISH_ONLY_WORDS.has(w)) return false;
    }
    let enHits = 0;
    for (const w of words) {
      if (ENGLISH_STOPWORDS.has(w)) enHits++;
    }
    if (enHits >= 2 || (enHits >= 1 && !hasDiacritics(stripped))) {
      return false;
    }
    if (hasDiacritics(stripped)) return true;
    if (stripped.includes("|") || stripped.includes("||") || stripped.includes("｜")) {
      return true;
    }
    for (const w of words) {
      if (SANSKRIT_LEXICAL_MARKERS.has(w)) return true;
    }
    return false;
  }

  /**
   * A line with Latin letters as it is read: full-width letters, bars and daṇḍas in their ordinary form. Other lines stay. The
   * check and the conversion both work on this, so that they never see different letters. As `_roman` in exporter.py.
   */
  function romanLine(line) {
    const plain = BSTTranslit.normalizeRomanWidth(line);
    return /[A-Za-z\u00c0-\u024f\u1e00-\u1eff]/.test(plain) ? plain : line;
  }

  /** Words of a line for the English test. A capital inside a word is HK spelling: siddhaM is not "siddham". */
  function englishCandidates(line) {
    return (line.match(/[A-Za-z]+/g) || []).filter((w) => !/[a-z][A-Z]/.test(w)).map((w) => w.toLowerCase());
  }

  /**
   * True for a line of Latin letters that parseCollationText sets as ordinary text although it may well be
   * Sanskrit without diacritics ("vajra", "gate gate"). The page offers to tag such lines.
   */
  function isUntaggedLatinLine(line, romanInputScript) {
    const t = romanLine(String(line || "").trim());
    if (!t || /^[#>\[<`~|]/.test(t) || !/[A-Za-z]/.test(t)) return false;
    if (!/^[\t\x20-\x7e\u00c0-\u024f\u1e00-\u1eff\u0300-\u036f\u2018\u2019]+$/.test(t)) return false;
    if (englishCandidates(t).some((w) => ENGLISH_STOPWORDS.has(w)) || /https?:|@|\d{4}/.test(t)) return false;
    return trackOfLine(t, { romanInputScript }) === "prose";
  }

  const EXPLICIT_PREFIX_MAP = {
    iast: "iast",
    hk: "hk",
    deva: "devanagari",
    sidd: "siddham",
    zh: "chinese",
    note: "note",
  };
  const EXPLICIT_PREFIX_RE = /^\[(iast|hk|deva|sidd|zh|note)\]\s*(.*)$/i;
  /** The tag of a line and the text after it, or null. Romanized text is given as `romanLine` reads it. */
  function cutTag(line) {
    const roman = romanLine(line);
    const m = EXPLICIT_PREFIX_RE.exec(roman);
    if (!m) return null;
    const tag = m[1].toLowerCase();
    return { tag, content: (tag === "iast" || tag === "hk" ? m[2] : line.slice(roman.length - m[2].length)).trim() };
  }
  const SINGLE_SEED_RE = /^[aāiīuūeo][ṃḥ]?(?:\s*\|\|?)?$/i;
  const DEFAULT_HK_TO_IAST = (t) => BSTTranslit.convertScript(t, "hk", "iast");

  /**
   * The track a line is set in. "iast" lines are converted, those tagged [HK] too; "prose" is Latin text that is left as it
   * is. The check of a lecture asks here too, so that no line is converted without having been checked.
   */
  function trackOfLine(rawLine, { romanInputScript = "iast", hkToIast = DEFAULT_HK_TO_IAST } = {}) {
    const line = romanLine(String(rawLine || "").trim());
    if (line.startsWith("#")) return "heading";
    if (line.startsWith(">")) return "note";
    const tagged = cutTag(line);
    if (tagged) return tagged.tag === "hk" ? "iast" : EXPLICIT_PREFIX_MAP[tagged.tag];
    const cps = Array.from(line);
    const classes = new Set(cps.map(classifyChar));
    if (classes.has("siddham")) return "siddham";
    if (classes.has("cjk")) return "chinese";
    if (cps.some((c) => c.codePointAt(0) >= 0x0904 && c.codePointAt(0) <= 0x0963)) return "devanagari";
    // In HK mode capitals turn into diacritics, so English has to be recognised before conversion.
    if (romanInputScript === "hk" && englishCandidates(line).some((w) => ENGLISH_ONLY_WORDS.has(w))) return "prose";
    const iast = romanInputScript === "hk" ? hkToIast(line) : line;
    return classifyLineAsSanskrit(iast) || SINGLE_SEED_RE.test(iast.toLowerCase()) ? "iast" : "prose";
  }

  function appendIastWithAutoTracks(blk, iastLine, opts) {
    const { autoDevanagari, autoSiddham, useSign, joinSpaces } = opts;
    if (autoSiddham) {
      blk.lines.push({
        track: "siddham",
        text: BSTTranslit.convertScript(iastLine, "iast", "siddham", {
          prependSiddhamSign: useSign,
          joinSpaces: Boolean(joinSpaces),
        }),
      });
    }
    if (autoDevanagari) {
      blk.lines.push({
        track: "devanagari",
        text: BSTTranslit.convertScript(iastLine, "iast", "devanagari"),
      });
    }
    blk.lines.push({ track: "iast", text: iastLine });
  }

  /**
   * Parse Sanskrit-Chinese collation blocks into multi-script tracks.
   * Supports `romanInputScript` ("iast" default, or "hk" if user typed Harvard-Kyoto directly).
   * `hkToIast(line, tagged)` lets the page settle IAST letters found in HK lines; `tagged` is true where the line
   * itself says [HK]. Without it the lines go through the engine as is.
   * `joinSpaces` writes a word-final consonant in one akṣara with the next word in the Siddham lines made here; a line
   * that is Siddham already stays as written.
   */
  function parseCollationText(text, options = {}) {
    const {
      autoDevanagari = true,
      autoSiddham = true,
      prependSiddhamSign = false,
      joinSpaces = false,
      romanInputScript = "iast",
      hkToIast = DEFAULT_HK_TO_IAST,
    } = options;
    const normalized = String(text === undefined || text === null ? "" : text).trim();
    if (!normalized) return [];

    const rawBlocks = normalized
      .split(/(?:\r?\n[ \t]*){2,}/)
      .map((b) => b.trim())
      .filter(Boolean);

    const blocks = [];
    let siddhamSignUsed = false;

    for (const rb of rawBlocks) {
      const blk = { heading: "", lines: [] };
      const rawLines = rb
        .split(/\r\n|\r|\n/)
        .map((ln) => ln.trim())
        .filter(Boolean);

      const bodyProbeLines = rawLines.map(romanLine).filter(
        (ln) =>
          !ln.startsWith("#") &&
          !ln.startsWith(">") &&
          !ln.toLowerCase().startsWith("[note]")
      );

      const hasExplicitSidd = bodyProbeLines.some(
        (ln) =>
          ln.toLowerCase().startsWith("[sidd]") ||
          Array.from(ln).some((c) => {
            const cp = c.codePointAt(0);
            return cp >= 0x11580 && cp <= 0x115ff;
          })
      );

      const hasExplicitDeva = bodyProbeLines.some((ln) => {
        if (ln.toLowerCase().startsWith("[deva]")) return true;
        const cps = Array.from(ln);
        const hasDeva = cps.some((c) => {
          const cp = c.codePointAt(0);
          return cp >= 0x0904 && cp <= 0x0963;
        });
        const hasHan = cps.some((c) => {
          const cp = c.codePointAt(0);
          return cp >= 0x4e00 && cp <= 0x9fff;
        });
        return hasDeva && !hasHan;
      });

      for (const line of rawLines) {
        if (line.startsWith("#")) {
          const title = line.replace(/^#+/, "").trim();
          blk.heading = blk.heading ? `${blk.heading} ${title}`.trim() : title;
          continue;
        }
        if (line.startsWith(">")) {
          blk.lines.push({ track: "note", text: line.replace(/^>+/, "").trim() });
          continue;
        }

        const tagged = cutTag(line);
        if (tagged) {
          const { tag, content } = tagged;
          const track = EXPLICIT_PREFIX_MAP[tag];
          if (track === "iast" || track === "hk") {
            const iastContent =
              track === "hk"
                ? hkToIast(content, true)
                : content;
            const emitSidd = autoSiddham && !hasExplicitSidd;
            appendIastWithAutoTracks(blk, iastContent, {
              autoDevanagari: autoDevanagari && !hasExplicitDeva,
              autoSiddham: emitSidd,
              useSign: prependSiddhamSign && !siddhamSignUsed,
              joinSpaces,
            });
            if (prependSiddhamSign && emitSidd) siddhamSignUsed = true;
          } else {
            blk.lines.push({ track, text: content });
          }
          continue;
        }

        const track = trackOfLine(line, { romanInputScript, hkToIast });
        if (track === "iast") {
          const emitSidd = autoSiddham && !hasExplicitSidd;
          appendIastWithAutoTracks(blk, romanInputScript === "hk" ? hkToIast(romanLine(line)) : romanLine(line), {
            autoDevanagari: autoDevanagari && !hasExplicitDeva,
            autoSiddham: emitSidd,
            useSign: prependSiddhamSign && !siddhamSignUsed,
            joinSpaces,
          });
          if (prependSiddhamSign && emitSidd) siddhamSignUsed = true;
        } else {
          blk.lines.push({ track: track === "prose" ? "chinese" : track, text: line });
        }
      }
      blocks.push(blk);
    }

    return blocks;
  }

  function buildRunXml(seg, opts = {}) {
    const {
      sizeHalfPts = 22,
      bold = false,
      italic = false,
      colorHex = "1F2328",
      siddhamFontName = FONT_SIDDHAM,
    } = opts;

    let font = FONT_LATIN;
    let lang = '<w:lang w:val="en-US" w:eastAsia="zh-CN"/>';
    let sz = sizeHalfPts;

    if (seg.scriptClass === "cjk") {
      font = FONT_CJK;
      lang = '<w:lang w:val="en-US" w:eastAsia="zh-CN"/>';
      sz = sizeHalfPts;
    } else if (seg.scriptClass === "siddham") {
      font = siddhamFontName;
      lang = '<w:lang w:val="sa-IN" w:eastAsia="zh-CN" w:bidi="sa-IN"/>';
      sz = sizeHalfPts + 6;
    } else if (seg.scriptClass === "devanagari") {
      font = FONT_DEVA;
      lang = '<w:lang w:val="sa-IN" w:eastAsia="zh-CN" w:bidi="sa-IN"/>';
      sz = sizeHalfPts + 2;
    }

    const escFont = xmlEscape(font);
    const rfonts = `<w:rFonts w:ascii="${escFont}" w:hAnsi="${escFont}" w:eastAsia="${escFont}" w:cs="${escFont}"/>`;
    const bXml = bold ? "<w:b/><w:bCs/>" : "";
    const iXml = italic && seg.scriptClass === "latin" ? "<w:i/>" : "";
    const escaped = xmlEscape(seg.text);

    return (
      `<w:r>` +
      `<w:rPr>${rfonts}${bXml}${iXml}` +
      `<w:color w:val="${colorHex}"/>` +
      `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>` +
      `${lang}` +
      `</w:rPr>` +
      `<w:t xml:space="preserve">${escaped}</w:t>` +
      `</w:r>`
    );
  }

  function buildParagraphXml(text, opts = {}) {
    const {
      sizeHalfPts = 22,
      bold = false,
      italic = false,
      colorHex = "1F2328",
      spaceBefore = 40,
      spaceAfter = 80,
      leftIndent = 0,
      bottomBorder = false,
      line = 340,
      siddhamFontName = FONT_SIDDHAM,
    } = opts;

    const pBdr = bottomBorder
      ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="C8B89A"/></w:pBdr>'
      : "";
    const spacing = `<w:spacing w:before="${spaceBefore}" w:after="${spaceAfter}" w:line="${line}" w:lineRule="auto"/>`;
    const ind = leftIndent > 0 ? `<w:ind w:left="${leftIndent}"/>` : "";
    const runs = segmentByScript(text)
      .map((seg) =>
        buildRunXml(seg, {
          sizeHalfPts,
          bold,
          italic,
          colorHex,
          siddhamFontName,
        })
      )
      .join("");
    return `<w:p><w:pPr>${pBdr}${spacing}${ind}</w:pPr>${runs}</w:p>`;
  }

  /**
   * ECMA-376 Part 1 §17.8.1 Font Obfuscation:
   * Reverse the 16 GUID bytes and XOR them against bytes 0..15 and 16..31 of the raw TTF.
   */
  function obfuscateFontOdttf(ttfBytes, guidStr = EMBED_FONT_GUID) {
    const hex = guidStr.replace(/[{}-]/g, "");
    if (hex.length !== 32) {
      throw new Error(`Invalid GUID for ODTTF obfuscation: ${guidStr}`);
    }
    const guidBytes = new Uint8Array(16);
    for (let i = 0; i < 16; i++) {
      guidBytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    const revKey = new Uint8Array(16);
    for (let i = 0; i < 16; i++) {
      revKey[i] = guidBytes[15 - i];
    }
    const out = new Uint8Array(ttfBytes.length);
    out.set(ttfBytes);
    if (out.length >= 32) {
      for (let i = 0; i < 16; i++) {
        out[i] ^= revKey[i];
        out[i + 16] ^= revKey[i];
      }
    }
    return out;
  }

  function base64ToUint8Array(b64) {
    const clean = b64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(clean, "base64"));
    }
    const bin = atob(clean);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      arr[i] = bin.charCodeAt(i);
    }
    return arr;
  }

  // IEEE 802.3 CRC-32 lookup table
  const CRC32_TABLE = (function () {
    const tbl = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      tbl[n] = c >>> 0;
    }
    return tbl;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  async function deflateRawBytes(dataBytes) {
    if (typeof CompressionStream === "function") {
      try {
        const cs = new CompressionStream("deflate-raw");
        const writer = cs.writable.getWriter();
        writer.write(dataBytes);
        writer.close();
        const reader = cs.readable.getReader();
        const chunks = [];
        let total = 0;
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          chunks.push(value);
          total += value.length;
        }
        const compressed = new Uint8Array(total);
        let offset = 0;
        for (const ch of chunks) {
          compressed.set(ch, offset);
          offset += ch.length;
        }
        if (compressed.length < dataBytes.length) {
          return { method: 8, bytes: compressed };
        }
      } catch (_e) {
        // Fallback to STORE (method 0)
      }
    }
    return { method: 0, bytes: dataBytes };
  }

  function writeU16LE(view, offset, val) {
    view.setUint16(offset, val & 0xffff, true);
  }

  function writeU32LE(view, offset, val) {
    view.setUint32(offset, val >>> 0, true);
  }

  /**
   * Pack an array of `{ name: string, data: string | Uint8Array }` into a standard PKZIP Uint8Array.
   */
  async function createZipBytes(entries) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let localOffset = 0;

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.name);
      const rawBytes =
        typeof entry.data === "string" ? encoder.encode(entry.data) : entry.data;
      const crc = crc32(rawBytes);
      const { method, bytes: compBytes } = await deflateRawBytes(rawBytes);

      // Local file header (30 bytes + filename)
      const lfh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lfh.buffer);
      writeU32LE(lv, 0, 0x04034b50);
      writeU16LE(lv, 4, 20); // version needed 2.0
      writeU16LE(lv, 6, 0x0800); // UTF-8 filename flag
      writeU16LE(lv, 8, method);
      writeU16LE(lv, 10, 0x0000); // mod time
      writeU16LE(lv, 12, 0x5d90); // mod date (2026-12-16)
      writeU32LE(lv, 14, crc);
      writeU32LE(lv, 18, compBytes.length);
      writeU32LE(lv, 22, rawBytes.length);
      writeU16LE(lv, 26, nameBytes.length);
      writeU16LE(lv, 28, 0);
      lfh.set(nameBytes, 30);

      localParts.push(lfh, compBytes);

      // Central directory header (46 bytes + filename)
      const cdh = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cdh.buffer);
      writeU32LE(cv, 0, 0x02014b50);
      writeU16LE(cv, 4, 20);
      writeU16LE(cv, 6, 20);
      writeU16LE(cv, 8, 0x0800);
      writeU16LE(cv, 10, method);
      writeU16LE(cv, 12, 0x0000);
      writeU16LE(cv, 14, 0x5d90);
      writeU32LE(cv, 16, crc);
      writeU32LE(cv, 20, compBytes.length);
      writeU32LE(cv, 24, rawBytes.length);
      writeU16LE(cv, 28, nameBytes.length);
      writeU16LE(cv, 30, 0);
      writeU16LE(cv, 32, 0);
      writeU16LE(cv, 34, 0);
      writeU16LE(cv, 36, 0);
      writeU32LE(cv, 38, 0);
      writeU32LE(cv, 42, localOffset);
      cdh.set(nameBytes, 46);

      centralParts.push(cdh);
      localOffset += lfh.length + compBytes.length;
    }

    let centralSize = 0;
    for (const c of centralParts) centralSize += c.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    writeU32LE(ev, 0, 0x06054b50);
    writeU16LE(ev, 4, 0);
    writeU16LE(ev, 6, 0);
    writeU16LE(ev, 8, entries.length);
    writeU16LE(ev, 10, entries.length);
    writeU32LE(ev, 12, centralSize);
    writeU32LE(ev, 16, localOffset);
    writeU16LE(ev, 20, 0);

    const out = new Uint8Array(localOffset + centralSize + 22);
    let pos = 0;
    for (const p of localParts) {
      out.set(p, pos);
      pos += p.length;
    }
    for (const c of centralParts) {
      out.set(c, pos);
      pos += c.length;
    }
    out.set(eocd, pos);
    return out;
  }

  /**
   * Build complete OpenXML `.docx` bytes from Sanskrit-Chinese collation text.
   * When `siddhamFontBytes` (Uint8Array) or `siddhamFontBase64` is supplied and `embedSiddhamFont` is true,
   * embeds `NotoSansSiddham-Regular.ttf` as `word/fonts/NotoSansSiddham.odttf` so recipients without
   * the Siddham font installed can open, view, edit, and re-save in Microsoft Word without broken ligatures.
   */
  async function buildDocxBytes(text, options = {}) {
    const {
      title = "梵汉佛典对勘讲义",
      autoDevanagari = true,
      autoSiddham = true,
      prependSiddhamSign = false,
      joinSpaces = false,
      romanInputScript = "iast",
      embedSiddhamFont = true,
      siddhamFontBase64 = "",
      siddhamFontBytes = null,
      siddhamFontName = FONT_SIDDHAM,
    } = options;

    const blocks = parseCollationText(text, {
      autoDevanagari,
      autoSiddham,
      prependSiddhamSign,
      joinSpaces,
      romanInputScript,
      hkToIast: options.hkToIast,
    });

    const paragraphs = [];
    if (title) {
      paragraphs.push(
        buildParagraphXml(title, {
          sizeHalfPts: 32,
          bold: true,
          colorHex: "1B365D",
          spaceBefore: 0,
          spaceAfter: 240,
          bottomBorder: true,
          siddhamFontName,
        })
      );
    }

    for (const blk of blocks) {
      if (blk.heading) {
        paragraphs.push(
          buildParagraphXml(blk.heading, {
            sizeHalfPts: 26,
            bold: true,
            colorHex: "2C4A3E",
            spaceBefore: 200,
            spaceAfter: 80,
            siddhamFontName,
          })
        );
      }
      for (const tl of blk.lines) {
        if (tl.track === "siddham") {
          paragraphs.push(
            buildParagraphXml(tl.text, {
              sizeHalfPts: 24,
              colorHex: "3B2314",
              spaceBefore: 60,
              spaceAfter: 0,
              line: SIDDHAM_LINE,
              siddhamFontName,
            })
          );
        } else if (tl.track === "devanagari") {
          paragraphs.push(
            buildParagraphXml(tl.text, {
              sizeHalfPts: 22,
              colorHex: "4A3728",
              spaceBefore: 20,
              spaceAfter: 40,
              siddhamFontName,
            })
          );
        } else if (tl.track === "iast") {
          paragraphs.push(
            buildParagraphXml(tl.text, {
              sizeHalfPts: 22,
              italic: true,
              colorHex: "1B365D",
              spaceBefore: 20,
              spaceAfter: 60,
              siddhamFontName,
            })
          );
        } else if (tl.track === "note") {
          paragraphs.push(
            buildParagraphXml(`【校记】${tl.text}`, {
              sizeHalfPts: 19,
              colorHex: "57606A",
              spaceBefore: 20,
              spaceAfter: 80,
              leftIndent: 360,
              siddhamFontName,
            })
          );
        } else {
          paragraphs.push(
            buildParagraphXml(tl.text, {
              sizeHalfPts: 23,
              colorHex: "111111",
              spaceBefore: 40,
              spaceAfter: 80,
              siddhamFontName,
            })
          );
        }
      }
    }

    const documentXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      `<w:body>${paragraphs.join("")}` +
      "<w:sectPr>" +
      '<w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>' +
      "</w:sectPr>" +
      "</w:body></w:document>";

    const stylesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      "<w:docDefaults><w:rPrDefault><w:rPr>" +
      `<w:rFonts w:ascii="${FONT_LATIN}" w:hAnsi="${FONT_LATIN}" w:eastAsia="${FONT_CJK}" w:cs="${FONT_LATIN}"/>` +
      '<w:sz w:val="22"/><w:szCs w:val="22"/>' +
      "</w:rPr></w:rPrDefault></w:docDefaults>" +
      "</w:styles>";

    const relsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      "</Relationships>";

    let rawFontBytes = siddhamFontBytes;
    if (!rawFontBytes && embedSiddhamFont && siddhamFontBase64) {
      rawFontBytes = base64ToUint8Array(siddhamFontBase64);
    }
    const doEmbed = Boolean(embedSiddhamFont && rawFontBytes && rawFontBytes.length >= 32);

    const contentTypesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      (doEmbed
        ? '<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>'
        : "") +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
      (doEmbed
        ? '<Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>'
        : "") +
      "</Types>";

    const docRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
      (doEmbed
        ? '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/>'
        : "") +
      "</Relationships>";

    // Always present: without compatibilityMode Word opens the file in compatibility mode.
    const settingsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      (doEmbed ? "<w:embedTrueTypeFonts/>" : "") +
      "<w:compat>" +
      '<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>' +
      '<w:compatSetting w:name="enableOpenTypeFeatures" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>' +
      "</w:compat>" +
      "</w:settings>";

    const entries = [
      { name: "[Content_Types].xml", data: contentTypesXml },
      { name: "_rels/.rels", data: relsXml },
      { name: "word/_rels/document.xml.rels", data: docRelsXml },
      { name: "word/styles.xml", data: stylesXml },
      { name: "word/document.xml", data: documentXml },
      { name: "word/settings.xml", data: settingsXml },
    ];

    if (doEmbed) {
      const escSiddFont = xmlEscape(siddhamFontName);
      const fontTableXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<w:font w:name="${FONT_LATIN}"><w:family w:val="roman"/><w:pitch w:val="variable"/></w:font>` +
        `<w:font w:name="${FONT_CJK}"><w:altName w:val="宋体"/><w:family w:val="auto"/><w:pitch w:val="variable"/></w:font>` +
        `<w:font w:name="${FONT_DEVA}"><w:family w:val="roman"/><w:pitch w:val="variable"/></w:font>` +
        `<w:font w:name="${escSiddFont}">` +
        '<w:charset w:val="00"/>' +
        '<w:family w:val="swiss"/>' +
        '<w:pitch w:val="variable"/>' +
        `<w:embedRegular r:id="rIdFont1" w:fontKey="${EMBED_FONT_GUID}"/>` +
        "</w:font>" +
        "</w:fonts>";

      const fontTableRelsXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rIdFont1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/NotoSansSiddham.odttf"/>' +
        "</Relationships>";

      const odttfBytes = obfuscateFontOdttf(rawFontBytes, EMBED_FONT_GUID);

      entries.push(
        { name: "word/fontTable.xml", data: fontTableXml },
        { name: "word/_rels/fontTable.xml.rels", data: fontTableRelsXml },
        { name: "word/fonts/NotoSansSiddham.odttf", data: odttfBytes }
      );
    }

    return createZipBytes(entries);
  }

  /**
   * Inline HTML fragment for pasting into Word. Measured in Word 16.0 on Windows 11:
   * - no `lang="sa-IN"`: with it Word switches the run to Sans Serif Collection and the conjuncts collapse;
   * - no <p>/<div>: a block element splits the paragraph when pasting in the middle of a sentence;
   * - without a size Word uses the default of the paragraph style, not the size of the text around the caret,
   *   so the page lets the reader choose one (`sizePt`; 0 leaves it to Word).
   */
  function buildWordPasteFragment(siddhamText, sizePt) {
    const size = Number(sizePt) > 0 ? `;font-size:${Number(sizePt)}pt` : "";
    const lines = String(siddhamText || "").split(/\r\n|\r|\n/);
    const body = lines
      .map((ln) =>
        segmentByScript(ln)
          .map((seg) =>
            seg.scriptClass === "siddham"
              ? `<span style="font-family:'${FONT_SIDDHAM}'${size}">${xmlEscape(seg.text)}</span>`
              : xmlEscape(seg.text)
          )
          .join("")
      )
      .join("<br>");
    return body;
  }

  return {
    FONT_LATIN,
    FONT_CJK,
    FONT_SIDDHAM,
    FONT_DEVA,
    EMBED_FONT_GUID,
    sanitizeXmlText,
    segmentByScript,
    classifyLineAsSanskrit,
    parseCollationText,
    obfuscateFontOdttf,
    base64ToUint8Array,
    crc32,
    buildDocxBytes,
    isUntaggedLatinLine,
    trackOfLine,
    buildWordPasteFragment,
  };
});
