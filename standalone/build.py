"""Build the standalone page of 梵典津梁.

Everything it needs is inside this folder: ``src/`` and ``assets/``. The bundle is assembled and checked in
a temporary folder first; only then are the delivered files replaced, one by one. Files in the output folder
that this script does not manage are left alone.

Usage: ``python build.py [--out DIR]``  (default output: ``dist/`` in this folder, which Git ignores)

The four files inside the ZIP come out the same, byte for byte, on every system. The ZIP itself carries file times,
so its own checksum changes with every build; ``SHA256SUMS.txt`` lists the checksums of the files.
README.md in this folder names the checks to run before a release.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import html
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
SRC = HERE / "src"
ASSETS = HERE / "assets"
VERSION = "第二版三修（2026 年 12 月 16 日）"
FOLDER = "梵典津梁_免安装版"
PAGE = "梵典津梁_双击即用版.html"
SUMS = "SHA256SUMS.txt"
FONT_SHA256 = "a384592b36df5a2f283610c93703bcfb72e6fd86bd2e0a699da1eff91b247e88"
MODULES = ("translit.js", "input_check.js", "docx_export.js", "image_card.js", "ui.js")


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def put(template: str, mark: str, value: str) -> str:
    if template.count(mark) != 1:
        raise RuntimeError(f"Placeholder {mark} must occur exactly once, found {template.count(mark)}")
    return template.replace(mark, value)


def make_page() -> str:
    font = (ASSETS / "NotoSansSiddham-Regular.ttf").read_bytes()
    if hashlib.sha256(font).hexdigest() != FONT_SHA256:
        raise RuntimeError("Unexpected font file in assets/")
    bootstrap = (
        f'window.BST_EMBEDDED_SIDDHAM_TTF_B64 = "{base64.b64encode(font).decode("ascii")}";\n'
        "(function () {\n"
        '  var st = document.createElement("style");\n'
        '  st.appendChild(document.createTextNode(\'@font-face { font-family: "BST Siddham Embedded"; src: url("data:font/ttf;base64,\'\n'
        "    + window.BST_EMBEDDED_SIDDHAM_TTF_B64 + '\") format(\"truetype\"); font-display: block; }'));\n"
        '  document.getElementsByTagName("head")[0].appendChild(st);\n'
        "})();"
    )
    modules = "\n\n".join(read(SRC / name) for name in MODULES)
    if "</script" in modules.lower():
        raise RuntimeError("A module contains a closing script tag")
    page = read(SRC / "template.html")
    page = put(page, "__BST_VERSION__", VERSION)
    page = put(page, "__MIT_LICENSE_TEXT__", html.escape(read(ASSETS / "MIT-LICENSE.txt").strip(), quote=False))
    page = put(page, "__OFL_LICENSE_TEXT__", html.escape(read(ASSETS / "OFL.txt").strip(), quote=False))
    page = put(page, "/*__EMBEDDED_FONT_BOOTSTRAP__*/", bootstrap)
    return put(page, "/*__EMBEDDED_MODULES_JS__*/", modules)


def assemble(root: Path) -> list[Path]:
    """Write the deliverable under ``root`` and return the managed files, relative to it."""
    folder = root / FOLDER
    font_dir = folder / "Word排版可选字体"
    (font_dir / "字体许可证").mkdir(parents=True)
    (folder / PAGE).write_text(make_page(), encoding="utf-8", newline="\n")
    readme = put(read(SRC / "readme.txt"), "__BST_VERSION__", VERSION)
    # BOM and CRLF: older Notepad versions then show the Chinese text correctly.
    (folder / "先读我.txt").write_bytes(b"\xef\xbb\xbf" + readme.replace("\r\n", "\n").replace("\n", "\r\n").encode("utf-8"))
    shutil.copyfile(ASSETS / "NotoSansSiddham-Regular.ttf", font_dir / "NotoSansSiddham-Regular.ttf")
    shutil.copyfile(ASSETS / "OFL.txt", font_dir / "字体许可证" / "OFL.txt")
    files = sorted(p.relative_to(root) for p in folder.rglob("*") if p.is_file())
    with zipfile.ZipFile(root / f"{FOLDER}.zip", "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for rel in files:
            zf.write(root / rel, rel.as_posix())
    return files


def check(root: Path, files: list[Path]) -> None:
    page = read(root / FOLDER / PAGE)
    for mark in ("__EMBEDDED_", "__BST_VERSION__", "_LICENSE_TEXT__"):
        if mark in page:
            raise RuntimeError(f"Unfilled placeholder {mark}")
    script = page.rsplit("<script>", 1)[1].split("</script>", 1)[0]
    js = root / "_check.js"
    js.write_text(script, encoding="utf-8")
    subprocess.run(["node", "--check", str(js)], check=True)
    js.unlink()
    with zipfile.ZipFile(root / f"{FOLDER}.zip") as zf:
        if zf.testzip() is not None or sorted(zf.namelist()) != sorted(p.as_posix() for p in files):
            raise RuntimeError("ZIP content differs from the folder")
        for rel in files:
            if zf.read(rel.as_posix()) != (root / rel).read_bytes():
                raise RuntimeError(f"ZIP entry differs: {rel}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=HERE / "dist")
    out = ap.parse_args().out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bst_build_", dir=out) as tmp:
        root = Path(tmp)
        files = assemble(root)
        check(root, files)
        for rel in [*files, Path(f"{FOLDER}.zip")]:
            target = out / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            os.replace(root / rel, target)
    sums = "".join(f"{hashlib.sha256((out / rel).read_bytes()).hexdigest()}  {rel.as_posix()}\n"
                   for rel in [Path(f"{FOLDER}.zip"), *files])
    (out / SUMS).write_text(sums, encoding="utf-8", newline="\n")
    sys.stdout.reconfigure(encoding="utf-8")
    print(sums, end="")


if __name__ == "__main__":
    main()
