# 梵典津梁免安装版（standalone）

一个离线网页，双击即用，不需要 Python。普通用户请到发布页下载 `bst-standalone.zip`，不必看这里。

A single offline HTML page for users without Python. This folder holds its source, font, licences and tests.

## 目录

| 位置 | 内容 |
|---|---|
| `src/translit.js` | 转写引擎，与 Python 版 `translit.py` 逐例对照 |
| `src/input_check.js` | 逐行判读 HK 与 IAST、HK 与 SLP1 两读与混写、误写提示；判别规则与 Python 版 `scheme_check.py` 逐行对照 |
| `src/docx_export.js` | Word 讲义，内嵌悉昙字体 |
| `src/image_card.js`、`src/ui.js`、`src/template.html` | 图片、界面、网页骨架 |
| `src/readme.txt` | 压缩包里的「先读我.txt」 |
| `assets/` | Noto Sans Siddham 原字体与许可（SIL OFL 1.1）、本项目许可（MIT） |

## 打包

```bash
python standalone/build.py
```

成品在 `standalone/dist/`，Git 不收。里面四个文件在任何系统上打出来都逐字节相同；压缩包带有时间，每次的校验值不同，所以 `SHA256SUMS.txt` 把四个文件的校验值一并列出。发布时把压缩包改名为 `bst-standalone.zip`，因为 GitHub 会改写附件名里的特殊字符。

版本字样在 `build.py` 的 `VERSION`，与 Python 版的版本号各自计算。

## 测试

需要 Node.js 20 以上。前两项 CI 会在 Linux 与 Windows 上自动运行：

```bash
node standalone/tests/test_modules.js
python -X utf8 standalone/tests/test_dual_engine_parity.py
```

发布前还须在 Windows 上用真的 Chrome、Edge 和 Word 跑一遍（需要 `pywin32`、`PyMuPDF`，并已安装 Noto Sans Siddham）。测试会用到剪贴板，结束后原样放回：

```bash
python -X utf8 standalone/tests/run_real_apps.py 网页路径 输出文件夹
```

Python 版网页工作台的浏览器测试也放在这里，共用同一套驱动浏览器的代码。只能在 Windows 上运行，CI 用 Chrome 自动跑一遍，本机可把 `chrome` 换成 `edge`：

```bash
python -X utf8 standalone/tests/run_workbench.py chrome
```
