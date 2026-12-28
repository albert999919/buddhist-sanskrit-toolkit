"""Command-line interface (``bst``) for Buddhist Sanskrit Toolkit.

Exit code conventions:
- ``0``: Command succeeded and no error-level findings (or valid meter).
- ``1``: Audit found error-level issues (or unverified/irregular meter under ``--strict``).
- ``2``: Usage, file I/O, encoding, or schema error.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict
import difflib
import json
from pathlib import Path
import shutil
import sys

from . import __version__
from .exporter import FONT_DEVA, SUPPORTED_EXPORT_EXTENSIONS, export_docx, export_html, find_collation_conflicts
from .linter import fix_iast, lint_iast
from .meter import analyze_verse
from .scheme_check import SchemeConflict, describe_conflicts, find_scheme_conflicts
from .terminology import audit_terminology, load_terminology
from .translit import ROMAN_SCHEMES, SUPPORTED_SCRIPTS, convert_script, normalize_roman_width
from .web import serve_workbench


def _configure_stdio_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconf = getattr(stream, "reconfigure", None)
        if callable(reconf):
            reconf(encoding="utf-8")


def _read_utf8_file_with_bom(path_str: str) -> tuple[str, bool]:
    path = Path(path_str)
    if not path.exists():
        raise FileNotFoundError(f"Input file not found: {path}")
    raw_bytes = path.read_bytes()
    has_bom = raw_bytes.startswith(b"\xef\xbb\xbf")
    try:
        return raw_bytes.decode("utf-8-sig"), has_bom
    except UnicodeDecodeError as exc:
        raise ValueError(
            f"File '{path}' is not UTF-8 encoded ({exc}). Please convert the file to UTF-8 first."
        ) from exc


def _read_utf8_file(path_str: str) -> str:
    text, _bom = _read_utf8_file_with_bom(path_str)
    return text


def _read_input_text(text_arg: str | None, file_arg: str | None) -> str:
    if file_arg:
        return _read_utf8_file(file_arg)
    if text_arg is not None:
        return text_arg
    if not sys.stdin.isatty():
        return sys.stdin.read()
    raise ValueError("Provide input text, --file PATH, or pipe via stdin.")


def _warn_conflicts(conflicts: list[SchemeConflict], advice: str) -> None:
    """Print to stderr only: stdout and the exit code stay as they are."""
    if conflicts:
        print(f"{describe_conflicts(conflicts)}\n{advice}", file=sys.stderr)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="bst",
        description="梵典津梁 (Buddhist Sanskrit Toolkit): Sanskrit-Chinese Buddhist philology & translation CLI.",
    )
    parser.add_argument("-V", "--version", action="version", version=f"%(prog)s {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)

    # 1. convert
    p_conv = sub.add_parser("convert", help="Convert Sanskrit between IAST, Devanagari, Siddham, HK, and SLP1.")
    p_conv.add_argument("text", nargs="?", help="Input text string (or use -f / stdin).")
    p_conv.add_argument("-f", "--file", help="Path to UTF-8 input file.")
    p_conv.add_argument("-s", "--source", choices=SUPPORTED_SCRIPTS, default="iast", help="Source script.")
    p_conv.add_argument("-t", "--target", choices=SUPPORTED_SCRIPTS, default="siddham", help="Target script.")
    p_conv.add_argument("--siddham-sign", action="store_true", help="Prepend Siddham invocation sign (U+115C1).")
    p_conv.add_argument("--strip-siddham-sign", action="store_true", help="Strip Siddham invocation sign on input.")
    p_conv.add_argument("--join-spaces", action="store_true", help="In Siddham, write a word-final consonant in one akṣara with the next word (bhagavat uṣṇīṣa: tu). Spaces after vowels, ṃ and ḥ stay; no sandhi is applied.")
    p_conv.add_argument("-o", "--output", help="Write converted result to file.")

    # 2. lint
    p_lint = sub.add_parser("lint", help="Audit IAST Sanskrit text for diacritic normalization and sandhi.")
    p_lint.add_argument("text", nargs="?", help="Input IAST string (or use -f / stdin).")
    p_lint.add_argument("-f", "--file", help="Path to UTF-8 input file.")
    p_lint.add_argument(
        "--orthography",
        choices=("standard", "homorganic", "anusvara"),
        default="standard",
        help="Editorial nasal/sandhi convention (default: standard).",
    )
    p_lint.add_argument("--no-bija-exempt", action="store_true", help="Disable mantra bījākṣara exemptions.")
    p_lint.add_argument("--fix", action="store_true", help="Output normalized/auto-fixed IAST text.")
    p_lint.add_argument("--fix-sandhi", action="store_true", help="Opt into rewriting word-final -m/-ṃ sandhi on fix.")
    p_lint.add_argument("--fix-case", action="store_true", help="Opt into lowercasing mid-compound capitals on fix.")
    p_lint.add_argument("--diff", action="store_true", help="Show unified diff of proposed fixes without modifying.")
    p_lint.add_argument("--dry-run", action="store_true", help="Preview --in-place diff without writing to disk.")
    p_lint.add_argument("--in-place", action="store_true", help="Write fixes back to --file (creates .bak backup).")
    p_lint.add_argument("--no-backup", action="store_true", help="Skip creating .bak backup with --in-place.")
    p_lint.add_argument("--json", action="store_true", help="Output structured JSON diagnostics.")

    # 3. meter
    p_meter = sub.add_parser("meter", help="Analyze Sanskrit verse prosody (Chandas) across all 5 scripts.")
    p_meter.add_argument("text", nargs="?", help="Input verse string (or use -f / stdin).")
    p_meter.add_argument("-f", "--file", help="Path to UTF-8 verse file.")
    p_meter.add_argument("-s", "--source", choices=SUPPORTED_SCRIPTS, default="iast", help="Input script.")
    p_meter.add_argument("--bhs", action="store_true", help="Enable Buddhist Hybrid Sanskrit (BHS) permissive mode.")
    p_meter.add_argument("--strict", action="store_true", help="Exit with code 1 if verse meter is invalid/unclassified.")
    p_meter.add_argument("--json", action="store_true", help="Output JSON analysis.")

    # 4. term
    p_term = sub.add_parser("term", help="Audit Chinese / bilingual drafts against Tang-Song canonical terminology.")
    p_term.add_argument("text", nargs="?", help="Input translation draft (or use -f / stdin).")
    p_term.add_argument("-f", "--file", help="Path to UTF-8 translation file.")
    p_term.add_argument("--custom", help="Path to custom JSON terminology ruleset.")
    p_term.add_argument("--no-align", action="store_true", help="Disable Sanskrit-Chinese adjacent-line alignment hints.")
    p_term.add_argument("--no-consistency", action="store_true", help="Disable intra-document stratum consistency hints.")
    p_term.add_argument("--list", action="store_true", help="List all built-in Tang-Song terminology rules.")
    p_term.add_argument("--json", action="store_true", help="Output JSON report.")

    # 5. export
    p_exp = sub.add_parser("export", help="Compile Sanskrit-Chinese draft into multi-font .docx or .html.")
    p_exp.add_argument("-f", "--file", required=True, help="Path to UTF-8 Markdown/text collation file.")
    p_exp.add_argument("-o", "--output", required=True, help="Output .docx or .html file path.")
    p_exp.add_argument("--title", default="梵汉佛典对勘译稿", help="Document title.")
    p_exp.add_argument("--no-devanagari", action="store_true", help="Do not auto-generate Devanāgarī track.")
    p_exp.add_argument("--no-siddham", action="store_true", help="Do not auto-generate Siddham track.")
    p_exp.add_argument("--siddham-sign", action="store_true", help="Prepend Siddham sign U+115C1 on first line.")
    p_exp.add_argument("--join-spaces", action="store_true", help="In Siddham, write a word-final consonant in one akṣara with the next word (bhagavat uṣṇīṣa: tu). Spaces after vowels, ṃ and ḥ stay; no sandhi is applied.")
    p_exp.add_argument(
        "--deva-font",
        default=FONT_DEVA,
        metavar="NAME",
        help=f"Devanāgarī font named in the .docx (default: {FONT_DEVA}; 'Nirmala UI' comes with Windows).",
    )

    # 6. web
    p_web = sub.add_parser("web", help="Launch local offline bilingual web workbench.")
    p_web.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1).")
    p_web.add_argument("--port", type=int, default=8765, help="Bind port (default: 8765).")
    p_web.add_argument("--no-browser", action="store_true", help="Do not auto-open browser tab.")

    return parser


def main(argv: list[str] | None = None) -> int:
    _configure_stdio_utf8()
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        if args.command == "convert":
            raw = _read_input_text(args.text, args.file)
            _warn_conflicts(find_scheme_conflicts(raw, args.source), "请核对 -s 选项。 / Please check the -s option.")
            res = convert_script(
                raw,
                args.source,
                args.target,
                prepend_siddham_sign=args.siddham_sign,
                strip_siddham_sign=args.strip_siddham_sign,
                join_spaces=args.join_spaces,
            )
            if args.output:
                Path(args.output).write_bytes(res.encode("utf-8"))
            else:
                sys.stdout.buffer.write((res + ("\n" if not res.endswith("\n") else "")).encode("utf-8"))
                sys.stdout.buffer.flush()
            return 0

        if args.command == "lint":
            raw = _read_input_text(args.text, args.file)
            exempt = not args.no_bija_exempt
            issues = lint_iast(raw, exempt_mantra_bija=exempt, orthography=args.orthography)
            wants_fix = args.fix or args.in_place or args.diff or args.dry_run
            fixed = (
                fix_iast(
                    raw,
                    fix_sandhi=args.fix_sandhi,
                    lowercase_compounds=args.fix_case,
                    exempt_mantra_bija=exempt,
                    orthography=args.orthography,
                )
                if wants_fix
                else None
            )

            if args.diff or args.dry_run:
                assert fixed is not None
                label = args.file or "<input>"
                diff_lines = list(
                    difflib.unified_diff(
                        raw.splitlines(keepends=True),
                        fixed.splitlines(keepends=True),
                        fromfile=f"a/{label}",
                        tofile=f"b/{label}",
                    )
                )
                if diff_lines:
                    sys.stdout.writelines(diff_lines)
                else:
                    print("No changes proposed.")
                return 0

            if args.in_place:
                if not args.file:
                    raise ValueError("--in-place requires --file.")
                assert fixed is not None
                fpath = Path(args.file)
                _orig_txt, had_bom = _read_utf8_file_with_bom(args.file)
                if fixed == raw:
                    print(f"No changes needed for {fpath}")
                    return 0
                if not args.no_backup:
                    bak = fpath.with_suffix(fpath.suffix + ".bak")
                    if not bak.exists():
                        shutil.copy2(fpath, bak)
                        print(f"Backup saved to {bak}")
                    else:
                        print(f"Preserving existing original backup at {bak}")
                out_bytes = (b"\xef\xbb\xbf" if had_bom else b"") + fixed.encode("utf-8")
                fpath.write_bytes(out_bytes)
                print(f"Normalized IAST written to {fpath}")
                return 0

            if args.fix:
                assert fixed is not None
                if args.json:
                    print(
                        json.dumps(
                            {"issues": [asdict(i) for i in issues], "fixed_text": fixed},
                            ensure_ascii=False,
                            indent=2,
                        )
                    )
                else:
                    out_s = fixed + ("" if fixed.endswith(("\n", "\r")) else "\n")
                    sys.stdout.buffer.write(out_s.encode("utf-8"))
                    sys.stdout.buffer.flush()
                return 0

            if args.json:
                print(json.dumps([asdict(i) for i in issues], ensure_ascii=False, indent=2))
            elif not issues:
                print("OK: No IAST philological issues detected.")
            else:
                for it in issues:
                    sug = f" -> 参考: {it.suggestion}" if it.suggestion else ""
                    print(f"[{it.severity.upper()}] {it.rule_id} L{it.line}:C{it.column} '{it.token}': {it.message_zh}{sug}")
            return 1 if any(i.severity == "error" for i in issues) else 0

        if args.command == "meter":
            raw = _read_input_text(args.text, args.file)
            if args.source in ROMAN_SCHEMES:
                raw = normalize_roman_width(raw)
            _warn_conflicts(find_scheme_conflicts(raw, args.source), "请核对 -s 选项。 / Please check the -s option.")
            res_m = analyze_verse(raw, source_script=args.source, bhs_mode=args.bhs)
            if args.json:
                payload = {
                    "meter_name": res_m.meter_name,
                    "meter_name_zh": res_m.meter_name_zh,
                    "is_valid": res_m.is_valid,
                    "collation_warnings_zh": res_m.collation_warnings_zh,
                    "collation_warnings_en": res_m.collation_warnings_en,
                    "padas": [asdict(p) | {"syllable_count": p.syllable_count} for p in res_m.padas],
                }
                print(json.dumps(payload, ensure_ascii=False, indent=2))
            else:
                status = "VALID" if res_m.is_valid else "CHECK"
                print(f"[{status}] 格律: {res_m.meter_name_zh} ({res_m.meter_name})")
                for p in res_m.padas:
                    print(f"  Pāda {p.index} ({p.syllable_count} syl, {p.matra_total} mātrā): {p.symbols}  |  {p.raw_text}")
                    for note in p.notes_zh:
                        print(f"    - {note}")
            return 1 if (args.strict and not res_m.is_valid) else 0

        if args.command == "term":
            if args.list:
                rules = load_terminology(args.custom)
                if args.json:
                    print(json.dumps([asdict(r) for r in rules], ensure_ascii=False, indent=2))
                else:
                    for r in rules:
                        bad = "、".join(r.forbidden_zh) if r.forbidden_zh else "(仅对齐核查)"
                        print(
                            f"{r.rule_id} [{r.period}/{r.attestation}] | {r.sanskrit_iast} -> "
                            f"定名「{r.preferred_zh}」 (排查: {bad}) [{r.citation}]"
                        )
                return 0

            raw = _read_input_text(args.text, args.file)
            matches = audit_terminology(
                raw,
                custom_rules_path=args.custom,
                check_bilingual_alignment=not args.no_align,
                check_consistency=not args.no_consistency,
            )
            if args.json:
                print(json.dumps([asdict(m) for m in matches], ensure_ascii=False, indent=2))
            elif not matches:
                print("OK: 译稿契合内置唐宋译名规约，未检出待核查项。")
            else:
                for m in matches:
                    print(
                        f"[{m.severity.upper()}] {m.rule_id} L{m.line}:C{m.column} "
                        f"「{m.matched_text}」 -> 「{m.preferred_zh}」: {m.message_zh}"
                    )
            return 1 if any(m.severity == "error" for m in matches) else 0

        if args.command == "export":
            raw = _read_utf8_file(args.file)
            out_path = Path(args.output)
            ext = out_path.suffix.lower()
            if ext not in SUPPORTED_EXPORT_EXTENSIONS:
                raise ValueError(
                    f"Unsupported output extension '{ext}'. Supported extensions: {sorted(SUPPORTED_EXPORT_EXTENSIONS)}"
                )
            _warn_conflicts(
                find_collation_conflicts(raw),
                "HK 写法的行请在行首加 [HK]，IAST 写法的行用 [IAST]，英文或人名的行用 [ZH]，SLP1 写法的行请先转成 IAST。 / "
                "Put [HK] before Harvard-Kyoto lines, [IAST] before IAST lines and [ZH] before English or names; "
                "convert SLP1 lines to IAST first.",
            )
            if ext in (".html", ".htm"):
                export_html(
                    raw,
                    out_path,
                    title=args.title,
                    auto_devanagari=not args.no_devanagari,
                    auto_siddham=not args.no_siddham,
                    prepend_siddham_sign=args.siddham_sign,
                    join_spaces=args.join_spaces,
                )
            else:
                export_docx(
                    raw,
                    out_path,
                    title=args.title,
                    auto_devanagari=not args.no_devanagari,
                    auto_siddham=not args.no_siddham,
                    prepend_siddham_sign=args.siddham_sign,
                    devanagari_font=args.deva_font,
                    join_spaces=args.join_spaces,
                )
            print(f"Exported collation document to {out_path}")
            return 0

        if args.command == "web":
            if not (1 <= args.port <= 65535):
                raise ValueError(f"Port must be between 1 and 65535, got {args.port}.")
            serve_workbench(host=args.host, port=args.port, open_browser=not args.no_browser)
            return 0

    except (FileNotFoundError, ValueError, json.JSONDecodeError, OSError, OverflowError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
