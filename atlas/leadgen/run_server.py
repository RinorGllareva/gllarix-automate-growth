"""Double-click friendly: start the API for the "Get leads" button (same as `python -m leadgen.cli serve`)."""

import sys

from leadgen.cli import main

if __name__ == "__main__":
    raise SystemExit(main(["serve", *sys.argv[1:]]))
