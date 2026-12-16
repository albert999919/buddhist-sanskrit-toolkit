"""Click through the workbench of the Python package in a real browser: ``python run_workbench.py [chrome|edge]``.

Needs Windows, Node.js 22 and an installed browser. ``BST_HEADLESS=1`` runs without a window. The clipboard is not touched.
"""

from __future__ import annotations

from pathlib import Path
import subprocess
import sys
import threading

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "src"))

from buddhist_sanskrit_toolkit.web import WorkbenchHandler, _ExclusiveThreadingHTTPServer  # noqa: E402


def main() -> int:
    server = _ExclusiveThreadingHTTPServer(("127.0.0.1", 0), WorkbenchHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        url = f"http://127.0.0.1:{server.server_address[1]}/"
        script = HERE / "browser" / "workbench.mjs"
        return subprocess.run(["node", str(script), url, *sys.argv[1:2]], timeout=300, check=False).returncode
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    raise SystemExit(main())
