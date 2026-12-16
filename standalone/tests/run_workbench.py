"""Click through the workbench of the Python package in a real browser: ``python run_workbench.py [chrome|edge]``.

Needs Windows, Node.js 22 and an installed browser. ``BST_HEADLESS=1`` runs without a window. The clipboard is not touched.
"""

from __future__ import annotations

from collections import deque
import os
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
        command = ["node", str(script), url, *sys.argv[1:2]]
        if not os.environ.get("GITHUB_ACTIONS"):
            return subprocess.run(command, timeout=900, check=False).returncode
        # The log can only be read after signing in, an annotation by everybody
        last: deque[str] = deque(maxlen=25)
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding="utf-8", errors="replace") as node:
            limit = threading.Timer(900, node.kill)
            limit.start()
            for line in node.stdout or ():
                print(line, end="", flush=True)
                if not line.startswith("PASS"):
                    last.append(line)
            limit.cancel()
        if node.returncode:
            print("::error::" + "".join(last)[-3500:].replace("%", "%25").replace("\r", "").replace("\n", "%0A"))
        return node.returncode
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    raise SystemExit(main())
