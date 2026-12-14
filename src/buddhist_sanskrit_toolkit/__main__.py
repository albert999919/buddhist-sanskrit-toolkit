"""Allow running package directly via ``python -m buddhist_sanskrit_toolkit``."""

from .cli import main

if __name__ == "__main__":
    raise SystemExit(main())
