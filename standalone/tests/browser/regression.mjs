// Regression run in a real browser: node regression.mjs <page.html> [chrome|edge]
// The clipboard is used. Run it as: py -X utf8 tests/keep_clipboard.py node tests/browser/regression.mjs PAGE chrome
import crypto from "node:crypto";
import http from "node:http";
import { launch, sleep, fs } from "./lib.mjs";
import { docxText } from "./docx_text.mjs";
import { sameRows } from "./rows.mjs";

const page = process.argv[2];
const browser = process.argv[3] || "chrome";
const on = (fn) => `[onclick*="${fn}("]`;
const COMBINING = /^[\u{115AF}-\u{115C0}\u{115DC}\u{115DD}\u0900-\u0903\u093A-\u094F\u0300-\u036F]/u;
const HUM = "\u{115AE}\u{115B3}\u{115BD}";
const JOIN_TEXT = "namo bhagavat uṣṇīṣa oṃ ruru sphur jvala tiṣṭha";
const JOIN_APART = "𑖡𑖦𑖺 𑖥𑖐𑖪𑖝𑖿 𑖄𑖬𑖿𑖜𑖱𑖬 𑖌𑖽 𑖨𑖲𑖨𑖲 𑖭𑖿𑖣𑖲𑖨𑖿 𑖕𑖿𑖪𑖩 𑖝𑖰𑖬𑖿𑖙";
const JOIN_DONE = "𑖡𑖦𑖺 𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬 𑖌𑖽 𑖨𑖲𑖨𑖲 𑖭𑖿𑖣𑖲𑖨𑖿𑖕𑖿𑖪𑖩 𑖝𑖰𑖬𑖿𑖙";
let pass = 0;
const failed = [];
const ok = (name, cond, detail = "") => {
  if (cond) pass++;
  else failed.push(name);
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond || detail === "" ? "" : "  | " + String(detail).slice(0, 200)}`);
};
const guard = async (name, fn) => {
  try { await fn(); } catch (e) { ok(name, false, e.message); }
};

const b = await launch({
  browser,
  preload: `window.__drawn = []; const f = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t) { window.__drawn.push(t); return f.apply(this, arguments); };`,
});

await guard("start", async () => {
  await b.open(page);
  ok("启动后无报错", b.exceptions.length === 0, b.exceptions.join());
  ok("启动提示已收起", await b.ev(`(() => { const e = document.getElementById("boot-warn"); return e && getComputedStyle(e).display === "none"; })()`));
  ok("默认示例有三种书写", (await b.txt("#out-siddham")).includes(HUM) && (await b.txt("#out-deva")).includes("हूं"));
  ok("从文件打开，页头说双击即用", (await b.txt("#page-title")).includes("免安装双击即用版") && (await b.ev("document.title")).includes("免安装双击即用版"));
});

await guard("caption", async () => {
  await b.choose("#tr-source", "hk");
  await b.retype("#tr-input", "hUM");
  ok("改写正文后撤下示例题签", (await b.val("#card-zh-note")) === "", await b.val("#card-zh-note"));
  ok("改成单个种子字后不再带吉祥符", (await b.txt("#out-siddham")) === HUM, await b.txt("#out-siddham"));
  let before = b.files();
  await b.click(on("exportQuickSingleDocx"));
  const f = await b.newFile(before);
  ok("Word 文件名不沿用旧题", f && !f.includes("五字真言"), f);
  if (await b.click("#card-zh-note")) {
    await b.retype("#card-zh-note", "我的题签");
    await b.retype("#tr-input", "oM vajrapANi hUM");
    ok("自己填的题签保留", (await b.val("#card-zh-note")) === "我的题签");
  } else ok("自己填的题签保留", false, "题签栏收在制图台里，看不到");
  await b.click(`[onclick*="'light'"]`);
  await b.retype("#tr-input", "oṃ vajrapāṇi hūṃ");
  ok("选过示例再改写，题签也撤下", (await b.val("#card-zh-note")) === "", await b.val("#card-zh-note"));
});

await guard("keypad", async () => {
  await b.choose("#tr-source", "hk");
  await b.retype("#tr-input", "h");
  await b.click(`[onclick="BSTApp.insertAtCaret('ū')"]`, 100);
  await b.click(`[onclick="BSTApp.insertAtCaret('ṃ')"]`, 100);
  const got = [await b.txt("#out-siddham"), await b.txt("#out-deva"), await b.txt("#out-iast")];
  ok("HK 方式下点小键盘，三栏一致", got[0].endsWith(HUM) && got[1] === "हूं" && got[2] === "hūṃ", got.join(" / "));
  await b.retype("#tr-input", "oṃ maṇipadme hUM");
  const g2 = [await b.txt("#out-siddham"), await b.txt("#out-deva"), await b.txt("#out-iast")];
  ok("HK 方式下贴入 IAST，三栏一致", !/\p{L}\p{M}*/u.test(g2[0].replace(/[\u{11580}-\u{115FF}]/gu, "")) && g2[1] === "ओं मणिपद्मे हूं" && g2[2] === "oṃ maṇipadme hūṃ", g2.join(" / "));
  await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "z", code: "KeyZ", modifiers: 2, windowsVirtualKeyCode: 90 });
});

await guard("slips", async () => {
  await b.choose("#tr-source", "iast");
  await b.retype("#tr-input", "hUM");
  const shown = await b.ev(`getComputedStyle(document.getElementById("tr-notice")).display !== "none"`);
  ok("IAST 方式下敲 hUM 有提示", shown);
  await b.click("#tr-notice button");
  ok("点提示里的按钮即改正", (await b.txt("#out-iast")) === "hūṃ", await b.txt("#out-iast"));
  await b.choose("#tr-source", "iast");
  await b.retype("#tr-input", "om mani padme hum");
  await b.click("#tr-notice button");
  ok("缺变音符的通行真言可一键补正", (await b.txt("#out-iast")) === "oṃ maṇi padme hūṃ", await b.txt("#out-iast"));
  await b.retype("#tr-input", "हूं");
  await b.click("#tr-notice button");
  ok("贴入天城体可一键改按天城体转写", (await b.txt("#out-iast")) === "hūṃ", await b.txt("#out-iast"));
  await b.choose("#tr-source", "iast");
  // SLP1: both readings are offered, the likelier one first
  const labels = `[...document.querySelectorAll("#tr-notice button")].map((x) => x.textContent).join(" / ")`;
  await b.retype("#tr-input", "oM maRipadme hUM");
  const two = await b.ev(labels);
  ok("贴入 SLP1 真言，两种读法并列，SLP1 在前", /SLP1.*maṇipadme.*HK.*maṛipadme/.test(two), two);
  await b.click("#tr-notice button");
  ok("点 SLP1 后读对", (await b.txt("#out-iast")) === "oṃ maṇipadme hūṃ" && (await b.val("#tr-source")) === "slp1", await b.txt("#out-iast"));
  await b.choose("#tr-source", "hk");
  ok("HK 方式下贴入 SLP1 有提示", /SLP1.*maṇipadme/.test(await b.ev(labels)), await b.ev(labels));
  await b.click("#tr-notice button");
  ok("照提示改成 SLP1 后读对", (await b.txt("#out-iast")) === "oṃ maṇipadme hūṃ", await b.txt("#out-iast"));
  await b.choose("#tr-source", "iast");
  // HK and SLP1 words in one line: no button, whichever scheme is selected
  for (const [t, hk, slp1] of [["oM maNipadme hUM oM maRipadme hUM", "maNipadme", "maRipadme"], ["kSa suKa", "kSa", "suKa"],
    ["oM maRipadme hUM phaT", "phaT", "maRipadme"]])
    for (const scheme of ["iast", "hk", "slp1"]) {
      await b.choose("#tr-source", scheme);
      await b.retype("#tr-input", t);
      const said = await b.txt("#tr-notice");
      ok(`同一行混写 HK 与 SLP1，${scheme} 档：指出两个词，没有按钮`, (await b.ev(labels)) === "" && said.includes(`「${hk}」像 HK`)
        && said.includes(`「${slp1}」像 SLP1`) && said.includes("分成两行"), said);
    }
  for (const [scheme, t] of [["slp1", "ziva maRi"], ["hk", "oṃ\nziva Paw ||"], ["iast", "oṃ\nziva Paw ||"], ["slp1", "oṃ ziva Paw ||"], ["slp1", "phaT ||\nPaw ||"]]) {
    await b.choose("#tr-source", scheme);
    await b.retype("#tr-input", t);
    const said = await b.txt("#tr-notice");
    ok(`混有 HK 与 SLP1（${JSON.stringify(t)}），${scheme} 档：有提示，没有整篇改选的按钮`, /混有两种写法|请核对原文用的是哪一种写法/.test(said) && !/改按|输入方式改为/.test(await b.ev(labels)), said);
  }
  await b.choose("#tr-source", "slp1");
  await b.retype("#tr-input", "ziva maRi");
  ok("手选 SLP1 仍照 SLP1 读，不擅自把 z 读成 ś", (await b.txt("#out-iast")) === "ṣiva maṇi", await b.txt("#out-iast"));
  await b.choose("#tr-source", "siddham");
  await b.retype("#tr-input", "phaT ||\nPaw ||");
  ok("悉昙档贴入混写的罗马字，说明没有转写，分别改写", /没有转写/.test(await b.txt("#tr-notice")) && !/改按|输入方式改为/.test(await b.ev(labels)), await b.txt("#tr-notice"));
  await b.choose("#tr-source", "iast");
  // A rare word may be misjudged: guDa is guḍa, not gudha. Choosing the scheme by hand still works, and so does line by line.
  const sugar = "guDa ||\noM maNipadme hUM\nnamo buddhAya phaT";
  await b.choose("#tr-source", "hk");
  await b.retype("#tr-input", sugar + " guDa");
  ok("误判的词不碍转写：选 HK 即照 HK 读", (await b.txt("#out-iast")) === "guḍa ||\noṃ maṇipadme hūṃ\nnamo buddhāya phaṭ guḍa"
    && /若确是 HK 写法，不必理会/.test(await b.txt("#tr-notice")), await b.txt("#tr-notice"));
  await b.choose("#tr-source", "iast");
  ok("IAST 档下说明可以直接选定", /请在「输入方式」里直接选定/.test(await b.txt("#tr-notice")), await b.txt("#tr-notice"));
  await b.retype("#tr-input", sugar);
  await b.click("#tr-notice button");
  ok("先改写像 HK 的行", (await b.val("#tr-input")) === "guDa ||\noṃ maṇipadme hūṃ\nnamo buddhāya phaṭ", await b.val("#tr-input"));
  ok("余下误判的一行仍是两读并列", /gudha.*guḍa/.test(await b.ev(labels)), await b.ev(labels));
  await b.click("#tr-notice button:nth-of-type(2)");
  ok("照读音选 HK，全文读对", (await b.txt("#out-iast")) === "guḍa ||\noṃ maṇipadme hūṃ\nnamo buddhāya phaṭ", await b.txt("#out-iast"));
  // In different lines: each kind of line is rewritten by its own button, and the result is right
  await b.choose("#tr-source", "iast");
  await b.retype("#tr-input", "oM maNipadme hUM\noM maRipadme hUM\nkSa phaT");
  const apart = await b.ev(labels);
  ok("分处两行：没有整篇改选的按钮，只有分别改写", /把像 HK 的行.*maṇipadme.*把像 SLP1 的行.*maṇipadme/.test(apart) && !/改按|输入方式改为/.test(apart), apart);
  await b.click("#tr-notice button:nth-of-type(2)");
  ok("先改写像 SLP1 的行，其余各行不动", (await b.val("#tr-input")) === "oM maNipadme hUM\noṃ maṇipadme hūṃ\nkSa phaT", await b.val("#tr-input"));
  await b.click("#tr-notice button");
  ok("再照提示读 HK，各行都读对", (await b.txt("#out-iast")) === "oṃ maṇipadme hūṃ\noṃ maṇipadme hūṃ\nkṣa phaṭ", await b.txt("#out-iast"));
  await b.choose("#tr-source", "iast");
  await b.retype("#tr-input", "kfta");
  ok("HK 没有的字母在按钮上写明", /SLP1.*kṛta.*HK.*没有字母 f/.test(await b.ev(labels)), await b.ev(labels));
  await b.choose("#tr-source", "hk");
  ok("HK 方式下的 kfta 有提示", /SLP1.*kṛta/.test(await b.ev(labels)), await b.ev(labels));
  await b.choose("#tr-source", "iast");
  await b.retype("#tr-input", "oṃ 见T08n0251_p0848c21 T18n0861_001");
  ok("带行号与卷号的经号不被转写", (await b.txt("#out-siddham")).endsWith("见T08n0251_p0848c21 T18n0861_001"), await b.txt("#out-siddham"));
  await b.retype("#tr-input", `<img src=x onerror="window.__xss=1"> zAnti`);
  ok("输入内容不会被当成网页代码", !(await b.ev("window.__xss")) && !(await b.ev(`!!document.querySelector("#tr-notice img")`)));
});

await guard("check apart", async () => {
  // A failing check leaves the conversion where it is
  await b.choose("#tr-source", "iast");
  for (const [t, want] of [["Ziva", "Ziva"], ["Zabda ||", "Zabda ||"], ["oṃ Ziva", "oṃ Ziva"]]) {
    await b.retype("#tr-input", t);
    ok(`词首是 Z 的词照常转写，并有提示（${t}）`, (await b.txt("#out-iast")) === want && (await b.txt("#out-siddham")) !== "" && /没有字母 Z/.test(await b.txt("#tr-notice")), (await b.txt("#out-iast")) + " | " + (await b.txt("#tr-notice")));
  }
  await b.ev("void (window.__check = BSTInputCheck.checkInput, BSTInputCheck.checkInput = () => { throw new Error('x'); })");
  await b.retype("#tr-input", "hūṃ");
  ok("写法检查出错时，转写结果仍在，并说明没有检查", (await b.txt("#out-deva")) === "हूं" && /写法检查出错/.test(await b.txt("#tr-notice")), await b.txt("#tr-notice"));
  await b.ev("void (BSTInputCheck.checkInput = window.__check)");
  await b.retype("#tr-input", "hūṃ");
  ok("检查复原后提示撤下", !/出错/.test(await b.ev(`(() => { const e = document.querySelector("#tr-notice"); return getComputedStyle(e).display === "none" ? "" : e.textContent; })()`)));
});

await guard("copy", async () => {
  await b.click(`[onclick*="'light'"]`);
  await b.click(on("copySiddhamForWord"));
  await b.allowClipboardRead();
  const html = await b.ev(`navigator.clipboard.read().then(async (i) => (await i[0].getType("text/html")).text())`);
  const plain = await b.ev("navigator.clipboard.readText()");
  ok("复制到 Word：带字体名", /Noto Sans Siddham/.test(html), html);
  ok("复制到 Word：不带 sa-IN 语言标记", !/lang=/i.test(html), html);
  ok("复制到 Word：不带段落标签", !/<p[\s>]/i.test(html), html);
  ok("复制到 Word：纯文字与页面一致", plain === (await b.txt("#out-siddham")));
});

await guard("empty", async () => {
  await b.click(on("openImageCardDrawer"), 1200);
  await b.retype("#tr-input", "");
  let before = b.files();
  await b.click(on("downloadSiddhamPng"), 1500);
  ok("清空后下载不出旧图", (await b.newFile(before, 1200)) === null);
  await b.click(on("exportQuickSingleDocx"), 800);
  ok("清空后导不出旧文档", (await b.newFile(before, 800)) === null);
  const draft = await b.val("#doc-input");
  await b.click(on("sendCurrentToLectureTab"));
  const claims = await b.ev(`(() => { const e = document.getElementById("doc-notice"); return getComputedStyle(e).display !== "none" && e.textContent.includes("追加"); })()`);
  ok("清空后不谎称已追加", draft === (await b.val("#doc-input")) && !claims);
  await b.ev(`BSTApp.switchTab("translit", document.querySelector('.nav-tab'))`);
});

await guard("wrap", async () => {
  // The sign is followed by a space, which would hide the fault: switch it off.
  await b.ev(`(() => { const e = document.getElementById("tr-sign"); e.checked = false; e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await b.retype("#tr-input", "oṃāḥhūṃ".repeat(11));
  await sleep(900);
  await b.ev("window.__drawn = []");
  await b.choose("#card-theme", "white");
  await sleep(1500);
  const drawn = await b.ev("window.__drawn");
  const sidd = drawn.filter((t) => /[\u{11580}-\u{115FF}]/u.test(t));
  const broken = sidd.filter((t) => COMBINING.test(t) || /\u{115BF}$/u.test(t));
  ok("无空格长串换行不拆字", sidd.length > 1 && broken.length === 0, JSON.stringify(broken));
  await b.retype("#tr-input", "bhrūṃ");
  await b.ev(`(() => { const e = document.getElementById("card-zh-note"); e.value = ""; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await sleep(500);
  const before = b.files();
  await b.click(on("downloadSiddhamPng"), 800);
  const f = await b.newFile(before);
  ok("图片文件名不丢字母", f && /bhrUM/.test(f), f);
  const im = fs.readFileSync(f);
  ok("图片是完整 PNG", im.readUInt32BE(0) === 0x89504e47 && im.readUInt32BE(16) >= 900);
  if (await b.click(on("copySiddhamPng"), 1200)) {
    await b.allowClipboardRead();
    const types = await b.ev("navigator.clipboard.read().then((i) => i[0].types.join())");
    ok("可直接复制图片", /image\/png/.test(types), types);
  } else ok("可直接复制图片", false, "没有这个按钮");
});

await guard("long", async () => {
  await b.ev(`(() => { if (document.getElementById("card-drawer").open) document.getElementById("card-drawer").open = false; })()`);
  await b.retype("#tr-input", "hūṃ");
  await b.ev(`(() => { const e = document.getElementById("tr-input"); e.value = "oṃ ".repeat(50000); e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  const t0 = Date.now();
  await sleep(400);
  const n = await b.ev(`document.getElementById("out-deva").offsetHeight && document.getElementById("out-iast").textContent.length`);
  ok("十五万字不换行也不卡住网页", Date.now() - t0 < 8000, Date.now() - t0);
  ok("十五万字长文照常转写", n === 150000, n);
  await b.click(on("openImageCardDrawer"), 1500);
  const msg = await b.txt("#card-preview-wrap");
  ok("过长时明说不能制图", /较长|分段/.test(msg), msg || "（无提示）");
});

await guard("lines", async () => {
  await b.choose("#tr-source", "hk");
  await b.retype("#tr-input", "Mahāmudrā");
  ok("选 HK 时贴入 IAST，词首不读错", (await b.txt("#out-iast")) === "mahāmudrā", await b.txt("#out-iast"));
  for (const [source, text, kinds] of [["siddham", "\u{115C1}\n\u{11580}", "SDI"], ["iast", "\u200c\noṃ", "SDI"], ["iast", "1. 光明真言\noṃ", "ZSDI"]]) {
    await b.choose("#tr-source", source);
    await b.ev(`(() => { const e = document.getElementById("tr-sign"); if (!e.checked) e.click(); })()`);
    await b.retype("#tr-input", text);
    // Catch what the export button hands to the Word builder.
    const got = await b.ev(`(async () => {
      const keep = BSTDocxExport.buildDocxBytes; let seen = "没有导出";
      BSTDocxExport.buildDocxBytes = (t, o) => { seen = t; return keep(t, o); };
      document.querySelector('[onclick*="exportQuickSingleDocx("]').click();
      await new Promise((r) => setTimeout(r, 500));
      BSTDocxExport.buildDocxBytes = keep;
      return seen;
    })()`);
    const tags = got.split("\n").map((l) => ({ "[SI": "S", "[DE": "D", "[IA": "I", "[ZH": "Z" })[l.slice(0, 3)] || "").join("");
    ok("首行是" + { SDI: source === "siddham" ? "吉祥符" : "零宽符", ZSDI: "带编号的汉文标题" }[kinds] + "也能导出 Word", tags === kinds && got.includes("\u{115C1}"), got);
  }
  await b.choose("#tr-source", "iast");
});

const COLUMNS = ["siddham", "deva", "iast", "hk", "slp1"];
const columns = () => b.ev(`JSON.stringify(${JSON.stringify(COLUMNS)}.map((k) => document.getElementById("out-" + k).textContent))`).then(JSON.parse);
const exported = async (name) => {
  for (const f of b.files()) fs.rmSync(`${b.downloads}/${f}`); // a second file of the same name would overwrite the first
  const had = b.files();
  await b.click(on(name), 600);
  return docxText(fs.readFileSync(await b.newFile(had)));
};
/**
 * What stands in a Word file or a preview, row by row: every line of IAST as Siddham, Devanagari and IAST, other rows as given.
 * Siddham is joined over spaces if the box of the lecture page says so, as it does unless a test unticks it.
 */
const rowsFor = (lines, plain = []) => b.ev(`${JSON.stringify(lines)}.flatMap((x) => [BSTTranslit.convertScript(x, "iast", "siddham", { joinSpaces: document.getElementById("doc-join").checked }), BSTTranslit.convertScript(x, "iast", "devanagari"), x])`).then((x) => x.concat(plain));
const bodyRows = (text) => text.split("\n").slice(1, -1); // without the title and the end
const previewRows = () => b.ev(`[...document.querySelectorAll("#doc-preview .pv-text")].map((x) => x.textContent)`);
const notice = (id) => b.ev(`(() => { const e = document.getElementById("${id}"); return getComputedStyle(e).display === "none" ? "" : e.textContent; })()`);

await guard("each line", async () => {
  await b.ev(`BSTApp.switchTab("translit")`);
  for (const [scheme, first, second, word, then] of [
    ["hk", "Namo bhagavatyai āryaprajñāpāramitāyai ||", "oM maNipadme hUM", "नमो भगवत्यै आर्यप्रज्ञापारमितायै ॥", "oṃ maṇipadme hūṃ"],
    ["slp1", "oṃ amogha vairocana mahāmudrā maṇipadma jvala pravarttaya hūṃ ||", "hUM", "ओं अमोघ वैरोचन महामुद्रा मणिपद्म ज्वल प्रवर्त्तय हूं ॥", "hūṃ"],
    ["hk", "a A i I u U", "hūṃ", "अ आ इ ई उ ऊ", "hūṃ"],
  ]) {
    await b.choose("#tr-source", scheme);
    await b.retype("#tr-input", first);
    const alone = await columns();
    await b.retype("#tr-input", first + "\n" + second);
    const both = await columns();
    const doc = await exported("exportQuickSingleDocx");
    ok(`追加一行 ${second} 后，前一行五栏与 Word 都不变（${scheme}）`,
      alone.length === 5 && alone[1] === word && alone.every((t) => t !== "") && both.every((t, i) => t.startsWith(alone[i] + "\n")) &&
      sameRows(bodyRows(doc), alone.slice(0, 3).concat(await rowsFor([then]))), both.join(" / ") + doc);
  }
  await b.choose("#tr-source", "hk");
  await b.retype("#tr-input", "A vi ra hūṃ khaṃ ||");
  ok("选 HK 时贴入句首大写的 IAST，首字 A 仍是短音，并说明有两种读法", (await b.txt("#out-iast")) === "a vi ra hūṃ khaṃ ||" && /两种读法/.test(await notice("tr-notice")), await notice("tr-notice"));
  await b.click("#tr-notice button:nth-of-type(2)");
  ok("可一键改读长音", (await b.txt("#out-iast")) === "ā vi ra hūṃ khaṃ ||" && !/两种读法/.test(await notice("tr-notice")), await b.txt("#out-iast"));
  for (const [scheme, t] of [["devanagari", "हूं hUM"], ["siddham", HUM + " hUM"]]) {
    await b.choose("#tr-source", scheme);
    await b.retype("#tr-input", t);
    ok(`${scheme} 里夹写 hUM 有提示`, /夹有罗马字母/.test(await notice("tr-notice")), await notice("tr-notice"));
  }
});

await guard("paste", async () => {
  const paste = async (text) => {
    await b.ev(`(() => { const t = document.createElement("textarea"); t.value = ${JSON.stringify(text)}; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); })()`);
    await b.click("#tr-input", 60);
    await b.ev(`document.querySelector("#tr-input").select()`);
    await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "v", code: "KeyV", modifiers: 2, windowsVirtualKeyCode: 86, commands: ["paste"] });
    await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "v", code: "KeyV", modifiers: 2, windowsVirtualKeyCode: 86 });
    await sleep(250);
  };
  await b.choose("#tr-source", "hk");
  await paste("Atha khalu\nTārā");
  ok("选 HK 时贴入整篇 IAST，自动改输入方式并说明", (await b.val("#tr-source")) === "iast" && (await b.txt("#out-iast")) === "atha khalu\ntārā" && /已改为 IAST/.test(await notice("tr-notice")), await b.txt("#out-iast"));
  await b.click("#tr-notice button");
  ok("可以改回 HK", (await b.val("#tr-source")) === "hk" && (await b.txt("#out-iast")) === "ātha khalu\ntārā", await b.txt("#out-iast"));
  await paste("Arya\nhUM\nhūṃ");
  ok("贴入含 HK 的文字，不动输入方式", (await b.val("#tr-source")) === "hk" && (await b.txt("#out-iast")) === "ārya\nhūṃ\nhūṃ", await b.txt("#out-iast"));
  await b.choose("#tr-source", "iast");
});

await guard("lecture draft", async () => {
  const type = async (text) => {
    await b.ev(`(() => { const e = document.getElementById("doc-input"); e.focus(); e.setSelectionRange(e.value.length, e.value.length); })()`);
    await b.type(text);
    await sleep(150);
  };
  const append = async () => {
    await b.ev(`BSTApp.switchTab("translit")`);
    await b.click(`[onclick*="'seed_hum'"]`);
    await b.click(on("sendCurrentToLectureTab"));
  };
  await b.ev(`BSTApp.switchTab("lecture")`);
  await b.retype("#doc-input", "前段");
  await append();
  await b.click("#doc-notice button");
  ok("追加后马上撤销，回到原稿", (await b.val("#doc-input")) === "前段", await b.val("#doc-input"));
  await append();
  await type("\n> 后来写的独立校记");
  ok("追加后又写了新内容，撤销按钮即撤下", !(await b.ev(`!!document.querySelector("#doc-notice button")`)) && (await b.val("#doc-input")).includes("独立校记"));
  await b.click(on("clearLecture"));
  await type("新稿");
  ok("清空后写了新稿，撤销按钮即撤下", !(await b.ev(`!!document.querySelector("#doc-notice button")`)) && (await b.val("#doc-input")) === "新稿", await b.val("#doc-input"));

  await b.retype("#doc-title", "私人题目");
  await b.choose("#doc-roman-mode", "hk");
  await b.ev(`document.getElementById("doc-auto-deva").click()`);
  await b.ev(`(() => { window.__set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; })()`);
  await type("再写");
  const warned = await notice("doc-save");
  await b.click(on("exportLectureDocx"), 600);
  ok("草稿存不进时有提醒，且不被别的提示盖掉", /草稿未能保存/.test(warned) && (await notice("doc-save")) === warned, warned);
  await b.ev("Storage.prototype.setItem = window.__set");
  await type("又写");
  ok("恢复保存后提醒撤下", (await notice("doc-save")) === "" && (await b.ev(`localStorage.getItem("bst-lecture-draft")`)).includes("又写"));
  await b.click(on("loadLectureExample"));
  const now = JSON.parse(await b.ev(`JSON.stringify([document.getElementById("doc-title").value, document.getElementById("doc-roman-mode").value, document.getElementById("doc-auto-deva").checked, localStorage.getItem("bst-lecture-draft")])`));
  ok("换回示例时，标题、方式、设置与存稿一并清除", JSON.stringify(now) === `["梵汉真言对勘讲义","iast",true,null]`, JSON.stringify(now));

  await b.click("#doc-notice button");
  const back = JSON.parse(await b.ev(`JSON.stringify([document.getElementById("doc-title").value, document.getElementById("doc-roman-mode").value, document.getElementById("doc-auto-deva").checked, document.getElementById("doc-input").value, JSON.parse(localStorage.getItem("bst-lecture-draft")).title])`));
  ok("误点换回示例可以撤销，正文、标题与设置都回来", JSON.stringify(back) === `["私人题目","hk",false,"新稿再写又写","私人题目"]`, JSON.stringify(back));
  await b.click(on("loadLectureExample"));
  await type("x");
  ok("换回示例后又动笔，撤销按钮即撤下", !(await b.ev(`!!document.querySelector("#doc-notice button")`)));
  await b.retype("#doc-input", "[HK] A hūṃ\n[HK] Arya hūṃ");
  const long = await rowsFor(["ā hūṃ", "ārya hūṃ"]);
  const shown = await previewRows();
  const doc = await exported("exportLectureDocx");
  ok("标了 [HK] 的行，预览与 Word 都保住长音，逐行相同", long[1] === "आ हूं" && sameRows(shown, long) && sameRows(bodyRows(doc), long), doc);
  ok("并说明有两种读法", /两种读法/.test(await notice("doc-check")), await notice("doc-check"));
  await b.click("#doc-check button:nth-of-type(2)");
  ok("讲义里可一键改读短音", (await b.val("#doc-input")) === "[HK] a hūṃ\n[HK] arya hūṃ", await b.val("#doc-input"));
  await b.retype("#doc-input", "[HK] oM\n[DEVA] ओं\n[HK] hUM");
  ok("同段有自己写的天城体时，说明后句不再自动配", /空一行/.test(await notice("doc-check")), await notice("doc-check"));
  await b.ev(`(() => { const e = document.getElementById("doc-input"); e.value = "[HK] hUM\\n".repeat(150); e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  ok("预览至多三百行，并注明从略", (await b.ev(`document.querySelectorAll("#doc-preview .pv-row").length`)) === 300 && /以下从略/.test(await b.txt("#doc-preview")), await b.ev(`document.querySelectorAll("#doc-preview .pv-row").length`));
  await b.click(on("loadLectureExample"));
});

await guard("append", async () => {
  await b.ev(`BSTApp.switchTab("lecture", document.querySelectorAll(".nav-tab")[1])`);
  await b.choose("#doc-roman-mode", "hk");
  await b.retype("#doc-input", "a vi ra hUM khaM ||");
  const parse = `JSON.stringify(BSTDocxExport.parseCollationText(document.getElementById("doc-input").value, { romanInputScript: document.getElementById("doc-roman-mode").value })[0])`;
  const first = await b.ev(parse);
  await b.ev(`BSTApp.switchTab("translit", document.querySelector(".nav-tab"))`);
  await b.click(`[onclick*="'seed_hrih'"]`);
  await b.click(on("sendCurrentToLectureTab"));
  ok("追加不改动原有各行的读法", first === (await b.ev(parse)) && (await b.val("#doc-roman-mode")) === "hk", await b.val("#doc-roman-mode"));
  const last = await b.ev(`JSON.stringify(BSTDocxExport.parseCollationText(document.getElementById("doc-input").value, { romanInputScript: "hk" }).pop())`);
  ok("追加的行按 IAST 读", last.includes("\u{115AE}\u{115BF}\u{115A8}\u{115B1}\u{115BE}"), last);
  await b.choose("#doc-roman-mode", "hk");
  await b.retype("#doc-input", "Namo bhagavatyai āryaprajñāpāramitāyai ||");
  ok("讲义选 HK 时贴入 IAST，句首不读错", (await b.txt("#doc-preview")).includes("नमो"), await b.txt("#doc-preview"));
  const lecture = await exported("exportLectureDocx");
  ok("导出的讲义与预览读法相同", lecture.includes("नमो") && !lecture.includes("णमो"), lecture);
  await b.choose("#doc-roman-mode", "iast");
  await b.retype("#doc-input", "oM maNipadme hUM");
  await b.click("#doc-check button");
  ok("讲义里没有竖线的 HK 行标成 [HK]", (await b.val("#doc-input")) === "[HK] oM maNipadme hUM", await b.val("#doc-input"));
  // The buttons that change the text. Beside them every question has "不改": the reader may decide to leave a line as it is.
  const KEEP = "不改，照现在这样排";
  const allButtons = () => b.ev(`[...document.querySelectorAll("#doc-check button")].map((x) => x.textContent)`);
  const buttons = async () => (await allButtons()).filter((x) => !x.startsWith("不改")).join(" / ");
  const press = async (has) => {
    const n = (await allButtons()).findIndex((x) => x.includes(has));
    if (n >= 0) await b.click(`#doc-check button:nth-of-type(${n + 1})`);
    return n >= 0;
  };
  await b.retype("#doc-input", "oM maRipadme hUM");
  ok("讲义里的 SLP1 行并列两读", /SLP1.*maṇipadme.*HK.*maṛipadme/.test(await buttons()) && (await allButtons()).pop() === KEEP, await b.txt("#doc-check"));
  await b.click("#doc-check button");
  ok("讲义里的 SLP1 行改写成 IAST", (await b.val("#doc-input")).includes("oṃ maṇipadme hūṃ"), await b.val("#doc-input"));
  for (const [t, hk, slp1] of [["oM maNipadme hUM oM maRipadme hUM", "maNipadme", "maRipadme"], ["kSa suKa", "kSa", "suKa"],
    ["[HK] oM maRipadme hUM phaT", "phaT", "maRipadme"]]) {
    await b.retype("#doc-input", t);
    const said = await b.txt("#doc-check");
    ok(`讲义同一行混写（${t}）：指出两个词，没有按钮`, (await buttons()) === "" && said.includes(`「${hk}」像 HK`) && said.includes(`「${slp1}」像 SLP1`), said);
    ok("讲义原文没有被改动", (await b.val("#doc-input")) === t, await b.val("#doc-input"));
    const body = await exported("exportLectureDocx");
    if (t.startsWith("[HK]")) ok("[HK] 行照样导出时，全行照标签按 HK 读", sameRows(bodyRows(body), await rowsFor(["oṃ maṛipadme hūṃ phaṭ"])), body);
    else ok("未标记的混写行照样导出时，仍是原来的文字", sameRows(bodyRows(body), [t]), body);
  }
  // Such a line does not stand in the way of the others, and a word written in IAST settles it
  await b.retype("#doc-input", "[HK] kRSNa guDa ||\n\noM maNipadme hUM ||\n\n[HK] namaH ||");
  ok("混写提示与其余各行的按钮并列", /「kRSNa」像 HK.*「guDa」像 SLP1.*若确是 HK 写法，可以不改.*其余各行/.test(await b.txt("#doc-check")) && /标上 \[HK\]/.test(await buttons()), await b.txt("#doc-check"));
  await b.click("#doc-check button");
  ok("其余各行照样一键标注，混写行不动", (await b.val("#doc-input")) === "[HK] kRSNa guDa ||\n\n[HK] oM maNipadme hUM ||\n\n[HK] namaH ||", await b.val("#doc-input"));
  ok("误判的一行照标签读对，其余各行也对", sameRows(bodyRows(await exported("exportLectureDocx")), await rowsFor(["kṛṣṇa guḍa ||", "oṃ maṇipadme hūṃ ||", "namaḥ ||"])), await b.txt("#doc-preview"));
  // Whatever else is asked about, a line with both kinds of words can be left as it is, by itself
  for (const [other, rest, hasKeep] of [["vajra", "当普通文句排", false], ["[HK] Namo buddhAya", "大写", false], ["hUM khaM ||", "像是普通键盘", true], ["[IAST] gaxa ||", "没有字母 x", true]]) {
    await b.retype("#doc-input", "vajra"); // a line that was kept is asked about anew once it has left the text
    await b.retype("#doc-input", `kSa suKa\n\n${other}`);
    const before = await allButtons();
    await press("不改混写的那一行");
    const after = await b.txt("#doc-check");
    ok(`混写行与别的提示（${other}）并列时，各有各的「不改」`, before.includes("不改混写的那一行") && before.includes("不改其余提到的行") === hasKeep &&
      !after.includes("混有两种写法") && after.includes(rest) && (await b.val("#doc-input")) === `kSa suKa\n\n${other}`, before.join(" / ") + " | " + after);
    if (!hasKeep) continue;
    await b.retype("#doc-input", "vajra");
    await b.retype("#doc-input", `kSa suKa\n\n${other}`);
    await press("不改其余提到的行");
    const left = await b.txt("#doc-check");
    ok(`「不改其余提到的行」不动混写行的提示（${other}）`, left.includes("混有两种写法") && !left.includes(rest) && (await allButtons()).join() === KEEP, left);
  }
  await b.retype("#doc-input", "[HK] kRSNa guḍa ||");
  ok("把那个词写成 IAST，提示即撤下", !/混有两种写法/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  // With HK selected for the page, or a double bar at the end, the line is Sanskrit and is read as chosen
  for (const [mode, t, want] of [["hk", "oM maRipadme hUM phaT", "oṃ maṛipadme hūṃ phaṭ"], ["iast", "oM maRipadme hUM phaT ||", "oM maRipadme hUM phaT ||"]]) {
    await b.choose("#doc-roman-mode", mode);
    await b.retype("#doc-input", t);
    const body = await exported("exportLectureDocx");
    ok(`讲义选 ${mode.toUpperCase()}，混写行有提示而无按钮，导出照所选方式读`, (await buttons()) === "" && /混有两种写法/.test(await b.txt("#doc-check")) && sameRows(bodyRows(body), await rowsFor([want])), body);
  }
  await b.choose("#doc-roman-mode", "iast");
  // The same words, one kind to a line: two buttons, and the Word file has the right text
  await b.retype("#doc-input", "oM maRipadme hUM ||\n\nphaT ||\n\nvAza ||");
  ok("讲义分行后，SLP1 行单独发问", /SLP1.*maṇipadme.*HK.*maṛipadme/.test(await buttons()), await buttons());
  await b.click("#doc-check button");
  ok("只改写这一行", (await b.val("#doc-input")) === "[IAST] oṃ maṇipadme hūṃ ||\n\nphaT ||\n\nvAza ||", await b.val("#doc-input"));
  await b.click("#doc-check button");
  ok("HK 行标上 [HK]，判不出的行另行发问", /^\[HK\] phaT[^]*\nvAza/m.test(await b.val("#doc-input")) && /vāśa.*vāṣa/.test(await buttons()), await b.val("#doc-input"));
  await b.click("#doc-check button:nth-of-type(2)");
  const separated = await exported("exportLectureDocx");
  ok("分行改正后，导出的 Word 各行都读对", sameRows(bodyRows(separated), await rowsFor(["oṃ maṇipadme hūṃ ||", "phaṭ ||", "vāṣa ||"])), separated);
  // One line HK, one line SLP1: whichever is settled first, the other is still asked about, and both come out right
  const PHAT = ["\u{115A3}\u{11598}\u{115BF} \u{115C3}", "फट् ॥", "phaṭ ||"];
  const twice = (body) => sameRows(bodyRows(body), [...PHAT, ...PHAT]);
  await b.retype("#doc-input", "phaT ||\n\nPaw ||");
  ok("先改 HK 行", await press("标上 [HK]：phaṭ"), (await allButtons()).join());
  ok("只动这一行", (await b.val("#doc-input")) === "[HK] phaT ||\n\nPaw ||", await b.val("#doc-input"));
  ok("余下的 Paw 仍在提示，并有自己的按钮", /SLP1.*phaṭ/.test(await buttons()) && (await b.txt("#doc-check")).includes("Paw"), await b.txt("#doc-check"));
  await press("按 SLP1 改写成 IAST：phaṭ");
  ok("再改 SLP1 行，先前一行不动", (await b.val("#doc-input")) === "[HK] phaT ||\n\n[IAST] phaṭ ||", await b.val("#doc-input"));
  let both = await exported("exportLectureDocx");
  ok("先 HK 后 SLP1：两行都读作 phaṭ，不夹拉丁字母", twice(both) && !(await allButtons()).length, both);
  await b.retype("#doc-input", "Paw ||\n\nphaT ||");
  ok("先改 SLP1 行", await press("按 SLP1 改写成 IAST：phaṭ"), (await allButtons()).join());
  ok("只动 SLP1 这一行", (await b.val("#doc-input")) === "[IAST] phaṭ ||\n\nphaT ||", await b.val("#doc-input"));
  await press("标上 [HK]");
  both = await exported("exportLectureDocx");
  ok("先 SLP1 后 HK：两行都读作 phaṭ，不夹拉丁字母", (await b.val("#doc-input")) === "[IAST] phaṭ ||\n\n[HK] phaT ||" && twice(both), both);
  // Right as IAST, or no Sanskrit at all: nobody is asked to change it
  for (const t of ["[HK] phaT ||\n\nbodhi ||", "bodhisattva mahāsattva ||", "[HK] phaT ||\n\n见 https://zA.example/Paw 与 T18n0861"]) {
    await b.retype("#doc-input", t);
    ok(`不该改的行不提示（${JSON.stringify(t)}）`, !/[a-z]+(Paw|bodhi)/.test(await buttons()) && !/请照原文的写法选|请核对/.test(await b.txt("#doc-check")) , await b.txt("#doc-check"));
  }
  // The reader may keep a line as it is. Only that line is settled, and only as long as it reads so.
  await b.retype("#doc-input", "[HK] phaT ||\n\nPaw ||");
  await press(KEEP);
  ok("「不改」之后不再就这一行发问，原文不动", !(await b.txt("#doc-check")).includes("Paw") && (await b.val("#doc-input")) === "[HK] phaT ||\n\nPaw ||", await b.txt("#doc-check"));
  await b.retype("#doc-input", "[HK] phaT ||\n\nPaw ||\n\nziva Paw ||");
  ok("另一行照样提示", (await b.txt("#doc-check")).includes("ziva Paw") && /SLP1/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  await b.retype("#doc-input", "oṃ hrīḥ ||");
  await b.retype("#doc-input", "Paw ||");
  ok("那一行离开过文稿，再贴进来时重新发问", /SLP1.*phaṭ/.test(await buttons()), await b.txt("#doc-check"));
  await b.retype("#doc-input", "[IAST] gaxa ||");
  ok("这一行的写法里没有的字母会夹在悉昙里，指出是哪个字母、照哪种写法读", /照 IAST 读，IAST 没有字母 x/.test(await b.txt("#doc-check")) && (await buttons()) === "" && (await allButtons()).join() === KEEP, await b.txt("#doc-check"));
  // Two equal lines are two questions: the button settles the one that is named, and says which it is
  await b.retype("#doc-input", "[IAST] gaxa ||\n\n[IAST] gaxa ||");
  const firstOf = await b.txt("#doc-check");
  await press(KEEP);
  const secondOf = await b.txt("#doc-check");
  ok("同一行出现两次：「不改」只管第 1 行，第 3 行照样提示", /第 1 行/.test(firstOf) && /第 3 行.*没有字母 x/.test(secondOf), firstOf + " | " + secondOf);
  await press(KEEP);
  ok("第 3 行也「不改」之后不再提示", !/没有字母/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  await b.retype("#doc-input", "[IAST] gaxa ||\n\n[IAST] gaxa ||\n\n[IAST] gaxa ||");
  ok("再添一行同样的，又就新添的一行发问", /第 5 行/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  await b.retype("#doc-input", "kSa suKa\n\nkSa suKa");
  await press(KEEP);
  ok("混写的行也是一行一行问", /第 3 行.*混有两种写法/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  // "不改" settles all that is said about the line, so the letters that stay are said as well
  await b.retype("#doc-input", "[IAST] kSa gaxa ||");
  ok("写法可疑的行若另有留下的字母，同时说明", /请照原文的写法选.*IAST 没有字母 x，会原样留下/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  await b.retype("#doc-input", "[HK] ziva Paw ||");
  ok("混写的行也说明哪个字母会留下", /混有两种写法.*HK 没有字母 w，会原样留下/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  // Full-width letters and daṇḍas: what is checked is what is converted
  const VAJRA = ["𑖪𑖕𑖿𑖨 𑗃", "वज्र ॥", "vajra ||"];
  for (const t of ["[IAST] vajｒa ||", "ｖajra ॥", "[HK] vajra ｜｜", "vajra \u{115C3}"]) {
    await b.retype("#doc-input", t);
    const body = await exported("exportLectureDocx");
    ok(`全角字母与杖号照平常写法读（${t}）`, !(await allButtons()).length && sameRows(await previewRows(), VAJRA) && sameRows(bodyRows(body), VAJRA), body);
  }
  await b.retype("#doc-input", "[HK] maＲi ||");
  ok("全角的 Ｒ 也照样发问", /在 HK 里读 maṛi，在 SLP1 里读 maṇi/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  await b.retype("#doc-input", "[ZH] ｖajra ॥");
  ok("标了 [ZH] 的行照原字印", sameRows(await previewRows(), ["ｖajra ॥"]) && !(await allButtons()).length, await b.txt("#doc-preview"));
  await b.retype("#doc-input", '[HK] "hUM" <hUM> & \'haM ||');
  const marks = ["\"𑖮𑖳𑖽\" <𑖮𑖳𑖽> & \u{115C4}𑖮𑖽 𑗃", "\"हूं\" <हूं> & ऽहं ॥"];
  const quoted = bodyRows(await exported("exportLectureDocx"));
  ok("引号、尖括号与 & 在导出的 Word 里与预览相同", sameRows(quoted, await previewRows()) && quoted[0].startsWith('"') && quoted[0].includes("<") && quoted[0].includes("& ") && quoted[1] === marks[1], quoted.join(" / "));
  // With HK selected for the page every line that is converted is asked about, whatever closes it
  await b.choose("#doc-roman-mode", "hk");
  for (const t of ["Darma", "Darma |", "Darma ||", "Darma ।", "Darma ॥", "1. Darma ॥", "Danube"]) {
    await b.retype("#doc-input", t);
    ok(`讲义选 HK，会读成 ḍ 的词一律发问，并说明英文怎样标（${t}）`, /按 HK 读不像梵文.*ḍa.*若是英文或人名，请在行首标上 \[ZH\]/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  }
  await b.retype("#doc-input", "[ZH] Danube");
  ok("标上 [ZH] 即不再发问，照普通文句排", sameRows(await previewRows(), ["Danube"]) && !(await allButtons()).length, await b.txt("#doc-check"));
  await b.retype("#doc-input", "Darma ziva ॥");
  ok("词首大写的 SLP1 词在 HK 词旁，报混写", /「ziva」像 HK.*「Darma」像 SLP1/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  await b.choose("#doc-roman-mode", "iast");
  // A line is checked whatever it begins with: every line that is converted can be asked about
  for (const t of ["(Paw) ||", "1. Paw ||", "[1] Paw ||", "\"Paw\" ||", "- Paw ||", "|| Paw ||", "\u0965 Paw ||", "1. oM maNipadme hUM ||", "[HK] phaT ||\n\n1. Paw ||"]) {
    await b.retype("#doc-input", t);
    ok(`行首有括号、编号或竖线也照样提示（${JSON.stringify(t)}）`, (await b.txt("#doc-check")).includes(`「${t.split("\n").pop()}」像是普通键盘写法`) && /HK/.test(await buttons()) && /SLP1/.test(await buttons()), await b.txt("#doc-check"));
  }
  // English is no SLP1. Once the reader says that the line is Sanskrit, it is asked about after all.
  for (const t of ["Palace", "Crystal Palace", "Pali", "1. Crystal Palace"]) {
    await b.retype("#doc-input", t);
    ok(`英文照普通文句排，不当成 SLP1（${t}）`, sameRows(await previewRows(), [t]) && !/像是普通键盘写法|SLP1/.test(await b.txt("#doc-check")), await b.txt("#doc-check"));
  }
  await b.retype("#doc-input", "Pala");
  const asPlain = (await buttons()) === "标上 [IAST]";
  await b.click("#doc-check button");
  ok("词首大写的一词，标上 [IAST] 之后即发问", asPlain && (await b.val("#doc-input")) === "[IAST] Pala" && /SLP1.*phala/.test(await buttons()) && (await allButtons()).pop() === KEEP, await b.txt("#doc-check"));
  await press("按 SLP1 改写成 IAST");
  ok("照 SLP1 改写即读对", (await b.val("#doc-input")) === "[IAST] phala" && sameRows(await previewRows(), await rowsFor(["phala"])) && !(await allButtons()).length, await b.val("#doc-input"));
  // Every way through the buttons, lines of all three kinds: each text has its own right rows, and a text without a warning has exactly
  // these, every one letter for letter. Buttons are pressed only if the reading they show is one of this text.
  const WORDS = [["phaT", "Paw", "phaṭ"], ["zAnti", "SAnti", "śānti"], ["kRSNa", "kfzRa", "kṛṣṇa"], ["maNDala", "maRqala", "maṇḍala"], ["bhavati", "Bavati", "bhavati"]];
  const FORMS = ["(@) ||", "1. @ ||", "[1] @ ||", "\"@\" ||", "- @ ||", "|| @ ||", "'@ ||"];
  const drafts = []; // [text, its lines in IAST]
  const draft = (...lines) => drafts.push([lines.map((x) => x[0]).join("\n\n"), lines.map((x) => x[1])]);
  const put = (form, x) => form.replace("@", () => x);
  WORDS.forEach((a, i) => WORDS.forEach((c, j) => {
    if (i === j) return;
    draft([a[0] + " ||", a[2] + " ||"], [c[1] + " ||", c[2] + " ||"]);
    draft([c[1] + " ||", c[2] + " ||"], [a[0] + " ||", a[2] + " ||"], [a[2] + " ||", a[2] + " ||"]);
  }));
  FORMS.forEach((f, k) => WORDS.forEach((a, i) => {
    const c = WORDS[(i + 1 + (k % 4)) % WORDS.length];
    draft([put(f, a[0]), put(f, a[2])], [put(f, c[1]), put(f, c[2])]);
    draft(["[HK] phaT ||", "phaṭ ||"], [put(f, c[1]), put(f, c[2])]);
  }));
  const walk = (some) => b.ev(`(() => {
    const ta = document.querySelector("#doc-input"), box = document.querySelector("#doc-check"), seen = new Set(), states = [];
    const set = (t) => { ta.value = t; ta.dispatchEvent(new Event("input", { bubbles: true })); };
    const labels = () => [...box.querySelectorAll("button")].map((x) => x.textContent);
    const todo = ${JSON.stringify(some)}.map(([t, want], k) => [t, want, k]);
    while (todo.length) {
      const [t, want, k] = todo.pop();
      if (seen.has(k + t)) continue;
      seen.add(k + t);
      set(t);
      states.push({ t, want, warns: box.style.display !== "none" && !/info/.test(box.className), rows: [...document.querySelectorAll("#doc-preview .pv-text")].map((x) => x.textContent) });
      labels().filter((x) => !x.startsWith("不改")).forEach((label) => {
        const read = /：(.*)$/.exec(label);
        if (read && !want.some((w) => w.includes(read[1].replace(/ ?\\|\\|.*$/, "")))) return; // the reader sees that this is not the word
        set(t);
        [...box.querySelectorAll("button")].find((x) => x.textContent === label).click();
        todo.push([ta.value, want, k]);
      });
    }
    return states;
  })()`);
  const right = new Map();
  for (const [, want] of drafts) right.set(want.join("\n"), await rowsFor(want));
  const silent = (states) => states.filter((x) => !x.warns);
  const wrong = (states) => silent(states).filter((x) => !sameRows(x.rows, right.get(x.want.join("\n")))).map((x) => JSON.stringify(x.t) + " => " + x.rows.join(" "));
  const states = await walk(drafts);
  const reached = new Set(silent(states).map((x) => x.want.join("\n")));
  ok(`讲义按钮依任意先后点完，要么三栏逐字都对，要么仍有提示（${drafts.length} 份文稿，${states.length} 种状态，${silent(states).length} 种无提示）`,
    states.length > 250 && wrong(states).length === 0, wrong(states).slice(0, 4).join(" ; "));
  ok("每一份文稿都能经按钮改到全对", drafts.every(([, want]) => reached.has(want.join("\n"))), drafts.filter(([, want]) => !reached.has(want.join("\n"))).slice(0, 4).join(" ; "));
  for (const t of [states.find((x) => !x.warns && x.t.includes("(śānti")), states.find((x) => !x.warns && x.t.includes("1. "))].filter(Boolean).concat({ t: "[HK] (phaT) ||\n\n1. maṇḍala ||", want: ["(phaṭ) ||", "1. maṇḍala ||"] })) {
    await b.retype("#doc-input", t.t);
    ok(`导出的 Word 与预览逐行相同（${JSON.stringify(t.t)}）`, sameRows(bodyRows(await exported("exportLectureDocx")), await rowsFor(t.want)), await b.txt("#doc-preview"));
  }
  // The same walk must notice what it is there for. Each fault is put into the page, and the walk has to find it.
  const some = drafts.filter((_x, i) => i % 6 === 0);
  for (const [what, target, fault] of [
    ["没有任何行", "BSTDocxExport.parseCollationText", "() => []"],
    ["少一行", "BSTDocxExport.parseCollationText", "(x) => x.slice(0, -1)"],
    ["多一行", "BSTDocxExport.parseCollationText", "(x) => x.concat(x.slice(-1))"],
    ["各行次序颠倒", "BSTDocxExport.parseCollationText", "(x) => x.slice().reverse()"],
    ["正文截断", "BSTDocxExport.parseCollationText", "(x) => x.map((k) => ({ ...k, lines: k.lines.map((l) => ({ ...l, text: l.text.slice(0, -1) })) }))"],
    ["换成另一个合法的词", "BSTDocxExport.parseCollationText", "(x) => x.map((k) => ({ ...k, lines: k.lines.map((l) => ({ ...l, text: BSTTranslit.convertScript('bodhi ||', 'iast', l.track) })) }))"],
    ["不查行首有括号、编号的行", "BSTInputCheck.checkLectureLines", "(x, t) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v.filter((i) => /^(\\[(HK|IAST)\\] )?[a-z]/i.test(t.split('\\n')[i]))]))"],
  ]) {
    await b.ev(`(() => { const keep = window.__kept = ${target}; ${target} = (...a) => (${fault})(keep(...a), a[0]); })()`);
    const found = wrong(await walk(some)).length;
    await b.ev(`(() => { ${target} = window.__kept; })()`);
    ok(`反例：${what}，同一段遍历会报错`, found > 0, found);
  }
  ok("反例撤下后遍历重新全过", wrong(await walk(some)).length === 0);
  await b.retype("#doc-input", "vajra\n\nhUM khaM ||");
  await sleep(500);
  ok("讲义有分行预览", /vajra/.test(await b.ev(`(document.getElementById("doc-preview") || {}).textContent || ""`)));
  await b.click("#doc-check button");
  await sleep(400);
  ok("讲义里的 HK 行可一键标注", /^\[HK\] hUM/m.test(await b.val("#doc-input")), await b.val("#doc-input"));
  await b.click("#doc-check button");
  await sleep(400);
  ok("讲义里的无标记行可一键标注", /^\[IAST\] vajra/m.test(await b.val("#doc-input")), await b.val("#doc-input"));
  await b.ev(`(() => { const e = document.getElementById("doc-input"); e.value += " x"; e.dispatchEvent(new Event("input", { bubbles: true })); location.reload(); })()`);
  await sleep(1300);
  ok("敲完立刻关掉再开，讲义草稿还在", /^\[IAST\] vajra[^]* x$/m.test(await b.val("#doc-input")), await b.val("#doc-input"));
  await b.ev("localStorage.clear()");
});

await guard("join", async () => {
  await b.open(page);
  ok("「空格处自动连写」默认勾上", await b.ev(`document.getElementById("tr-join").checked && document.getElementById("doc-join").checked`));
  await b.ev(`(() => { const e = document.getElementById("tr-sign"); if (e.checked) e.click(); })()`);
  await b.retype("#tr-input", JOIN_TEXT);
  await sleep(600);
  ok("词尾辅音与下一个字连写", (await b.txt("#out-siddham")) === JOIN_DONE, await b.txt("#out-siddham"));
  ok("连写只改悉昙一栏", (await b.txt("#out-deva")) === "नमो भगवत् उष्णीष ओं रुरु स्फुर् ज्वल तिष्ठ" && (await b.txt("#out-iast")) === JOIN_TEXT && (await b.val("#tr-input")) === JOIN_TEXT,
    await b.txt("#out-deva"));
  await b.ev("window.__drawn = []");
  await b.ev(`document.getElementById("card-drawer").open = true`);
  await b.choose("#card-theme", "white");
  await sleep(1500);
  ok("图片随连写", (await b.ev("window.__drawn")).some((t) => t.includes("𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬")) && !(await b.ev("window.__drawn")).some((t) => t.includes("𑖥𑖐𑖪𑖝𑖿 𑖄")),
    (await b.ev("window.__drawn")).join("|"));
  let body = await exported("exportQuickSingleDocx");
  ok("导出的 Word 随连写", body.includes("𑖥𑖐𑖪𑖝𑖲𑖬𑖿𑖜𑖱𑖬") && !body.includes("𑖥𑖐𑖪𑖝𑖿 𑖄"), body);
  await b.click("#tr-join");
  await sleep(600);
  ok("取消勾选，悉昙与旧版相同", (await b.txt("#out-siddham")) === JOIN_APART, await b.txt("#out-siddham"));
  body = await exported("exportQuickSingleDocx");
  ok("取消勾选，导出的 Word 也不连写", body.includes("𑖥𑖐𑖪𑖝𑖿 𑖄𑖬𑖿𑖜𑖱𑖬") && !body.includes("𑖥𑖐𑖪𑖝𑖲"), body);
  await b.click("#tr-join");
  await sleep(600);
  ok("再勾上，又连写", (await b.txt("#out-siddham")) === JOIN_DONE);
  await b.ev(`BSTApp.switchTab("lecture", document.querySelectorAll(".nav-tab")[1])`);
  await b.retype("#doc-input", JOIN_TEXT);
  await sleep(700);
  ok("讲义预览随连写", (await previewRows()).some((r) => r.includes(JOIN_DONE)), (await previewRows()).join("|"));
  body = await exported("exportLectureDocx");
  ok("讲义导出随连写", body.includes(JOIN_DONE) && body.includes("नमो भगवत् उष्णीष") && body.includes(JOIN_TEXT), body);
  await b.click("#doc-join");
  await sleep(700);
  ok("讲义取消勾选，预览与旧版相同", (await previewRows()).some((r) => r.includes(JOIN_APART)) && !(await previewRows()).some((r) => r.includes(JOIN_DONE)), (await previewRows()).join("|"));
  body = await exported("exportLectureDocx");
  ok("讲义取消勾选，导出与旧版相同", body.includes(JOIN_APART) && !body.includes(JOIN_DONE), body);
  await b.click("#doc-join");
  await b.ev(`BSTApp.switchTab("translit", document.querySelector(".nav-tab"))`);
  await b.retype("#tr-input", "oṃ ruru |\nsarva artha\ntat\nsat || tat");
  await sleep(600);
  ok("元音、ṃ 后与换行、竖线处不连", (await b.txt("#out-siddham")).replace(/\r/g, "") === "𑖌𑖽 𑖨𑖲𑖨𑖲 𑗂\n𑖭𑖨𑖿𑖪 𑖀𑖨𑖿𑖞\n𑖝𑖝𑖿\n𑖭𑖝𑖿 𑗃 𑖝𑖝𑖿", JSON.stringify(await b.txt("#out-siddham")));
});

await guard("content", async () => {
  await b.open(page);
  const all = await b.ev(`document.body.innerHTML + JSON.stringify([...document.querySelectorAll("input")].map((x) => x.placeholder + x.value))`);
  ok("六字大明作「抳」", !all.includes("么柅"));
  await b.click(`[onclick*="'mani'"]`);
  ok("六字大明题签作「么抳钵讷铭」", (await b.val("#card-zh-note")).includes("么抳钵讷铭"), await b.val("#card-zh-note"));
  ok("vaṃ 作「鑁」", all.includes("鑁 (vaṃ)"));
  ok("不再称吽为大日如来种子字", !all.includes("吽（大日如来"));
  ok("归敬句不再误引智慧轮译本", !all.includes("智慧轮"));
  ok("页内有 OFL 与 MIT 全文", all.includes("SIL OPEN FONT LICENSE Version 1.1") && all.includes("Permission is hereby granted, free of charge"));
  if (await b.ev(`typeof BSTApp.downloadFont`) === "function") {
    const before = b.files();
    await b.ev(`document.getElementById("font-guide").open = true`);
    await b.click(on("downloadFont"));
    const f = await b.newFile(before);
    const sha = crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
    ok("网页内可取出完整字体", sha.startsWith("a384592b36df"), sha);
  } else ok("网页内可取出完整字体", false, "没有这个功能");
  await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
  await sleep(300);
  ok("窄屏不横溢", await b.ev("document.documentElement.scrollWidth <= innerWidth"), await b.ev("document.documentElement.scrollWidth"));
});

ok("全程无外部请求", b.requests.every((u) => /^(file|data|blob|chrome|edge|about)/.test(u)), b.requests.filter((u) => /^http/.test(u)).join());
ok("全程无脚本报错", b.exceptions.length === 0, b.exceptions.join(" ; "));
await b.close();

// An older browser: no async clipboard, no CompressionStream, and copying refused.
const old = await launch({
  browser,
  port: 9392,
  preload: `delete window.CompressionStream; delete window.ClipboardItem;
    Object.defineProperty(Navigator.prototype, "clipboard", { get: () => undefined });
    Document.prototype.execCommand = () => false;`,
});
await guard("old", async () => {
  await old.open(page);
  const before = old.files();
  await old.click(on("exportQuickSingleDocx"));
  const f = await old.newFile(before);
  ok("旧浏览器照样能导出 Word", f && fs.readFileSync(f).readUInt32LE(0) === 0x04034b50);
  await old.click(on("copyPlainText"));
  const label = await old.txt(on("copyPlainText"));
  const body = await old.ev("document.body.innerText");
  ok("复制失败时不说已复制", !/已复制/.test(label) && /Ctrl\+C|⌘C/.test(body), label);
  await old.ev(`BSTApp.insertAtCaret("ā")`);
  ok("旧浏览器小键盘可用", (await old.val("#tr-input")).includes("ā"));
  ok("旧浏览器无脚本报错", old.exceptions.length === 0, old.exceptions.join());
});
await old.close();

// The same file from a web address, on a phone, and inside WeChat (by its browser name only: not tried in WeChat itself).
const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(fs.readFileSync(page));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const site = `http://127.0.0.1:${server.address().port}/`;
const web = await launch({ browser, port: 9393 });
await guard("web address", async () => {
  await web.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
  await web.open(site);
  ok("从网址打开，页头不说双击", (await web.txt("#page-title")) === "梵典津梁" && (await web.ev("document.title")) === "梵典津梁" && /不上传/.test(await web.txt("#page-sub")),
    await web.txt("#page-title"));
  ok("从网址打开，启动提示已收起", await web.ev(`getComputedStyle(document.getElementById("boot-warn")).display === "none"`));
  ok("从网址打开，照常转写", (await web.txt("#out-siddham")).includes(HUM));
  ok("手机上输入框不自动改大写", await web.ev(`["tr-input", "doc-input"].every((id) => document.getElementById(id).getAttribute("autocapitalize") === "off")`));
  await web.ev(`document.getElementById("card-drawer").open = true`);
  await sleep(600);
  const small = await web.ev(`[...document.querySelectorAll("input[type=text], select, textarea")].filter((e) => e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id).join()`);
  ok("手机宽度下可见的输入框字号不小于 16px", small === "", small);
  ok("手机宽度下展开制图台也不横溢", await web.ev("document.documentElement.scrollWidth <= innerWidth"), await web.ev("document.documentElement.scrollWidth"));
  ok("从网址打开，预览图仍用临时地址", await web.until(`(document.querySelector("#card-preview-wrap img") || { src: "" }).src.startsWith("blob:")`, 6000));
  let before = web.files();
  await web.click(on("downloadSiddhamPng"));
  ok("从网址打开，照常下载图片", Boolean(await web.newFile(before)) && /已存入/.test(await web.txt("#card-notice")), await web.txt("#card-notice"));

  await web.send("Emulation.setUserAgentOverride", {
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50(0x18003233) NetType/WIFI Language/zh_CN",
  });
  await web.open(site);
  await web.ev(`document.getElementById("card-drawer").open = true`);
  ok("微信标识下，预览图可长按保存", await web.until(`(document.querySelector("#card-preview-wrap img") || { src: "" }).src.startsWith("data:image/png;base64,")`, 6000));
  await web.click(on("downloadSiddhamPng"));
  const notice = await web.txt("#card-notice");
  ok("微信标识下，下载图片后说明长按与出路", /长按/.test(notice) && /在浏览器打开/.test(notice) && !/已存入/.test(notice), notice);
  await web.click(on("exportQuickSingleDocx"));
  ok("微信标识下，导出 Word 后说明出路", /在浏览器打开/.test(await web.txt("#act-notice")) && !/已存入/.test(await web.txt("#act-notice")), await web.txt("#act-notice"));
  ok("从网址打开，只取本页", web.requests.every((u) => u.startsWith(site) || /^(data|blob|about)/.test(u)), web.requests.filter((u) => !u.startsWith(site) && /^http/.test(u)).join());
  ok("从网址打开，无脚本报错", web.exceptions.length === 0, web.exceptions.join(" ; "));
});
await web.close();
server.close();

console.log(`\n${pass} 项通过，${failed.length} 项不通过${failed.length ? "：" + failed.join("；") : ""}`);
process.exit(failed.length ? 1 : 0);
