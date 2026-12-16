// Drives an installed Chromium-family browser through the DevTools protocol. No npm packages needed.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export { sleep, fs, path };

export const BROWSERS = {
  chrome: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  edge: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
};

export async function launch({ browser = "chrome", port = 9391, preload = "", width = 1280, height = 1000 } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "bst_browser_"));
  const downloads = path.join(home, "downloads");
  fs.mkdirSync(downloads);
  const child = spawn(
    BROWSERS[browser],
    [`--user-data-dir=${path.join(home, "profile")}`, `--remote-debugging-port=${port}`, "--no-first-run",
      "--no-default-browser-check", "--disable-component-update",
      // Even an empty profile comes with extensions of the maker, whose errors would be taken for those of the page.
      "--disable-extensions",
      // Without these a window that happens to be covered by another one gets its timers slowed to once a second.
      "--disable-backgrounding-occluded-windows", "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
      // BST_HEADLESS=1 runs without a window, for machines without a screen or with somebody at work, who may minimize it.
      ...(process.env.BST_HEADLESS ? ["--headless=new"] : []),
      `--window-size=${width},${height}`, "about:blank"],
    { stdio: "ignore" }
  );
  let target;
  const patience = Date.now() + 60000; // the first start on a fresh computer is slow
  while (!target && Date.now() < patience) {
    await sleep(250);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === "page");
    } catch { /* not up yet */ }
  }
  if (!target) throw new Error(`${browser} did not start within a minute`);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const waiting = {};
  const requests = [];
  const exceptions = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) waiting[d.id]?.(d);
    else if (d.method === "Network.requestWillBeSent") requests.push(d.params.request.url);
    else if (d.method === "Runtime.exceptionThrown")
      exceptions.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
  };
  const send = (method, params = {}) =>
    new Promise((r) => {
      waiting[++id] = r;
      ws.send(JSON.stringify({ id, method, params }));
    });
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || "evaluate failed");
    return r.result?.result?.value;
  };
  await send("Network.enable");
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  if (preload) await send("Page.addScriptToEvaluateOnNewDocument", { source: preload });

  // The page gets no extra permission. Tests call this only to read the clipboard back.
  const allowClipboardRead = () => send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });

  const open = async (page) => {
    await send("Page.navigate", { url: /^https?:/.test(page) ? page : pathToFileURL(page).href });
    await sleep(1300);
    if (!(await until(`document.readyState === "complete"`, 30000))) throw new Error("the page did not load: " + page);
    await send("Page.bringToFront");
  };
  const clickAt = async (x, y, count = 1) => {
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: count });
  };
  const misses = [];
  /**
   * Real mouse click on the first visible element that matches. Returns false when there is none. On a busy computer the click
   * may arrive late, so it is waited for. One that never arrives is listed in `misses` and made again; one that did is not.
   * In a text box Edge does not always send "click" after the button comes up, though the box has the focus.
   */
  const click = async (selector, wait = 500) => {
    for (let i = 0; i < 3; i++) {
      const box = await ev(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.getClientRects().length);
        if (!e) return null; e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getBoundingClientRect();
        window.__landed = e.disabled; e.addEventListener(e.matches("textarea, input") ? "mouseup" : "click", () => { window.__landed = true; }, { capture: true, once: true });
        return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      if (!box) return false;
      await sleep(120);
      await clickAt(box[0], box[1]);
      if (await until("window.__landed !== false", 3000)) {
        await sleep(wait);
        return true;
      }
      misses.push(selector + " <- " + (await ev(`((e) => (e ? e.outerHTML.slice(0, 80) : "nothing"))(document.elementFromPoint(${box}))`)));
    }
    throw new Error("the mouse never reached its target: " + misses.at(-1));
  };
  const type = (text) => send("Input.insertText", { text });
  /** Select everything in a text box with the mouse and keyboard, then type over it. */
  const retype = async (selector, text) => {
    await click(selector, 60);
    await ev(`document.querySelector(${JSON.stringify(selector)}).select()`);
    if (text) await type(text);
    else for (const t of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
    if (!(await until(`document.querySelector(${JSON.stringify(selector)}).value === ${JSON.stringify(text)}`, 3000))) misses.push("typing into " + selector);
    await sleep(150);
  };
  const choose = (selector, value) =>
    ev(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  const val = (selector) => ev(`document.querySelector(${JSON.stringify(selector)}).value`);
  const txt = (selector) => ev(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  /** Wait until an expression in the page holds. Returns false when it still does not after `ms`. */
  const until = async (expr, ms = 8000) => {
    for (let t = 0; t < ms; t += 100) {
      if (await ev(`!!(${expr})`)) return true;
      await sleep(100);
    }
    return false;
  };
  // Only what this page can produce; a fresh Chrome profile also drops its own component packages here.
  const files = () => fs.readdirSync(downloads).filter((f) => /\.(png|docx|ttf)$/.test(f));
  const newFile = async (before, ms = 4000) => {
    for (let t = 0; t < ms; t += 200) {
      const n = files().filter((f) => !before.includes(f));
      if (n.length) return path.join(downloads, n[0]);
      await sleep(200);
    }
    return null;
  };
  const shot = async (file, params = {}) => {
    const s = await send("Page.captureScreenshot", { format: "png", ...params });
    fs.writeFileSync(file, Buffer.from(s.result.data, "base64"));
  };
  const close = async () => {
    await Promise.race([send("Browser.close"), sleep(1500)]);
    await sleep(800);
    try { child.kill(); } catch { /* gone */ }
    try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still locked: leave it in temp */ }
  };
  return { send, ev, allowClipboardRead, open, click, type, retype, choose, val, txt, until, files, newFile, shot, close, requests, exceptions, misses, downloads };
}
