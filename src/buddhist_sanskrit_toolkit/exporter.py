"""Zero-dependency OpenXML (.docx) and HTML multi-script exporter.

Enforces consistent four-slot philological font bindings in generated Word documents:
- Latin / IAST: ``Times New Roman``
- Chinese (CJK & fullwidth punctuation): ``SimSun`` (宋体)
- Unicode Siddham (U+11580..U+115FF): ``Noto Sans Siddham``
- Devanāgarī (U+0900..U+097F): ``Noto Serif Devanagari``, or another font named by the caller. Word replaces a font
  that is not installed, and on Windows takes the small ``Kokila``; ``Nirmala UI`` comes with Windows 8 and later.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from functools import partial
import html
from pathlib import Path
import re
import unicodedata
from xml.sax.saxutils import escape as xml_escape
import zipfile

from .linter import _classify_line_as_sanskrit
from .scheme_check import SchemeConflict, _blank_protected_spans, _misread_words, conflicts_in_lines, leftover_conflict
from .translit import convert_script, normalize_roman_width

FONT_LATIN = "Times New Roman"
FONT_CJK = "SimSun"
FONT_SIDDHAM = "Noto Sans Siddham"
FONT_DEVA = "Noto Serif Devanagari"

SUPPORTED_EXPORT_EXTENSIONS = {".docx", ".html", ".htm"}

# XML 1.0 illegal control characters and non-characters
_ILLEGAL_XML_CHARS_RE = re.compile(
    "[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]"
)

_CHINESE_PUNCT_CHARS = frozenset("“”·…—–《》〈〉「」『』【】〔〕（）［］｛｝、。，；：！？")


def sanitize_xml_text(text: str) -> str:
    """Strip characters disallowed in well-formed XML 1.0 documents."""
    return _ILLEGAL_XML_CHARS_RE.sub("", text)


@dataclass(slots=True)
class TextSegment:
    script_class: str  # "latin" | "cjk" | "siddham" | "devanagari"
    text: str


@dataclass(slots=True)
class TrackLine:
    track: str  # "heading" | "siddham" | "devanagari" | "iast" | "chinese" | "note"
    text: str


@dataclass(slots=True)
class CollationBlock:
    heading: str = ""
    lines: list[TrackLine] = field(default_factory=list)


def _classify_char(ch: str) -> str | None:
    """Classify a single character into a font script class, or None if script-neutral."""
    if ch in (" ", "\t", "\u200c", "\u200d", "\u2018", "\u2019"):
        return None
    cp = ord(ch)
    if 0x11580 <= cp <= 0x115FF:
        return "siddham"
    if 0x0900 <= cp <= 0x097F:
        return "devanagari"
    if (
        ch in _CHINESE_PUNCT_CHARS
        or (0x3000 <= cp <= 0x303F)
        or (0x3400 <= cp <= 0x4DBF)
        or (0x4E00 <= cp <= 0x9FFF)
        or (0xF900 <= cp <= 0xFAFF)
        or (0xFF00 <= cp <= 0xFFEF)
        or (0x20000 <= cp <= 0x323AF)
    ):
        return "cjk"
    if unicodedata.east_asian_width(ch) in ("W", "F"):
        return "cjk"
    return "latin"


def segment_by_script(text: str) -> list[TextSegment]:
    """Split mixed-script line into homogeneous script runs while keeping ZWJ/spaces attached."""
    clean = sanitize_xml_text(text)
    if not clean:
        return []

    first_cls = next((_classify_char(c) for c in clean if _classify_char(c) is not None), "latin")
    segments: list[TextSegment] = []
    curr_cls = first_cls
    buf: list[str] = []

    for ch in clean:
        cls = _classify_char(ch)
        eff_cls = curr_cls if cls is None else cls
        if eff_cls == curr_cls or not buf:
            curr_cls = eff_cls
            buf.append(ch)
        else:
            segments.append(TextSegment(curr_cls, "".join(buf)))
            curr_cls = eff_cls
            buf = [ch]

    if buf:
        segments.append(TextSegment(curr_cls, "".join(buf)))
    return segments


_EXPLICIT_PREFIX_MAP = {
    "iast": "iast",
    "hk": "iast",  # converted to IAST first
    "deva": "devanagari",
    "sidd": "siddham",
    "zh": "chinese",
    "note": "note",
}
_EXPLICIT_PREFIX_RE = re.compile(r"^\[(iast|hk|deva|sidd|zh|note)\]\s*(.*)$", re.IGNORECASE)


_LATIN_LETTER_RE = re.compile("[A-Za-zÀ-ɏḀ-ỿ]")


def _roman(line: str) -> str:
    """A line with Latin letters as it is read: full-width letters, bars and daṇḍas in their ordinary form. Other lines stay.

    The check and the conversion both work on this, so that they never see different letters.
    """
    plain = normalize_roman_width(line)
    return plain if _LATIN_LETTER_RE.search(plain) else line


def _tagged(line: str) -> tuple[str, str] | None:
    """The tag of a line in lower case and the text after it, or None. Romanized text is given as ``_roman`` reads it."""
    m = _EXPLICIT_PREFIX_RE.match(_roman(line))
    if m is None:
        return None
    tag = m.group(1).lower()
    return tag, (m.group(2) if tag in ("iast", "hk") else line[m.start(2) :]).strip()


def _untagged_track(line: str) -> str:
    """The track of a line without a tag: ``iast`` lines are converted, ``prose`` is Latin text that is left as it is.

    ``find_collation_conflicts`` asks here too, so that no line is converted without having been checked.
    """
    line = _roman(line)
    classes = {_classify_char(c) for c in line}
    if "siddham" in classes:
        return "siddham"
    if "cjk" in classes:
        return "chinese"
    if any(0x0904 <= ord(c) <= 0x0963 for c in line):
        return "devanagari"
    if _classify_line_as_sanskrit(line) or re.fullmatch(r"[aāiīuūeo][ṃḥ]?(?:\s*\|\|?)?", line.lower()):
        return "iast"
    return "prose"


def parse_collation_text(
    text: str,
    *,
    auto_devanagari: bool = True,
    auto_siddham: bool = True,
    prepend_siddham_sign: bool = False,
    join_spaces: bool = False,
) -> list[CollationBlock]:
    """Parse structured Markdown/plain-text Sanskrit-Chinese blocks while preserving line order.

    Supports both LF and CRLF blank lines, optional explicit prefixes (``[IAST]``, ``[HK]``, ``[DEVA]``,
    ``[SIDD]``, ``[ZH]``, ``[NOTE]``), and avoids misclassifying English prose lines as Sanskrit. A ``[HK]``
    line is converted to IAST and then treated like an ``[IAST]`` line. ``join_spaces`` writes a word-final
    consonant in one akṣara with the next word in the Siddham lines made here; a ``[SIDD]`` line stays as written.
    """
    normalized = text.strip()
    if not normalized:
        return []

    raw_blocks = [b.strip() for b in re.split(r"(?:\r?\n[ \t]*){2,}", normalized) if b.strip()]
    blocks: list[CollationBlock] = []
    siddham_sign_used = False

    for rb in raw_blocks:
        blk = CollationBlock()
        raw_lines = [ln.strip() for ln in rb.splitlines() if ln.strip()]

        # Pre-check if non-apparatus body lines already supply explicit Siddham or Devanagari tracks
        body_probe_lines = [
            ln
            for ln in map(_roman, raw_lines)
            if not ln.startswith(("#", ">")) and not ln.lower().startswith("[note]")
        ]
        has_explicit_sidd = any(
            ln.lower().startswith("[sidd]") or any(0x11580 <= ord(c) <= 0x115FF for c in ln)
            for ln in body_probe_lines
        )
        has_explicit_deva = any(
            ln.lower().startswith("[deva]")
            or (any(0x0904 <= ord(c) <= 0x0963 for c in ln) and not any(0x4E00 <= ord(c) <= 0x9FFF for c in ln))
            for ln in body_probe_lines
        )

        for line in raw_lines:
            if line.startswith("#"):
                title = line.lstrip("#").strip()
                blk.heading = f"{blk.heading} {title}".strip() if blk.heading else title
                continue
            if line.startswith(">"):
                blk.lines.append(TrackLine("note", line.lstrip(">").strip()))
                continue

            tagged = _tagged(line)
            if tagged is not None:
                tag, content = tagged
                track = _EXPLICIT_PREFIX_MAP[tag]
                if tag == "hk":
                    content = convert_script(content, "hk", "iast")
                if track == "iast":
                    emit_sidd = auto_siddham and not has_explicit_sidd
                    _append_iast_with_auto_tracks(
                        blk,
                        content,
                        auto_devanagari=(auto_devanagari and not has_explicit_deva),
                        auto_siddham=emit_sidd,
                        use_sign=(prepend_siddham_sign and not siddham_sign_used),
                        join_spaces=join_spaces,
                    )
                    if prepend_siddham_sign and emit_sidd:
                        siddham_sign_used = True
                else:
                    blk.lines.append(TrackLine(track, content))
                continue

            track = _untagged_track(line)
            if track == "iast":
                emit_sidd = auto_siddham and not has_explicit_sidd
                _append_iast_with_auto_tracks(
                    blk,
                    _roman(line),
                    auto_devanagari=(auto_devanagari and not has_explicit_deva),
                    auto_siddham=emit_sidd,
                    use_sign=(prepend_siddham_sign and not siddham_sign_used),
                    join_spaces=join_spaces,
                )
                if prepend_siddham_sign and emit_sidd:
                    siddham_sign_used = True
            else:
                # Latin prose or metadata is set beside the Chinese lines, in a Latin font and not transliterated
                blk.lines.append(TrackLine("chinese" if track == "prose" else track, line))

        blocks.append(blk)

    return blocks


def find_collation_conflicts(text: str) -> list[SchemeConflict]:
    """List draft lines whose romanization does not fit the way ``parse_collation_text`` reads them.

    Covers ``[HK]`` lines with IAST letters or SLP1 spelling, and lines read as IAST (or kept as plain prose) that
    look like Harvard-Kyoto or SLP1. A prose line is listed if at least two different words, or half of all words,
    look so. Lines that will be converted are also listed if some of their letters cannot be, such as the ``w`` of
    ``wax`` in IAST, which would stand among the Siddham letters; if the line is listed for its spelling already, they
    are named in ``left``. Headings, notes and other tracks are left out.
    """
    converted: list[tuple[int, str, str]] = []
    prose: list[tuple[int, str, str]] = []
    for number, raw in enumerate(text.splitlines(), 1):
        raw = raw.strip()
        if not raw or raw.startswith(("#", ">")):
            continue
        # line by line, as they are converted: two backticks in different lines are no pair
        tagged = _tagged(raw)
        if tagged is not None:
            tag, content = tagged
            if tag in ("iast", "hk"):
                converted.append((number, _blank_protected_spans(content).strip(), tag))
            continue
        line = _blank_protected_spans(_roman(raw))
        track = _untagged_track(raw)
        if track == "iast":
            converted.append((number, line.strip(), "iast"))
        elif track == "prose":
            words = re.findall(r"[^\W\d_]+", line)
            odd = _misread_words(line)
            if len(set(odd)) >= 2 or 2 * len(odd) >= len(words) > 0:
                prose.append((number, line.strip(), "iast"))
    found = {c.line: c for c in [*conflicts_in_lines(converted, sanskrit=True), *conflicts_in_lines(prose)]}
    for number, line, scheme in converted:
        conflict = leftover_conflict(number, line, scheme)
        if conflict and number in found:
            found[number] = replace(found[number], left=conflict.unread[0][1])
        elif conflict:
            found[number] = conflict
    return [found[number] for number in sorted(found)]


def _append_iast_with_auto_tracks(
    blk: CollationBlock,
    iast_line: str,
    *,
    auto_devanagari: bool,
    auto_siddham: bool,
    use_sign: bool,
    join_spaces: bool = False,
) -> None:
    if auto_siddham:
        blk.lines.append(
            TrackLine(
                "siddham",
                convert_script(
                    iast_line, "iast", "siddham", prepend_siddham_sign=use_sign, join_spaces=join_spaces
                ),
            )
        )
    if auto_devanagari:
        blk.lines.append(TrackLine("devanagari", convert_script(iast_line, "iast", "devanagari")))
    blk.lines.append(TrackLine("iast", iast_line))


def _build_run_xml(
    seg: TextSegment,
    *,
    size_half_pts: int = 22,
    bold: bool = False,
    italic: bool = False,
    color_hex: str = "1F2328",
    deva_font: str = FONT_DEVA,
) -> str:
    # Bind all four OpenXML font slots consistently per script class so Word CS/EastAsia slots never mismatch
    if seg.script_class == "cjk":
        font = FONT_CJK
        lang = '<w:lang w:val="en-US" w:eastAsia="zh-CN"/>'
        sz = size_half_pts
    elif seg.script_class == "siddham":
        font = FONT_SIDDHAM
        lang = '<w:lang w:val="sa-IN" w:eastAsia="zh-CN" w:bidi="sa-IN"/>'
        sz = size_half_pts + 6
    elif seg.script_class == "devanagari":
        font = xml_escape(sanitize_xml_text(deva_font), {'"': "&quot;"})
        lang = '<w:lang w:val="sa-IN" w:eastAsia="zh-CN" w:bidi="sa-IN"/>'
        sz = size_half_pts + 2
    else:
        font = FONT_LATIN
        lang = '<w:lang w:val="en-US" w:eastAsia="zh-CN"/>'
        sz = size_half_pts

    rfonts = f'<w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:eastAsia="{font}" w:cs="{font}"/>'
    b_xml = "<w:b/><w:bCs/>" if bold else ""
    i_xml = "<w:i/>" if (italic and seg.script_class == "latin") else ""
    escaped = xml_escape(seg.text)
    return (
        f"<w:r>"
        f"<w:rPr>{rfonts}{b_xml}{i_xml}"
        f'<w:color w:val="{color_hex}"/>'
        f'<w:sz w:val="{sz}"/><w:szCs w:val="{sz}"/>'
        f"{lang}"
        f"</w:rPr>"
        f'<w:t xml:space="preserve">{escaped}</w:t>'
        f"</w:r>"
    )


def _build_paragraph_xml(
    text: str,
    *,
    size_half_pts: int = 22,
    bold: bool = False,
    italic: bool = False,
    color_hex: str = "1F2328",
    space_before: int = 40,
    space_after: int = 80,
    left_indent: int = 0,
    bottom_border: bool = False,
    deva_font: str = FONT_DEVA,
) -> str:
    # ECMA-376 CT_PPrBase strict element sequence: pBdr -> spacing -> ind
    p_bdr = (
        '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="C8B89A"/></w:pBdr>'
        if bottom_border
        else ""
    )
    spacing = f'<w:spacing w:before="{space_before}" w:after="{space_after}" w:line="320" w:lineRule="auto"/>'
    ind = f'<w:ind w:left="{left_indent}"/>' if left_indent > 0 else ""
    runs = "".join(
        _build_run_xml(
            seg,
            size_half_pts=size_half_pts,
            bold=bold,
            italic=italic,
            color_hex=color_hex,
            deva_font=deva_font,
        )
        for seg in segment_by_script(text)
    )
    return f"<w:p><w:pPr>{p_bdr}{spacing}{ind}</w:pPr>{runs}</w:p>"


def export_docx(
    text: str,
    output_path: str | Path,
    *,
    title: str = "梵汉佛典对勘译稿",
    auto_devanagari: bool = True,
    auto_siddham: bool = True,
    prepend_siddham_sign: bool = False,
    devanagari_font: str = FONT_DEVA,
    join_spaces: bool = False,
) -> Path:
    """Compile Sanskrit-Chinese collation text into a native multi-font OpenXML .docx file."""
    paragraph = partial(_build_paragraph_xml, deva_font=devanagari_font.strip() or FONT_DEVA)
    out = Path(output_path)
    if out.suffix.lower() != ".docx":
        raise ValueError(f"export_docx requires a '.docx' output extension, got '{out.suffix}'.")

    blocks = parse_collation_text(
        text,
        auto_devanagari=auto_devanagari,
        auto_siddham=auto_siddham,
        prepend_siddham_sign=prepend_siddham_sign,
        join_spaces=join_spaces,
    )
    out.parent.mkdir(parents=True, exist_ok=True)

    paragraphs: list[str] = []
    if title:
        paragraphs.append(
            paragraph(
                title,
                size_half_pts=32,
                bold=True,
                color_hex="1B365D",
                space_before=0,
                space_after=240,
                bottom_border=True,
            )
        )

    for blk in blocks:
        if blk.heading:
            paragraphs.append(
                paragraph(
                    blk.heading,
                    size_half_pts=26,
                    bold=True,
                    color_hex="2C4A3E",
                    space_before=200,
                    space_after=80,
                )
            )
        for tl in blk.lines:
            if tl.track == "siddham":
                paragraphs.append(
                    paragraph(tl.text, size_half_pts=24, color_hex="3B2314", space_before=40, space_after=40)
                )
            elif tl.track == "devanagari":
                paragraphs.append(
                    paragraph(tl.text, size_half_pts=22, color_hex="4A3728", space_before=20, space_after=40)
                )
            elif tl.track == "iast":
                paragraphs.append(
                    paragraph(
                        tl.text, size_half_pts=22, italic=True, color_hex="1B365D", space_before=20, space_after=60
                    )
                )
            elif tl.track == "note":
                paragraphs.append(
                    paragraph(
                        f"【校记】{tl.text}",
                        size_half_pts=19,
                        color_hex="57606A",
                        space_before=20,
                        space_after=80,
                        left_indent=360,
                    )
                )
            else:
                paragraphs.append(
                    paragraph(tl.text, size_half_pts=23, color_hex="111111", space_before=40, space_after=80)
                )

    body_xml = "".join(paragraphs)
    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body_xml}"
        "<w:sectPr>"
        '<w:pgSz w:w="11906" w:h="16838"/>'
        '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" '
        'w:header="720" w:footer="720" w:gutter="0"/>'
        "</w:sectPr>"
        "</w:body></w:document>"
    )

    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        '<Override PartName="/word/styles.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
        '<Override PartName="/word/settings.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>'
        "</Types>"
    )

    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )

    doc_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
        'Target="styles.xml"/>'
        '<Relationship Id="rId2" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" '
        'Target="settings.xml"/>'
        "</Relationships>"
    )

    # Without compatibilityMode Word opens the file in the compatibility mode of Word 2007.
    settings_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:compat>"
        '<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>'
        '<w:compatSetting w:name="enableOpenTypeFeatures" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>'
        "</w:compat>"
        "</w:settings>"
    )

    styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:docDefaults><w:rPrDefault><w:rPr>"
        f'<w:rFonts w:ascii="{FONT_LATIN}" w:hAnsi="{FONT_LATIN}" '
        f'w:eastAsia="{FONT_CJK}" w:cs="{FONT_LATIN}"/>'
        '<w:sz w:val="22"/><w:szCs w:val="22"/>'
        "</w:rPr></w:rPrDefault></w:docDefaults>"
        "</w:styles>"
    )

    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml)
        zf.writestr("_rels/.rels", rels_xml)
        zf.writestr("word/_rels/document.xml.rels", doc_rels_xml)
        zf.writestr("word/styles.xml", styles_xml)
        zf.writestr("word/settings.xml", settings_xml)
        zf.writestr("word/document.xml", document_xml)

    return out


def export_html(
    text: str,
    output_path: str | Path,
    *,
    title: str = "梵汉佛典对勘译稿",
    auto_devanagari: bool = True,
    auto_siddham: bool = True,
    prepend_siddham_sign: bool = False,
    join_spaces: bool = False,
) -> Path:
    """Export Sanskrit-Chinese collation text into a self-contained scholarly HTML document."""
    out = Path(output_path)
    if out.suffix.lower() not in (".html", ".htm"):
        raise ValueError(f"export_html requires an '.html' or '.htm' extension, got '{out.suffix}'.")

    blocks = parse_collation_text(
        text,
        auto_devanagari=auto_devanagari,
        auto_siddham=auto_siddham,
        prepend_siddham_sign=prepend_siddham_sign,
        join_spaces=join_spaces,
    )
    out.parent.mkdir(parents=True, exist_ok=True)

    clean_title = sanitize_xml_text(title)
    cards: list[str] = []
    for blk in blocks:
        parts: list[str] = ['<section class="stanza">']
        if blk.heading:
            parts.append(f"<h2>{html.escape(sanitize_xml_text(blk.heading))}</h2>")
        for tl in blk.lines:
            safe_txt = html.escape(sanitize_xml_text(tl.text))
            if tl.track == "siddham":
                parts.append(f'<div class="siddham">{safe_txt}</div>')
            elif tl.track == "devanagari":
                parts.append(f'<div class="deva">{safe_txt}</div>')
            elif tl.track == "iast":
                parts.append(f'<div class="iast">{safe_txt}</div>')
            elif tl.track == "note":
                parts.append(f'<div class="note">【校记】{safe_txt}</div>')
            else:
                parts.append(f'<div class="zh">{safe_txt}</div>')
        parts.append("</section>")
        cards.append("\n".join(parts))

    doc = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{html.escape(clean_title)}</title>
<style>
  body {{
    max-width: 900px;
    margin: 2.5rem auto;
    padding: 0 1.5rem;
    background: #FAF8F5;
    color: #1F2328;
    line-height: 1.75;
    font-family: "Times New Roman", "SimSun", "Songti SC", serif;
  }}
  h1 {{
    font-family: "SimSun", "Songti SC", serif;
    color: #1B365D;
    border-bottom: 2px solid #C8B89A;
    padding-bottom: 0.6rem;
  }}
  .stanza {{
    background: #FFFFFF;
    border: 1px solid #E6DFD3;
    border-radius: 6px;
    padding: 1.25rem 1.5rem;
    margin-bottom: 1.25rem;
    box-shadow: 0 1px 3px rgba(0,0,0,0.03);
  }}
  .stanza h2 {{
    margin-top: 0;
    font-size: 1.15rem;
    color: #2C4A3E;
  }}
  .siddham {{
    font-family: "Noto Sans Siddham", sans-serif;
    font-size: 1.45rem;
    color: #3B2314;
    margin: 0.2rem 0;
  }}
  .deva {{
    font-family: "Noto Serif Devanagari", "Nirmala UI", serif;
    font-size: 1.2rem;
    color: #4A3728;
    margin: 0.2rem 0;
  }}
  .iast {{
    font-family: "Times New Roman", serif;
    font-style: italic;
    font-size: 1.08rem;
    color: #1B365D;
    margin: 0.25rem 0 0.5rem;
  }}
  .zh {{
    font-family: "SimSun", "Songti SC", serif;
    font-size: 1.12rem;
    color: #111111;
    margin: 0.35rem 0;
  }}
  .note {{
    font-family: "SimSun", "Songti SC", serif;
    font-size: 0.94rem;
    color: #57606A;
    border-left: 3px solid #C8B89A;
    padding-left: 0.75rem;
    margin-top: 0.5rem;
  }}
</style>
</head>
<body>
<h1>{html.escape(clean_title)}</h1>
{"".join(cards)}
</body>
</html>
"""
    out.write_text(doc, encoding="utf-8")
    return out
