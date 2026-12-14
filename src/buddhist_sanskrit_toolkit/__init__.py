"""Buddhist Sanskrit Toolkit (梵典津梁).

Zero-dependency computational philology toolkit for Sanskrit-Chinese Buddhist
textual scholarship and translation.
"""

from .translit import SUPPORTED_SCRIPTS, convert_script
from .linter import LintIssue, fix_iast, lint_iast
from .meter import MeterAnalysis, PadaAnalysis, analyze_verse
from .terminology import TermMatch, audit_terminology, load_terminology
from .exporter import export_docx, export_html

__version__ = "0.1.0"

__all__ = [
    "__version__",
    "SUPPORTED_SCRIPTS",
    "convert_script",
    "LintIssue",
    "lint_iast",
    "fix_iast",
    "MeterAnalysis",
    "PadaAnalysis",
    "analyze_verse",
    "TermMatch",
    "load_terminology",
    "audit_terminology",
    "export_docx",
    "export_html",
]
