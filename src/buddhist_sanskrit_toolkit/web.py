"""Zero-dependency local scholarly web workbench for Buddhist Sanskrit Toolkit."""

from __future__ import annotations

from collections import Counter
from dataclasses import asdict
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import tempfile
import webbrowser

from .exporter import FONT_DEVA, export_docx, export_html, find_collation_conflicts
from .linter import fix_iast, lint_iast
from .meter import analyze_verse
from .scheme_check import SchemeConflict, describe_conflicts, find_scheme_conflicts, first_evidence, has_iast_letters
from .terminology import audit_terminology, load_terminology
from .translit import ROMAN_SCHEMES, SUPPORTED_SCRIPTS, convert_script, normalize_roman_width

MAX_BODY_BYTES = 1_048_576  # 1 MiB request payload ceiling
MAX_RESULT_ITEMS = 500
MAX_SHOWN_CONFLICTS = 8
ALLOWED_LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "[::1]"})


def _parse_bool(value: object, default: bool = False) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        low = value.strip().lower()
        if low in ("true", "1", "yes", "on"):
            return True
        if low in ("false", "0", "no", "off", ""):
            return False
    raise ValueError(f"Invalid boolean parameter value: {value!r}")


WORKBENCH_HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>梵典津梁 · Buddhist Sanskrit Toolkit</title>
<style>
  :root {
    --bg: #F8F5EE;
    --card: #FFFFFF;
    --ink: #1F2328;
    --muted: #5C636E;
    --primary: #1B365D;
    --accent: #7D4E2D;
    --border: #DFD7C8;
    --err: #B42318;
    --warn: #B54708;
    --ok: #067647;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--ink);
    font-family: "Times New Roman", "SimSun", "Songti SC", serif;
    line-height: 1.65;
  }
  header {
    background: var(--primary);
    color: #FDFBF7;
    padding: 1.15rem 2rem;
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 3px solid #C8B89A;
  }
  header h1 {
    margin: 0;
    font-size: 1.38rem;
    font-weight: 700;
    letter-spacing: 0.03em;
  }
  header .sub {
    font-size: 0.92rem;
    opacity: 0.88;
  }
  main {
    max-width: 1120px;
    margin: 1.5rem auto 3rem;
    padding: 0 1.25rem;
  }
  .tabs {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-bottom: 1.2rem;
  }
  .tab-btn {
    padding: 0.55rem 1.1rem;
    border: 1px solid var(--border);
    background: #EFEAE0;
    color: var(--ink);
    border-radius: 5px;
    cursor: pointer;
    font-size: 0.98rem;
    font-family: inherit;
  }
  .tab-btn.active {
    background: var(--primary);
    color: #FFFFFF;
    border-color: var(--primary);
  }
  .panel {
    display: none;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 1.4rem;
    box-shadow: 0 2px 6px rgba(0,0,0,0.03);
  }
  .panel.active { display: block; }
  textarea {
    width: 100%;
    min-height: 145px;
    padding: 0.75rem;
    font-size: 1.04rem;
    font-family: "Times New Roman", "SimSun", serif;
    border: 1px solid var(--border);
    border-radius: 5px;
    background: #FCFBF9;
    resize: vertical;
  }
  .controls {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    flex-wrap: wrap;
    margin: 0.85rem 0;
  }
  select, input[type="text"] {
    padding: 0.42rem 0.65rem;
    font-size: 0.96rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    font-family: inherit;
  }
  button.action {
    padding: 0.48rem 1.1rem;
    background: var(--primary);
    color: #FFF;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-size: 0.96rem;
    font-family: inherit;
  }
  button.accent-btn {
    background: var(--accent);
  }
  .result-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 0.8rem;
    margin-top: 1rem;
  }
  .box {
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.8rem 1rem;
    background: #FAF8F4;
  }
  .box.err-box {
    border-color: var(--err);
    color: var(--err);
    background: #FEF3F2;
  }
  .box-label {
    font-size: 0.86rem;
    color: var(--muted);
    margin-bottom: 0.25rem;
    font-weight: 700;
  }
  .siddham-out {
    font-family: "Noto Sans Siddham", sans-serif;
    font-size: 1.5rem;
    color: #3B2314;
    word-break: break-word;
    white-space: pre-wrap;
  }
  .deva-out {
    font-family: "Noto Serif Devanagari", "Nirmala UI", serif;
    font-size: 1.25rem;
    color: #4A3728;
    white-space: pre-wrap;
  }
  .mono-out {
    font-family: "Times New Roman", monospace;
    font-size: 1.08rem;
    white-space: pre-wrap;
  }
  .badge {
    display: inline-block;
    padding: 0.12rem 0.5rem;
    border-radius: 4px;
    font-size: 0.82rem;
    font-weight: 700;
    color: #FFF;
    margin-right: 0.45rem;
  }
  .badge.error { background: var(--err); }
  .badge.warning { background: var(--warn); }
  .badge.info { background: var(--primary); }
  .badge.ok { background: var(--ok); }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 0.8rem;
    font-size: 0.95rem;
  }
  th, td {
    border: 1px solid var(--border);
    padding: 0.5rem 0.65rem;
    text-align: left;
    vertical-align: top;
  }
  th { background: #F1ECE1; }
  .iast-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.32rem;
    background: #FBF7EE;
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.55rem 0.75rem;
    margin-bottom: 0.75rem;
  }
  .iast-bar-lbl {
    font-size: 0.84rem;
    color: var(--muted);
    font-weight: 700;
    margin-right: 0.3rem;
  }
  .key-btn {
    border: 1px solid #D5C7AE;
    background: #FFFDF8;
    color: var(--ink);
    font-family: "Times New Roman", serif;
    font-size: 1.02rem;
    min-width: 2rem;
    padding: 0.18rem 0.45rem;
    border-radius: 5px;
    cursor: pointer;
    line-height: 1.3;
  }
  .key-btn:hover { background: #F2E8D5; border-color: var(--primary); color: var(--primary); }
  .preset-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    margin-bottom: 0.65rem;
    font-size: 0.88rem;
  }
  .preset-btn {
    border: 1px solid #CBB99B;
    background: #FFF9EE;
    color: var(--primary);
    padding: 0.25rem 0.65rem;
    border-radius: 999px;
    cursor: pointer;
    font-size: 0.84rem;
  }
  .preset-btn:hover { background: var(--primary); color: #FFF; }
  details.hk-help {
    background: #F7FAF8;
    border: 1px solid #C7DCD0;
    border-radius: 8px;
    padding: 0.5rem 0.8rem;
    margin-bottom: 0.8rem;
    font-size: 0.88rem;
  }
  details.hk-help summary {
    cursor: pointer;
    font-weight: 700;
    color: #1F6143;
  }
  .hk-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem;
    margin-top: 0.5rem;
    font-family: "Times New Roman", monospace;
  }
  .hk-chip {
    background: #FFF;
    border: 1px solid #D4E4DA;
    border-radius: 5px;
    padding: 0.15rem 0.45rem;
    font-size: 0.88rem;
  }
  .box-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.3rem;
  }
  .copy-btn {
    border: 1px solid #D5C7AE;
    background: #FFFDF8;
    color: var(--muted);
    font-size: 0.78rem;
    padding: 0.15rem 0.55rem;
    border-radius: 5px;
    cursor: pointer;
  }
  .copy-btn:hover { border-color: var(--primary); color: var(--primary); }
  .copy-btn + .copy-btn { margin-left: 0.35rem; }
  .copy-note { font-size: 0.84rem; color: var(--muted); margin-top: 0.35rem; }
  .ask-box { border-color: #F79009; background: #FFFAEB; }
  .stale > :not(.stale-note) { opacity: 0.45; }
  .stale-note { margin-bottom: 0.75rem; }
  .copy-btn:disabled { cursor: not-allowed; }
  .copy-note .mono-out { font-size: inherit; }
  .ask-box ul { margin: 0.4rem 0; padding-left: 1.3rem; }
</style>
</head>
<body>
<header>
  <div>
    <h1>梵典津梁 · Buddhist Sanskrit Toolkit</h1>
    <div class="sub">梵文五系与悉昙互转 · IAST 校订审校 · 佛典偈颂测律 · 唐宋译名规约与多字体 Word 排版（纯本地离线运行）</div>
  </div>
</header>
<main>
  <div class="tabs">
    <button class="tab-btn active" onclick="switchTab('translit', this)">1. 梵文与悉昙五系互转</button>
    <button class="tab-btn" onclick="switchTab('lint', this)">2. IAST 学术校订审校</button>
    <button class="tab-btn" onclick="switchTab('meter', this)">3. 佛典偈颂测律</button>
    <button class="tab-btn" onclick="switchTab('term', this)">4. 唐宋译名规约与多字体导出</button>
  </div>

  <!-- Shared IAST Diacritic Keypad & HK Quick Reference -->
  <div class="iast-bar" role="toolbar" aria-label="IAST 特殊字符快捷输入">
    <span class="iast-bar-lbl">点按插入 IAST 字母：</span>
    <button type="button" class="key-btn" onclick="insertAtCaret('ā')">ā</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ī')">ī</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ū')">ū</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ṛ')">ṛ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ṝ')">ṝ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ḷ')">ḷ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ṅ')">ṅ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ñ')">ñ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ṭ')">ṭ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ḍ')">ḍ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ṇ')">ṇ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ś')">ś</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ṣ')">ṣ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ṃ')">ṃ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('ḥ')">ḥ</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('m̐')">m̐</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('|')">|</button>
    <button type="button" class="key-btn" onclick="insertAtCaret('||')">||</button>
  </div>

  <details class="hk-help">
    <summary>不会打带横杠圆点的字母？点此展开「普通英文键盘 (HK) 速查表」</summary>
    <div style="margin-top:0.4rem;color:#2E4A3B;">
      无需安装任何输入法：在下方把源文字切换为 <b>Harvard-Kyoto (HK)</b>，直接敲普通英文字母即可一键变出 IAST、悉昙体与天城体：
    </div>
    <div class="hk-grid">
      <span class="hk-chip"><b>A</b> → ā</span>
      <span class="hk-chip"><b>I</b> → ī</span>
      <span class="hk-chip"><b>U</b> → ū</span>
      <span class="hk-chip"><b>R</b> → ṛ</span>
      <span class="hk-chip"><b>M</b> → ṃ</span>
      <span class="hk-chip"><b>H</b> → ḥ</span>
      <span class="hk-chip"><b>T</b> → ṭ</span>
      <span class="hk-chip"><b>D</b> → ḍ</span>
      <span class="hk-chip"><b>N</b> → ṇ</span>
      <span class="hk-chip"><b>z</b> → ś</span>
      <span class="hk-chip"><b>S</b> → ṣ</span>
      <span class="hk-chip"><b>G</b> → ṅ</span>
      <span class="hk-chip"><b>J</b> → ñ</span>
    </div>
    <div style="margin-top:0.5rem;">
      <button type="button" class="preset-btn" onclick="tryHkDemo()">一键切换 HK 模式试敲：a vi ra hUM khaM ||</button>
    </div>
  </details>

  <!-- Tab 1: Transliteration -->
  <section id="tab-translit" class="panel active">
    <div class="preset-bar">
      <span class="iast-bar-lbl">常用真言一键试手：</span>
      <button type="button" class="preset-btn" onclick="loadMantraPreset('avira')">毘卢遮那五字真言</button>
      <button type="button" class="preset-btn" onclick="loadMantraPreset('light')">光明真言</button>
      <button type="button" class="preset-btn" onclick="loadMantraPreset('mani')">六字大明</button>
      <button type="button" class="preset-btn" onclick="loadMantraPreset('hrdaya')">心经真言</button>
    </div>
    <textarea id="tr-input">namo bhagavatyai āryaprajñāpāramitāyai || tadyathā gate gate pāragate pārasaṃgate bodhi svāhā ||</textarea>
    <div class="controls">
      <label>输入源文字 / Source:
        <select id="tr-source">
          <option value="iast" selected>IAST (国际梵文罗马转写)</option>
          <option value="devanagari">Devanāgarī (天城体)</option>
          <option value="siddham">Siddham (Unicode 悉昙体)</option>
          <option value="hk">Harvard-Kyoto (HK)</option>
          <option value="slp1">SLP1 (科隆词典标准)</option>
        </select>
      </label>
      <label><input type="checkbox" id="tr-sign" checked> 悉昙冠首加吉祥符 (𑗁)</label>
      <label title="前一个词以辅音收尾时，悉昙里去掉空格，与后一个字合成一字；元音、ṃ、ḥ 收尾处空格照旧。取消勾选即与旧版相同。"><input type="checkbox" id="tr-join" checked> 空格处自动连写</label>
      <button class="action" onclick="runTranslit()">立即转换 / Convert All</button>
    </div>
    <div id="tr-results" class="result-grid"></div>
  </section>

  <!-- Tab 2: IAST Linter -->
  <section id="tab-lint" class="panel">
    <textarea id="lt-input">evaṁ śrutaṃ｜bhagavān āha |
buddham śaraṇam gacchāmi | dharmaṃ āryaṃ | oṃ āḥ hūṃ ||</textarea>
    <div class="controls">
      <label><input type="checkbox" id="lt-bija" checked> 豁免真言种子字尾音</label>
      <label><input type="checkbox" id="lt-sandhi"> 修复时同步改写尾音连声 (-m/-ṃ)</label>
      <label><input type="checkbox" id="lt-case"> 修复时同步小写化复合词中段</label>
      <button class="action" onclick="runLint(false)">审校检测 / Audit IAST</button>
      <button class="action accent-btn" onclick="runLint(true)">审校并生成修复稿 / Audit & Fix</button>
    </div>
    <div id="lt-results"></div>
  </section>

  <!-- Tab 3: Meter Analyzer -->
  <section id="tab-meter" class="panel">
    <textarea id="mt-input">tārakā timiraṃ dīpo māyāvaśyāya budbudam |
svapnaṃ ca vidyud abhraṃ ca evaṃ draṣṭavya saṃskṛtam ||</textarea>
    <div class="controls">
      <label>输入文字体系:
        <select id="mt-script">
          <option value="iast" selected>IAST</option>
          <option value="devanagari">Devanāgarī</option>
          <option value="siddham">Siddham</option>
          <option value="hk">Harvard-Kyoto</option>
          <option value="slp1">SLP1</option>
        </select>
      </label>
      <label><input type="checkbox" id="mt-bhs"> 佛教混合梵语宽容模式 (BHS Mode)</label>
      <button class="action" onclick="runMeter()">测律检验 / Analyze Chandas</button>
    </div>
    <div id="mt-results"></div>
  </section>

  <!-- Tab 4: Tang-Song Terminology & Docx Export -->
  <section id="tab-term" class="panel">
    <textarea id="tm-input"># 审校测试样句（Synthetic Audit Sample）

namo bhagavate vajrasattvāya | oṃ vajrācārya mahāmudrāṃ maṇḍale darśaya svāhā ||
嗡！出有坏金刚勇识告金刚上师言：于坛城中结大手印，修火供，礼敬度母与空行母。
> 注：本段为人工构造之审校测试例句，点击下方按钮即可对照大正藏唐宋译经文证核查名相，或导出多字体绑定的 Word 文档。</textarea>
    <div class="controls">
      <input type="text" id="tm-title" value="梵汉佛典对勘译稿" placeholder="导出文档标题">
      <label><input type="checkbox" id="tm-deva" checked> 自动配天城体轨</label>
      <label><input type="checkbox" id="tm-sidd" checked> 自动配悉昙体轨</label>
      <label title="前一个词以辅音收尾时，悉昙里去掉空格，与后一个字合成一字；元音、ṃ、ḥ 收尾处空格照旧。取消勾选即与旧版相同。"><input type="checkbox" id="tm-join" checked> 悉昙空格处自动连写</label>
      <label>Word 天城体字体:
        <select id="tm-font">
          <option value="Nirmala UI" selected>Nirmala UI（Windows 自带）</option>
          <option value="Noto Serif Devanagari">Noto Serif Devanagari（须另装）</option>
        </select>
      </label>
      <button class="action" onclick="runTermAudit()">唐宋译名审校 / Audit Terminology</button>
      <button class="action accent-btn" onclick="downloadExport('docx')">导出多字体 Word (.docx)</button>
      <button class="action accent-btn" onclick="downloadExport('html')">导出离线讲义 (.html)</button>
      <button class="tab-btn" onclick="loadRuleTable()">查看内置唐宋译名规约总表</button>
    </div>
    <div id="tm-export-docx"></div>
    <div id="tm-export-html" style="margin-top:12px"></div>
    <div id="tm-results"></div>
  </section>
</main>

<script>
function esc(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function renderError(elId, msg) {
  put(elId, `<div class="box err-box"><b>请求错误：</b>${esc(msg)}</div>`);
}
function switchTab(name, btn) {
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('tab-' + name).classList.add('active');
  btn.classList.add('active');
}
function insertAtCaret(ch) {
  const activePanel = document.querySelector('.panel.active');
  const ta = activePanel ? activePanel.querySelector('textarea') : document.getElementById('tr-input');
  if (!ta) return;
  const s = ta.selectionStart ?? ta.value.length;
  const e = ta.selectionEnd ?? ta.value.length;
  ta.value = ta.value.slice(0, s) + ch + ta.value.slice(e);
  ta.focus();
  ta.setSelectionRange(s + ch.length, s + ch.length);
  ta.dispatchEvent(new Event('input', {bubbles: true}));
}
const MANTRA_PRESETS = {
  avira: 'a vi ra hūṃ khaṃ ||',
  light: 'oṃ amogha vairocana mahāmudrā maṇipadma jvala pravarttaya hūṃ ||',
  mani: 'oṃ maṇipadme hūṃ ||',
  hrdaya: 'namo bhagavatyai āryaprajñāpāramitāyai ||\ntadyathā gate gate pāragate pārasaṃgate bodhi svāhā ||'
};
function loadMantraPreset(key) {
  const ta = document.getElementById('tr-input');
  const sel = document.getElementById('tr-source');
  if (ta && MANTRA_PRESETS[key]) {
    sel.value = 'iast';
    ta.value = MANTRA_PRESETS[key];
    runTranslit();
  }
}
function tryHkDemo() {
  const tabBtns = document.querySelectorAll('.tabs .tab-btn');
  if (tabBtns.length) switchTab('translit', tabBtns[0]);
  document.getElementById('tr-source').value = 'hk';
  document.getElementById('tr-input').value = 'a vi ra hUM khaM ||';
  runTranslit();
}
function flashButton(btn, label) {
  if (btn.dataset.label === undefined) btn.dataset.label = btn.textContent;
  btn.textContent = label;
  clearTimeout(btn.flashTimer);
  btn.flashTimer = setTimeout(() => { btn.textContent = btn.dataset.label; }, 1800);
}
function selectForManualCopy(btn, el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  flashButton(btn, '未能自动复制，文字已选中，请按 Ctrl+C');
}
async function copyCardText(btn, targetId) {
  const el = document.getElementById(targetId);
  if (!el || !isFresh('tr-results')) return;
  try {
    await navigator.clipboard.writeText(el.textContent || '');
    flashButton(btn, '已复制');
  } catch (_err) {
    selectForManualCopy(btn, el);
  }
}
// Word gives plain Siddham text a fallback font that cannot stack conjuncts, so the font has to travel with the text.
// Inline spans and <br> keep a paste inside the current paragraph. No lang attribute: with lang="sa-IN" Word ignores
// the font name.
function siddhamForWord(text) {
  return text.split(/\r\n|\r|\n/).map(line =>
    line.split(/([\u{11580}-\u{115FF}][\u{11580}-\u{115FF}\s\u200C\u200D]*)/u).map((part, i) =>
      i % 2 ? `<span style="font-family:'Noto Sans Siddham';font-size:16pt">${esc(part)}</span>` : esc(part)
    ).join('')
  ).join('<br>');
}
function copyThroughEvent(plain, html) {
  const host = document.createElement('span');
  host.textContent = 'x';
  host.style.cssText = 'position:fixed;left:-9999px;top:0;white-space:pre;';
  document.body.appendChild(host);
  const range = document.createRange();
  range.selectNodeContents(host);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  let written = false;
  const onCopy = (e) => {
    if (!e.clipboardData) return;
    e.clipboardData.setData('text/plain', plain);
    e.clipboardData.setData('text/html', html);
    e.preventDefault();
    e.stopImmediatePropagation();
    written = true;
  };
  document.addEventListener('copy', onCopy, true);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (_err) { ok = false; }
  document.removeEventListener('copy', onCopy, true);
  sel.removeAllRanges();
  host.remove();
  return ok && written;
}
function copySiddhamForWord(btn) {
  const el = document.getElementById('out-sidd');
  if (!el || !isFresh('tr-results')) return;
  const txt = el.textContent || '';
  if (copyThroughEvent(txt, siddhamForWord(txt))) flashButton(btn, '已复制，可到 Word 里粘贴');
  else selectForManualCopy(btn, el);
}
const SCHEME_NAMES = {iast: 'IAST', hk: 'Harvard-Kyoto (HK)', slp1: 'SLP1'};
const mono = text => `<span class="mono-out">${esc(text)}</span>`;
function conflictList(conflicts, total) {
  const more = total > conflicts.length ? `<li>另有 ${total - conflicts.length} 行</li>` : '';
  const reading = (c, [scheme, text]) => {
    const left = c.unread.filter(u => u[0] === scheme).map(u => u[1]).join('');
    return `<br>按 ${SCHEME_NAMES[scheme]} 读作 ${mono(text)}` + (left ? `（这种写法没有字母 ${esc(left)}，会原样留下）` : '');
  };
  const mixed = c => c.mixed.length ? '<br><b>这一行混有两种写法：</b>'
    + c.mixed.map(([scheme, word, read]) => `${mono(word)} 像 ${SCHEME_NAMES[scheme]}，读 ${mono(read)}`).join('；') + '。请分成两行。' : '';
  const leftover = c => c.readings.length ? '' : `<br>${SCHEME_NAMES[c.unread[0][0]]} 没有字母 ${esc(c.unread[0][1])}，会原样留在梵字里。`;
  const stays = c => c.left ? `<br>照现在这样排，${SCHEME_NAMES[c.selected]} 没有的字母 ${esc(c.left)} 会原样留在梵字里。` : '';
  return '<ul>' + conflicts.map(c =>
    `<li>第 ${c.line} 行：${mono(c.text)}（${c.tokens.map(esc).join('、')}）` + leftover(c)
    + c.readings.filter(r => r[0] !== 'iast').map(r => reading(c, r)).join('') + mixed(c) + stays(c) + '</li>'
  ).join('') + more + '</ul>';
}
// An answer of the server belongs to the text and settings it was asked about. Every request therefore keeps a
// snapshot, and its answer is shown only if nothing has changed since, by whatever route, and no later request of the
// same kind has taken its place.
const sameState = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const latest = {};
function startTask(kind, state) {
  const asked = state();
  const id = latest[kind] = (latest[kind] || 0) + 1;
  return {asked, isLatest: () => id === latest[kind], isCurrent: () => sameState(asked, state())};
}
/** True if the answer may be shown in `elId`. If the text has changed meanwhile, the hint is shown there instead. */
function mayShow(task, elId, hint = '文字或设置已改动，这次的结果没有显示。请再点一次按钮。') {
  if (!task.isLatest()) return false;
  if (task.isCurrent()) return true;
  put(elId, `<div class="box">${hint}</div>`);
  return false;
}
// The results on the screen are tied to their task as well. If the text is changed afterwards they are greyed out and
// cannot be copied; they come back if it is put back.
const shown = {};
const STALE = '文字或设置已改动，下面还是改动前的结果。请再点一次按钮。';
function put(elId, html, task = null, note = STALE) {
  document.getElementById(elId).innerHTML = (task ? `<div class="box ask-box stale-note" hidden>${note}</div>` : '') + html;
  shown[elId] = task;
  isFresh(elId);
}
function isFresh(elId) {
  const el = document.getElementById(elId);
  const fresh = !shown[elId] || shown[elId].isCurrent();
  el.classList.toggle('stale', !fresh);
  el.querySelectorAll('.stale-note').forEach(n => { n.hidden = fresh; });
  el.querySelectorAll('.copy-btn').forEach(b => { b.disabled = !fresh; });
  return fresh;
}
const trState = () => ({
  text: document.getElementById('tr-input').value,
  source: document.getElementById('tr-source').value,
  sign: document.getElementById('tr-sign').checked,
  join: document.getElementById('tr-join').checked
});
const tmState = fmt => ({
  text: document.getElementById('tm-input').value,
  title: document.getElementById('tm-title').value,
  deva: document.getElementById('tm-deva').checked,
  sidd: document.getElementById('tm-sidd').checked,
  join: document.getElementById('tm-join').checked,
  font: document.getElementById('tm-font').value,
  fmt
});
function dropQuestion(id, hint) {
  const ask = document.getElementById(id);
  if (ask) ask.outerHTML = `<div class="box">${hint}</div>`;
}
const TR_CHANGED = '原文或设置已改动，请再点「立即转换」。';
const FORMAT_NAMES = {docx: 'Word 文档', html: '离线讲义'};
const tmChanged = fmt => `文稿或设置已改动，${FORMAT_NAMES[fmt]}没有导出。请再点导出按钮。`;
const dropTranslitQuestion = () => dropQuestion('tr-ask', TR_CHANGED);
const dropExportQuestions = () => Object.keys(FORMAT_NAMES).forEach(fmt => dropQuestion('tm-ask-' + fmt, tmChanged(fmt)));
function askAboutScheme(data, asked) {
  const picked = asked.source;
  const usable = data.schemes.filter(s => s.fits_all).map(s => s.scheme);
  const names = data.schemes.map(s => SCHEME_NAMES[s.scheme]).join(' 或 ');
  const at = data.mixed.map(m => `第 ${m.line} 行的 ${mono(m.word)} 像 ${SCHEME_NAMES[m.scheme]}`).join('，');
  const note = usable.length < data.schemes.length
    ? `这份文字里混有两种写法${at && '：' + at}，整篇改选哪一种都会读错。请把它们分开，每次转写一种。若确是同一种写法，请在上面的「输入源文字」里直接选定，再点「维持」。`
    : usable.length > 1 ? '这两种写法里同一个字母读音不同，请照上面的读音选。' : '';
  put('tr-results', `<div class="box ask-box" id="tr-ask">
    <b>请先核对输入源文字。</b>现在选的是 ${SCHEME_NAMES[picked]}，下面各行的写法像 ${names}：
    ${conflictList(data.conflicts, data.conflict_total)}
    ${usable.map(s => `<button type="button" class="action" data-use="${s}">全文按 ${SCHEME_NAMES[s]} 转写</button>`).join(' ')}
    <button type="button" class="action accent-btn" id="tr-keep">维持 ${SCHEME_NAMES[picked]}，照样转写</button>
    <div class="copy-note">${note}</div></div>`);
  document.querySelectorAll('#tr-ask [data-use]').forEach(btn => {
    btn.onclick = () => {
      if (!sameState(asked, trState())) { dropTranslitQuestion(); return; }
      document.getElementById('tr-source').value = btn.dataset.use;
      runTranslit();
    };
  });
  document.getElementById('tr-keep').onclick = () => {
    if (sameState(asked, trState())) runTranslit(asked); else dropTranslitQuestion();
  };
}
async function postJSON(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || ('HTTP ' + res.status));
  }
  return data;
}
async function runTranslit(keep = null) {
  const task = startTask('translit', trState);
  const now = task.asked;
  try {
    const data = await postJSON('/api/translit', {text: now.text, source: now.source, prepend_siddham_sign: now.sign, join_spaces: now.join});
    if (!mayShow(task, 'tr-results', TR_CHANGED)) return;
    if (data.conflict_total && !(keep && sameState(keep, now))) { askAboutScheme(data, now); return; }
    put('tr-results', `
      <div class="box"><div class="box-head"><div class="box-label">Unicode 悉昙体 (Siddham U+11580)</div><div><button type="button" class="copy-btn" onclick="copySiddhamForWord(this)">复制到 Word</button><button type="button" class="copy-btn" onclick="copyCardText(this, 'out-sidd')">只复制文字</button></div></div><div id="out-sidd" class="siddham-out">${esc(data.siddham)}</div><div class="copy-note">贴进 Word 之前，请先在本机安装 Noto Sans Siddham 字体。</div></div>
      <div class="box"><div class="box-head"><div class="box-label">天城体 (Devanāgarī)</div><button type="button" class="copy-btn" onclick="copyCardText(this, 'out-deva')">复制</button></div><div id="out-deva" class="deva-out">${esc(data.devanagari)}</div></div>
      <div class="box"><div class="box-head"><div class="box-label">标准 IAST</div><button type="button" class="copy-btn" onclick="copyCardText(this, 'out-iast')">复制</button></div><div id="out-iast" class="mono-out">${esc(data.iast)}</div></div>
      <div class="box"><div class="box-head"><div class="box-label">Harvard-Kyoto (HK)</div><button type="button" class="copy-btn" onclick="copyCardText(this, 'out-hk')">复制</button></div><div id="out-hk" class="mono-out">${esc(data.hk)}</div></div>
      <div class="box"><div class="box-head"><div class="box-label">SLP1 (Cologne Lexicon)</div><button type="button" class="copy-btn" onclick="copyCardText(this, 'out-slp1')">复制</button></div><div id="out-slp1" class="mono-out">${esc(data.slp1)}</div></div>
    `, task, '原文或设置已改动，下面还是改动前的结果，暂不能复制。请再点「立即转换」。');
  } catch (e) { if (mayShow(task, 'tr-results', TR_CHANGED)) renderError('tr-results', e.message); }
}
async function runLint(applyFix) {
  const task = startTask('lint', () => ({
    text: document.getElementById('lt-input').value,
    exempt_mantra_bija: document.getElementById('lt-bija').checked,
    fix_sandhi: document.getElementById('lt-sandhi').checked,
    lowercase_compounds: document.getElementById('lt-case').checked
  }));
  try {
    const data = await postJSON('/api/lint', {...task.asked, apply_fix: applyFix});
    if (!mayShow(task, 'lt-results')) return;
    let html = '';
    if (applyFix && data.fixed_text !== undefined) {
      html += `<div class="box" style="margin-bottom:0.9rem"><div class="box-label">修复后 IAST 文本</div><div class="mono-out">${esc(data.fixed_text)}</div></div>`;
    }
    if (data.truncated) {
      html += `<div class="box" style="margin-bottom:0.75rem;border-color:#F79009"><b>截断提示：</b>共检出 ${data.total_count} 条记录，网页端仅展示前 ${data.issues.length} 条；长篇全量报告请使用命令行 <code>bst lint</code>。</div>`;
    }
    if (!data.issues.length) {
      html += `<div class="box"><span class="badge ok">PASS</span>未检出 IAST 变音符与连声提示。</div>`;
    } else {
      html += `<table><thead><tr><th>级别</th><th>规则</th><th>位置</th><th>检出词</th><th>校订说明与建议</th></tr></thead><tbody>`;
      for (const it of data.issues) {
        html += `<tr>
          <td><span class="badge ${esc(it.severity)}">${esc(it.severity.toUpperCase())}</span></td>
          <td>${esc(it.rule_id)}</td>
          <td>行 ${it.line} : 列 ${it.column}</td>
          <td class="mono-out">${esc(it.token)}</td>
          <td>${esc(it.message_zh)}${it.suggestion ? '<br><b>参考改为：</b><code>' + esc(it.suggestion) + '</code>' : ''}</td>
        </tr>`;
      }
      html += `</tbody></table>`;
    }
    put('lt-results', html, task);
  } catch (e) { if (mayShow(task, 'lt-results')) renderError('lt-results', e.message); }
}
async function runMeter() {
  const task = startTask('meter', () => ({
    text: document.getElementById('mt-input').value,
    source_script: document.getElementById('mt-script').value,
    bhs_mode: document.getElementById('mt-bhs').checked
  }));
  try {
    const data = await postJSON('/api/meter', task.asked);
    if (!mayShow(task, 'mt-results')) return;
    const badgeCls = data.is_valid ? 'ok' : 'warning';
    let html = `<div class="box"><span class="badge ${badgeCls}">${data.is_valid ? '合律 VALID' : '待核 CHECK'}</span>
      <b>识别结果：</b>${esc(data.meter_name_zh)} (<code>${esc(data.meter_name)}</code>)</div>`;
    if (data.collation_warnings_zh && data.collation_warnings_zh.length) {
      html += `<div class="box" style="margin-top:0.75rem;border-color:#F79009"><b>格律与对勘核查提示：</b><ul>`
        + data.collation_warnings_zh.map(w => `<li>${esc(w)}</li>`).join('') + `</ul></div>`;
    }
    if (data.truncated) {
      html += `<div class="box" style="margin-top:0.75rem;border-color:#F79009"><b>截断提示：</b>共切分 ${data.total_count} 句，当前展示前 ${data.padas.length} 句。</div>`;
    }
    html += `<table><thead><tr><th>句序 (Pāda)</th><th>转写与阿叉罗分音</th><th>音节数 / 摩多</th><th>轻重音谱 (⏑ 轻 / — 重)</th><th>判定说明</th></tr></thead><tbody>`;
    for (const p of data.padas) {
      const sylBreak = p.syllables.map(s => `${esc(s.text)}(${s.symbol})`).join(' · ');
      html += `<tr>
        <td>第 ${p.index} 句</td>
        <td class="mono-out">${esc(p.raw_text)}<br><small style="color:#5C636E">${sylBreak}</small></td>
        <td>${p.syllable_count} 音节 / ${p.matra_total} 摩多</td>
        <td class="mono-out">${esc(p.symbols)}</td>
        <td>${p.notes_zh.map(esc).join('<br>')}</td>
      </tr>`;
    }
    html += `</tbody></table>`;
    put('mt-results', html, task);
  } catch (e) { if (mayShow(task, 'mt-results')) renderError('mt-results', e.message); }
}
async function runTermAudit() {
  const task = startTask('terms', () => ({text: document.getElementById('tm-input').value}));
  try {
    const data = await postJSON('/api/term', task.asked);
    if (!mayShow(task, 'tm-results')) return;
    let html = '';
    if (!data.matches.length) {
      html = `<div class="box"><span class="badge ok">PASS</span>译稿契合内置唐宋译名规约，未见待核查词条。</div>`;
    } else {
      if (data.truncated) {
        html += `<div class="box" style="margin-bottom:0.75rem;border-color:#F79009"><b>截断提示：</b>共检出 ${data.total_count} 条结果，网页端展示前 ${data.matches.length} 条；完整报告请使用命令行 <code>bst term</code>。</div>`;
      }
      html += `<table><thead><tr><th>级别</th><th>位置</th><th>检出项</th><th>推荐定名</th><th>梵文原语</th><th>大正藏书证与规约说明</th></tr></thead><tbody>`;
      for (const m of data.matches) {
        html += `<tr>
          <td><span class="badge ${esc(m.severity)}">${esc(m.severity.toUpperCase())}</span></td>
          <td>行 ${m.line}:${m.column}</td>
          <td><b>${esc(m.matched_text)}</b></td>
          <td style="color:#067647;font-weight:700">${esc(m.preferred_zh)}</td>
          <td class="mono-out">${esc(m.sanskrit_iast)}</td>
          <td>${esc(m.message_zh)}</td>
        </tr>`;
      }
      html += `</tbody></table>`;
    }
    put('tm-results', html, task);
  } catch (e) { if (mayShow(task, 'tm-results')) renderError('tm-results', e.message); }
}
async function loadRuleTable() {
  const task = startTask('terms', () => null); // shown in the same place as the audit; does not depend on the text
  try {
    const res = await fetch('/api/rules');
    const data = await res.json();
    if (!mayShow(task, 'tm-results')) return;
    let html = `<table><thead><tr><th>编号 / 层级</th><th>梵文原语 (IAST)</th><th>推荐定名</th><th>排查词</th><th>大正藏书证与说明</th></tr></thead><tbody>`;
    for (const r of data.rules) {
      html += `<tr>
        <td>${esc(r.rule_id)}<br><small>${esc(r.period)} / ${esc(r.attestation)}</small></td>
        <td class="mono-out">${esc(r.sanskrit_iast)}</td>
        <td style="color:#067647;font-weight:700">${esc(r.preferred_zh)}</td>
        <td style="color:#B42318">${esc(r.forbidden_zh.join('、'))}</td>
        <td><b>${esc(r.citation)}</b><br>${esc(r.rationale_zh)}</td>
      </tr>`;
    }
    html += `</tbody></table>`;
    put('tm-results', html, task);
  } catch (e) { if (mayShow(task, 'tm-results')) renderError('tm-results', e.message); }
}
// Word and HTML are separate tasks, both may be under way for the same text, and each has its own place for its question,
// so that the answer to one never stands under the button of the other. A file made from a text that has been changed in
// the meantime is not saved, so that an old draft never arrives after a new one.
async function downloadExport(fmt, keep = null) {
  const task = startTask('export-' + fmt, () => tmState(fmt));
  const now = task.asked;
  const at = 'tm-export-' + fmt;
  const name = FORMAT_NAMES[fmt].replace(/^(?=\w)/, ' '); // a space between Chinese and Latin letters
  put(at, '');
  try {
    if (!(keep && sameState(keep, now))) {
      const chk = await postJSON('/api/export-check', {text: now.text});
      if (!mayShow(task, at, tmChanged(fmt))) return;
      if (chk.conflict_total) {
        put(at, `<div class="box ask-box" id="tm-ask-${fmt}">
          <b>导出${name}之前，请核对这几行的写法。</b>HK 写法的行要在行首加 <code>[HK]</code>，IAST 写法的行用 <code>[IAST]</code>，英文或人名的行用 <code>[ZH]</code>；SLP1 写法的行请先在第 1 页转成 IAST 再贴来：
          ${conflictList(chk.conflicts, chk.conflict_total)}
          <button type="button" class="action accent-btn" id="tm-anyway-${fmt}">不改，照现在的文稿导出${name}</button></div>`);
        document.getElementById('tm-anyway-' + fmt).onclick = () => {
          if (sameState(now, tmState(fmt))) downloadExport(fmt, now); else dropExportQuestions();
        };
        return;
      }
    }
    const payload = {
      text: now.text,
      title: now.title || '梵汉佛典对勘译稿',
      auto_devanagari: now.deva,
      auto_siddham: now.sidd,
      join_spaces: now.join,
      devanagari_font: now.font,
      format: fmt
    };
    const res = await fetch('/api/export', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || ('HTTP ' + res.status));
    }
    const blob = await res.blob();
    if (!mayShow(task, at, tmChanged(fmt))) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = (payload.title.replace(/[\\/:*?"<>|]/g, '_') || 'collation') + '.' + fmt;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (e) { if (mayShow(task, at, tmChanged(fmt))) renderError(at, e.message); }
}
for (const [ids, drop] of [
  [['tr-input', 'tr-source', 'tr-sign', 'tr-join'], () => { dropTranslitQuestion(); isFresh('tr-results'); }],
  [['lt-input', 'lt-bija', 'lt-sandhi', 'lt-case'], () => isFresh('lt-results')],
  [['mt-input', 'mt-script', 'mt-bhs'], () => isFresh('mt-results')],
  [['tm-input'], () => isFresh('tm-results')],
  [['tm-input', 'tm-title', 'tm-deva', 'tm-sidd', 'tm-join', 'tm-font'], dropExportQuestions]
]) {
  for (const id of ids) for (const type of ['input', 'change']) document.getElementById(id).addEventListener(type, drop);
}
window.addEventListener('DOMContentLoaded', () => { runTranslit(); });
</script>
</body>
</html>
"""


class WorkbenchHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args: object) -> None:
        return

    def _drain_small_body_before_reject(self) -> None:
        try:
            clen = int(self.headers.get("Content-Length", "0"))
            if 0 < clen <= MAX_BODY_BYTES:
                self.rfile.read(clen)
        except Exception:
            pass

    def _send_json(self, data: object, status: int = HTTPStatus.OK, close_conn: bool = False) -> None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        if close_conn:
            self.send_header("Connection", "close")
            self.close_connection = True
        self.end_headers()
        self.wfile.write(raw)

    @staticmethod
    def _conflict_fields(conflicts: list[SchemeConflict]) -> dict[str, object]:
        shown = sorted(conflicts, key=lambda c: not c.mixed)[:MAX_SHOWN_CONFLICTS]  # lines that mix HK and SLP1 first
        return {"conflicts": [asdict(c) for c in shown], "conflict_total": len(conflicts)}

    @staticmethod
    def _schemes_to_offer(text: str, conflicts: list[SchemeConflict], selected: str = "iast") -> list[dict[str, object]]:
        """Schemes the reported lines may be written in, most often the likelier one first.

        ``fits_all`` is false where changing the scheme for the whole text would only move the error to other words.
        HK and SLP1 are offered together: the reader decides by the sound. If the text has words that fit only the one and
        words that fit only the other, no scheme fits all of it, IAST included.
        """
        likelier = Counter(c.suggested for c in conflicts)
        named = dict.fromkeys(scheme for c in conflicts for scheme, _ in c.readings)
        one_kind = len(first_evidence(text, selected)) < 2
        iast = has_iast_letters(text)
        return [
            {"scheme": scheme, "fits_all": one_kind and (not find_scheme_conflicts(text, "iast") if scheme == "iast" else not iast)}
            for scheme in sorted(named, key=lambda s: -likelier[s])
        ]

    def _verify_local_host_and_origin(self, is_post: bool = False) -> bool:
        """Prevent DNS-rebinding and cross-origin drive-by POST requests."""
        host_hdr = self.headers.get("Host", "").strip().lower()
        if host_hdr.startswith("["):
            host_only = host_hdr.split("]")[0] + "]"
        else:
            host_only = host_hdr.split(":")[0]
        if host_only not in ALLOWED_LOCAL_HOSTS:
            if is_post:
                self._drain_small_body_before_reject()
            self._send_json({"error": "Forbidden Host header."}, status=HTTPStatus.FORBIDDEN, close_conn=True)
            return False

        if is_post:
            ctype = self.headers.get("Content-Type", "").lower()
            if not ctype.startswith("application/json"):
                self._drain_small_body_before_reject()
                self._send_json(
                    {"error": "Content-Type must be application/json."},
                    status=HTTPStatus.UNSUPPORTED_MEDIA_TYPE,
                    close_conn=True,
                )
                return False
            origin = self.headers.get("Origin", "").strip().lower()
            if origin:
                srv_port = self.server.server_address[1]
                allowed_origins = {
                    f"http://127.0.0.1:{srv_port}",
                    f"http://localhost:{srv_port}",
                    f"http://[::1]:{srv_port}",
                }
                if srv_port == 80:
                    allowed_origins |= {"http://127.0.0.1", "http://localhost", "http://[::1]"}
                if origin not in allowed_origins:
                    self._drain_small_body_before_reject()
                    self._send_json({"error": "Cross-origin POST rejected."}, status=HTTPStatus.FORBIDDEN, close_conn=True)
                    return False
        return True

    def _read_json(self) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json({"error": "Invalid Content-Length."}, status=HTTPStatus.BAD_REQUEST)
            return None
        if length < 0:
            self._send_json({"error": "Negative Content-Length."}, status=HTTPStatus.BAD_REQUEST, close_conn=True)
            return None
        if length > MAX_BODY_BYTES:
            self._send_json(
                {"error": f"Request payload exceeds {MAX_BODY_BYTES} bytes limit."},
                status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                close_conn=True,
            )
            return None
        body = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        parsed = json.loads(body)
        if not isinstance(parsed, dict):
            raise ValueError("JSON payload must be an object.")
        return parsed

    def do_GET(self) -> None:
        if not self._verify_local_host_and_origin(is_post=False):
            return
        if self.path in ("/", "/index.html"):
            raw = WORKBENCH_HTML.encode("utf-8")
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        if self.path == "/api/rules":
            rules = [asdict(r) for r in load_terminology()]
            self._send_json({"rules": rules})
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:
        if not self._verify_local_host_and_origin(is_post=True):
            return
        try:
            payload = self._read_json()
            if payload is None:
                return

            if self.path == "/api/translit":
                text = str(payload.get("text", ""))
                source = str(payload.get("source", "iast"))
                sign = _parse_bool(payload.get("prepend_siddham_sign"), False)
                join = _parse_bool(payload.get("join_spaces"), False)
                if source in ROMAN_SCHEMES:
                    text = normalize_roman_width(text)
                result: dict[str, object] = {
                    target: convert_script(
                        text,
                        source,
                        target,
                        prepend_siddham_sign=(sign and target == "siddham"),
                        join_spaces=join,
                    )
                    for target in SUPPORTED_SCRIPTS
                }
                conflicts = find_scheme_conflicts(text, source)
                result |= self._conflict_fields(conflicts)
                result["schemes"] = self._schemes_to_offer(text, conflicts, source)
                places = first_evidence(text, source) if conflicts else []
                result["mixed"] = places if len(places) == 2 else []
                self._send_json(result)
                return

            if self.path == "/api/export-check":
                self._send_json(self._conflict_fields(find_collation_conflicts(str(payload.get("text", "")))))
                return

            if self.path == "/api/lint":
                text = str(payload.get("text", ""))
                exempt = _parse_bool(payload.get("exempt_mantra_bija"), True)
                apply_fix = _parse_bool(payload.get("apply_fix"), False)
                fix_sandhi = _parse_bool(payload.get("fix_sandhi"), False)
                fix_case = _parse_bool(payload.get("lowercase_compounds"), False)
                all_issues = lint_iast(text, exempt_mantra_bija=exempt)
                total_c = len(all_issues)
                issues = [asdict(it) for it in all_issues[:MAX_RESULT_ITEMS]]
                resp: dict[str, object] = {
                    "issues": issues,
                    "total_count": total_c,
                    "truncated": total_c > MAX_RESULT_ITEMS,
                }
                if apply_fix:
                    resp["fixed_text"] = fix_iast(
                        text,
                        fix_sandhi=fix_sandhi,
                        lowercase_compounds=fix_case,
                        exempt_mantra_bija=exempt,
                    )
                self._send_json(resp)
                return

            if self.path == "/api/meter":
                text = str(payload.get("text", ""))
                script = str(payload.get("source_script", "iast"))
                bhs = _parse_bool(payload.get("bhs_mode"), False)
                if script in ROMAN_SCHEMES:
                    text = normalize_roman_width(text)
                analysis = analyze_verse(text, source_script=script, bhs_mode=bhs)
                scheme_note = describe_conflicts(find_scheme_conflicts(text, script)).splitlines()
                total_p = len(analysis.padas)
                padas_out = []
                for p in analysis.padas[:MAX_RESULT_ITEMS]:
                    d = asdict(p)
                    d["syllable_count"] = p.syllable_count
                    for idx_s, s_obj in enumerate(p.syllables):
                        d["syllables"][idx_s]["symbol"] = s_obj.symbol
                    padas_out.append(d)
                self._send_json(
                    {
                        "meter_name": analysis.meter_name,
                        "meter_name_zh": analysis.meter_name_zh,
                        "is_valid": analysis.is_valid,
                        "collation_warnings_zh": scheme_note[:1] + analysis.collation_warnings_zh,
                        "collation_warnings_en": scheme_note[1:] + analysis.collation_warnings_en,
                        "padas": padas_out,
                        "total_count": total_p,
                        "truncated": total_p > MAX_RESULT_ITEMS,
                    }
                )
                return

            if self.path == "/api/term":
                text = str(payload.get("text", ""))
                all_matches = audit_terminology(text)
                total_m = len(all_matches)
                matches = [asdict(m) for m in all_matches[:MAX_RESULT_ITEMS]]
                self._send_json(
                    {
                        "matches": matches,
                        "total_count": total_m,
                        "truncated": total_m > MAX_RESULT_ITEMS,
                    }
                )
                return

            if self.path == "/api/export":
                text = str(payload.get("text", ""))
                title = str(payload.get("title", "梵汉佛典对勘译稿"))
                auto_deva = _parse_bool(payload.get("auto_devanagari"), True)
                auto_sidd = _parse_bool(payload.get("auto_siddham"), True)
                join = _parse_bool(payload.get("join_spaces"), False)
                fmt = str(payload.get("format", "docx")).lower()
                if fmt not in ("docx", "html"):
                    raise ValueError(f"Unsupported export format '{fmt}' (expected 'docx' or 'html').")
                with tempfile.TemporaryDirectory() as tmpdir:
                    if fmt == "html":
                        out_file = export_html(
                            text,
                            Path(tmpdir) / "out.html",
                            title=title,
                            auto_devanagari=auto_deva,
                            auto_siddham=auto_sidd,
                            join_spaces=join,
                        )
                        ctype = "text/html; charset=utf-8"
                    else:
                        out_file = export_docx(
                            text,
                            Path(tmpdir) / "out.docx",
                            title=title,
                            auto_devanagari=auto_deva,
                            auto_siddham=auto_sidd,
                            devanagari_font=str(payload.get("devanagari_font") or FONT_DEVA),
                            join_spaces=join,
                        )
                        ctype = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    blob = out_file.read_bytes()

                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(blob)))
                self.end_headers()
                self.wfile.write(blob)
                return

            self.send_error(HTTPStatus.NOT_FOUND)
        except (ValueError, json.JSONDecodeError) as exc:
            self._send_json({"error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
        except Exception:
            self._send_json({"error": "Internal processing error."}, status=HTTPStatus.INTERNAL_SERVER_ERROR)


class _ExclusiveThreadingHTTPServer(ThreadingHTTPServer):
    """Prevent silent dual-process port sharing on Windows (SO_EXCLUSIVEADDRUSE)."""

    allow_reuse_address = os.name != "nt"

    def server_bind(self) -> None:
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def serve_workbench(host: str = "127.0.0.1", port: int = 8765, open_browser: bool = True) -> None:
    """Start the local offline web workbench."""
    url = f"http://{host}:{port}/"
    try:
        server = _ExclusiveThreadingHTTPServer((host, port), WorkbenchHandler)
    except OSError as exc:
        raise OSError(
            f"端口 {port} 已被占用（可能已有梵典津梁工作台黑色窗口正在运行；若刚升级版本，请先关闭旧黑色窗口再启动 / "
            f"Port {port} is already in use: {exc}）"
        ) from exc
    print(f"梵典津梁 (Buddhist Sanskrit Toolkit) Web Workbench running at: {url}")
    print("Press Ctrl+C to stop.")
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping workbench...")
    finally:
        server.server_close()
