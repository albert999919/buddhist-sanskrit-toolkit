# 梵典津梁 · Buddhist Sanskrit Toolkit

[![CI](https://github.com/albert999919/buddhist-sanskrit-toolkit/actions/workflows/ci.yml/badge.svg)](https://github.com/albert999919/buddhist-sanskrit-toolkit/actions/workflows/ci.yml)
[![Python 3.10–3.14](https://img.shields.io/badge/python-3.10--3.14-blue.svg)](./pyproject.toml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

[English Documentation](./README.md)

**梵典津梁（`buddhist-sanskrit-toolkit`，命令行简称 `bst`）** 是一套专为**研读与汉译梵文佛教原典**设计的零外部依赖 Python 计算文献学工具包与本地离线网页工作台。

## 普通用户：下载免安装版

**[点此下载 bst-standalone.zip](https://github.com/albert999919/buddhist-sanskrit-toolkit/releases/download/v0.1.6/bst-standalone.zip)**（约 220 KB，用电脑打开）

1. 把压缩包全部解压。
2. 双击里面的「梵典津梁_双击即用版.html」，浏览器会打开工作台。

不用装 Python，打开后可以断网使用。看悉昙字、做图片、导出 Word（默认把悉昙字体装进文档）都不必另装字体；要把悉昙字贴进自己正在写的 Word 文档，请先安装压缩包里的悉昙字体，做法见「先读我.txt」。

**不想下载，也可以直接用网页版**：<https://foshan-zhenhai.ai.studio/>，用浏览器打开就能用。功能与免安装版相同，转写在你的浏览器里完成，输入的梵文不上传；页底多一块留言板，在那里提交的留言会发到网站。

- 免安装版有五系互转、图片与 Word 讲义；IAST 校订、测律、译名审校在下面的 Python 版里。
- 转悉昙时默认勾选「空格处自动连写」：前一个词以辅音收尾，就与后一个字写成一字（`bhagavat uṣṇīṣa` 的 `t` 与 `u` 合成 `tu`）。取消勾选即与旧版相同，细则见下文「已知限制」第 8 条。
- 已在 Windows 11 的 Chrome、Edge 与 Microsoft Word 上实测。Windows 10、苹果电脑、Firefox、Safari、WPS 尚未实测；手机上的文件预览不能运行这个网页。网页版已在电脑的 Chrome 上试过转写；手机浏览器与微信里的显示、存图、下载尚未在真机上试过；它的网址在中国大陆能否直接打开也没有试过，打不开时请用下载版。同一个网页也可以原样放到自己的网站上，做法见 [`standalone/README.md`](./standalone/README.md)。
- 发布页里的 Source code 是开发用的源码，普通使用不必下载。
- 免安装版的源码与测试在 [`standalone/`](./standalone/)。

以下是 Python 版的说明。

## 核心定位：与通用梵文转写库的区别

国际现有的通用转写工具库（如 `Aksharamukha`、`indic-transliteration`）侧重于基础字符映射；**梵典津梁则专注于梵汉佛典校勘与翻译下游的核心文献学工序**：

1. **大正藏书证唐宋译名规约审校（`bst term`）**：以 CBETA《大正藏》唐宋译本（玄奘、义净、善无畏、金刚智、不空、法护、施护等）实见译语为基准，内置 45 条分级名相与正字规则。实见（`attested`）条目附代表性大正藏书证（经名或 T 号），并与体例取舍（`style_preference`）及今拟直译（`modern_proposed`）显式区分标注；支持繁简汉字自动归一、跨词排除（如放行「无上师」「最上师」「智度母」「火供养」「嗡嗡」）、真言音写语境限定、梵汉对齐条件核查及同稿新旧译系一致性提示。
2. **默认不伤英文与 Markdown 的 IAST 校订审校（`bst lint`）**：默认修复（`--fix`）仅执行安全的字符规范化（`ṁ` → `ṃ`、NFC 归一化），在中英梵混排文稿中自动保护代码块、链接、命令行参数、英文散文行与中文校记行，严格保持 CRLF / CR / LF 换行符与 UTF-8 BOM；尾音连声改写（`--fix-sandhi`）与复合词小写化（`--fix-case`）设为显式可选开关，支持 `--diff`、`--dry-run` 差异预览及不覆盖原备份的 `.bak` 机制。
3. **五系文字同判的佛典偈颂测律（`bst meter`）**：支持 IAST、天城体、Unicode 悉昙体、Harvard-Kyoto 与 SLP1 五系输入（支持四句分写及两句一行半颂版式），覆盖室路迦（旧作输卢迦、首卢迦，Anuṣṭubh 正格 Pathyā 与四类 Vipulā 变格）、由三音步（`gaṇa`）公式生成的 21 种定格律、近生律（Upajāti）及八音步严密校验的圣者律（Āryā），提供佛教混合梵语宽容模式（`--bhs`）。
4. **四槽同绑的零依赖 OpenXML `.docx` 对勘排版（`bst export`）**：无需安装第三方依赖，按字符区间切分字体并统一绑定 OpenXML 四字体槽（罗马字 `Times New Roman`、汉字与全角中文标点 `SimSun` 宋体、悉昙体 `Noto Sans Siddham`、天城体 `Noto Serif Devanagari`），支持 `[IAST]`、`[HK]`、`[DEVA]`、`[SIDD]`、`[ZH]`、`[NOTE]` 显式轨道标签，保持原稿交错行序。

## 安装与启动

仅需 **Python 3.10 及以上版本**（纯标准库实现，零第三方运行时依赖）：

```bash
git clone https://github.com/albert999919/buddhist-sanskrit-toolkit.git
cd buddhist-sanskrit-toolkit
pip install -e .
```

### 方式一：本地离线网页工作台

Windows 用户双击 `start_web_workbench.bat`，或在终端运行：

```bash
bst web
```

服务仅绑定本机 `http://127.0.0.1:8765/`（内置 Host/Origin 同源校验与 1MB 请求体保护），所有文稿全程在本地处理。

### 方式二：命令行使用

```bash
# 1. 梵文五系与悉昙体互转（可选冠首加悉昙吉祥符 U+115C1）
bst convert "oṃ maṇipadme hūṃ ||" -s iast -t siddham --siddham-sign
# 悉昙里把词尾辅音与下一个词连写（t 与 u 合成 tu；默认不连写）
bst convert "namo bhagavat uṣṇīṣa" --join-spaces

# 2. IAST 审校与差异补丁预览
bst lint -f examples/audit_demo_draft.md
bst lint -f examples/audit_demo_draft.md --fix-sandhi --fix-case --diff

# 3. 梵文偈颂测律（支持五种输入文字及 --bhs 混合梵语模式）
bst meter -f examples/vajracchedika_meter.txt

# 4. 唐宋译名规约审校（同时支持简体与繁体译稿）与查看完整规约表
bst term -f examples/audit_demo_draft.md
bst term --list

# 5. 编译多轨（悉昙 + 天城 + IAST + 汉译 + 校记）多字体 Word 文档 (.docx) 或讲义 (.html)
bst export -f examples/prajnaparamita_hrdaya.md -o out/心经梵汉对勘示例.docx --siddham-sign
```

## 字体安装与显示说明

Python 版导出的 `.docx` 与 `.html` 通过标准字体名指定排版，不内嵌字库二进制文件（免安装版导出的 `.docx` 默认内嵌悉昙字体）。为获得完整显示效果，请确保本机装有以下字体：

- **罗马字（IAST）**：`Times New Roman`（Windows / macOS 系统自带）
- **中文汉字**：`宋体 (SimSun)`（Windows 系统自带）
- **Unicode 悉昙体（`U+11580..U+115FF`）**：请安装开源字体 [Noto Sans Siddham](https://fonts.google.com/noto/specimen/Noto+Sans+Siddham)，否则 Word 会显示方框或叠错的字。网页工作台的「复制到 Word」会带上这个字体名；「只复制文字」不带字体，贴进 Word 后须自己改字体。
- **天城体（`U+0900..U+097F`）**：推荐安装 [Noto Serif Devanagari](https://fonts.google.com/noto/specimen/Noto+Serif+Devanagari)（HTML 讲义在未装 Noto 时会自动回退至 Windows 自带的 `Nirmala UI`）。Word 遇到没装的字体会自行换一种；讲义若要给没装 Noto 的电脑看，导出时请加 `--deva-font "Nirmala UI"`，Windows 自带这种字体。网页工作台第 4 页也可选择，开头就选在 Nirmala UI。

## 已知限制与编码约定

1. **标准拼写往返范围**：小写标准梵文拼写在 IAST、天城体、悉昙体与 SLP1 之间可往返还原。开启空格处连写后的悉昙不在此列，见第 8 条。大写拉丁字母经天城/悉昙往返后归为小写；天城体合体圣音 `ॐ`（`U+0950`）往返归一为 `oṃ`（`ओं`）；悉昙异体元音字形（`U+115D8..U+115DD`）回转归一为标准元音；ISO 15919 字符（`r̥`、`ē`、`ō`）在输入端单向归一为标准 IAST；Harvard-Kyoto（`hk`）在辅音后接 `lR` 时存在 `l + ṛ` 与 `ḷ` 的编码体系固有同形歧义。
2. **行内英文括注与 `--fix-sandhi` 适用范围**：`convert_script` 自动保护反引号行内代码 `` `...` ``、网址与大正藏经号（如 `T08n0251`），梵文句内若夹杂普通拉丁英文括注请以反引号包裹以免被当作梵文音素转写；`bst lint` 默认修复模式不改动英文行，显式选配的 `--fix-sandhi` 仅建议用于纯梵文经文底本。
3. **输入方案选错时的提醒**：引擎不猜测输入方案，不认得的字母原样留下。选 HK 或 SLP1 而文中有 IAST 字母、或选 IAST 而文中像 HK、SLP1 时，网页工作台会先列出这些行请您核对，`bst convert`、`bst meter`、`bst export` 只在 stderr 提醒，输出与退出码不变。HK 与 SLP1 共用多数字母而读音不同（`R` 在 HK 是 `ṛ`，在 SLP1 是 `ṇ`），两种读法不同时提醒会一并列出，较像的排在前面，由您选定。文中查出两种写法的词时（不论同在一行还是分处各行），提醒会指出是哪两个词，工作台也不给任何整篇改选的按钮（IAST 也不给）：请把它们分成不同的行，各自转写。判断的根据是拼写与一份常用词表，混写有时查不出来，少见的词与原书的错字也可能判错（这时请自己选定输入方案，再点「维持」）；只有词首一个大写的词，也可能是人名、英文或句首：照 IAST 读时，按 SLP1 读出极常用的词才一律提醒（`Paw`、`Bavati`）；其余的（`Darma`、`Pala`，以及英文 `Palace`）只在这一行有竖线（`|`、`॥`）、另有 SLP1 写法的词，或讲义因标签、`namo`、`iti` 一类常见词而把这一行当作梵文时提醒，旁边有 IAST 字母时不提醒；也有从不提醒的（`Siva`、`Sata`）。照 HK 读时，词首字母会因此改读的也提醒（`Darma` 读成 `ḍarma`，`Gordon` 读成 `ṅordon`）。全无大写的词，含有 IAST 没有的字母时提醒（`ziva`、`deza`）。导出之前，这一行所照的写法里没有的字母（如 `[IAST]` 行里 `gaxa` 的 `x`）也会指出，因为它会原样夹在梵字里。罗马字行里的全角字母与杖号，工作台、`bst meter` 与 `bst export` 照平常的字母与竖线读；`bst convert` 原样留下。若选「维持」或「不改」，就完全照原样转写、导出。会转写的行都会检查，但检查只是尽力而为，没有提醒不等于没有错，请仍以结果为准核对一遍。HK 写法里每个大写都算数，句首也一样：`[HK] Namo` 读作 `ṇamo`，这一点只有免安装版会指出。导出讲义时，HK 写法的行须在行首加 `[HK]`；SLP1 写法的行请先转成 IAST；英文行标上 `[ZH]` 才保证原样排。
4. **连续元音消歧约定（`aï` / `aü`）**：天城体或悉昙体中相邻独立元音 `a + i`、`a + u`（如 `प्रउग`、`अइ`）转写为 IAST 时采用校本通行的分音符 `praüga`、`aï`（HK 转写作 `pra:uga`、`a:i`），避免回转时误并为双元音 `ai`/`au`。
5. **Unicode 悉昙区辅音后 `ḷ`/`ḹ` 约定**：现行 Unicode Siddham 码表中 `U+115B6` 与 `U+115B7` 两码位悬空未分配。遇辅音后接成音节辅音 `ḷ`/`ḹ`（如 `kḷpta`）时，本工具约定以「止音符 `U+115BF` + 独立元音 `U+11588`/`U+11589`」编码。
6. **吠陀声调与罕见符号**：吠陀高低重音符、舌根音（jihvāmūlīya）与唇音（upadhmānīya）不在本工具古典与佛教梵语音素表内，转换时原样透传。
7. **偈颂分行版式与校记行约定**：测律模块（`bst meter`）支持一句一行（四行分写）与半颂一行（两行分写）版式，逐句音节增减定位须以换行或句读（`|` / `||`）分隔（整首四句连写为单行且无句读时不自动切分）。以 `>` 起首的行视为校勘记（名相审校时自动跳过，排版导出时渲染为缩进校记段落）；学者若有特定译场体例需求，可通过 `--custom` 挂载自定义 JSON 规则。
8. **空格处连写（界面勾选「空格处自动连写」、`--join-spaces`、`join_spaces=True`）**：只改悉昙输出。前一个词以辅音收尾时去掉其后的空格，与下一个词的首字母写成一字（`bhagavat uṣṇīṣa` 的 `t` 与 `u` 合成 `tu`），下一个词以辅音起首则叠成合体字（`sphur jvala` 的 `rjva`），词尾不留止音符。元音、`ṃ`、`ḥ` 收尾处空格照旧（`oṃ ruru`）；换行、`|`、`||`、数字、其他标点、反引号片段与经号之前都不连；不做连音变化（`sarva artha` 不变）。不间断空格与全角空格同样算空格，制表符不算。网页工作台与免安装版默认勾选，取消后与 0.1.5 的结果相同；命令行与 Python 函数默认不连写。输入本身是悉昙时保持原样。须知三点：连写后的悉昙转回 IAST 时，去掉的空格不会复原（`bhagavatuṣṇīṣa`），词尾塞音与 `h` 相连处回转读作送气音（`tat hūṃ` 回转为 `tathūṃ`）；单写的种子字若跟在辅音收尾的词后面也会被连上（`buddhānām a vi ra` 的 `a` 并入 `ma`，`phaṭ svāhā` 成 `ṭsvā`），不想连处请换行、加 `|`，或取消勾选；合体字能否叠成一字取决于字体：随包的 Noto Sans Siddham 里，三十三个辅音两两相叠的 1,089 种组合都叠成一字（在 Chrome 里按字宽量得），别的悉昙字体未试。

## 运行测试套件

```bash
python -m unittest discover -s tests -v
```

免安装版另有自己的测试，见 [`standalone/README.md`](./standalone/README.md)。

## 缘起与致谢

本工具源自梵文佛典写本、校订本与古典汉译经轨的日常独立译勘研究实务。名相书证均据中华电子佛典协会（CBETA）《大正新修大藏经》文本逐条核验；在梵语音韵边界推演、多文种偈颂测律及跨平台回归测试的研发打磨过程中，OpenAI 模型与 Codex 提供了重要工程助力。谨将此实务工具链无偿开源回馈梵语文献学与佛学研究社群，并持续扩充语料与长期维护。

## 引用与许可

学术引用信息见 [CITATION.cff](./CITATION.cff)。本项目采用 [MIT License](./LICENSE) 许可协议开源。
