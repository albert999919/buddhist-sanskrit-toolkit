// One user action in a fresh browser: node act.mjs <page> <chrome|edge> <copy|image|quick|lecture|font> <text|preset:key> [save-to-dir]
import { launch, sleep, fs, path } from "./lib.mjs";
const [page, browser, what, text, dir] = process.argv.slice(2);
const b = await launch({ browser, port: 9396 });
await b.open(page);
if (text.startsWith("preset:")) await b.click(`[onclick*="'${text.slice(7)}'"]`);
else await b.retype("#tr-input", text.replace(/\\n/g, "\n"));
const before = b.files();
if (what === "copy") await b.click('[onclick*="copySiddhamForWord("]');
if (what === "image") {
  await b.click('[onclick*="openImageCardDrawer("]', 1200);
  await b.click('[onclick*="copySiddhamPng("]', 1500);
}
if (what === "quick") await b.click('[onclick*="exportQuickSingleDocx("]');
if (what === "lecture") {
  await b.click('[data-tab="lecture"]');
  await b.click('[onclick*="exportLectureDocx("]');
}
if (dir) {
  const f = await b.newFile(before);
  await sleep(300);
  fs.copyFileSync(f, path.join(dir, `${browser}_${what}.docx`));
  console.log(path.basename(f));
} else console.log(await b.txt("#act-notice"), await b.txt("#card-notice"));
await b.close();
