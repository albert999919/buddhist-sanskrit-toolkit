"""Keep the user's clipboard while a test uses it. Windows only.

py -X utf8 tests/keep_clipboard.py COMMAND [ARG ...]     runs the command, then puts the clipboard back

Text, HTML, RTF, pictures and file lists are copied byte for byte, in memory only. Formats that cannot be copied
(OLE objects, metafiles) are named on the screen; if there is nothing else, the test is not started.
"""

from __future__ import annotations

from contextlib import contextmanager
import ctypes
from ctypes import wintypes as w
import subprocess
import sys

import win32clipboard as cb

user32, kernel32 = ctypes.WinDLL("user32"), ctypes.WinDLL("kernel32")
user32.GetClipboardData.restype, user32.GetClipboardData.argtypes = w.HANDLE, [w.UINT]
user32.SetClipboardData.restype, user32.SetClipboardData.argtypes = w.HANDLE, [w.UINT, w.HANDLE]
kernel32.GlobalAlloc.restype, kernel32.GlobalAlloc.argtypes = w.HGLOBAL, [w.UINT, ctypes.c_size_t]
kernel32.GlobalLock.restype, kernel32.GlobalLock.argtypes = ctypes.c_void_p, [w.HGLOBAL]
kernel32.GlobalUnlock.argtypes = [w.HGLOBAL]
kernel32.GlobalSize.restype, kernel32.GlobalSize.argtypes = ctypes.c_size_t, [w.HGLOBAL]

MADE_BY_WINDOWS = {cb.CF_TEXT, cb.CF_OEMTEXT, cb.CF_LOCALE, cb.CF_BITMAP, cb.CF_DIBV5}  # from CF_UNICODETEXT / CF_DIB
BYTES = {cb.CF_UNICODETEXT, cb.CF_DIB, cb.CF_HDROP}
NAMED_BYTES = {"HTML Format", "Rich Text Format", "PNG", "Preferred DropEffect"}


def save() -> dict[int, bytes]:
    saved: dict[int, bytes] = {}
    lost: list[str] = []
    cb.OpenClipboard()
    try:
        f = 0
        while f := cb.EnumClipboardFormats(f):
            name = cb.GetClipboardFormatName(f) if f >= 0xC000 else f"CF {f}"
            handle = user32.GetClipboardData(f) if f in BYTES or name in NAMED_BYTES else None
            size = kernel32.GlobalSize(handle) if handle else 0
            if size:
                saved[f] = ctypes.string_at(kernel32.GlobalLock(handle), size)
                kernel32.GlobalUnlock(handle)
            elif f not in MADE_BY_WINDOWS and not name.startswith("Chromium internal"):
                lost.append(name)
    finally:
        cb.CloseClipboard()
    if lost:
        print("剪贴板里这些格式存不下来：" + "、".join(lost), flush=True)
        if not saved:
            sys.exit("剪贴板里的内容无法备份，没有开始测试。请先把它粘贴到别处，或清空剪贴板。")
    return saved


def restore(saved: dict[int, bytes]) -> None:
    cb.OpenClipboard()
    try:
        cb.EmptyClipboard()
        for f, data in saved.items():
            handle = kernel32.GlobalAlloc(0x0002, len(data))  # GMEM_MOVEABLE
            ctypes.memmove(kernel32.GlobalLock(handle), data, len(data))
            kernel32.GlobalUnlock(handle)
            user32.SetClipboardData(f, handle)
    finally:
        cb.CloseClipboard()


@contextmanager
def kept():
    saved = save()
    try:
        yield
    finally:
        restore(saved)
        print("剪贴板已还原", flush=True)


if __name__ == "__main__":
    with kept():
        code = subprocess.run(sys.argv[1:]).returncode
    sys.exit(code)
