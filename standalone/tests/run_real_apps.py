"""Acceptance in the real applications on this computer: Chrome, Edge and Microsoft Word.

py -X utf8 tests/run_real_apps.py <page.html> <output folder>

Clicks the buttons with a real mouse event, pastes into a real Word document, exports to PDF and reads back which
fonts Word used. The clipboard is saved first and restored at the end (see keep_clipboard.py).
"""

from __future__ import annotations

from pathlib import Path
import subprocess
import sys

import fitz
import win32com.client

from keep_clipboard import kept

HERE = Path(__file__).resolve().parent
PAGE, OUT = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
OUT.mkdir(parents=True, exist_ok=True)
GOOD, BAD = "NotoSansSiddham", "SansSerifCollection"
results: list[tuple[str, bool, str]] = []


def ok(name: str, cond: bool, detail: str = "") -> None:
    results.append((name, bool(cond), detail))
    print("PASS" if cond else "FAIL", name, "" if cond else detail, flush=True)


def act(browser: str, what: str, text: str, to_dir: bool = False) -> str:
    cmd = ["node", str(HERE / "browser" / "act.mjs"), str(PAGE), browser, what, text] + ([str(OUT)] if to_dir else [])
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", check=True).stdout.strip()


def pdf_fonts(pdf: Path) -> set[str]:
    with fitz.open(pdf) as d:
        return {f[3].split("+")[-1] for p in d for f in p.get_fonts()}


def picture(pdf: Path, name: str) -> None:
    with fitz.open(pdf) as d:
        d[0].get_pixmap(dpi=110).save(OUT / name)


def main() -> int:
    for browser in ("chrome", "edge"):
        r = subprocess.run(["node", str(HERE / "browser" / "regression.mjs"), str(PAGE), browser], capture_output=True, text=True, encoding="utf-8")
        ok(f"{browser} 回归测试", r.returncode == 0, r.stdout[-600:])
        print("   ", r.stdout.strip().splitlines()[-1])
    word = win32com.client.DispatchEx("Word.Application")
    word.Visible, word.DisplayAlerts = False, 0
    try:
        for browser in ("chrome", "edge"):
            for tag, text, middle, paras in (
                ("整句", "preset:light", False, 1),
                ("句中", "preset:seed_hum", True, 1),
                ("两行", r"oṃ bhrūṃ svāhā ||\nprajñāpāramitāyai kṣāntyai ||", False, 1),
            ):
                act(browser, "copy", text)
                doc = word.Documents.Add()
                doc.Content.Font.Name = "宋体"
                doc.Content.Font.Size = 14
                if middle:
                    doc.Content.InsertAfter("此处言字，是种子字。后文照旧。")
                    rng = doc.Range(3, 3)
                else:
                    rng = doc.Content
                    rng.Collapse(0)
                rng.Paste()
                name = f"paste_{browser}_{tag}"
                sidd = [c for c in doc.Content.Characters if 0xD800 <= ord(c.Text[0]) <= 0xDFFF or ord(c.Text[0]) >= 0x11580]
                fonts = {c.Font.Name for c in sidd}
                sizes = {c.Font.Size for c in sidd}
                n = doc.Paragraphs.Count
                doc.ExportAsFixedFormat(str(OUT / f"{name}.pdf"), 17)
                doc.Close(0)
                used = pdf_fonts(OUT / f"{name}.pdf")
                ok(f"{browser} 粘贴进 Word（{tag}）", sidd and fonts == {"Noto Sans Siddham"} and n == paras
                   and any(GOOD in f for f in used) and not any(BAD in f for f in used)
                   and sizes == {16.0}, f"{sizes} {fonts} 段落 {n} {used}")
                picture(OUT / f"{name}.pdf", f"{name}.png")
            act(browser, "image", "preset:light")
            doc = word.Documents.Add()
            doc.Content.Paste()
            ok(f"{browser} 复制图片贴进 Word", doc.InlineShapes.Count + doc.Shapes.Count == 1)
            doc.Close(0)
            for what, text in (("quick", "preset:light"), ("lecture", "preset:avira")):
                shown = act(browser, what, text, True)
                path = OUT / f"{browser}_{what}.docx"
                doc = word.Documents.Open(str(path), False, True)
                doc.ExportAsFixedFormat(str(path.with_suffix(".pdf")), 17)
                doc.Close(0)
                used = pdf_fonts(path.with_suffix(".pdf"))
                ok(f"{browser} 导出并用 Word 打开（{shown}）", any(GOOD in f for f in used) and any("Nirmala" in f for f in used)
                   and not any(BAD in f or "Kokila" in f for f in used), str(used))
                picture(path.with_suffix(".pdf"), f"{browser}_{what}.png")
    finally:
        word.Quit(0)
    bad = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(bad)} 项通过，{len(bad)} 项不通过")
    return 1 if bad else 0


if __name__ == "__main__":
    with kept():
        code = main()
    sys.exit(code)
