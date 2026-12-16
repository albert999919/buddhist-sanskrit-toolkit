// Clicks through the questions of the Python workbench: node workbench.mjs <url> [chrome|edge]
// Started by run_workbench.py. The clipboard is not used.
import { launch, sleep, fs, path } from "./lib.mjs";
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
  for (const [t, hk, slp1] of [["oM maNipadme hUM oM maRipadme hUM", "maNipadme", "maRipadme"], ["kSa suKa", "kSa", "suKa"],
    ["oM maRipadme hUM phaT", "phaT", "maRipadme"]])
    for (const scheme of ["iast", "hk", "slp1"]) {
      await ask(scheme, t);
      const said = await b.txt("#tr-ask");
      ok(`同一行混写，${scheme} 档：指出两个词，不给切换按钮`, (await offered()) === "" && (await has("#tr-keep"))
        && said.includes(`${hk} 像 Harvard-Kyoto`) && said.includes(`${slp1} 像 SLP1`) && said.includes("请分成两行"), said);
    }
  await ask("iast", "oM maRipadme hUM\n".repeat(30) + "phaT");
  ok("长文混写，说明在哪两行", (await offered()) === "" && /第 1 行的 maRipadme 像 SLP1.*第 31 行的 phaT 像 Harvard-Kyoto/.test(await b.txt("#tr-ask")), await b.txt("#tr-ask"));
  // A rare word may be misjudged: guDa is guḍa, not gudha. Choosing the scheme by hand and keeping it still works.
  const sugar = "guDa ||\noM maNipadme hUM\nnamo buddhAya guDa phaT";
  await ask("iast", sugar);
  ok("误判的词使整篇按钮撤下，并说明怎样照样转写", (await offered()) === "" && (await b.txt("#tr-ask")).includes("再点「维持」"), await b.txt("#tr-ask"));
  await ask("hk", sugar);
  await b.click("#tr-keep");
  ok("手选 HK 再点「维持」，全文照 HK 读对", (await iast()) === "guḍa ||\noṃ maṇipadme hūṃ\nnamo buddhāya guḍa phaṭ", await iast());
  await ask("iast", "gate ".repeat(33) + "oM maRipadme hUM");
  const said1 = await b.txt("#tr-ask");
  ok("长行的两读都看得见分别", ["maṇipadme", "maṛipadme"].every((x) => said1.includes(x)) && (await offered()) === "slp1,hk", said1);
  await ask("iast", "kfta");
  ok("HK 没有的字母写明", (await b.txt("#tr-ask")).includes("没有字母 f"), await b.txt("#tr-ask"));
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
  await b.ev(`void (window.__slow = [2000])`);
  await b.click(CONVERT, 50);
  await b.retype("#tr-input", "oṃ maṇipadme hūṃ");
  await sleep(2300);
  ok("等待期间改过原文，不再就旧原文发问", !(await has("#tr-ask")), await b.txt("#tr-results"));

  // An answer without any question is checked in the same way
  await b.retype("#tr-input", "hrīḥ");
  await b.ev(`void (window.__slow = [2000])`);
  await b.click(CONVERT, 50);
  await b.retype("#tr-input", "prajñā");
  await sleep(2300);
  ok("等待期间改过原文，旧的转写结果不显示", !(await has("#out-iast")) && (await b.txt("#tr-results")).includes("请再点"), await b.txt("#tr-results"));
  await b.click(CONVERT);
  ok("再点一次得到新文字的结果", (await iast()) === "prajñā", await iast());

  const stale = () => b.ev(`(() => { const g = document.getElementById("tr-results"), n = g.querySelector(".stale-note");
    return [g.classList.contains("stale"), n.getClientRects().length > 0, [...g.querySelectorAll(".copy-btn")].every((x) => x.disabled)].join(); })()`);
  ok("刚转出的结果可以复制", (await stale()) === "false,false,false", await stale());
  await b.retype("#tr-input", "hrīḥ");
  ok("改动原文后，旧结果标明过期且不能复制", (await stale()) === "true,true,true", await stale());
  await b.retype("#tr-input", "prajñā");
  ok("改回原样即恢复", (await stale()) === "false,false,false", await stale());
  await b.ev(`window.__copied = []; navigator.clipboard.writeText = async (t) => void window.__copied.push(t)`);
  await b.ev(`document.getElementById("tr-input").value = "hrīḥ"`); // as a preset does, without any input event
  await b.click('[onclick*="out-iast"]');
  ok("未触发输入事件的改动，旧结果也复制不出", (await b.ev(`window.__copied.join()`)) === "" && (await stale()) === "true,true,true", await stale());
  await b.click(CONVERT);
  await b.click('[onclick*="out-iast"]');
  ok("新结果照样可以复制", (await b.ev(`window.__copied.join()`)) === "hrīḥ", await b.ev(`window.__copied.join()`));
});

await guard("late answers on the other pages", async () => {
  for (const [tab, input, button, out, now] of [
    ["lint", "#lt-input", "runLint(false)", "#lt-results", "hūṃ"], ["meter", "#mt-input", "runMeter()", "#mt-results", "gate gate"],
    ["term", "#tm-input", "runTermAudit()", "#tm-results", "曼荼罗"],
  ]) {
    await b.click(`[onclick*="switchTab('${tab}'"]`);
    await b.ev(`void (window.__slow = [2000])`);
    await b.click(`[onclick="${button}"]`, 50);
    await b.retype(input, now);
    await sleep(2300);
    ok(`${tab} 页：等待期间改过文字，旧结果不显示`, (await b.txt(out)).startsWith("文字或设置已改动"), await b.txt(out));
    await b.click(`[onclick="${button}"]`);
    const grey = () => b.ev(`document.querySelector("${out}").classList.contains("stale") && document.querySelector("${out} .stale-note").getClientRects().length > 0`);
    ok(`${tab} 页：再点一次有结果`, (await has(`${out} .stale-note`)) && !(await grey()), await b.txt(out));
    await b.retype(input, now + " x");
    ok(`${tab} 页：改动文字后，旧结果标明过期`, await grey());
    await b.retype(input, now);
    ok(`${tab} 页：改回原样即恢复`, !(await grey()));
  }
  // The table of rules and the audit share one place: the one asked for last stays.
  await b.ev(`void (window.__slow = [900, 0])`);
  await b.click('[onclick="loadRuleTable()"]', 50);
  await b.click('[onclick="runTermAudit()"]');
  const audit = await b.txt("#tm-results");
  await sleep(1000);
  ok("晚到的规约总表不盖掉后来的审校结果", (await b.txt("#tm-results")) === audit, await b.txt("#tm-results"));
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
  await b.retype("#tm-title", "丙"); // a file of the same name would be replaced and not be seen as new
  await b.retype("#tm-input", "[HK] oM maRipadme hUM phaT");
  before = b.files();
  await b.click(WORD);
  ok("[HK] 行里混有 SLP1，导出前指出两个词", /phaT 像 Harvard-Kyoto.*maRipadme 像 SLP1/.test(await b.txt("#tm-ask")) && (await b.newFile(before, 800)) === null, await b.txt("#tm-export"));
  // "As it is" means as it is: the tag decides how a line is read, and an untagged line stays plain text
  const asTagged = await save("#tm-anyway");
  ok("[HK] 行不改照样导出，全行照标签按 HK 读", asTagged.includes("oṃ maṛipadme hūṃ phaṭ"), asTagged);
  for (const t of ["kSa suKa", "oM maNipadme hUM oM maRipadme hUM"]) {
    await b.retype("#tm-title", "混写" + t.length);
    await b.retype("#tm-input", t);
    await b.click(WORD);
    const plain = await save("#tm-anyway");
    ok(`未标记的混写行（${t}）照样导出，仍是原来的文字`, plain.includes(t) && !/[āūṃṇṛṅḥ\u0900-\u097F\u{11580}-\u{115FF}]/u.test(plain.replace(/^.*生成.*$/gm, "")), plain);
  }

  // The draft is changed while the check, or the file itself, is under way
  for (const [name, slow, wait] of [["预检", [2500], 50], ["生成文件", [0, 2500], 400]]) {
    await b.retype("#tm-title", "旧稿" + name);
    await b.retype("#tm-input", "oṃ hrīḥ ||");
    before = b.files();
    await b.ev(`void (window.__slow = ${JSON.stringify(slow)})`);
    await b.click(WORD, wait);
    await b.retype("#tm-input", "oṃ prajñā ||");
    ok(`${name}期间改稿，旧稿不下载`, (await b.newFile(before, 3600)) === null && (await b.txt("#tm-export")).includes("没有导出"), await b.txt("#tm-export"));
    await b.retype("#tm-title", "新稿" + name);
    const fresh = await save(WORD);
    ok(`${name}期间改稿后再点，导出的是新稿`, fresh.includes("prajñā") && !fresh.includes("hrīḥ") && (await b.txt("#tm-export")) === "", fresh);
  }
  // Two exports on their way, the old draft arriving last
  await b.retype("#tm-title", "先点");
  await b.retype("#tm-input", "oṃ hrīḥ ||");
  before = b.files();
  await b.ev(`void (window.__slow = [0, 4000])`);
  await b.click(WORD, 400);
  await b.retype("#tm-title", "后点");
  await b.retype("#tm-input", "oṃ prajñā ||");
  await b.click(WORD);
  await sleep(5000);
  const names = b.files().filter((f) => !before.includes(f));
  ok("连点两次，只下载后一次的新稿", names.join() === "后点.docx" && docxText(fs.readFileSync(path.join(b.downloads, names[0]))).includes("prajñā"), names.join());
  // Word and HTML of the same draft are both wanted
  await b.retype("#tm-title", "两种格式");
  await b.ev(`window.__saved = []; const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.__saved.push(this.download); return c.call(this); }`);
  await b.ev(`void (window.__slow = [0, 2000])`);
  await b.click(WORD, 400);
  await b.click('[onclick*="downloadExport(\'html\')"]');
  await sleep(2500);
  ok("同一文稿先后点两种格式，两个文件都下载", (await b.ev(`window.__saved.sort().join()`)) === "两种格式.docx,两种格式.html", await b.ev(`window.__saved.join()`));
  // A question or a failure of the export leaves the audit table alone
  await b.click('[onclick="runTermAudit()"]');
  const audit = await b.txt("#tm-results");
  await b.retype("#tm-input", "oM maRipadme hUM");
  await b.click(WORD);
  ok("导出的提问不盖掉审校结果", (await has("#tm-ask")) && audit !== "" && (await b.txt("#tm-results")) === audit, await b.txt("#tm-results"));
  await b.choose("#tm-font", "Noto Serif Devanagari");
  ok("网页全程无报错", b.exceptions.length === 0, b.exceptions.join());
});

await b.close();
console.log(`\n${pass} passed, ${failed.length} failed${failed.length ? ": " + failed.join("; ") : ""}`);
process.exit(failed.length ? 1 : 0);
