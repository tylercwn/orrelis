#!/usr/bin/env python3
"""Read Claude Code's chat files (never changing them) and report what the app needs.

`scan.py` prints the chats as JSON. `scan.py commands [--sid ID] [--q TEXT]` prints saved commands.
`scan.py history --sid ID [--limit N]` prints the end of one chat. `scan.py tails --sids ID,ID` prints the last words of several.
Only files that grew since last time are read again. Must run on the Python that ships with macOS (3.9).
"""
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

HOME = str(Path.home())
APP = Path(os.environ.get("CC_HOME") or Path.home() / "Library/Application Support/Orrelis")
CHATS = Path(os.environ.get("CC_PROJECTS") or Path.home() / ".claude/projects")
ROUTER = Path(os.environ.get("CC_ROUTER") or Path.home() / ".claude-code-router/profiles")
CMDS = APP / "chat-commands"
SEEN = Path(os.environ.get("CC_SEEN") or APP / "seen")  # one empty file per chat; its date is when you last looked at it
CACHE_VERSION = 3
KINDS = {"e": {"Edit", "Write", "MultiEdit", "NotebookEdit"}, "r": {"Bash"}, "w": {"WebSearch", "WebFetch"}, "a": {"Agent", "Task", "Workflow"}}

# the two ways a chat can drive Google Chrome, told apart by the names of the tools it calls
BROWSERS = [("chrome", re.compile(r"mcp__claude-in-chrome__")), ("playwright", re.compile(r"mcp__(browser__browser_|\w*playwright\w*__)"))]
BROWSER_DAYS = 1  # how long after its last browser step a chat still counts as using one

# first match wins: [text in the folder path, project, group]. Editable afterwards in projects.json.
DEFAULT_RULES = [
    # ["text in the folder path", "Project name", "Group"], for example:
    # ["my-website", "My website", "Client projects"],
]

SECRETS = [(re.compile(pattern, flags), swap) for pattern, swap, flags in [
    (r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(-----END [A-Z ]*PRIVATE KEY-----|\Z)", "[private key hidden]", re.DOTALL),
    (r"\b(?:sk|nvapi|rk|pk)[-_][A-Za-z0-9_\-]{14,}", "[key hidden]", 0),
    (r"\b(?:gh[pousr]_|github_pat_|xox[baprs]-|shpat_|shpss_|whsec_|AKIA|AIza|ya29\.)[A-Za-z0-9_\-.]{10,}", "[key hidden]", 0),
    (r"\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{5,}", "[token hidden]", 0),
    (r"\b(bearer|basic)\s+[A-Za-z0-9_\-.=+/]{10,}", r"\1 [hidden]", re.IGNORECASE),
    (r"(://[^/\s:@'\"]+:)[^/\s@'\"$]+@", r"\1[hidden]@", 0),
    (r"([?&](?:key|token|sig|signature|api_key|access_token|ccr_web_token)=)[^&\s\"']+", r"\1[hidden]", re.IGNORECASE),
    # NAME=value or "Name: value"; values that only point elsewhere ($VAR, a file path) are left readable
    ((r"((?:api[_-]?key|apikey|access[_-]?key|secret|token|passwd|password|authorization|encryption[_-]?key)[A-Za-z0-9_\-]*[\"']?\s*[=:]\s*)"
      r"(?![\"']?(?:\$|~/|/Users/|\[|bearer\b|basic\b))(\"[^\"\n]*\"|'[^'\n]*'|[^\s\"'&|;)]+)"), r"\1[hidden]", re.IGNORECASE),
    (r"((?:--password|--token|--api-key|--secret|sshpass\s+-p|add-generic-password[^\n]*?\s-w)(?:\s+|=))(?![\"']?\$)(\"[^\"\n]*\"|'[^'\n]*'|\S+)", r"\1[hidden]", re.IGNORECASE),
    # any long jumble of upper, lower and digits that is not part of a path
    (r"(?<![A-Za-z0-9_\-/.+=])(?=[A-Za-z0-9_\-+=]*[a-z])(?=[A-Za-z0-9_\-+=]*[A-Z])(?=[A-Za-z0-9_\-+=]*\d)[A-Za-z0-9_\-+=]{32,}(?![A-Za-z0-9_\-/.+=])", "[long code hidden]", 0),
]]


def redact(text):
    """Blank out anything that looks like a password or key."""
    for pattern, swap in SECRETS:
        text = pattern.sub(swap, text)
    return text


def load(path, fallback):
    """Read a JSON file, or return the fallback if it is missing or damaged."""
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return fallback


def save(path, value):
    """Write a JSON file without ever leaving a half-written one behind."""
    part = path.with_suffix(path.suffix + ".part")
    part.write_text(json.dumps(value, ensure_ascii=False))
    os.replace(part, path)


def blank_state():
    return {"offset": 0, "mtime": 0, "cwd": None, "custom": None, "auto": None, "first": None, "count": 0, "born": None,
            "last": None, "models": {}, "days": [], "does": "", "pending": [], "asks": 0, "end": "done", "ncmds": 0,
            "web": "", "webcall": None, "webat": None, "tab": "", "page": "", "said": None}


def browser_tab(state, content):
    """Remember which tab a browser step says it used. Only the plain address is kept, without anything after ? or #."""
    text = content if isinstance(content, str) else " ".join(b.get("text") or "" for b in content or [] if isinstance(b, dict))
    if state["web"] == "chrome":
        used = re.findall(r"Executed on tabId: (\d+)", text)
        state["tab"] = used[-1] if used else state["tab"]
        page = re.findall(r"tabId " + state["tab"] + r': ".*?" \("(https?://[^"?#\s]+)', text) if state["tab"] else []
    else:
        page = re.findall(r"Page URL: (https?://[^?#\s]+)", text)
    if page:
        state["page"] = redact(page[-1])[:500]


def take(state, record):
    """Fold one line of a chat file into what we know about that chat."""
    state["cwd"] = record.get("relocatedCwd") or state["cwd"] or record.get("cwd")  # /cd moves a chat to another folder
    state["custom"] = record.get("customTitle") or state["custom"]
    state["auto"] = record.get("aiTitle") or record.get("summary") or state["auto"]
    kind = record.get("type")
    if kind not in ("user", "assistant"):
        return
    state["count"] += 1
    stamp = record.get("timestamp")
    state["last"] = stamp or state["last"]
    message = record.get("message") or {}
    model = message.get("model")
    if model and model != "<synthetic>":
        state["models"][model] = state["models"].get(model, 0) + 1
    if record.get("isSidechain") or record.get("isMeta"):
        return
    state["born"] = state["born"] or stamp
    body = message.get("content")
    blocks = [{"type": "text", "text": body}] if isinstance(body, str) else [b for b in body or [] if isinstance(b, dict)]
    text = " ".join(b.get("text", "") for b in blocks if b.get("type") == "text").strip()
    if kind == "assistant":
        for block in blocks:
            if block.get("type") == "tool_use":
                state["pending"].append(block.get("id"))
                web = next((name for name, tools in BROWSERS if tools.match(block.get("name") or "")), None)
                if web:
                    if web != state["web"]:
                        state["tab"] = state["page"] = ""
                    state.update(web=web, webcall=block.get("id"), webat=stamp or state["webat"])
                for letter, names in KINDS.items():
                    if block.get("name") in names and letter not in state["does"]:
                        state["does"] += letter
        if text:
            state["said"] = stamp or state.get("said")
            state["end"] = "question" if re.search(r"\?[\s*_)\"']*$", text) else "done"
        return
    answered = {b.get("tool_use_id") for b in blocks if b.get("type") == "tool_result"}
    state["pending"] = [p for p in state["pending"] if p not in answered]
    if state["webcall"] in answered:
        browser_tab(state, next(b.get("content") for b in blocks if b.get("tool_use_id") == state["webcall"]))
    if not answered and text and not text.startswith(("<", "[Request interrupted", "Caveat:")):
        state["asks"] += 1
        state["end"] = "cut"
        state["first"] = state["first"] or redact(text[:200]).replace("\n", " ")[:70]
        if stamp and stamp[:10] not in state["days"]:
            state["days"].append(stamp[:10])


def commands_in(record):
    """Every terminal command Claude ran in this line of a chat, with what else that line changed."""
    if record.get("type") != "assistant":
        return
    body = (record.get("message") or {}).get("content")
    blocks = [b for b in body if isinstance(b, dict)] if isinstance(body, list) else []
    reason = redact(" ".join(b.get("text") or "" for b in blocks if b.get("type") == "text").strip())[:400]
    files = []
    for b in blocks:
        if b.get("type") != "tool_use":
            continue
        name, asked = b.get("name"), b.get("input") or {}
        path = asked.get("file_path")
        if path and name in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
            files.append({"path": redact(str(path)), "action": "added" if name == "Write" else "amended"})
    for block in blocks:
        if block.get("type") == "tool_use" and block.get("name") == "Bash":
            asked = block.get("input") or {}
            if not asked.get("command"):
                continue
            cmd = str(asked["command"])
            touch = "removed" if re.search(r"(^|[\s;&|])(rm|rmdir|unlink)\b|git rm\b", cmd) else "ran"
            yield {"id": block.get("id"), "ts": record.get("timestamp"), "cmd": redact(cmd),
                   "why": redact(str(asked.get("description") or "")), "reason": reason, "files": files, "touch": touch}


def read_new(path, state, sid, helper):
    """Read only what was added to a chat file since last time, keeping any new commands for good."""
    info = path.stat()
    if info.st_size == state["offset"] and info.st_mtime == state["mtime"]:
        return state
    if info.st_size < state["offset"]:  # rewritten from scratch
        state = blank_state()
    archive = CMDS / (sid + ".jsonl")
    seen = set()
    if state["offset"] == 0 and archive.exists():
        seen = {json.loads(line).get("id") for line in archive.open() if line.strip()}
    found = []
    with path.open("rb") as handle:
        handle.seek(state["offset"])
        for raw in handle:
            if not raw.endswith(b"\n"):
                break  # still being written
            state["offset"] += len(raw)
            try:
                record = json.loads(raw)
            except ValueError:
                continue
            if not helper:
                take(state, record)
            for command in commands_in(record):
                if command["id"] not in seen:
                    found.append(dict(command, helper=helper))
    state["mtime"] = info.st_mtime
    if found:
        with archive.open("a") as out:
            out.writelines(json.dumps(c, ensure_ascii=False) + "\n" for c in found)
        state["ncmds"] += len(found)
    return state


def live_now():
    """Which chats Claude Code itself says are open right now (status only)."""
    claude = os.environ.get("CC_CLAUDE")
    if not claude:
        return {}
    seen = []
    for store in (None, Path.home() / ".claude-ccr"):  # chats started through the router are tracked separately
        if store and not store.is_dir():
            continue
        env = dict(os.environ, PATH=str(Path(claude).parent) + ":/opt/homebrew/bin:/usr/bin:/bin")
        env.pop("CLAUDE_CONFIG_DIR", None)
        if store:
            env["CLAUDE_CONFIG_DIR"] = str(store)
        try:
            seen += json.loads(subprocess.run([claude, "agents", "--json"], capture_output=True, text=True, timeout=20, env=env, check=False).stdout)
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
    return {a.get("sessionId"): "waiting" if a.get("state") == "blocked" or a.get("status") == "waiting" else a.get("status") or ""
            for a in seen if a.get("sessionId")}


def stores():
    """Folders holding chats: the shared one, plus any router setup that keeps its own."""
    own = [p for p in ROUTER.glob("*/claude/projects") if p.is_dir() and not p.is_symlink()]
    return [(CHATS, "")] + [(p, p.parts[-3]) for p in own]


def days_since(stamp, now):
    return round((now - datetime.fromisoformat(stamp.replace("Z", "+00:00"))).total_seconds() / 86400, 2)


def looked_at():
    """When each chat was last looked at. Everything from before this feature first ran counts as seen."""
    SEEN.mkdir(parents=True, exist_ok=True)
    if not (SEEN / "start").exists():  # touching it again would move the date
        (SEEN / "start").touch()
    return {f.name: f.stat().st_mtime for f in SEEN.iterdir()}


def shown_path(path):
    return "~" + path[len(HOME):] if path == HOME or path.startswith(HOME + "/") else path


def within(path, top):
    return path == top or path.startswith(top + "/")


def folder_log():
    """Folders you renamed, moved or relinked in the app, oldest first, and folders you added."""
    log = load(APP / "folders.json", {})
    log = log if isinstance(log, dict) else {}
    moves = [m for m in log.get("moves") or [] if isinstance(m, dict) and m.get("from") and m.get("to")]
    return moves, [f for f in log.get("added") or [] if isinstance(f, str) and f.startswith("/")]


def follow(cwd, born, moves):
    """Where a chat's folder is now. A chat that began after a change is left where it began: the old name may be in use again."""
    for move in moves:
        if not move.get("undone") and move.get("since", 0) <= born < move.get("at", 0) and within(cwd, move["from"]):
            cwd = move["to"] + cwd[len(move["from"]):]
    return cwd


def scan():
    """All chats grouped into projects, newest first."""
    CMDS.mkdir(parents=True, exist_ok=True)
    cache = load(APP / "cache.json", {})
    files = cache.get("files", {}) if cache.get("version") == CACHE_VERSION else {}
    rules_file = APP / "projects.json"
    if not rules_file.exists():
        rules_file.write_text(json.dumps(DEFAULT_RULES, indent=1, ensure_ascii=False))
    rules = load(rules_file, DEFAULT_RULES)

    mains = [(p, only) for root, only in stores() for p in sorted(root.glob("*/*.jsonl"))]
    todo = [(p, p.stem, False) for p, _ in mains]
    todo += [(p, p.relative_to(root).parts[1], True) for root, _ in stores() for p in sorted(root.glob("*/*/subagents/**/*.jsonl"))]
    for number, (path, sid, helper) in enumerate(todo):
        if number % 40 == 0:
            print(f"PROGRESS {number}/{len(todo)}", file=sys.stderr, flush=True)
        try:
            files[str(path)] = read_new(path, files.get(str(path)) or blank_state(), sid, helper)
        except OSError:
            continue
    save(APP / "cache.json", {"version": CACHE_VERSION, "files": files})

    now, live, groups, seen = datetime.now(timezone.utc), live_now(), {}, looked_at()
    moves, added = folder_log()
    for path, only in mains:
        state = files.get(str(path))
        if not state:
            continue
        cwd, sid = state["cwd"], path.stem
        title = state["custom"] or state["auto"] or (state["first"] if state["asks"] >= 2 else None)
        if not cwd or cwd.startswith(("/private", "/tmp")) or not title or state["count"] < 2 or not state["last"]:
            if sid not in live or not cwd:
                continue
            title = title or state["first"] or "New chat"
        began, stamp = cwd, state["born"] or state["last"]
        cwd = follow(cwd, datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp() if stamp else time.time(), moves)
        rule = next((r for r in rules if r[0] in cwd), None) or next((r for r in rules if r[0] in began), None)
        key = (rule[2], rule[1]) if rule else ("Other", Path(cwd).name.strip() or "Home")
        browsing = bool(state["webat"]) and days_since(state["webat"], now) < BROWSER_DAYS
        said = datetime.fromisoformat(state["said"].replace("Z", "+00:00")).timestamp() if state.get("said") else 0
        groups.setdefault(key, []).append({
            "said": said, "new": int(live.get(sid) != "busy" and said > max(seen["start"], seen.get(sid, 0))),
            "t": redact(title.strip())[:140], "d": days_since(state["last"], now), "n": state["count"],
            "m": max(state["models"], key=state["models"].get) if state["models"] else "",
            "f": shown_path(cwd), "cwd": cwd, "x": 0 if Path(cwd).is_dir() else 1,
            "born": days_since(state["born"] or state["last"], now), "days": max(1, len(state["days"])), "asks": state["asks"],
            "does": state["does"], "end": "approval" if state["pending"] else state["end"],
            "k": sid, "sid": sid, "live": live.get(sid, ""), "only": only,
            "web": state["web"] if browsing else "", "tab": state["tab"] if browsing else "", "page": state["page"] if browsing else "",
        })
    projects = [{"g": g, "p": p, "total": len(c), "chats": sorted(c, key=lambda r: r["d"])} for (g, p), c in groups.items()]
    projects.sort(key=lambda p: p["chats"][0]["d"])
    return {"projects": projects, "folders": {
        "moves": [{"from": m["from"], "to": m["to"], "f": shown_path(m["from"]), "t": shown_path(m["to"])} for m in moves],
        "added": [{"f": shown_path(f), "x": 0 if Path(f).is_dir() else 1} for f in added]}}


def commands(sid=None, query=""):
    """Saved commands, newest first, for one chat or all of them."""
    cache = load(APP / "cache.json", {}).get("files", {})
    titles = {Path(p).stem: (s.get("custom") or s.get("auto") or s.get("first") or "") for p, s in cache.items() if "/subagents/" not in p}
    paths = [CMDS / (sid + ".jsonl")] if sid else list(CMDS.glob("*.jsonl"))
    query, rows = query.lower(), []
    for path in paths:
        if not path.exists():
            continue
        title = redact(titles.get(path.stem, ""))
        for line in path.open():
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if not query or query in (row["cmd"] + " " + row.get("why", "") + " " + title).lower():
                rows.append(dict(row, sid=path.stem, title=title))
    rows.sort(key=lambda r: r.get("ts") or "", reverse=True)
    return {"total": len(rows), "rows": rows[:300]}


def clipped(value):
    """A copy of part of a chat that is safe and small enough to show: keys blanked, very long text cut."""
    if isinstance(value, str):
        return redact(value)[:20000]
    if isinstance(value, list):
        return [clipped(v) for v in value]
    if isinstance(value, dict):
        return {k: clipped(v) for k, v in value.items() if k not in ("data", "signature", "thinking")}
    return value


def history(sid, limit=300):
    """The last messages of one chat, for the chat screen."""
    found = [p for root, _ in stores() for p in root.glob("*/" + sid + ".jsonl")]
    items, sizes, used = [], [], 0
    for path in found[:1]:
        for line in path.open(errors="replace"):
            try:
                record = json.loads(line)
            except ValueError:
                continue
            if record.get("subtype") == "compact_boundary":  # comes just before the summary it belongs to
                meta = record.get("compactMetadata") or {}
                sizes = [meta.get("preTokens"), meta.get("postTokens")]
                used = meta.get("postTokens") or 0
            if record.get("type") not in ("user", "assistant") or record.get("isSidechain"):
                continue
            spent = (record.get("message") or {}).get("usage") or {}  # the newest reply says how full the chat is
            used = sum(spent.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens")) or used
            items.append({"type": record["type"], "ts": record.get("timestamp"), "content": (record.get("message") or {}).get("content"),
                          "isMeta": bool(record.get("isMeta")), "isCompactSummary": bool(record.get("isCompactSummary"))})
            if record.get("isCompactSummary"):
                items[-1]["sizes"] = sizes
    return {"items": [clipped(i) for i in items[-limit:]], "earlier": max(0, len(items) - limit), "used": used}


def last_words(path):
    """The newest message of a chat and, if that is Claude's, what you said before it. Only the end of the file is read."""
    size = path.stat().st_size
    for back in (1 << 18, 1 << 22):  # a long run of tool results can push the last words further up
        with path.open("rb") as handle:
            handle.seek(max(0, size - back))
            lines = handle.read().split(b"\n")
        found = {"by": "", "text": "", "you": ""}
        for raw in reversed(lines[1:] if size > back else lines):
            try:
                record = json.loads(raw)
            except ValueError:
                continue
            kind = record.get("type") if isinstance(record, dict) else ""
            if kind not in ("user", "assistant") or record.get("isSidechain") or record.get("isMeta") or record.get("isCompactSummary"):
                continue
            body = (record.get("message") or {}).get("content")
            blocks = [{"type": "text", "text": body}] if isinstance(body, str) else [b for b in body or [] if isinstance(b, dict)]
            text = "\n\n".join(b.get("text") or "" for b in blocks if b.get("type") == "text").strip()
            if not text or kind == "user" and text.startswith(("<", "[Request interrupted", "Caveat:")):
                continue
            if not found["text"]:
                found.update(by="you" if kind == "user" else "claude", text=redact(text[:4000])[:2000])
            if kind == "user":
                return dict(found, you=redact(text[:1000])[:200])
        if found["text"] or size <= back:
            break
    return found


def tails(sids):
    """The last words of several chats at once."""
    found = {}
    for root, _ in stores():
        for path in root.glob("*/*.jsonl"):
            if path.stem in sids and path.stem not in found:
                try:
                    found[path.stem] = last_words(path)
                except OSError:
                    continue
    return found


def helper_facts(meta_file, full=False):
    """One helper agent: who it is, whether it has finished, and (when asked, or still going) what it is doing."""
    try:
        meta = json.loads(meta_file.read_text())
        log = meta_file.with_name(meta_file.name.replace(".meta.json", ".jsonl"))
        age = time.time() - log.stat().st_mtime
    except (OSError, ValueError):
        return None, None
    run = next((part for part in meta_file.parts if part.startswith("wf_")), "")
    facts = {"id": meta_file.name[len("agent-"):-len(".meta.json")], "use": meta.get("toolUseId") or "", "run": run,
             "type": meta.get("agentType") or "", "desc": redact(str(meta.get("description") or "")), "model": meta.get("model") or "",
             "phase": meta.get("workflowPhase") or "", "state": "done" if meta.get("finished") else "running" if age < 600 else "stopped"}
    if full or facts["state"] == "running":
        steps, last, first, end = 0, "", "", ""
        for line in log.open(errors="replace"):
            if '"timestamp"' not in line and '"tool_use"' not in line:
                continue
            try:
                record = json.loads(line)
            except ValueError:
                continue
            if record.get("type") not in ("user", "assistant"):
                continue
            first, end = first or record.get("timestamp") or "", record.get("timestamp") or end
            content = (record.get("message") or {}).get("content")
            for block in content if isinstance(content, list) else []:
                if isinstance(block, dict) and block.get("type") == "tool_use":
                    steps += 1
                    words = [v for v in (block.get("input") or {}).values() if isinstance(v, str)]
                    last = f"{block.get('name', '')}: {words[0] if words else ''}"
        facts.update(steps=steps, last=redact(last)[:160], started=first, ended=end)
    return facts, log


def helpers(sid):
    """Every helper agent a chat has started."""
    found = [m for root, _ in stores() for m in root.glob(f"*/{sid}/subagents/**/agent-*.meta.json")]
    return {"agents": [f for f in (helper_facts(m)[0] for m in found) if f]}


def helper(sid, key, start):
    """One helper agent's own messages from number `start`, found by its id or by the step that started it."""
    for pattern in (f"*/{sid}/subagents/**/agent-*.meta.json", "*/*/subagents/**/agent-*.meta.json"):  # a forked chat's helpers stay with the original
        for meta_file in (m for root, _ in stores() for m in root.glob(pattern)):
            try:
                if meta_file.name != f"agent-{key}.meta.json" and json.loads(meta_file.read_text()).get("toolUseId") != key:
                    continue
            except (OSError, ValueError):
                continue
            facts, log = helper_facts(meta_file, True)
            if not facts:
                continue
            items = []
            for line in log.open(errors="replace"):
                try:
                    record = json.loads(line)
                except ValueError:
                    continue  # the last line may still be being written
                if record.get("type") in ("user", "assistant"):
                    items.append({"type": record["type"], "content": (record.get("message") or {}).get("content"), "isMeta": bool(record.get("isMeta"))})
            begin = max(start, len(items) - 400) if start == 0 else start
            return {**facts, "from": begin, "total": len(items), "items": [clipped(i) for i in items[begin:]]}
    return {"missing": True}


def main(argv):
    APP.mkdir(parents=True, exist_ok=True)
    if argv[:1] == ["commands"]:
        options = dict(zip(argv[1::2], argv[2::2]))
        sid = options.get("--sid")
        if sid and not re.fullmatch(r"[0-9a-fA-F-]{36}", sid):
            sid = "none"
        result = commands(sid, options.get("--q", ""))
    elif argv[:1] == ["history"]:
        options = dict(zip(argv[1::2], argv[2::2]))
        sid = options.get("--sid", "")
        result = history(sid, int(options.get("--limit", "300"))) if re.fullmatch(r"[0-9a-fA-F-]{36}", sid) else {"items": [], "earlier": 0}
    elif argv[:1] == ["tails"]:
        result = tails(set((argv + ["", ""])[2].split(",")[:40]))
    elif argv[:1] in (["agents"], ["agent"]):
        options = dict(zip(argv[1::2], argv[2::2]))
        sid = options.get("--sid", "")
        if not re.fullmatch(r"[0-9a-fA-F-]{36}", sid):
            result = {"agents": [], "missing": True}
        else:
            result = helpers(sid) if argv[0] == "agents" else helper(sid, options.get("--key", ""), int(options.get("--from", "0")))
    else:
        result = scan()
    json.dump(result, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main(sys.argv[1:])
