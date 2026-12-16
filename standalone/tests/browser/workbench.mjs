// Clicks through the questions of the Python workbench: node workbench.mjs <url> [chrome|edge]
// Started by run_workbench.py. The clipboard is not used.
import { launch, sleep, fs } from "./lib.mjs";
import { docxText } from "./docx_text.mjs";

const url = process.argv[2];
let pass = 0;
const failed = [];
const ok = (name, cond, detail = "") => {
  if (cond) pass++;
  else failed.push(name);
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond || detail === "" ? "" : "  | " + String(detail).slice(0, 300)}`);
};

const b = await launch({
  browser: process.argv[3] || "chrome",
  // window.__slow: how long the next answers of the server are held back, in milliseconds, one entry per request
  preload: `window.__slow = []; window.__asked = []; const f = window.fetch;
    window.fetch = async (...a) => { window.__asked.push(a[0]); const ms = window.__slow.shift() || 0; const r = await f(...a);
      if (ms) await new Promise((go) => setTimeout(go, ms)); return r; };`,
});
const guard = async (name, fn) => {
  try { await b.open(url); await fn(); } catch (e) { ok(name, false, e.stack); }
};
const CONVERT = '[onclick="runTranslit()"]';
const WORD = '[onclick*="downloadExport(\'docx\')"]';
const has = (sel) => b.ev(`!!document.querySelector(${JSON.stringify(sel)})`);
const iast = async () => ((await has("#out-iast")) ? b.txt("#out-iast") : "");
const offered = () => b.ev(`[...document.querySelectorAll("#tr-ask [data-use]")].map((x) => x.dataset.use).join()`);
const ask = async (source, text) => {
  await b.choose("#tr-source", source);
  await b.retype("#tr-input", text);
  await b.click(CONVERT);
};
// A stale button is pressed by script: on the screen it is gone as soon as the text changes.
const hold = (sel) => b.ev(`void (window.__old = document.querySelector(${JSON.stringify(sel)}))`);
const pressHeld = async () => { await b.ev(`window.__old.click()`); await sleep(400); };

await guard("start", async () => {
  ok("打开即有转写结果", (await iast()) !== "" && b.exceptions.length === 0, b.exceptions.join());
});

await guard("both readings", async () => {
  await ask("iast", "oM maRipadme hUM");
  const box = await b.txt("#tr-ask");
  ok("SLP1 真言并列两读，SLP1 在前", (await offered()) === "slp1,hk" && box.includes("maṇipadme") && box.includes("maṛipadme"), box);
  await b.click('#tr-ask [data-use="slp1"]');
  ok("选 SLP1 后读对", (await iast()) === "oṃ maṇipadme hūṃ" && (await b.val("#tr-source")) === "slp1", await iast());
  await ask("iast", "oM maNipadme hUM");
  ok("HK 真言并列两读，HK 在前", (await offered()) === "hk,slp1", await offered());
  await b.click('#tr-ask [data-use="hk"]');
  ok("选 HK 后读对", (await iast()) === "oṃ maṇipadme hūṃ", await iast());
  await ask("hk", "oM maRipadme hUM");
  ok("HK 档贴入 SLP1 也提醒", (await offered()).startsWith("slp1"), await offered());
});

await guard("changed text", async () => {
  await ask("iast", "oM maNipadme hUM");
  await hold('#tr-ask [data-use="hk"]');
  await b.retype("#tr-input", "oṃ maṇipadme hūṃ");
  ok("改动原文即撤下旧提示", !(await has("#tr-ask")) && (await b.txt("#tr-results")).includes("请再点"), await b.txt("#tr-results"));
  await pressHeld();
  ok("旧的「按 HK 转写」不再起作用", (await b.val("#tr-source")) === "iast" && (await iast()) === "", await iast());
  await b.click(CONVERT);
  ok("重新转换得到新文字的正确结果", (await iast()) === "oṃ maṇipadme hūṃ", await iast());

  await ask("iast", "hUM");
  await hold("#tr-keep");
  // A preset writes into the box without any input event.
  await b.ev(`document.getElementById("tr-input").value = "kSa hUM"`);
  await pressHeld();
  ok("未触发输入事件的改动也使旧的「维持」失效", (await iast()) === "" && !(await has("#tr-ask")), await iast());
  await ask("iast", "hUM");
  await b.choose("#tr-source", "slp1");
  ok("改动输入方式即撤下旧提示", !(await has("#tr-ask")));
  await ask("iast", "hUM");
  await b.click('[onclick="insertAtCaret(\'ā\')"]');
  ok("小键盘改动原文即撤下旧提示", !(await has("#tr-ask")));
  await ask("iast", "hUM");
  await b.click("#tr-keep");
  ok("原文未动时「维持」照样转写", (await iast()) === "hum", await iast());
});

await guard("mixed text", async () => {
  await ask("iast", "oṃ maṇipadme hūṃ\noM maNipadme hUM");
  const box = await b.txt("#tr-ask");
  ok("两行混写不给整篇切换的按钮", (await offered()) === "" && box.includes("混有两种写法") && (await has("#tr-keep")), box);
  await ask("hk", "oṃ maṇipadme hūṃ\noM maNipadme hUM");
  ok("HK 档下两行混写也不给切换按钮", (await offered()) === "" && (await has("#tr-keep")), await offered());
  await ask("iast", "oM maRipadme hUM\nkSa jJa");
  ok("SLP1 与 HK 混写也不给切换按钮", (await offered()) === "" && (await b.txt("#tr-ask")).includes("混有两种写法"), await offered());
});

await guard("late answer", async () => {
  await b.choose("#tr-source", "iast");
  await b.retype("#tr-input", "oM maNipadme hUM");
  await b.ev(`void (window.__slow = [1200, 0])`);
  await b.click(CONVERT, 50);
  await b.retype("#tr-input", "gate gate");
  await b.click(CONVERT);
  ok("新请求先得到结果", (await iast()) === "gate gate", await iast());
  await sleep(1300);
  ok("晚到的旧回应不盖掉新结果", (await iast()) === "gate gate" && !(await has("#tr-ask")), await b.txt("#tr-results"));
  await b.retype("#tr-input", "oM maNipadme hUM");
  await b.ev(`void (window.__slow = [700])`);
  await b.click(CONVERT, 50);
  await b.retype("#tr-input", "oṃ maṇipadme hūṃ");
  await sleep(900);
  ok("等待期间改过原文，不再就旧原文发问", !(await has("#tr-ask")), await b.txt("#tr-results"));
});

await guard("export", async () => {
  await b.click('[onclick*="switchTab(\'term\'"]');
  const save = async (sel) => {
    const before = b.files();
    await b.click(sel);
    const f = await b.newFile(before, 5000);
    await sleep(300);
    return f ? docxText(fs.readFileSync(f)) : "";
  };
  await b.retype("#tm-title", "甲");
  await b.retype("#tm-input", "oM maRipadme hUM");
  await b.click(WORD);
  const box = await b.txt("#tm-ask");
  ok("导出前并列两读", box.includes("maṇipadme") && box.includes("maṛipadme") && box.includes("SLP1"), box);
  await hold("#tm-anyway");
  await b.retype("#tm-input", "[HK] oM maNipadme hUM");
  ok("改动文稿即撤下旧提示", !(await has("#tm-ask")));
  let before = b.files();
  await pressHeld();
  ok("旧的「照现在的文稿导出」不再起作用", (await b.newFile(before, 1200)) === null);
  const good = await save(WORD);
  ok("改好后导出的正文读对", good.includes("oṃ maṇipadme hūṃ") && good.includes("ओं मणिपद्मे हूं"), good);
  await b.retype("#tm-title", "乙");
  await b.retype("#tm-input", "kSa hUM");
  before = b.files();
  await b.click(WORD);
  ok("未答复之前不导出", (await has("#tm-anyway")) && (await b.newFile(before, 800)) === null);
  const kept = await save("#tm-anyway");
  ok("文稿未动时「不改」照样导出", kept.includes("kSa hUM"), kept);
  await b.choose("#tm-font", "Noto Serif Devanagari");
  ok("网页全程无报错", b.exceptions.length === 0, b.exceptions.join());
});

await b.close();
console.log(`\n${pass} passed, ${failed.length} failed${failed.length ? ": " + failed.join("; ") : ""}`);
process.exit(failed.length ? 1 : 0);
