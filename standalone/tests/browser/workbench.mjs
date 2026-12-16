// Clicks through the questions of the Python workbench: node workbench.mjs <url> [chrome|edge]
// Started by run_workbench.py. The clipboard is not used.
import { launch, sleep, fs, path } from "./lib.mjs";
import { docxText } from "./docx_text.mjs";
import { sameRows } from "./rows.mjs";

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
  // window.__hold: which of the next requests get their answer only when the test lets it go, one entry per request.
  // window.__gates: the answers held back now. window.__open: requests not answered yet.
  preload: `window.__hold = []; window.__gates = []; window.__open = 0; const f = window.fetch;
    window.fetch = async (...a) => { const hold = window.__hold.shift(); window.__open++;
      try { const r = await f(...a); await r.clone().arrayBuffer(); if (hold) await new Promise((go) => window.__gates.push(go)); return r; }
      catch (e) { window.__lost = [...(window.__lost || []), String(e)]; throw e; } finally { window.__open--; } };`,
});
const guard = async (name, fn) => {
  try { await b.open(url); await fn(); } catch (e) {
    ok(name, false, e.stack);
    // What the page showed at that moment, to tell a fault of the page from one of the test
    console.log("      " + (await b.ev(`JSON.stringify({ at: location.href, lost: window.__lost, open: window.__open, held: window.__gates?.length, focus: document.activeElement?.id,
      now: ["tr-source", "tr-input", "tm-input"].map((id) => document.getElementById(id)?.value.slice(0, 60)),
      shown: ["tr-results", "tm-export-docx", "tm-export-html"].map((id) => document.getElementById(id)?.textContent.trim().slice(0, 160)) })`).catch(String)));
  }
};
const CONVERT = '[onclick="runTranslit()"]';
const WORD = '[onclick*="downloadExport(\'docx\')"]';
const HTML = '[onclick*="downloadExport(\'html\')"]';
/** All answers of the server are in and shown, except those held back. No fixed waiting: the computer may be slow. */
const settled = async () => {
  const all = "window.__open === window.__gates.length";
  do { await b.until(all, 30000); await sleep(150); } while (!(await b.ev(all)));
};
const rawClick = b.click;
b.click = async (sel) => { const hit = await rawClick(sel, 50); await settled(); return hit; };
const hold = (...which) => b.ev(`void (window.__hold = ${JSON.stringify(which)})`);
const release = async () => {
  if (!(await b.ev("window.__gates.length"))) throw new Error("no answer was held back, so this would prove nothing");
  await b.ev("window.__gates.splice(0).forEach((go) => go())");
  await settled();
};
const has = (sel) => b.ev(`!!document.querySelector(${JSON.stringify(sel)})`);
const iast = async () => ((await has("#out-iast")) ? b.txt("#out-iast") : "");
const offered = () => b.ev(`[...document.querySelectorAll("#tr-ask [data-use]")].map((x) => x.dataset.use).join()`);
const ask = async (source, text) => {
  await b.choose("#tr-source", source);
  await b.retype("#tr-input", text);
  await b.click(CONVERT);
};
// A stale button is pressed by script: on the screen it is gone as soon as the text changes.
const keepButton = (sel) => b.ev(`void (window.__old = document.querySelector(${JSON.stringify(sel)}))`);
const pressHeld = async () => { await b.ev(`window.__old.click()`); await settled(); };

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

await guard("width", async () => {
  await ask("iast", "vajｒa ॥");
  ok("第 1 页的全角字母与杖号照平常写法读", (await iast()) === "vajra ||" && (await b.txt("#out-sidd")).endsWith("𑖪𑖕𑖿𑖨 𑗃"), (await iast()) + " " + (await b.txt("#out-sidd")));
  await ask("hk", "maＲi");
  ok("全角的 Ｒ 也照样发问", (await offered()) === "slp1" && (await b.txt("#tr-ask")).includes("maṇi"), await b.txt("#tr-results"));
  await ask("hk", "Darma ziva");
  ok("词首大写的 SLP1 词在 HK 词旁，报混写", (await offered()) === "" && /ziva 像 Harvard-Kyoto.*Darma 像 SLP1/.test(await b.txt("#tr-ask")), await b.txt("#tr-results"));
});

await guard("changed text", async () => {
  await ask("iast", "oM maNipadme hUM");
  await keepButton('#tr-ask [data-use="hk"]');
  await b.retype("#tr-input", "oṃ maṇipadme hūṃ");
  ok("改动原文即撤下旧提示", !(await has("#tr-ask")) && (await b.txt("#tr-results")).includes("请再点"), await b.txt("#tr-results"));
  await pressHeld();
  ok("旧的「按 HK 转写」不再起作用", (await b.val("#tr-source")) === "iast" && (await iast()) === "", await iast());
  await b.click(CONVERT);
  ok("重新转换得到新文字的正确结果", (await iast()) === "oṃ maṇipadme hūṃ", await iast());

  await ask("iast", "hUM");
  await keepButton("#tr-keep");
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
  // HK and SLP1 in the text: no scheme fits all of it, and IAST least of all, whichever scheme was selected at first
  for (const t of ["oṃ\nziva Paw ||", "oṃ\nziva ||\nPaw ||", "oṃ ziva Paw ||", "ziva maRi", "phaT ||\nPaw ||"])
    for (const scheme of ["iast", "hk", "slp1"]) {
      await ask(scheme, t);
      const said = await b.txt("#tr-ask");
      ok(`混有 HK 与 SLP1（${JSON.stringify(t)}），${scheme} 档：没有任何整篇按钮，只可「维持」`, (await offered()) === "" && (await has("#tr-keep"))
        && said.includes("像 Harvard-Kyoto") && said.includes("像 SLP1"), (await offered()) + said);
    }
  await b.click("#tr-keep");
  ok("混写时「维持」仍照所选方式转写", (await has("#out-iast")) && (await b.val("#tr-source")) === "slp1", await b.txt("#tr-results"));
  for (const scheme of ["hk", "slp1"]) {
    await ask(scheme, "oṃ maṇipadme hūṃ\nbodhisattva ||");
    ok(`纯 IAST 文字误选 ${scheme}，仍可一键改回 IAST`, (await offered()) === "iast", await offered());
    await b.click('#tr-ask [data-use="iast"]');
    ok(`从 ${scheme} 改回 IAST 后读对`, (await iast()) === "oṃ maṇipadme hūṃ\nbodhisattva ||" && (await b.val("#tr-source")) === "iast", await iast());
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
  await hold(true, false);
  await b.click(CONVERT);
  await b.retype("#tr-input", "gate gate");
  await b.click(CONVERT);
  ok("新请求先得到结果", (await iast()) === "gate gate", await iast());
  await release();
  ok("晚到的旧回应不盖掉新结果", (await iast()) === "gate gate" && !(await has("#tr-ask")), await b.txt("#tr-results"));
  await b.retype("#tr-input", "oM maNipadme hUM");
  await hold(true);
  await b.click(CONVERT);
  await b.retype("#tr-input", "oṃ maṇipadme hūṃ");
  await release();
  ok("等待期间改过原文，不再就旧原文发问", !(await has("#tr-ask")), await b.txt("#tr-results"));

  // An answer without any question is checked in the same way
  await b.retype("#tr-input", "hrīḥ");
  await hold(true);
  await b.click(CONVERT);
  await b.retype("#tr-input", "prajñā");
  await release();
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
    await hold(true);
    await b.click(`[onclick="${button}"]`);
    await b.retype(input, now);
    await release();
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
  await hold(true, false);
  await b.click('[onclick="loadRuleTable()"]');
  await b.click('[onclick="runTermAudit()"]');
  await b.until(`document.querySelector("#tm-results").textContent.includes("曼荼罗")`);
  const audit = await b.txt("#tm-results");
  await release();
  ok("晚到的规约总表不盖掉后来的审校结果", (await b.txt("#tm-results")) === audit, await b.txt("#tm-results"));
});

await guard("export", async () => {
  await b.click('[onclick*="switchTab(\'term\'"]');
  const save = async (sel) => {
    const before = b.files();
    await b.click(sel);
    const f = await b.newFile(before, 20000);
    await sleep(300);
    return f ? docxText(fs.readFileSync(f)) : "";
  };
  const bodyRows = (text) => text.split("\n").slice(1, -1); // without the title and the end
  const MANI = ["𑖌𑖽 𑖦𑖜𑖰𑖢𑖟𑖿𑖦𑖸 𑖮𑖳𑖽", "ओं मणिपद्मे हूं", "oṃ maṇipadme hūṃ"];
  const PHAT = ["𑖣𑖘𑖿 𑗃", "फट् ॥", "phaṭ ||"];
  await b.retype("#tm-title", "甲");
  await b.retype("#tm-input", "oM maRipadme hUM");
  await b.click(WORD);
  const box = await b.txt("#tm-ask-docx");
  ok("导出前并列两读", box.includes("maṇipadme") && box.includes("maṛipadme") && box.includes("SLP1"), box);
  await keepButton("#tm-anyway-docx");
  await b.retype("#tm-input", "[HK] oM maNipadme hUM");
  ok("改动文稿即撤下旧提示", !(await has("#tm-ask-docx")));
  let before = b.files();
  await pressHeld();
  ok("旧的「照现在的文稿导出」不再起作用", (await b.newFile(before, 1200)) === null);
  const good = await save(WORD);
  ok("改好后导出的正文读对", sameRows(bodyRows(good), MANI), good);
  await b.retype("#tm-title", "乙");
  await b.retype("#tm-input", "kSa hUM");
  before = b.files();
  await b.click(WORD);
  ok("未答复之前不导出", (await has("#tm-anyway-docx")) && (await b.newFile(before, 800)) === null);
  const kept = await save("#tm-anyway-docx");
  ok("文稿未动时「不改」照样导出", sameRows(bodyRows(kept), ["kSa hUM"]), kept);
  await b.retype("#tm-title", "丙"); // a file of the same name would be replaced and not be seen as new
  await b.retype("#tm-input", "[HK] oM maRipadme hUM phaT");
  before = b.files();
  await b.click(WORD);
  ok("[HK] 行里混有 SLP1，导出前指出两个词", /phaT 像 Harvard-Kyoto.*maRipadme 像 SLP1/.test(await b.txt("#tm-ask-docx")) && (await b.newFile(before, 800)) === null, await b.txt("#tm-export-docx"));
  // "As it is" means as it is: the tag decides how a line is read, and an untagged line stays plain text
  const asTagged = await save("#tm-anyway-docx");
  ok("[HK] 行不改照样导出，全行照标签按 HK 读", sameRows(bodyRows(asTagged), ["𑖌𑖽 𑖦𑖆𑖂𑖢𑖟𑖿𑖦𑖸 𑖮𑖳𑖽 𑖣𑖘𑖿", "ओं मऋइपद्मे हूं फट्", "oṃ maṛipadme hūṃ phaṭ"]), asTagged);
  for (const t of ["kSa suKa", "oM maNipadme hUM oM maRipadme hUM"]) {
    await b.retype("#tm-title", "混写" + t.length);
    await b.retype("#tm-input", t);
    await b.click(WORD);
    const plain = await save("#tm-anyway-docx");
    ok(`未标记的混写行（${t}）照样导出，仍是原来的文字`, sameRows(bodyRows(plain), [t]), plain);
  }

  // A line that would come out with Latin letters between the aksharas is never exported without a question
  for (const [t, word] of [["[HK] phaT ||\n\nPaw ||", "phaṭ"], ["[HK] phaT ||\n\n[HK] Paw ||", "phaṭ"], ["oṃ ziva ||", "śiva"], ["[IAST] gaxa ||", "IAST 没有字母 x"],
    ["(Paw) ||", "phaṭ"], ["1. Paw ||", "phaṭ"], ["\u0965 kSa ||", "kṣa"], ["[HK] phaT ||\n\n1. oM maNipadme hUM ||", "maṇipadme"],
    ["[IAST] kSa gaxa ||", "IAST 没有的字母 x 会原样留在梵字里"], ["[HK] oṃ ziva Paw ||", "没有的字母 w 会原样留在梵字里"], ["[HK] maＲi ||", "maṇi"], ["[HK] Darma ॥", "dharma"],
    ["[HK] Darma ziva ||", "请分成两行"], ["[IAST] v\u0430jra ||", "没有字母 \u0430"]]) {
    await b.retype("#tm-title", "残留");
    await b.retype("#tm-input", t);
    before = b.files();
    await b.click(WORD);
    ok(`导出前必先发问（${JSON.stringify(t)}）`, (await b.txt("#tm-ask-docx")).includes(word) && (await b.newFile(before, 600)) === null, await b.txt("#tm-export-docx"));
  }
  await b.retype("#tm-title", "分行改正");
  await b.retype("#tm-input", "[HK] phaT ||\n\n[IAST] phaṭ ||");
  const clean = await save(WORD);
  ok("两行都改正后不再发问，天城体、悉昙各行不夹拉丁字母", sameRows(bodyRows(clean), [...PHAT, ...PHAT]), clean);
  await b.retype("#tm-title", "全角");
  await b.retype("#tm-input", "[IAST] vajｒa ||\n\nｖajra ॥\n\n[ZH] ｖajra ॥");
  const wide = await save(WORD);
  const VAJRA = ["𑖪𑖕𑖿𑖨 𑗃", "वज्र ॥", "vajra ||"];
  ok("全角字母与杖号照平常写法转写，普通文句照原字印", sameRows(bodyRows(wide), [...VAJRA, ...VAJRA, "ｖajra ॥"]), wide);
  await b.retype("#tm-title", "编号与英文");
  await b.retype("#tm-input", "[HK] 1. (phaT) ||\n\nCrystal Palace\n\nPali Text Society");
  const numbered = await save(WORD);
  ok("行首有编号的行照读，英文名不发问、照普通文句排", sameRows(bodyRows(numbered), ["1. (𑖣𑖘𑖿) 𑗃", "१. (फट्) ॥", "1. (phaṭ) ||", "Crystal Palace", "Pali Text Society"]), numbered || (await b.txt("#tm-ask-docx")));

  // The draft is changed while the check, or the file itself, is under way
  for (const [name, held] of [["预检", [true]], ["生成文件", [false, true]]]) {
    await b.retype("#tm-title", "旧稿" + name);
    await b.retype("#tm-input", "oṃ hrīḥ ||");
    before = b.files();
    await hold(...held);
    await b.click(WORD);
    await b.retype("#tm-input", "oṃ prajñā ||");
    await release();
    ok(`${name}期间改稿，旧稿不下载`, (await b.newFile(before, 1200)) === null && (await b.txt("#tm-export-docx")).includes("没有导出"), await b.txt("#tm-export-docx"));
    await b.retype("#tm-title", "新稿" + name);
    const fresh = await save(WORD);
    ok(`${name}期间改稿后再点，导出的是新稿`, sameRows(bodyRows(fresh), ["𑖌𑖽 𑖢𑖿𑖨𑖕𑖿𑖗𑖯 𑗃", "ओं प्रज्ञा ॥", "oṃ prajñā ||"]) && (await b.txt("#tm-export-docx")) === "", fresh);
  }
  // Two exports on their way, the old draft arriving last
  await b.retype("#tm-title", "先点");
  await b.retype("#tm-input", "oṃ hrīḥ ||");
  before = b.files();
  await hold(false, true);
  await b.click(WORD);
  await b.retype("#tm-title", "后点");
  await b.retype("#tm-input", "oṃ prajñā ||");
  await b.click(WORD);
  await b.newFile(before, 20000);
  await release();
  await sleep(1000);
  const names = b.files().filter((f) => !before.includes(f));
  ok("连点两次，只下载后一次的新稿", names.join() === "后点.docx" && docxText(fs.readFileSync(path.join(b.downloads, names[0]))).includes("prajñā"), names.join());
  // Word and HTML of the same draft are both wanted
  await b.retype("#tm-title", "两种格式");
  await b.ev(`window.__saved = []; const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.__saved.push(this.download); return c.call(this); }`);
  await hold(false, true);
  await b.click(WORD);
  await b.click(HTML);
  await release();
  ok("同一文稿先后点两种格式，两个文件都下载", (await b.ev(`window.__saved.sort().join()`)) === "两种格式.docx,两种格式.html", await b.ev(`window.__saved.join()`));
  // Both formats with a question each, the check of the one clicked first answered last: each question keeps its own place,
  // its button gives the format named on it, and a draft changed meanwhile drops both
  const asked = async () => [await has("#tm-anyway-docx"), await has("#tm-anyway-html")].join();
  for (const [one, two, first, second] of [["docx", "html", WORD, HTML], ["html", "docx", HTML, WORD]]) {
    for (const edited of [false, true]) {
      const tag = `${one} 先点、${two} 后点${edited ? "，其间改稿" : "，同一文稿"}`;
      await b.retype("#tm-title", `${one}先${edited ? "改" : "同"}`);
      await b.retype("#tm-input", "kSa hUM");
      await b.ev(`window.__saved = []`);
      await hold(true, false);
      await b.click(first);
      if (edited) await b.retype("#tm-input", "jJa hUM");
      await b.click(second);
      ok(`${tag}：后点的先发问`, await has(`#tm-anyway-${two}`), await asked());
      await keepButton(`#tm-anyway-${two}`);
      await release();
      ok(`${tag}：先点的晚到，不动后点的按钮`, (await b.ev(`document.getElementById("tm-anyway-${two}") === window.__old`)) && (await has(`#tm-anyway-${one}`)) === !edited, await asked());
      ok(`${tag}：改过稿的那一件写明没有导出`, (await b.txt(`#tm-export-${one}`)).includes("没有导出") === edited, await b.txt(`#tm-export-${one}`));
      await b.click(`#tm-anyway-${two}`);
      ok(`${tag}：点哪一种就得哪一种`, (await b.ev(`window.__saved.join()`)) === `${one}先${edited ? "改" : "同"}.${two}`, await b.ev(`window.__saved.join()`));
      if (edited) continue;
      await b.click(`#tm-anyway-${one}`);
      ok(`${tag}：另一种的按钮仍在，照样可得`, (await b.ev(`window.__saved.join()`)).endsWith(`.${one}`), await b.ev(`window.__saved.join()`));
    }
  }
  await b.retype("#tm-input", "kSa hUM");
  await b.click(WORD);
  await b.click(HTML);
  ok("两种格式的提问并列", (await asked()) === "true,true" && (await b.txt("#tm-ask-docx")).includes("Word 文档") && (await b.txt("#tm-ask-html")).includes("离线讲义"), await asked());
  await b.retype("#tm-input", "kSa hUM ||");
  ok("改动文稿，两处提问都撤下", (await asked()) === "false,false", await asked());

  // A question or a failure of the export leaves the audit table alone
  await b.retype("#tm-input", "坛城");
  await b.click('[onclick="runTermAudit()"]');
  // The result has to be there before the text is changed, otherwise it is rightly not shown at all
  ok("审校结果已出", await b.until(`document.querySelector("#tm-results").textContent.includes("曼荼罗")`), await b.txt("#tm-results"));
  const audit = await b.txt("#tm-results");
  await b.retype("#tm-input", "oM maRipadme hUM");
  await b.click(WORD);
  ok("导出的提问不盖掉审校结果", (await has("#tm-ask-docx")) && audit !== "" && (await b.txt("#tm-results")) === audit, await b.txt("#tm-results"));
  await b.choose("#tm-font", "Noto Serif Devanagari");
  ok("网页全程无报错", b.exceptions.length === 0, b.exceptions.join());
});

await b.close();
if (b.misses.length) console.log("clicked again after a miss: " + b.misses.join(" ; "));
console.log(`\n${pass} passed, ${failed.length} failed${failed.length ? ": " + failed.join("; ") : ""}`);
process.exit(failed.length ? 1 : 0);
