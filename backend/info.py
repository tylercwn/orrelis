#!/usr/bin/env python3
"""Facts the chat screen shows about setups, usage and spending. Everything here only reads.

`info.py setups`                     router setups and model names (never keys)
`info.py turn --client C --since T`  what a reply cost, and whether the router swapped the model
`info.py spend --client C`           spending recorded by your router
`info.py balance --provider P`       OpenRouter credit left (the app asks only when you switch it on)
`info.py claude`                     Claude plan limits and models, without sending a message
"""
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import threading
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

CCR = Path(os.environ.get("CC_CCR") or Path.home() / ".claude-code-router")
LOGS = "app-data/request-logs.sqlite"
SLOTS = (("default", "model"), ("opus", "opusModel"), ("sonnet", "sonnetModel"), ("haiku", "haikuModel"), ("fable", "fableModel"))


def query(database, sql, args=()):
    """Rows from one of the router's records, or none if it is not there."""
    path = CCR / database
    if not path.exists():
        return []
    try:
        con = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=5)
        try:
            return con.execute(sql, args).fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return []


def config():
    rows = query("config.sqlite", "select value_json from app_config where key='default'")
    try:
        return json.loads(rows[0][0])
    except (IndexError, ValueError):
        return {}


def setups():
    """Router setups for Claude Code and the model names each provider offers. Keys are never copied out."""
    data = config()
    profile = data.get("profile")
    listed = profile.get("profiles", []) if isinstance(profile, dict) else []
    found = []
    for p in listed:
        name, ident = str(p.get("name") or ""), str(p.get("id") or "")
        if p.get("agent") != "claude-code" or not re.fullmatch(r"[A-Za-z0-9._-]+", name) or not re.fullmatch(r"[A-Za-z0-9._-]+", ident):
            continue
        found.append({"id": ident, "name": name, "enabled": bool(p.get("enabled")),
                      "store": "" if p.get("scope") == "global" else ident,  # setups that keep their own chats
                      "models": {slot: str(p.get(field) or "") for slot, field in SLOTS}})
    providers = [{"name": str(p.get("name") or ""), "host": urlparse(str(p.get("api_base_url") or "")).hostname or "",
                  "models": [m for m in p.get("models") or [] if isinstance(m, str)]} for p in data.get("Providers") or []]
    path = os.pathsep.join([os.environ.get("PATH", ""), str(Path.home() / ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin"])
    commands = [{"name": "fcc-claude", "label": "Free Claude Code"}] if shutil.which("fcc-claude", path=path) else []
    return {"setups": found, "providers": providers, "commands": commands}


def plain(model):
    """A model name without the router's notes about how it was sent."""
    return re.sub(r"::[a-z_]+|\[1m\]", "", model or "")


def turn(client, since):
    """Cost of the requests made since a reply began, and any model the router quietly swapped."""
    rows = query(LOGS, "select requested_model, resolved_model, status_code, cost_usd from request_logs "
                       "where client=? and created_at>=? order by id", (client, since))
    swaps, cost, failed = [], 0.0, 0
    for asked, used, status, usd in rows:
        cost += usd or 0
        failed += status != 200
        swap = {"asked": plain(asked), "used": plain(used)}
        if status == 200 and "/" in swap["asked"] and swap["used"] and swap["used"] != swap["asked"] and swap not in swaps:
            swaps.append(swap)
    return {"requests": len(rows), "cost": round(cost, 6), "failed": failed, "swaps": swaps}


def spend(client, now=None):
    now = now or datetime.now().astimezone()
    out = {}
    for name, start in (("today", now.replace(hour=0, minute=0, second=0, microsecond=0)),
                        ("week", now - timedelta(days=7)), ("month", now - timedelta(days=30))):
        stamp = start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        rows = query("app-data/usage.sqlite", "select sum(cost_usd), count(*), count(cost_usd) from usage_events "
                                              "where client=? and created_at>=?", (client, stamp))
        total, asked, priced = rows[0] if rows else (0, 0, 0)
        out[name] = {"cost": round(total or 0, 4), "unpriced": asked - priced}
    return out


def fetch(what, key):
    """Ask openrouter.ai, and nowhere else, about your own account."""
    url = "https://openrouter.ai/api/v1/" + what
    request = urllib.request.Request(url, headers={"Authorization": "Bearer " + key, "User-Agent": "orrelis"})
    with urllib.request.urlopen(request, timeout=8) as answer:  # noqa: S310
        return json.load(answer).get("data") or {}


def balance(name):
    """Credit left, asked of OpenRouter itself with the key your router already uses. The key goes nowhere else."""
    found = next((p for p in config().get("Providers") or [] if p.get("name") == name), None)
    if not found:
        return {"why": "unknown"}
    host = urlparse(str(found.get("api_base_url") or "")).hostname or ""
    if host != "openrouter.ai":
        return {"why": "unsupported", "host": host}
    key = str(found.get("api_key") or "")
    if not key or key.startswith("$"):
        return {"why": "nokey"}
    out = {}
    for what in ("credits", "key"):
        try:
            data = fetch(what, key)
        except urllib.error.HTTPError as error:
            out[what + "Error"] = error.code
            continue
        except (OSError, ValueError):
            out[what + "Error"] = 0
            continue
        if what == "credits":
            out["total"] = (data.get("total_credits") or 0) + (data.get("grant_credits") or 0)
            out["used"] = (data.get("total_usage") or 0) + (data.get("grant_usage") or 0)
        else:
            out["keyLimit"], out["keyLeft"] = data.get("limit"), data.get("limit_remaining")
    return out


def claude_facts():
    """Ask Claude Code for plan limits and its model list. No message is sent and nothing is saved."""
    claude = os.environ.get("CC_CLAUDE")
    if not claude:
        return {"why": "Claude Code was not found"}
    env = {k: v for k, v in os.environ.items() if not k.startswith(("ANTHROPIC", "CLAUDE"))}
    env["PATH"] = str(Path(claude).parent) + ":/opt/homebrew/bin:/usr/bin:/bin"
    args = [claude, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
            "--no-session-persistence", "--strict-mcp-config", "--settings", '{"disableAllHooks":true}']
    where = os.environ.get("CC_HOME")
    got = {}
    # fixed program and arguments; nothing from a chat reaches this command
    with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,  # noqa: S603
                          text=True, env=env, cwd=where if where and Path(where).is_dir() else None) as process:
        send, answers = process.stdin, process.stdout
        if send is None or answers is None:
            return {"why": "Claude Code did not start"}
        timer = threading.Timer(30, process.kill)
        timer.start()
        try:
            for name in ("initialize", "get_usage"):
                send.write(json.dumps({"type": "control_request", "request_id": name, "request": {"subtype": name}}) + "\n")
            send.flush()
            for line in answers:
                if line.startswith("{"):
                    message = json.loads(line)
                    if message.get("type") == "control_response":
                        got[message["response"].get("request_id")] = message["response"].get("response") or {}
                        if len(got) == 2:
                            break
        except (OSError, ValueError):
            pass
        finally:
            timer.cancel()
            process.kill()
    usage = got.get("get_usage", {})
    limits = usage.get("rate_limits") or {}
    return {"plan": usage.get("subscription_type"), "limits": {k: limits.get(k) for k in ("five_hour", "seven_day")},
            "models": got.get("initialize", {}).get("models") or []}


TALK = {"user", "assistant", "attachment", "system", "relocated", "data-flow-records", "data-flow-incomplete", "derived-from"}


def fork(source, target, name):
    """Writes everything said in one chat into a new chat file with its own id and name. The original is only read."""
    old, new = (re.search(r"([0-9a-fA-F-]{36})\.jsonl$", p).group(1).encode() for p in (source, target))
    os.makedirs(os.path.dirname(target), exist_ok=True)
    part, said = target + ".part", False
    try:
        with open(source, "rb") as chat, open(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as copy:
            for line in chat:
                try:
                    kind = json.loads(line).get("type")
                except (ValueError, AttributeError):
                    continue  # the original is being written to right now
                if kind not in TALK:
                    continue  # queued messages, links to other devices and running costs belong to the original
                said = said or kind == "user"
                for key in (b"sessionId", b"session_id"):
                    line = line.replace(b'"%s":"%s"' % (key, old), b'"%s":"%s"' % (key, new))
                copy.write(line.rstrip(b"\n") + b"\n")
            copy.write(json.dumps({"type": "custom-title", "customTitle": name, "sessionId": new.decode()}, ensure_ascii=False).encode() + b"\n")
        if said:
            os.link(part, target)  # never replaces a chat that is already there
        return {"ok": said}
    finally:
        if os.path.exists(part):
            os.unlink(part)


def main(argv):
    options = dict(zip(argv[1::2], argv[2::2]))
    what = argv[0] if argv else ""
    if what == "setups":
        result = setups()
    elif what == "turn":
        result = turn(options.get("--client", ""), options.get("--since", "9"))
    elif what == "spend":
        result = spend(options.get("--client", ""))
    elif what == "balance":
        result = balance(options.get("--provider", ""))
    elif what == "fork":
        result = fork(options["--from"], options["--to"], options["--name"])
    elif what == "claude":
        result = claude_facts()
    else:
        result = {}
    json.dump(result, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main(sys.argv[1:])
