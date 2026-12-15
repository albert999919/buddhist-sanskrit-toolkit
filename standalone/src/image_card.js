/**
 * High-DPI (@3x) Canvas Siddham card & mantra image renderer with pixel-accurate
 * ink bounding-box detection so stacked conjuncts (bhrūṃ, pravarttaya, prajñā) and
 * top bindu / candrabindu marks are never clipped.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BSTImageCard = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SIDDHAM_RENDER_FONT = '"BST Siddham Embedded", "Noto Sans Siddham", sans-serif';
  const DEVA_RENDER_FONT = '"Noto Serif Devanagari", "Nirmala UI", "Kohinoor Devanagari", "Devanagari MT", serif';
  const LATIN_RENDER_FONT = '"Times New Roman", Georgia, serif';
  const CJK_RENDER_FONT = '"SimSun", "Songti SC", "STSong", serif';

  const THEMES = {
    xuan: {
      bg: "#F7F1E3",
      borderOuter: "#B69C72",
      borderInner: "#D8C7A8",
      siddhamInk: "#2D1A0E",
      devaInk: "#4A3525",
      iastInk: "#1B365D",
      zhInk: "#2C241D",
      subtleInk: "#8A7659",
    },
    white: {
      bg: "#FFFFFF",
      borderOuter: "#D8D2C5",
      borderInner: "",
      siddhamInk: "#1C140D",
      devaInk: "#3A2E25",
      iastInk: "#1B365D",
      zhInk: "#1F2328",
      subtleInk: "#7A7368",
    },
    transparent: {
      bg: null,
      borderOuter: "",
      borderInner: "",
      siddhamInk: "#24150B",
      devaInk: "#3A2A1D",
      iastInk: "#1B365D",
      zhInk: "#1F2328",
      subtleInk: "#6E6254",
    },
    transparent_gold: {
      bg: null,
      borderOuter: "",
      borderInner: "",
      siddhamInk: "#C49634",
      devaInk: "#B8892D",
      iastInk: "#A67B27",
      zhInk: "#B8892D",
      subtleInk: "#9E7830",
    },
  };

  const MAX_SIDDHAM_CHARS = 6000;
  const MAX_CANVAS_HEIGHT = 14000;
  const TOO_LONG_MESSAGE = "内容较长，一张图放不下。请分段制图，或改用「导出 Word」。";

  // One written unit: conjunct consonants with their virama, vowel sign, anusvāra / visarga / candrabindu.
  const RE_SIDD_UNIT =
    "(?:[\\u{1158E}-\\u{115AE}]\\u{115C0}?(?:\\u{115BF}[\\u{11580}-\\u{115AE}]\\u{115C0}?)*" +
    "|[\\u{11580}-\\u{1158D}\\u{115D8}-\\u{115DB}])[\\u{115AF}-\\u{115C0}\\u{115DC}\\u{115DD}]*";
  const RE_DEVA_UNIT =
    "(?:[\\u0915-\\u0939\\u0958-\\u095F]\\u093C?(?:\\u094D[\\u0904-\\u0939\\u0958-\\u0961]\\u093C?)*" +
    "|[\\u0904-\\u0914\\u0960\\u0961])[\\u0900-\\u0903\\u093A-\\u093C\\u093E-\\u094F\\u0951-\\u0957\\u0962\\u0963]*";
  const ROMAN_VOWEL = "(?:ai|au|[aeiouāīūṛṝḷḹAEIOUĀĪŪṚṜḶḸ])";
  const RE_ROMAN_UNIT =
    "(?:(?!" + ROMAN_VOWEL + ")\\p{Script=Latin}\\p{M}*)*" + ROMAN_VOWEL + "(?:ṃ|ḥ|m\\u0310)?" +
    "|(?:\\p{Script=Latin}\\p{M}*)+";
  const RE_UNITS = new RegExp(
    RE_SIDD_UNIT + "|" + RE_DEVA_UNIT + "|" + RE_ROMAN_UNIT + "|\\P{M}\\p{M}*|\\p{M}+",
    "gu"
  );
  const RE_NO_LINE_START = /^[\u{115C2}-\u{115C9}।॥|.,;:!?'’”，。、；：！？）」』】〉》)\]}…]/u;
  const RE_NO_LINE_END = /[（「『【〈《([{“‘]$/;
  const RE_ONLY_CLOSERS = /^[\u{115C2}-\u{115C9}।॥|.,;:!?，。、；：！？]+$/u;

  /** Split text into units that may be separated by a line break. */
  function splitBreakUnits(text) {
    const raw = String(text).match(RE_UNITS) || [];
    const out = [];
    for (const u of raw) {
      if (RE_NO_LINE_START.test(u) && out.length > 1 && !out[out.length - 1].trim()) {
        const blank = out.pop();
        out[out.length - 1] += blank;
      }
      const prev = out.length ? out[out.length - 1] : "";
      if (prev && (RE_NO_LINE_START.test(u) || RE_NO_LINE_END.test(prev))) out[out.length - 1] = prev + u;
      else out.push(u);
    }
    return out;
  }

  /**
   * Wrap one line to `maxWidthPx`: between words first, inside an over-long word only between written
   * units, so a vowel sign, anusvāra or conjunct is never separated from its consonant.
   */
  function wrapTextLine(ctx, rawLine, maxWidthPx) {
    const trimmed = String(rawLine || "").trim();
    if (!trimmed) return [];
    const fits = (t) => ctx.measureText(t).width <= maxWidthPx;
    if (fits(trimmed)) return [trimmed];

    const words = [];
    for (const w of trimmed.split(/\s+/)) {
      // A danda or closing mark standing alone stays with the word before it.
      if (words.length && RE_ONLY_CLOSERS.test(w)) words[words.length - 1] += " " + w;
      else words.push(w);
    }

    const lines = [];
    let current = "";
    for (const word of words) {
      const candidate = current ? current + " " + word : word;
      if (fits(candidate)) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      if (fits(word)) {
        current = word;
        continue;
      }
      current = "";
      for (const unit of splitBreakUnits(word)) {
        if (current && !fits(current + unit)) {
          lines.push(current.trim());
          current = unit;
        } else {
          current += unit;
        }
      }
    }
    if (current.trim()) lines.push(current.trim());
    return lines;
  }

  /** Make sure the embedded font is decoded before anything is measured or drawn. */
  async function ensureEmbeddedFont() {
    if (!document.fonts) return;
    try {
      if (document.fonts.load) await document.fonts.load('64px "BST Siddham Embedded"', "\u{11580}");
      if (document.fonts.ready) await document.fonts.ready;
    } catch (_e) {
      // Measuring still works with whatever font the browser has.
    }
  }

  /**
   * Render a single line onto an oversized offscreen probe canvas and crop tightly to its
   * true non-transparent ink bounding box (+4px anti-aliasing margin).
   */
  function renderCroppedInkLine(text, fontPx, fontFamily, color, italic = false) {
    const probeMeasure = document.createElement("canvas").getContext("2d");
    const stylePrefix = italic ? "italic " : "";
    const fontSpec = `${stylePrefix}${fontPx}px ${fontFamily}`;
    probeMeasure.font = fontSpec;
    const estWidth = Math.ceil(probeMeasure.measureText(text).width);

    const padX = Math.ceil(fontPx * 1.1);
    const probeW = Math.max(estWidth + padX * 2, Math.ceil(fontPx * 2.5));
    const probeH = Math.max(Math.ceil(fontPx * 3.8), 160);

    const canvas = document.createElement("canvas");
    canvas.width = probeW;
    canvas.height = probeH;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.font = fontSpec;
    ctx.fillStyle = color;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(text, padX, Math.round(probeH * 0.54));

    const img = ctx.getImageData(0, 0, probeW, probeH);
    const data = img.data;
    let minX = probeW;
    let minY = probeH;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < probeH; y++) {
      const rowOffset = y * probeW * 4;
      for (let x = 0; x < probeW; x++) {
        if (data[rowOffset + x * 4 + 3] > 3) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      const empty = document.createElement("canvas");
      empty.width = 1;
      empty.height = Math.ceil(fontPx * 0.6);
      return { canvas: empty, width: 1, height: empty.height };
    }

    const margin = 4;
    const cropX = Math.max(0, minX - margin);
    const cropY = Math.max(0, minY - margin);
    const cropW = Math.min(probeW - cropX, maxX - minX + 1 + margin * 2);
    const cropH = Math.min(probeH - cropY, maxY - minY + 1 + margin * 2);

    const cropped = document.createElement("canvas");
    cropped.width = cropW;
    cropped.height = cropH;
    cropped
      .getContext("2d")
      .drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

    return { canvas: cropped, width: cropW, height: cropH };
  }

  function drawXuanPaperTexture(ctx, width, height) {
    // Deterministic gentle warm-fiber grain so PNG renders look crisp and scholarly
    ctx.save();
    let seed = 10807;
    function nextRand() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }
    const fiberCount = Math.min(1800, Math.floor((width * height) / 1600));
    for (let i = 0; i < fiberCount; i++) {
      const x = nextRand() * width;
      const y = nextRand() * height;
      const len = 8 + nextRand() * 26;
      const ang = nextRand() * Math.PI;
      ctx.strokeStyle =
        i % 3 === 0 ? "rgba(182, 156, 114, 0.09)" : "rgba(255, 252, 244, 0.22)";
      ctx.lineWidth = 1 + nextRand() * 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Render a high-resolution (@3x equivalent) Siddham image onto a Canvas element.
   *
   * @param {Object} opts
   * @param {string} opts.siddhamText - Unicode Siddham text to render
   * @param {string} [opts.iastText] - Optional IAST line
   * @param {string} [opts.devaText] - Optional Devanāgarī line
   * @param {string} [opts.chineseNote] - Optional Chinese title / phonetic gloss
   * @param {"xuan"|"white"|"transparent"|"transparent_gold"} [opts.theme="xuan"]
   * @param {"auto"|"card"|"horizontal"} [opts.layout="auto"]
   */
  async function renderSiddhamCardCanvas(opts = {}) {
    await ensureEmbeddedFont();

    const siddhamRaw = String(opts.siddhamText || "").trim();
    if (!siddhamRaw) {
      throw new Error("请先输入梵文并生成悉昙文字，再保存图片。");
    }

    if (Array.from(siddhamRaw).length > MAX_SIDDHAM_CHARS) {
      throw new Error(TOO_LONG_MESSAGE);
    }

    const themeKey = THEMES[opts.theme] ? opts.theme : "xuan";
    const theme = THEMES[themeKey];

    const cpCount = Array.from(siddhamRaw.replace(/\s+/g, "")).length;
    const isShortSeed =
      opts.layout === "card" || (opts.layout !== "horizontal" && cpCount <= 8 && !/\n/.test(siddhamRaw));

    const siddhamFontPx = isShortSeed ? 250 : 124;
    const maxContentWidth = isShortSeed ? 1280 : 1760;

    const measureCtx = document.createElement("canvas").getContext("2d");

    // 1. Wrap and measure Siddham ink lines
    measureCtx.font = `${siddhamFontPx}px ${SIDDHAM_RENDER_FONT}`;
    const siddParagraphs = siddhamRaw.split(/\r\n|\r|\n/);
    const siddWrappedLines = [];
    for (const p of siddParagraphs) {
      const wrapped = wrapTextLine(measureCtx, p, maxContentWidth);
      for (const ln of wrapped) siddWrappedLines.push(ln);
    }
    if (siddWrappedLines.length * siddhamFontPx > MAX_CANVAS_HEIGHT) {
      throw new Error(TOO_LONG_MESSAGE);
    }

    const renderedItems = [];
    for (let i = 0; i < siddWrappedLines.length; i++) {
      const ink = renderCroppedInkLine(
        siddWrappedLines[i],
        siddhamFontPx,
        SIDDHAM_RENDER_FONT,
        theme.siddhamInk,
        false
      );
      renderedItems.push({
        kind: "siddham",
        ink,
        gapAfter: i === siddWrappedLines.length - 1 ? 56 : Math.round(siddhamFontPx * 0.36),
      });
    }

    // 2. Optional Devanāgarī lines
    const devaText = String(opts.devaText || "").trim();
    if (devaText) {
      const devaPx = isShortSeed ? 64 : 52;
      measureCtx.font = `${devaPx}px ${DEVA_RENDER_FONT}`;
      const devaLines = [];
      for (const p of devaText.split(/\r\n|\r|\n/)) {
        for (const ln of wrapTextLine(measureCtx, p, maxContentWidth)) devaLines.push(ln);
      }
      devaLines.forEach((ln, idx) => {
        renderedItems.push({
          kind: "deva",
          ink: renderCroppedInkLine(ln, devaPx, DEVA_RENDER_FONT, theme.devaInk, false),
          gapAfter: idx === devaLines.length - 1 ? 36 : 20,
        });
      });
    }

    // 3. Optional IAST lines
    const iastText = String(opts.iastText || "").trim();
    if (iastText) {
      const iastPx = isShortSeed ? 54 : 46;
      measureCtx.font = `italic ${iastPx}px ${LATIN_RENDER_FONT}`;
      const iastLines = [];
      for (const p of iastText.split(/\r\n|\r|\n/)) {
        for (const ln of wrapTextLine(measureCtx, p, maxContentWidth)) iastLines.push(ln);
      }
      iastLines.forEach((ln, idx) => {
        renderedItems.push({
          kind: "iast",
          ink: renderCroppedInkLine(ln, iastPx, LATIN_RENDER_FONT, theme.iastInk, true),
          gapAfter: idx === iastLines.length - 1 ? 38 : 18,
        });
      });
    }

    // 4. Optional Chinese title / gloss
    const chineseNote = String(opts.chineseNote || "").trim();
    if (chineseNote) {
      const zhPx = isShortSeed ? 52 : 46;
      measureCtx.font = `${zhPx}px ${CJK_RENDER_FONT}`;
      const zhLines = [];
      for (const p of chineseNote.split(/\r\n|\r|\n/)) {
        for (const ln of wrapTextLine(measureCtx, p, maxContentWidth)) zhLines.push(ln);
      }
      zhLines.forEach((ln, idx) => {
        renderedItems.push({
          kind: "zh",
          ink: renderCroppedInkLine(ln, zhPx, CJK_RENDER_FONT, theme.zhInk, false),
          gapAfter: idx === zhLines.length - 1 ? 0 : 20,
        });
      });
    }

    if (renderedItems.length > 0) {
      renderedItems[renderedItems.length - 1].gapAfter = 0;
    }

    // Compute exact bounding dimensions with generous breathing room
    let maxInkW = 0;
    let totalInkH = 0;
    for (const item of renderedItems) {
      if (item.ink.width > maxInkW) maxInkW = item.ink.width;
      totalInkH += item.ink.height + item.gapAfter;
    }

    const padSide = isShortSeed ? 180 : 150;
    const padTopBottom = isShortSeed ? 175 : 140;

    let canvasW = Math.max(maxInkW + padSide * 2, isShortSeed ? 960 : 1200);
    let canvasH = Math.max(totalInkH + padTopBottom * 2, isShortSeed ? 960 : 520);

    if (canvasH > MAX_CANVAS_HEIGHT) {
      throw new Error(TOO_LONG_MESSAGE);
    }

    const outCanvas = document.createElement("canvas");
    outCanvas.width = canvasW;
    outCanvas.height = canvasH;
    const ctx = outCanvas.getContext("2d");

    if (theme.bg) {
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, canvasW, canvasH);
      if (themeKey === "xuan") {
        drawXuanPaperTexture(ctx, canvasW, canvasH);
      }
    }

    if (theme.borderOuter) {
      const m1 = 36;
      ctx.strokeStyle = theme.borderOuter;
      ctx.lineWidth = 4;
      ctx.strokeRect(m1, m1, canvasW - m1 * 2, canvasH - m1 * 2);

      if (theme.borderInner) {
        const m2 = 48;
        ctx.strokeStyle = theme.borderInner;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(m2, m2, canvasW - m2 * 2, canvasH - m2 * 2);
      }
    }

    // Vertically center the entire ink block so top & bottom margins are visually balanced
    let curY = Math.round((canvasH - totalInkH) / 2);
    const alignCenter = isShortSeed || siddWrappedLines.length === 1;

    for (const item of renderedItems) {
      const drawX = alignCenter
        ? Math.round((canvasW - item.ink.width) / 2)
        : padSide;
      ctx.drawImage(item.ink.canvas, drawX, curY);
      curY += item.ink.height + item.gapAfter;
    }

    return outCanvas;
  }

  /**
   * Detect whether the host operating system has `Noto Sans Siddham` installed for local Word/WPS editing.
   * Because our embedded web font is registered under `"BST Siddham Embedded"`, querying `"Noto Sans Siddham"`
   * on a Canvas probes the operating system font table directly and compares its glyph width & ink bounds
   * against the known-good embedded font!
   */
  function computeInkOverlapIoU(inkA, inkB) {
    const w = Math.min(inkA.width, inkB.width);
    const h = Math.min(inkA.height, inkB.height);
    if (w <= 2 || h <= 2) return 0;
    const dA = inkA.canvas.getContext("2d").getImageData(0, 0, w, h).data;
    const dB = inkB.canvas.getContext("2d").getImageData(0, 0, w, h).data;
    let inter = 0;
    let union = 0;
    for (let i = 3; i < dA.length; i += 4) {
      const aOn = dA[i] > 32;
      const bOn = dB[i] > 32;
      if (aOn && bOn) inter++;
      if (aOn || bOn) union++;
    }
    return union === 0 ? 0 : inter / union;
  }

  async function detectSystemSiddhamFontInstalled() {
    await ensureEmbeddedFont();
    const sample = "\u{115AE}\u{115B3}\u{115BD} \u{115A2}\u{115BF}\u{115A8}\u{11595}\u{115BF}\u{11597}\u{115AF}"; // hūṃ prajñā
    const refInk = renderCroppedInkLine(sample, 64, '"BST Siddham Embedded"', "#000", false);
    const sysMonoInk = renderCroppedInkLine(sample, 64, '"Noto Sans Siddham", monospace', "#000", false);
    const sysSerifInk = renderCroppedInkLine(sample, 64, '"Noto Sans Siddham", serif', "#000", false);

    const sizeMatches =
      Math.abs(sysMonoInk.width - refInk.width) <= 4 &&
      Math.abs(sysMonoInk.height - refInk.height) <= 4 &&
      Math.abs(sysSerifInk.width - refInk.width) <= 4;
    if (!sizeMatches) return false;

    const iou = computeInkOverlapIoU(refInk, sysMonoInk);
    return iou >= 0.82;
  }

  return {
    THEMES,
    splitBreakUnits,
    wrapTextLine,
    ensureEmbeddedFont,
    renderCroppedInkLine,
    renderSiddhamCardCanvas,
    detectSystemSiddhamFontInstalled,
  };
});
