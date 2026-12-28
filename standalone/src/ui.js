/**
 * Page controller for 梵典津梁 · 免安装双击即用版. Works from file:// and from a web address alike, and makes no
 * network request.
 */
(function () {
  "use strict";

  const T = window.BSTTranslit;
  const Check = window.BSTInputCheck;
  const Docx = window.BSTDocxExport;
  const Card = window.BSTImageCard;

  const PRESETS = {
    seed_hum: { source: "iast", sign: false, text: "hūṃ", zh: "吽（种子字）" },
    seed_a: { source: "iast", sign: false, text: "a", zh: "阿（种子字）" },
    seed_vam: { source: "iast", sign: false, text: "vaṃ", zh: "鑁（种子字）" },
    seed_hrih: { source: "iast", sign: false, text: "hrīḥ", zh: "纥哩（种子字）" },
    seed_om: { source: "iast", sign: false, text: "oṃ", zh: "唵（种子字）" },
    avira: {
      source: "iast",
      sign: true,
      text: "a vi ra hūṃ khaṃ ||",
      zh: "毘卢遮那五字真言：阿 尾 啰 吽 欠",
    },
    light: {
      source: "iast",
      sign: true,
      text: "oṃ amogha vairocana mahāmudrā maṇipadma jvala pravarttaya hūṃ ||",
      zh: "光明真言",
    },
    mani: { source: "iast", sign: true, text: "oṃ maṇipadme hūṃ ||", zh: "六字大明：唵 么抳钵讷铭 吽" },
    hrdaya: {
      source: "iast",
      sign: true,
      text: "tadyathā gate gate pāragate pārasaṃgate bodhi svāhā ||",
      zh: "般若波罗蜜多心经真言",
    },
    hk_hum: { source: "hk", sign: false, text: "hUM", zh: "吽（种子字）" },
    hk_avira: {
      source: "hk",
      sign: true,
      text: "a vi ra hUM khaM ||",
      zh: "毘卢遮那五字真言：阿 尾 啰 吽 欠",
    },
  };

  const EMPTY = { siddham: "", devanagari: "", iast: "", hk: "", slp1: "" };
  const CHECK_FAILED = "写法检查出错，这次没有提示，转写仍在。请照 IAST 一栏自行核对。";
  const THEME_LABEL = { xuan: "宣纸底", white: "白底", transparent: "透明底", transparent_gold: "透明底泥金" };
  const TRACK_LABEL = { siddham: "悉昙", devanagari: "天城", iast: "转写", chinese: "文句", note: "校记" };
  const LECTURE_FIELDS = ["doc-title", "doc-roman-mode", "doc-auto-sidd", "doc-auto-deva", "doc-sign", "doc-join", "doc-embed-font"];
  const DRAFT_KEY = "bst-lecture-draft";
  const SIZE_KEY = "bst-paste-size";
  const LONG_TEXT = 4000;
  const PREVIEW_ROWS = 300;
  const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const IS_MAC = /Mac/i.test(navigator.platform || "");
  // The same file may be put on a web server. There the heading must not speak of double-clicking a file.
  const FROM_FILE = window.location.protocol === "file:";
  // Pages inside WeChat cannot save files. Not tried in WeChat itself: only the wording differs, the download is still started.
  const IN_WECHAT = /MicroMessenger/i.test(navigator.userAgent || "");
  const WECHAT_WAY_OUT = "微信里的网页通常存不下文件。若没有反应，请点右上角的「…」，选「在浏览器打开」，再点一次。";
  const PASTE_KEY = IS_MAC ? "⌘V" : "Ctrl+V";
  const COPY_KEY = IS_MAC ? "⌘C" : "Ctrl+C";

  const state = {
    converted: EMPTY,
    preset: null, // { iast, zh } while the text still is an untouched preset
    noteFromPreset: false,
    signFromPreset: false,
    systemFont: null, // true / false / null (could not be determined)
    previewSeq: 0,
    previewUrl: "",
    pendingConvert: 0,
    pendingPreview: 0,
    pendingLecture: 0,
    pastedOver: false, // the paste under way replaces everything in the box of page 1
    keptLines: new Set(), // lecture lines that the reader has decided to leave as they are, with the scheme selected then
    lectureAfter: null, // the lecture text that the notice about the last append / clear speaks of
  };

  function byId(id) {
    return document.getElementById(id);
  }

  // ---------------------------------------------------------------- small helpers

  function flashButton(btn, msg) {
    if (!btn) return;
    const prev = btn.getAttribute("data-label") || btn.textContent;
    btn.setAttribute("data-label", prev);
    btn.textContent = msg;
    btn.classList.add("btn-ok-flash");
    setTimeout(() => {
      btn.textContent = prev;
      btn.classList.remove("btn-ok-flash");
    }, 1600);
  }

  /** notice: null or { level, text, actions: [{ label, run }] }. Text is always inserted as text. */
  function showNotice(elId, notice) {
    const el = byId(elId);
    if (!el) return;
    el.textContent = "";
    if (!notice) {
      el.style.display = "none";
      return;
    }
    el.className = "notice-banner " + (notice.level || "info");
    const span = document.createElement("span");
    span.textContent = notice.text;
    el.appendChild(span);
    (notice.actions || []).forEach((a) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-sm notice-action";
      b.textContent = a.label;
      b.addEventListener("click", a.run);
      el.appendChild(b);
    });
    el.style.display = "block";
  }

  /**
   * Set text, cut into short spans where it is long. Chrome and Edge need half a minute to lay out one unbroken
   * Devanagari line of "oṃ oṃ oṃ ..." with 150,000 letters; in pieces it takes about a second.
   */
  function setText(el, text) {
    if (text.length <= LONG_TEXT) {
      el.textContent = text;
      return;
    }
    const all = document.createDocumentFragment();
    (text.match(/[^]{1,300}\S*\s*/g) || []).forEach((piece) => {
      const span = document.createElement("span");
      span.textContent = piece;
      all.appendChild(span);
    });
    el.textContent = "";
    el.appendChild(all);
  }

  function errorText(err) {
    return (err && err.message) || String(err);
  }

  function switchTab(tabName) {
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === "panel-" + tabName);
    });
    document.querySelectorAll(".nav-tab").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-tab") === tabName);
    });
    if (tabName === "lecture") refreshLecturePreview();
  }

  /** Replace the selection of a textarea, keeping the browser's own undo history where possible. */
  function insertIntoTextarea(ta, str) {
    ta.focus();
    let ok = false;
    try {
      ok = document.execCommand("insertText", false, str);
    } catch (_e) {
      ok = false;
    }
    if (ok) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    ta.value = ta.value.slice(0, start) + str + ta.value.slice(end);
    ta.setSelectionRange(start + str.length, start + str.length);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function setTextareaValue(ta, value) {
    ta.focus();
    ta.setSelectionRange(0, ta.value.length);
    insertIntoTextarea(ta, value);
    if (ta.value !== value) {
      ta.value = value;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  function safeFileName(name, fallback) {
    let s = String(name || "")
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
      .replace(/\s+/g, " ")
      .trim();
    s = Array.from(s).slice(0, 40).join("").replace(/[. _]+$/, "");
    if (!s || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s = fallback;
    return s;
  }

  /** What to say once a download has been started: inside WeChat it mostly comes to nothing, so the way out is named. */
  function savedNotice(text, inWeChat) {
    return IN_WECHAT ? { level: "warn", text: (inWeChat || "") + WECHAT_WAY_OUT, actions: [] } : { level: "ok", text, actions: [] };
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("图片没有读出来，请再试一次。"));
      reader.readAsDataURL(blob);
    });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 4000);
  }

  // ---------------------------------------------------------------- page 1: conversion

  function sameWords(a, b) {
    return a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
  }

  /** Caption and invocation sign that came with a preset are dropped once the text is no longer that preset. */
  function detachPresetIfEdited(iast) {
    if (!state.preset || sameWords(iast, state.preset.iast)) return;
    if (state.noteFromPreset) byId("card-zh-note").value = "";
    if (state.signFromPreset && !/\s/.test(iast.trim())) byId("tr-sign").checked = false;
    state.preset = null;
    state.noteFromPreset = false;
    state.signFromPreset = false;
  }

  function setOutputs(res) {
    state.converted = res;
    setText(byId("out-siddham"), res.siddham);
    setText(byId("out-deva"), res.devanagari);
    setText(byId("out-iast"), res.iast);
    setText(byId("out-hk"), res.hk);
    setText(byId("out-slp1"), res.slp1);
    const empty = !res.siddham.trim();
    document.querySelectorAll("[data-needs-text]").forEach((b) => {
      b.disabled = empty;
    });
  }

  function runTranslit() {
    clearTimeout(state.pendingConvert);
    state.pendingConvert = 0;
    const text = byId("tr-input").value;
    const source = byId("tr-source").value;
    showNotice("act-notice", null);
    let res = EMPTY;
    let notice = null;
    if (text.trim()) {
      try {
        if (state.preset) detachPresetIfEdited(Check.convertForPage(text, source, {}).iast);
        res = Check.convertForPage(text, source, {
          prependSiddhamSign: byId("tr-sign").checked,
          joinSpaces: byId("tr-join").checked,
        });
      } catch (err) {
        res = EMPTY;
        notice = { level: "err", text: "转写出错：" + errorText(err), actions: [] };
      }
      try {
        notice = notice || Check.checkInput(text, source);
      } catch (err) {
        notice = { level: "err", text: CHECK_FAILED + errorText(err), actions: [] }; // the conversion stands without it
      }
    } else if (state.preset) {
      detachPresetIfEdited("");
    }
    setOutputs(res);
    showNotice("tr-notice", notice && withActions(notice));
    if (byId("card-drawer").open) schedulePreview(0);
  }

  function withActions(notice) {
    return {
      level: notice.level,
      text: notice.text,
      actions: notice.actions.map((a) => ({
        label: a.label,
        run: () => {
          if (state.pendingConvert) return runTranslit(); // the correction is for the text before the last keys
          if (a.source) {
            byId("tr-source").value = a.source;
            runTranslit();
          } else {
            setTextareaValue(byId("tr-input"), a.text);
          }
        },
      })),
    };
  }

  /** An IAST text pasted into the empty box while HK / SLP1 is selected: switch, and say so. */
  function followPastedIast() {
    const select = byId("tr-source");
    const before = select.value;
    if (!Check.needsIastMode(byId("tr-input").value, before)) return false;
    select.value = "iast";
    runTranslit();
    showNotice("tr-notice", {
      level: "info",
      text: "贴入的是 IAST 写法（有 ā ṃ 之类的字母），「输入方式」已改为 IAST。",
      actions: [
        {
          label: `改回 ${before.toUpperCase()}`,
          run: () => {
            select.value = before;
            runTranslit();
          },
        },
      ],
    });
    return true;
  }

  function onTranslitInput() {
    clearTimeout(state.pendingConvert);
    const pastedOver = state.pastedOver;
    state.pastedOver = false;
    if (pastedOver && followPastedIast()) return;
    if (byId("tr-input").value.length > LONG_TEXT) {
      state.pendingConvert = setTimeout(runTranslit, 300);
    } else {
      runTranslit();
    }
  }

  /** Every export uses the text that is in the box now, not a conversion still waiting to run. */
  function flushConversion() {
    if (state.pendingConvert) runTranslit();
    return Boolean(state.converted.siddham.trim());
  }

  function loadPreset(key) {
    const p = PRESETS[key];
    if (!p) return;
    switchTab("translit");
    state.preset = null;
    byId("tr-source").value = p.source;
    byId("tr-sign").checked = p.sign;
    byId("tr-input").value = p.text;
    byId("card-zh-note").value = p.zh;
    state.preset = { iast: T.convertScript(p.text, p.source, "iast"), zh: p.zh };
    state.noteFromPreset = true;
    state.signFromPreset = p.sign;
    runTranslit();
  }

  function clearInput() {
    setTextareaValue(byId("tr-input"), "");
    byId("card-zh-note").value = "";
    state.noteFromPreset = false;
    state.preset = null;
  }

  function insertAtCaret(key) {
    const onLecture = byId("panel-lecture").classList.contains("active");
    const ta = byId(onLecture ? "doc-input" : "tr-input");
    const scheme = byId(onLecture ? "doc-roman-mode" : "tr-source").value;
    insertIntoTextarea(ta, Check.mapKey(key, scheme));
  }

  /** "毘卢遮那五字真言：阿 尾 啰 吽 欠" -> title and the line that follows it. */
  function splitCaption() {
    const note = byId("card-zh-note").value.trim();
    const m = /^([^：:]{1,40})[：:]\s*(.+)$/.exec(note);
    return m ? { title: m[1].trim(), line: m[2].trim() } : { title: note, line: "" };
  }

  // ---------------------------------------------------------------- copying

  /**
   * Put exact text/plain and text/html on the clipboard through the copy event. Unlike ClipboardItem this
   * is not re-wrapped by the browser, and unlike copying a selection it carries no page background.
   */
  function copyThroughEvent(plain, html) {
    const host = document.createElement("span");
    host.textContent = "x";
    host.style.cssText = "position:fixed;left:-9999px;top:0;white-space:pre;-webkit-user-select:text;user-select:text;";
    document.body.appendChild(host);
    const range = document.createRange();
    range.selectNodeContents(host);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    let written = false;
    const onCopy = (e) => {
      if (!e.clipboardData) return;
      e.clipboardData.setData("text/plain", plain);
      if (html) e.clipboardData.setData("text/html", html);
      e.preventDefault();
      e.stopImmediatePropagation();
      written = true;
    };
    document.addEventListener("copy", onCopy, true);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_e) {
      ok = false;
    }
    document.removeEventListener("copy", onCopy, true);
    sel.removeAllRanges();
    document.body.removeChild(host);
    return Boolean(ok && written);
  }

  async function writePlain(txt) {
    if (copyThroughEvent(txt, "")) return true;
    try {
      await navigator.clipboard.writeText(txt);
      return true;
    } catch (_e) {
      return false;
    }
  }

  function selectForManualCopy(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    el.scrollIntoView({ block: "center" });
  }

  async function copyPlainText(btn, targetId) {
    if (!flushConversion()) return;
    const el = byId(targetId);
    if (await writePlain(el.textContent)) {
      flashButton(btn, "已复制");
      showNotice("act-notice", null);
      return;
    }
    selectForManualCopy(el);
    showNotice("act-notice", {
      level: "warn",
      text: `浏览器没有准许自动复制。文字已替您选中，请按 ${COPY_KEY}。`,
      actions: [],
    });
  }

  async function copySiddhamForWord(btn) {
    if (!flushConversion()) return;
    const txt = state.converted.siddham;
    const html = Docx.buildWordPasteFragment(txt, byId("paste-size").value);
    let rich = copyThroughEvent(txt, html);
    if (!rich && navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem === "function") {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([txt], { type: "text/plain" }),
          }),
        ]);
        rich = true;
      } catch (_e) {
        rich = false;
      }
    }
    if (!rich) {
      await copyPlainText(btn, "out-siddham");
      return;
    }
    flashButton(btn, "已复制，请到 Word 粘贴");
    showNotice(
      "act-notice",
      state.systemFont
        ? { level: "ok", text: `已复制。到 Word 里按 ${PASTE_KEY} 粘贴即可，字号可在上面选。`, actions: [] }
        : {
            level: "warn",
            text:
              "已复制，但没有检测到这台电脑装有悉昙字体，贴进 Word 可能错叠或显示方框。请先安装字体（只需一次），或改用「4. 导出 Word」。",
            actions: [{ label: "看安装方法", run: openFontGuide }],
          }
    );
  }

  // ---------------------------------------------------------------- picture

  function cardOptions() {
    return {
      siddhamText: state.converted.siddham,
      devaText: byId("card-inc-deva").checked ? state.converted.devanagari : "",
      iastText: byId("card-inc-iast").checked ? state.converted.iast : "",
      chineseNote: byId("card-zh-note").value,
      theme: byId("card-theme").value,
      layout: byId("card-layout").value,
    };
  }

  async function renderCardBlob() {
    const canvas = await Card.renderSiddhamCardCanvas(cardOptions());
    return new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("浏览器没有生成图片，请缩短文字后再试。"))), "image/png");
    });
  }

  function setPreview(node) {
    const wrap = byId("card-preview-wrap");
    if (state.previewUrl) {
      URL.revokeObjectURL(state.previewUrl);
      state.previewUrl = "";
    }
    wrap.textContent = "";
    wrap.appendChild(node);
  }

  function previewMessage(text, isError) {
    const div = document.createElement("div");
    div.className = isError ? "err-inline" : "preview-hint";
    div.textContent = text;
    return div;
  }

  async function refreshImagePreview() {
    clearTimeout(state.pendingPreview);
    const seq = ++state.previewSeq;
    if (!state.converted.siddham.trim()) {
      setPreview(previewMessage("在上方输入梵文后，这里显示图片预览。", false));
      return;
    }
    try {
      const blob = await renderCardBlob();
      if (seq !== state.previewSeq) return; // a newer input has taken over
      // Inside WeChat the picture is saved by a long press on it, which needs the picture itself in the address.
      const url = IN_WECHAT ? await blobToDataUrl(blob) : URL.createObjectURL(blob);
      if (seq !== state.previewSeq) {
        if (!IN_WECHAT) URL.revokeObjectURL(url);
        return;
      }
      const img = document.createElement("img");
      img.alt = "悉昙图片预览";
      img.src = url;
      setPreview(img);
      if (!IN_WECHAT) state.previewUrl = url;
    } catch (err) {
      if (seq === state.previewSeq) setPreview(previewMessage(errorText(err), true));
    }
  }

  function schedulePreview(delay) {
    clearTimeout(state.pendingPreview);
    state.pendingPreview = setTimeout(refreshImagePreview, delay === undefined ? 200 : delay);
  }

  function openImageCardDrawer() {
    if (!flushConversion()) return;
    const drawer = byId("card-drawer");
    if (!drawer.open) drawer.open = true; // the toggle event draws the preview
    drawer.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function pictureName() {
    const title = splitCaption().title;
    const roman = state.converted.hk
      .replace(/~/g, "M")
      .trim()
      .split(/\s+/)
      .slice(0, 4)
      .join("_")
      .replace(/[^A-Za-z0-9_]+/g, "");
    return `梵典津梁_${safeFileName(title || roman, "悉昙")}_${THEME_LABEL[byId("card-theme").value]}.png`;
  }

  async function downloadSiddhamPng(btn) {
    if (!flushConversion()) return;
    const name = pictureName();
    try {
      downloadBlob(await renderCardBlob(), name);
      flashButton(btn, IN_WECHAT ? "请看下面的说明" : "已下载");
      showNotice("card-notice", savedNotice(`已存入浏览器的「下载」文件夹：${name}`, "也可以长按下面的预览图，选「保存图片」。"));
    } catch (err) {
      showNotice("card-notice", { level: "err", text: errorText(err), actions: [] });
    }
  }

  async function copySiddhamPng(btn) {
    if (!flushConversion()) return;
    const blobPromise = renderCardBlob();
    try {
      let item;
      try {
        item = new ClipboardItem({ "image/png": blobPromise }); // Safari needs the promise form
      } catch (_e) {
        item = new ClipboardItem({ "image/png": await blobPromise });
      }
      await navigator.clipboard.write([item]);
      flashButton(btn, "已复制图片");
      const see = /^transparent/.test(byId("card-theme").value);
      showNotice("card-notice", {
        level: "ok",
        text:
          `图片已复制，到电脑版微信或 Word 里按 ${PASTE_KEY} 粘贴。` +
          (see ? "透明底的图贴进微信可能变成实底，请改用「下载高清 PNG 图片」。" : ""),
        actions: [],
      });
    } catch (_e) {
      try {
        await blobPromise;
        showNotice("card-notice", {
          level: "warn",
          text: "浏览器没有准许自动复制图片。请在下方预览图上点右键，选「复制图片」，或直接下载。",
          actions: [],
        });
      } catch (err) {
        showNotice("card-notice", { level: "err", text: errorText(err), actions: [] });
      }
    }
  }

  // ---------------------------------------------------------------- Word export

  async function makeDocx(text, options) {
    const bytes = await Docx.buildDocxBytes(
      text,
      Object.assign({ siddhamFontBase64: window.BST_EMBEDDED_SIDDHAM_TTF_B64 || "" }, options)
    );
    return new Blob([bytes], { type: DOCX_MIME });
  }

  /** One block per input line: Siddham, Devanāgarī and IAST of that line together. */
  function currentAsCollation() {
    const out = [];
    for (const ln of Check.outputLines(state.converted)) {
      if (!ln.iast) out.push("");
      else if (!ln.sanskrit) out.push("[ZH] " + ln.iast);
      else out.push("[SIDD] " + ln.siddham, "[DEVA] " + ln.devanagari, "[IAST] " + ln.iast);
    }
    return out;
  }

  async function exportQuickSingleDocx(btn) {
    if (!flushConversion()) return;
    const caption = splitCaption();
    const title = caption.title || "悉昙梵文对照";
    const lines = currentAsCollation();
    if (caption.line) lines.push("[ZH] " + caption.line);
    const name = safeFileName(title, "悉昙梵文对照") + ".docx";
    try {
      downloadBlob(await makeDocx(lines.join("\n"), { title, autoDevanagari: false, autoSiddham: false }), name);
      flashButton(btn, IN_WECHAT ? "请看下面的说明" : "已导出");
      showNotice("act-notice", savedNotice(`已存入浏览器的「下载」文件夹：${name}。悉昙字体已装在文档里，对方不装字体也能看。`));
    } catch (err) {
      showNotice("act-notice", { level: "err", text: "导出 Word 失败：" + errorText(err), actions: [] });
    }
  }

  // ---------------------------------------------------------------- page 2: lecture

  let lectureExample = "";

  function lectureOptions() {
    return {
      autoDevanagari: byId("doc-auto-deva").checked,
      autoSiddham: byId("doc-auto-sidd").checked,
      prependSiddhamSign: byId("doc-sign").checked,
      joinSpaces: byId("doc-join").checked,
      romanInputScript: byId("doc-roman-mode").value,
      hkToIast: Check.hkToIast,
    };
  }

  function appendRow(parent, label, text, cls) {
    const row = document.createElement("div");
    row.className = "pv-row " + cls;
    const tag = document.createElement("span");
    tag.className = "pv-tag";
    tag.textContent = label;
    const body = document.createElement("span");
    body.className = "pv-text";
    setText(body, text);
    row.appendChild(tag);
    row.appendChild(body);
    parent.appendChild(row);
  }

  function changeLines(indices, change) {
    if (state.pendingLecture) return refreshLecturePreview(); // the line numbers are from before the last keys
    const ta = byId("doc-input");
    const lines = ta.value.split("\n");
    indices.forEach((i) => {
      lines[i] = change(lines[i]);
    });
    setTextareaValue(ta, lines.join("\n"));
  }

  /**
   * The notice for a lecture. A line with HK and SLP1 words has no button that would change it; it is named first, and the
   * other lines keep theirs. It can be left as it is, with a button of its own that says so if other lines are named too.
   * Lines the reader has decided to leave as they are (`state.keptLines`) are not named again as long as they stand in the
   * text with the same scheme selected; after that they are asked about anew. Of equal lines each is settled by itself.
   */
  function checkLecture(text, mode) {
    const lines = text.split("\n");
    const found = Check.checkLectureLines(text, mode, Docx);
    const times = new Map();
    const keys = lines.map((ln) => {
      const t = ln.trim();
      times.set(t, (times.get(t) || 0) + 1);
      return [mode, times.get(t), t].join("\n");
    });
    const keyOf = (i) => keys[i];
    state.keptLines.forEach((k) => keys.includes(k) || state.keptLines.delete(k));
    for (const kind of ["mixed", "hk", "slp1", "left"]) found[kind] = found[kind].filter((i) => !state.keptLines.has(keyOf(i)));
    const keep = (idx, label = "不改，照现在这样排") => ({
      label,
      run: () => {
        if (!state.pendingLecture) idx.forEach((i) => state.keptLines.add(keyOf(i)));
        refreshLecturePreview();
      },
    });
    const rest = checkOtherLines(lines, found, mode, (idx) => keep(idx, found.mixed.length ? "不改其余提到的行" : undefined));
    if (!found.mixed.length) return rest;
    const line = lines[found.mixed[0]];
    const said = `第 ${found.mixed[0] + 1} 行「${line.trim()}」${Check.describeMixedLine(line, mode, Docx)}`;
    const named = found.mixed.slice(0, 1);
    if (!rest) return { level: "warn", text: said, actions: [keep(named)] };
    return { level: "warn", text: `${said}其余各行：${rest.text}`, actions: [...rest.actions, keep(named, "不改混写的那一行")] };
  }

  function checkOtherLines(lines, { hk, slp1, left, doubts, capitals, plain }, mode, keep) {
    const isSet = (i) => Check.isSetAsSanskrit(lines[i], mode, Docx);
    const readingsOf = (i) => Check.asciiReadings(Check.lineBody(lines[i]), isSet(i));
    const asSlp1 = (idx, read) => ({ label: `按 SLP1 改写成 IAST：${read}`, run: () => changeLines(idx, Check.slp1LineToIast) });
    const stays = (idx) => Check.describeLettersLeft(idx.map((i) => lines[i]), mode, Docx);
    const orName = (idx) => (idx.some((i) => Check.mayBeName(lines[i], mode, Docx)) ? "若是英文或人名，请在行首标上 [ZH]。" : "");
    const quote = (idx) => idx.slice(0, 3).map((i) => `「${lines[i].trim()}」`).join("、") + (idx.length > 3 ? "等" : "");
    const twoWays = hk.map(readingsOf);
    const at = twoWays.findIndex(Boolean);
    if (at >= 0) {
      // Lines whose words speak for the same scheme as the first one, or that read alike in both, are settled together;
      // a line that does not tell is asked about by itself, with its own two readings.
      const r = twoWays[at];
      const leans = hk.map((i) => Check.lineLean(lines[i], isSet(i)));
      const idx = hk.filter((_i, k) => k === at || leans[k] === "any" || (leans[k] && leans[k] === leans[at]));
      const actions = {
        hk: { label: `标上 [HK]：${r.hk}`, run: () => changeLines(idx, (ln) => Check.tagLine(ln, "HK")) },
        slp1: asSlp1(idx, r.slp1),
      };
      return {
        level: "warn",
        text:
          `${quote(idx)}像是普通键盘写法，照 IAST 读会丢失长音与带点字母。` +
          `「${r.word}」在 HK 里读 ${r.hk}，在 SLP1 里读 ${r.slp1}，请照原文的写法选。` +
          orName(idx) +
          stays(idx),
        actions: r.order.map((s) => actions[s]).concat(keep(idx)),
      };
    }
    if (hk.length) {
      return {
        level: "warn",
        text: `${quote(hk)}像是普通键盘（HK）写法。若是梵文，请标上 [HK]，否则长音与带点字母会丢失。${stays(hk)}`,
        actions: [{ label: "给这些行标上 [HK]", run: () => changeLines(hk, (ln) => Check.tagLine(ln, "HK")) }, keep(hk)],
      };
    }
    if (slp1.length) {
      const r = slp1.map(readingsOf).filter(Boolean)[0];
      return {
        level: "warn",
        text:
          `${quote(slp1)}按 HK 读不像梵文，像是 SLP1 写法：「${r.word}」在 HK 里读 ${r.hk}，在 SLP1 里读 ${r.slp1}。请核对。` +
          orName(slp1) +
          stays(slp1),
        actions: [asSlp1(slp1, r.slp1), keep(slp1)],
      };
    }
    if (left.length) {
      const letters = Check.lettersLeftInLine(lines[left[0]], mode).slice(0, 8).join(" ");
      const scheme = Check.lineScheme(lines[left[0]], mode).toUpperCase();
      return {
        level: "warn",
        text: `第 ${left[0] + 1} 行${quote(left.slice(0, 1))}现在照 ${scheme} 读，${scheme} 没有字母 ${letters}，会原样夹在悉昙字与天城体里。请核对原文与写法。`,
        actions: [keep(left.slice(0, 1))],
      };
    }
    if (doubts.length) {
      const d = Check.describeLectureDoubts(doubts.map((i) => lines[i]));
      return {
        level: "warn",
        text: quote(doubts) + "里，" + d.text + stays(doubts),
        actions: [
          { label: `照 HK 读：${d.own}`, run: () => changeLines(doubts, (ln) => Check.settleLectureLine(ln, "own")) },
          { label: `只是句首大写：${d.iast}`, run: () => changeLines(doubts, (ln) => Check.settleLectureLine(ln, "iast")) },
        ],
      };
    }
    if (capitals.length) {
      return {
        level: "warn",
        text: `${quote(capitals)}句首或专名用了大写。HK 写法里大写字母另有读法，这些地方要用小写。${stays(capitals)}`,
        actions: [{ label: "把误用的大写改成小写", run: () => changeLines(capitals, Check.lowerLineCapitals) }],
      };
    }
    if (plain.length) {
      const tag = mode === "hk" ? "HK" : "IAST";
      return {
        level: "info",
        text: `${quote(plain)}没有变音符，现在当普通文句排。若是梵文，请在行首标上 [${tag}]。`,
        actions: [{ label: `标上 [${tag}]`, run: () => changeLines(plain, (ln) => Check.tagLine(ln, tag)) }],
      };
    }
    return null;
  }

  /** A paragraph with one hand-set Siddham or Devanagari line gets no automatic ones, for any of its lines. */
  function checkHandSetLines(blocks, opts) {
    for (const b of blocks) {
      const count = (track) => b.lines.filter((l) => l.track === track).length;
      for (const [track, on] of [["siddham", opts.autoSiddham], ["devanagari", opts.autoDevanagari]]) {
        if (!on || !count(track) || count(track) >= count("iast")) continue;
        const first = b.lines.filter((l) => l.track === track)[0].text;
        return {
          level: "info",
          text:
            `「${Array.from(first).slice(0, 12).join("")}」这一段里已有自己写的${Check.SCRIPT_LABEL[track]}，` +
            "同段其余各句就不再自动配。若要自动配，请在各句之间空一行。",
          actions: [],
        };
      }
    }
    return null;
  }

  function refreshLecturePreview() {
    clearTimeout(state.pendingLecture);
    state.pendingLecture = 0;
    const wrap = byId("doc-preview");
    const text = byId("doc-input").value;
    const opts = lectureOptions();
    wrap.textContent = "";
    try {
      const blocks = Docx.parseCollationText(text, opts);
      let rows = 0;
      for (const b of blocks) {
        if (rows >= PREVIEW_ROWS) break;
        const box = document.createElement("div");
        box.className = "pv-block";
        if (b.heading) appendRow(box, "标题", b.heading, "pv-heading");
        for (const ln of b.lines) {
          if (rows++ >= PREVIEW_ROWS) break;
          appendRow(box, TRACK_LABEL[ln.track], ln.text, "pv-" + ln.track);
        }
        wrap.appendChild(box);
      }
      if (blocks.reduce((n, b) => n + b.lines.length, 0) > PREVIEW_ROWS) {
        wrap.appendChild(previewMessage("以下从略，导出时全部收入。", false));
      }
      if (!blocks.length) wrap.appendChild(previewMessage("在上方输入讲义内容后，这里显示将要写入 Word 的各行。", false));
      let notice;
      try {
        notice = checkLecture(text, opts.romanInputScript) || checkHandSetLines(blocks, opts);
      } catch (err) {
        notice = { level: "err", text: CHECK_FAILED + errorText(err), actions: [] };
      }
      showNotice("doc-check", notice);
    } catch (err) {
      wrap.appendChild(previewMessage("预览出错：" + errorText(err), true));
    }
  }

  function onLectureInput() {
    // Once the text is edited, "undo" would bring back something older than what is being written now.
    if (state.lectureAfter !== null && byId("doc-input").value !== state.lectureAfter) withdrawLectureNotice();
    saveDraft();
    clearTimeout(state.pendingLecture);
    if (byId("doc-input").value.length > LONG_TEXT) {
      state.pendingLecture = setTimeout(refreshLecturePreview, 300);
    } else {
      refreshLecturePreview();
    }
  }

  /** Remember the lecture in this browser. The example and an empty page leave nothing behind. */
  function saveDraft() {
    const text = byId("doc-input").value;
    const keep = text !== lectureExample && text.trim() !== "";
    try {
      if (keep) {
        const draft = { text, title: byId("doc-title").value, mode: byId("doc-roman-mode").value };
        window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } else {
        window.localStorage.removeItem(DRAFT_KEY);
      }
      showNotice("doc-save", null);
    } catch (_e) {
      showNotice("doc-save", {
        level: "warn",
        text: keep
          ? "草稿未能保存：浏览器不准存，或存储空间已满。关掉网页之前，请先导出 Word，或把文字复制到别处。"
          : "浏览器里先前存的草稿未能清除。公用电脑上请到浏览器设置里清除浏览数据。",
        actions: [],
      });
    }
  }

  function restoreDraft() {
    let d = null;
    try {
      d = JSON.parse(window.localStorage.getItem(DRAFT_KEY) || "null");
    } catch (_e) {
      d = null;
    }
    if (!d || typeof d.text !== "string" || !d.text.trim()) return;
    byId("doc-input").value = d.text;
    if (typeof d.title === "string") byId("doc-title").value = d.title;
    if (d.mode === "hk" || d.mode === "iast") byId("doc-roman-mode").value = d.mode;
    showNotice("doc-notice", {
      level: "info",
      text: "已接回上次的讲义草稿（只存在这台电脑的浏览器里）。",
      actions: [],
    });
  }

  function withdrawLectureNotice() {
    state.lectureAfter = null;
    showNotice("doc-notice", null);
  }

  /** Say what was done to the lecture text. The notice, and the way back it may offer, lasts until the next edit. */
  function showLectureNotice(level, text, undoLabel, undo) {
    const after = byId("doc-input").value;
    state.lectureAfter = after;
    const run = () => {
      if (byId("doc-input").value === after) undo();
      withdrawLectureNotice();
    };
    showNotice("doc-notice", { level, text, actions: undoLabel ? [{ label: undoLabel, run }] : [] });
  }

  function putLectureText(text) {
    setTextareaValue(byId("doc-input"), text);
  }

  function loadLectureExample() {
    const key = (el) => (el.type === "checkbox" ? "checked" : "value");
    const before = byId("doc-input").value;
    const fields = LECTURE_FIELDS.map((id) => {
      const el = byId(id);
      const chosen = el.tagName === "SELECT" && [].filter.call(el.options, (o) => o.defaultSelected)[0];
      return { el, now: el[key(el)], first: chosen ? chosen.value : el.type === "checkbox" ? el.defaultChecked : el.defaultValue };
    });
    const put = (which, text) => {
      fields.forEach((f) => (f.el[key(f.el)] = f[which]));
      putLectureText(text);
      onLectureInput();
    };
    put("first", lectureExample);
    const changed = before !== lectureExample || fields.some((f) => f.now !== f.first);
    showLectureNotice(
      "info",
      "已换回示例，标题与各项设置也已还原，草稿不再保存在这台电脑上。若是公用电脑，请接着关掉这个网页。",
      changed && "撤销",
      () => put("now", before)
    );
  }

  function clearLecture() {
    const before = byId("doc-input").value;
    if (!before) return;
    putLectureText("");
    showLectureNotice("info", "已清空。", "撤销", () => putLectureText(before));
  }

  async function exportLectureDocx(btn) {
    const text = byId("doc-input").value;
    if (!text.trim()) {
      showNotice("doc-notice", { level: "warn", text: "讲义还没有内容。", actions: [] });
      return;
    }
    const title = byId("doc-title").value.trim() || "梵汉佛典对勘讲义";
    const embed = byId("doc-embed-font").checked;
    const name = safeFileName(title, "梵汉佛典对勘讲义") + ".docx";
    try {
      downloadBlob(await makeDocx(text, Object.assign({ title, embedSiddhamFont: embed }, lectureOptions())), name);
      flashButton(btn, IN_WECHAT ? "请看下面的说明" : "已导出");
      showNotice(
        "doc-notice",
        savedNotice(
          `已存入浏览器的「下载」文件夹：${name}。` +
            (embed
              ? "悉昙字体已装在文档里，对方不装字体也能用 Word 查看、改稿。"
              : "这一份没有内嵌字体，要在装有悉昙字体的电脑上看。")
        )
      );
    } catch (err) {
      showNotice("doc-notice", { level: "err", text: "导出讲义出错：" + errorText(err), actions: [] });
    }
  }

  function sendCurrentToLectureTab() {
    if (!flushConversion()) return;
    const caption = splitCaption();
    const lines = [];
    if (caption.title) lines.push("# " + caption.title);
    for (const ln of Check.outputLines(state.converted)) {
      lines.push(ln.iast && (ln.sanskrit ? "[IAST] " : "[ZH] ") + ln.iast);
    }
    if (caption.line) lines.push("[ZH] " + caption.line);

    switchTab("lecture");
    const ta = byId("doc-input");
    const before = ta.value;
    ta.focus();
    ta.setSelectionRange(before.length, before.length);
    const gap = !before.trim() || /\n\n$/.test(before) ? "" : /\n$/.test(before) ? "\n" : "\n\n";
    insertIntoTextarea(ta, gap + lines.join("\n"));
    ta.scrollTop = ta.scrollHeight;
    refreshLecturePreview();
    saveDraft();
    showLectureNotice("ok", "已加到讲义末尾，每行标了 [IAST]。原有各行与输入方式都没有改动。", "撤销这次追加", () => putLectureText(before));
  }

  // ---------------------------------------------------------------- font

  function openFontGuide() {
    const g = byId("font-guide");
    g.open = true;
    g.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function downloadFont(btn) {
    const bytes = Docx.base64ToUint8Array(window.BST_EMBEDDED_SIDDHAM_TTF_B64 || "");
    downloadBlob(new Blob([bytes], { type: "font/ttf" }), "NotoSansSiddham-Regular.ttf");
    flashButton(btn, "已下载字体");
  }

  async function refreshFontStatusBadge() {
    const badge = byId("sys-font-badge");
    try {
      state.systemFont = await Card.detectSystemSiddhamFontInstalled();
    } catch (_e) {
      state.systemFont = null;
    }
    if (state.systemFont) {
      badge.className = "status-pill ok";
      badge.textContent = "本机悉昙字体：已检测到";
    } else {
      badge.className = "status-pill warn";
      badge.textContent = state.systemFont === false ? "本机悉昙字体：未检测到（点此安装）" : "本机悉昙字体：未能确认（点此查看）";
    }
  }

  // ---------------------------------------------------------------- start

  function init() {
    lectureExample = byId("doc-input").defaultValue;

    const input = byId("tr-input");
    input.addEventListener("paste", () => {
      state.pastedOver = input.value.slice(0, input.selectionStart).trim() === "" && input.value.slice(input.selectionEnd).trim() === "";
      setTimeout(() => (state.pastedOver = false), 0); // nothing may come of it, e.g. a picture
    });
    input.addEventListener("input", onTranslitInput);
    byId("tr-source").addEventListener("change", runTranslit);
    byId("tr-sign").addEventListener("change", () => {
      state.signFromPreset = false;
      runTranslit();
    });
    byId("tr-join").addEventListener("change", runTranslit);
    byId("card-zh-note").addEventListener("input", () => {
      state.noteFromPreset = false;
      if (byId("card-drawer").open) schedulePreview();
    });
    ["card-theme", "card-layout", "card-inc-deva", "card-inc-iast"].forEach((id) => {
      byId(id).addEventListener("change", () => schedulePreview(0));
    });
    byId("card-drawer").addEventListener("toggle", () => {
      if (byId("card-drawer").open) refreshImagePreview();
    });
    document.querySelectorAll(".key-btn").forEach((b) => {
      b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the caret in the text box
    });
    byId("doc-input").addEventListener("input", onLectureInput);
    byId("doc-title").addEventListener("input", saveDraft);
    ["doc-roman-mode", "doc-auto-sidd", "doc-auto-deva", "doc-sign", "doc-join"].forEach((id) => {
      byId(id).addEventListener("change", onLectureInput);
    });

    const size = byId("paste-size");
    try {
      const saved = window.localStorage.getItem(SIZE_KEY);
      if (saved && [].some.call(size.options, (o) => o.value === saved)) size.value = saved;
    } catch (_e) {
      // keep the default
    }
    size.addEventListener("change", () => {
      try {
        window.localStorage.setItem(SIZE_KEY, size.value);
      } catch (_e) {
        // the choice then lasts until the page is closed
      }
    });

    restoreDraft();
    loadPreset("avira");
    refreshFontStatusBadge();

    if (FROM_FILE) {
      document.title = "梵典津梁 · 免安装双击即用版";
    } else {
      setText(byId("page-title"), "梵典津梁");
      setText(byId("page-sub"), "打梵字 · 转悉昙 · 做图片 · 排 Word 讲义。转写都在你的浏览器里完成，输入的内容不上传。");
    }

    const warn = byId("boot-warn");
    if (warn) warn.style.display = "none";
  }

  window.BSTApp = {
    switchTab,
    insertAtCaret,
    loadPreset,
    clearInput,
    copyPlainText,
    copySiddhamForWord,
    openImageCardDrawer,
    downloadSiddhamPng,
    copySiddhamPng,
    exportQuickSingleDocx,
    exportLectureDocx,
    loadLectureExample,
    clearLecture,
    sendCurrentToLectureTab,
    openFontGuide,
    downloadFont,
    refreshFontStatusBadge,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
