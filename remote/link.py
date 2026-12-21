#!/usr/bin/env python3
"""Copies the Chatmander Remote link to the clipboard without showing the key."""
import json
import subprocess  # noqa: S404
import sys
from pathlib import Path

config = json.loads((Path.home() / "Library/Application Support/Chatmander/remote.json").read_text())
link = f"http://{config['bind']}:{config['port']}/?t={config['token']}"
subprocess.run(["/usr/bin/pbcopy"], input=link.encode(), check=False)  # noqa: S603
sys.stdout.write("The link is on your clipboard. It never appears here.\n")
