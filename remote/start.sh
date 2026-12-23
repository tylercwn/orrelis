#!/bin/zsh
# Copies the phone page into Orrelis's own folder and starts it (or starts it again).
set -e
here="${0:A:h}"; to="$HOME/Library/Application Support/Orrelis/remote"
[ -d "${to:h}" ] || { echo "Open Orrelis once first, then run this again."; exit 1; }
mkdir -p "$to"
cp "$here"/{remote.py,link.py,lock.py,index.html} "$here/../backend/scan.py" "$to/"
pkill -f "Application Support/(Orrelis|Chatmander)/remote/remote.py" && sleep 1 || true
nohup /usr/bin/python3 "$to/remote.py" >/dev/null 2>&1 &
sleep 2
kill -0 $! 2>/dev/null && echo "The phone page is running." || { echo "It did not start. Is Tailscale on?"; exit 1; }
