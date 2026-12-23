#!/usr/bin/env python3
"""Sets the Work password for the phone page, in a pop-up. Only a scrambled version is saved."""
import json
import os
import secrets
import subprocess  # noqa: S404
import sys

import remote

SHORTEST = 8


def ask(text):
    """Show a password box and return what was typed; nothing is printed."""
    script = ('on run argv\nreturn text returned of (display dialog (item 1 of argv) default answer "" with hidden answer '
              'with title "Orrelis" buttons {"Cancel", "OK"} default button "OK" cancel button "Cancel")\nend run')
    done = subprocess.run(["/usr/bin/osascript", "-e", script, text], capture_output=True, text=True, check=False)  # noqa: S603
    if done.returncode:
        sys.exit("Cancelled. Nothing was changed.")
    return done.stdout.rstrip("\n")


def save(password):
    """Keep only a salted scramble of the password, in a file only you can read. Changing it locks every phone."""
    salt = secrets.token_hex(16)
    part = remote.LOCK.with_suffix(".part")
    part.unlink(missing_ok=True)
    with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
        json.dump({"salt": salt, "rounds": remote.ROUNDS, "hash": remote.scramble(password, salt, remote.ROUNDS)}, out)
    os.replace(part, remote.LOCK)


def main():
    """Ask twice, then save."""
    text = f"Choose a password for your Work page. At least {SHORTEST} characters."
    while True:
        password = ask(text)
        if len(password) < SHORTEST:
            text = f"That was too short. Use at least {SHORTEST} characters."
        elif ask("Type it once more to check.") != password:
            text = "Those two did not match. Choose a password for your Work page."
        else:
            break
    save(password)
    sys.stdout.write("The Work password is set. Every phone now has to enter it.\n")


if __name__ == "__main__":
    main()
