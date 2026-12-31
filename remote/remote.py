#!/usr/bin/env python3
"""Orrelis Remote: your chats, on your phone, over Tailscale.

Serves one small page and a few JSON calls. It only ever listens on your Tailscale
address. Every request must carry the long random token from remote.json or, once a
Work password is set (lock.py), a key handed out for that password. /work is the same
page for a Home Assistant dashboard: it needs no token, only the password.
Reading uses backend/scan.py; sending writes a small file to the app's inbox
folder, and the Mac app runs the message in a chat that is already open.
"""
import errno, hashlib, hmac, json, os, re, secrets, shutil, socket, subprocess, sys, threading, time, unicodedata, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

HOME = Path.home()
SUPPORT = HOME / "Library/Application Support/Orrelis"
HERE = Path(__file__).resolve().parent
SCAN = HERE / "scan.py"
PAGE = HERE / "index.html"
CONFIG = SUPPORT / "remote.json"
COOKIE = "orrelis"
OLD_COOKIE = "chatmander"  # phones linked before the app was renamed stay linked
CACHE = {"projects": None, "at": 0}
BIGGEST = 50_000_000  # bytes in one photo or file sent from the phone
LONGEST = 6000  # characters of a request sent before you ask for all of it
LOCK = SUPPORT / "lock.json"  # the scrambled Work password, written by lock.py
RECORD = SUPPORT / "approval-record.jsonl"  # every answer to an approval, from any device
ROUNDS, IDLE, TRIES, WAIT = 600_000, 600, 5, 900  # scrambling rounds, seconds until it locks, wrong tries, seconds shut out
SESSIONS: dict = {}  # keys handed out since this server started; never saved
WRONG: list = []  # when each recent wrong password was tried
GATE = threading.Lock()  # one guess at a time, so many at once cannot get past the limit


def scramble(password, salt, rounds):
    """A slow one-way scramble, so a copied lock.json is hard to turn back into the password."""
    plain = unicodedata.normalize("NFKC", password).encode()
    return hashlib.pbkdf2_hmac("sha256", plain, bytes.fromhex(salt), rounds).hex()


def note(what, device, **more):
    """Add a line to the approval record."""
    row = {"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "what": what, "from": device, **more}
    with os.fdopen(os.open(RECORD, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600), "a") as out:
        out.write(json.dumps(row) + "\n")


def record(limit=60):
    """The newest lines of the approval record, newest first."""
    try:
        lines = RECORD.read_text(errors="replace").splitlines()[-limit:]
    except OSError:
        return []
    rows = []
    for line in reversed(lines):
        try:
            rows.append(json.loads(line))
        except ValueError:
            continue
    return rows


def unlock(password, device):
    """Swap the right password for a key. Five wrong ones in a row shut everyone out for 15 minutes."""
    with GATE:
        now = time.time()
        if WRONG and now - WRONG[-1] > WAIT:
            WRONG.clear()
        if len(WRONG) >= TRIES:
            return 429, {"error": "wait", "minutes": max(1, round((WAIT - now + WRONG[-1]) / 60))}
        saved = read("lock.json", {})
        try:
            right = hmac.compare_digest(scramble(password, saved["salt"], saved["rounds"]), saved["hash"])
        except (KeyError, TypeError, ValueError):
            return 409, {"error": "none"}  # no password set, or a damaged file: never let anyone in
        if not right:
            WRONG.append(now)
            if len(WRONG) >= TRIES:
                note("locked out after 5 wrong passwords", device)
            return 403, {"error": "wrong", "left": TRIES - len(WRONG)}
        WRONG.clear()
        for old in [k for k, s in SESSIONS.items() if now - s["at"] > IDLE]:
            SESSIONS.pop(old, None)
        key = secrets.token_urlsafe(32)
        SESSIONS[key] = {"at": now, "set": LOCK.stat().st_mtime_ns}
        return 200, {"key": key}


def unlocked(key, used):
    """Is this key still good? Only real use keeps it alive, not the page checking for news. A new password ends it."""
    session = SESSIONS.get(key)
    if not session:
        return False
    if time.time() - session["at"] > IDLE or session["set"] != LOCK.stat().st_mtime_ns:
        SESSIONS.pop(key, None)
        return False
    if used:
        session["at"] = time.time()
    return True


def framers():
    """Which addresses may show the Work page inside their own: your Home Assistant, and any "frames" in remote.json."""
    listed = [read("homeassistant.json", {}).get("url", ""), *(CONFIG_DATA.get("frames") or [])]
    return " ".join(m.group(0) for m in (re.match(r"https?://[\w.-]+(:\d+)?", str(a)) for a in listed) if m) or "'none'"


def free_port():
    """8765, or the next one nothing else on this Mac is using. Only chosen once, so the link stays the same."""
    for port in range(8765, 8800):
        with socket.socket() as trial:
            try:
                trial.bind(("", port))
            except OSError:
                continue
            return port
    return 8765


def used_by(device, last={"at": 0}):
    """Remembers which device used the page last, for Settings on the Mac."""
    if time.time() - last["at"] < 10 and last.get("who") == device:
        return
    last.update(at=time.time(), who=device)
    save(SUPPORT / "phone-used.json", last)


def save(path, body):
    """Write a small private file in one go."""
    part = path.with_suffix(f".{os.getpid()}.part")
    with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as out:
        json.dump(body, out)
    os.replace(part, path)


def config():
    """The token, port and address, made once and kept (only you can read it)."""
    if CONFIG.exists():
        return json.loads(CONFIG.read_text())
    made = {"token": secrets.token_urlsafe(24), "port": free_port(), "bind": tailscale_ip()}
    SUPPORT.mkdir(parents=True, exist_ok=True)
    CONFIG.write_text(json.dumps(made, indent=2))
    CONFIG.chmod(0o600)
    return made


def tailscale_ip():
    """The Mac's Tailscale address: the 100.64–100.127 range nothing else uses."""
    try:
        text = subprocess.run(["/sbin/ifconfig"], capture_output=True, text=True, timeout=5).stdout
    except OSError:
        return ""
    for line in text.splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[0] == "inet" and re.match(r"^100\.(6[4-9]|[7-9]\d|1[0-2]\d)\.", parts[1]):
            return parts[1]
    return ""


def scan():
    """The chat list, rebuilt at most every five seconds."""
    now = time.time()
    if CACHE["projects"] is not None and now - CACHE["at"] < 5:
        return CACHE["projects"]
    env = dict(os.environ, CC_HOME=str(SUPPORT / "remote-cache"), CC_SEEN=str(SUPPORT / "seen"))
    env.pop("CLAUDE_CONFIG_DIR", None)
    out = subprocess.run([sys.executable, str(SCAN)], capture_output=True, text=True, timeout=90, env=env)
    CACHE["projects"] = json.loads(out.stdout or "{}").get("projects", [])
    CACHE["at"] = now
    return CACHE["projects"]


def history(sid, limit=200):
    env = dict(os.environ, CC_HOME=str(SUPPORT / "remote-cache"))
    out = subprocess.run([sys.executable, str(SCAN), "history", "--sid", sid, "--limit", str(limit)],
                         capture_output=True, text=True, timeout=60, env=env)
    return json.loads(out.stdout or "{}")


def side(name):
    """One side question (/btw), as the Mac app saved it. If the app went quiet, it is no longer working on it."""
    row = read("side/" + name, {})
    if not isinstance(row, dict) or not isinstance(row.get("turns"), list) or not row["turns"]:
        return None
    return {**row, "busy": bool(row.get("busy")) and time.time() - row.get("saved", 0) < 30}


def sides(sid):
    """The side questions asked in a chat, oldest first, as the small boxes under your messages."""
    was = read("remote-state.json", {}).get("chats", {}).get(sid, {}).get("was") or []  # its earlier ids, if it was carried on as a copy
    rows = [side(f.name) for s in {sid, *was} for f in (SUPPORT / "side").glob(f"{s}.*.json")]
    return sorted(({"id": r["id"], "at": r["at"], "q": r["turns"][0]["q"], "n": len(r["turns"]), "busy": r["busy"],
                    "last": next((t["a"] for t in reversed(r["turns"]) if t.get("a")), "")[:160]} for r in rows if r), key=lambda r: r["at"])


def tails(sids):
    """The last words of several chats at once, for the boxes on the Approvals page."""
    env = dict(os.environ, CC_HOME=str(SUPPORT / "remote-cache"))
    out = subprocess.run([sys.executable, str(SCAN), "tails", "--sids", ",".join(sids)], capture_output=True, text=True, timeout=60, env=env)
    return json.loads(out.stdout or "{}")


def agents(sid, key, start):
    """What one helper agent did, or the members of a team ("wf_..."), read by scan.py."""
    env = dict(os.environ, CC_HOME=str(SUPPORT / "remote-cache"))
    team = key.startswith("wf_")
    args = ["agents", "--sid", sid] if team else ["agent", "--sid", sid, "--key", key, "--from", str(start)]
    out = subprocess.run([sys.executable, str(SCAN)] + args, capture_output=True, text=True, timeout=60, env=env)
    found = json.loads(out.stdout or '{"missing": true}')
    return {"team": [a for a in found.get("agents", []) if a.get("run") == key]} if team else found


def chat_stamp(sid, known={}):
    """When a chat's file last changed, so the phone only reloads it when there is something new."""
    if sid not in known:
        router = HOME / ".claude-code-router/profiles"
        found = list((HOME / ".claude/projects").glob(f"*/{sid}.jsonl")) + list(router.glob(f"*/claude/projects/*/{sid}.jsonl"))
        if not found:
            return 0
        known[sid] = found[0]
    try:
        return known[sid].stat().st_mtime
    except OSError:
        known.pop(sid, None)
        return 0


def now_in(sid):
    """The reply being written this second, the chat's buttons, its agents and anything waiting, in one small answer."""
    (SUPPORT / "phone-seen").touch()  # the Mac app only shares a reply as it is written while something is looking
    seen = SUPPORT / "seen"
    seen.mkdir(parents=True, exist_ok=True)
    (seen / sid).touch()  # read here counts as read on the Mac too
    chats = read("remote-state.json", {}).get("chats", {})
    moved = next((k for k, c in chats.items() if sid in (c.get("was") or [])), "") if sid not in chats else ""
    file = SUPPORT / "live" / (sid + ".json")
    live = read("live/" + sid + ".json", {}) if file.exists() and time.time() - file.stat().st_mtime < 60 else {}
    return {"text": live.get("text", ""), "status": live.get("status", ""), "stamp": chat_stamp(sid), "chat": chats.get(sid), "moved": moved, "sides": sides(sid),
            "approvals": [short(a) for a in waiting() if a.get("sid") == sid]}


def waiting():
    """Requests waiting for you, leaving out those of a window that has closed."""
    found = []
    for row in read("approvals.json", {}).get("list", []):
        try:
            os.kill(int(row.get("pid") or os.getpid()), 0)
        except (OSError, ValueError):
            continue
        found.append(row)
    return found


def short(row):
    """A long request is sent as its beginning and its size; the phone asks for the rest before it offers Allow."""
    full = str(row.get("full", ""))
    return {**row, "full": full[:LONGEST], "cut": len(full) > LONGEST, "size": len(full)}


def safe_name(name):
    """A plain file name: no folders, hidden files or odd characters."""
    name = unicodedata.normalize("NFC", name).replace("\\", "/").split("/")[-1].replace(":", "-")
    name = "".join(c for c in name if c.isprintable()).strip(" .")
    stem, dot, ending = name.rpartition(".")
    return (stem[:90] + dot + ending[:12] if dot else name[:90]) or "File from phone"


def read(name, fallback):
    try:
        return json.loads((SUPPORT / name).read_text())
    except (OSError, ValueError):
        return fallback


def setups():
    return [{"id": p.get("id", ""), "name": p.get("name", "")}
            for p in read("profiles.json", []) if p.get("id")]


def put(folder, body):
    target = SUPPORT / folder
    target.mkdir(parents=True, exist_ok=True)
    path = target / (f"{time.time_ns():016x}{uuid.uuid4().hex}.json")  # by name is by time: a Stop never overtakes its message
    part = path.with_suffix(".part")  # renamed when complete, so the app never picks up half a message
    part.write_text(json.dumps(dict(body, id=path.stem)))  # the app answers under this id
    part.chmod(0o600)
    os.replace(part, path)
    return path.stem


class Handler(BaseHTTPRequestHandler):
    server_version = "Orrelis"

    def log_message(self, fmt: str, *args: object) -> None:
        pass  # the token is in URLs; never write requests to a log

    def allowed(self):
        if LOCK.exists():  # sent as a header, never a cookie: other sites cannot send it, and pages inside pages lose cookies
            return unlocked(self.headers.get("X-Session", ""), bool(self.headers.get("X-Used")))
        return self.linked()

    def device(self):
        """Which kind of device is asking, for the approval record."""
        agent = self.headers.get("User-Agent", "")
        kind = next((name for word, name in [("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Macintosh", "Mac")] if word in agent), "Another device")
        return f"{kind}{' in Home Assistant' if 'Home Assistant' in agent else ''} ({self.client_address[0]})"

    def refuse(self):
        return self.send(401, {"error": "locked" if LOCK.exists() else "token"})

    def linked(self):
        want = CONFIG_DATA["token"]
        given = ""
        for part in self.headers.get("Cookie", "").split(";"):
            if part.strip().startswith((COOKIE + "=", OLD_COOKIE + "=")):
                given = part.split("=", 1)[1].strip()
        query = self.path.split("?", 1)[1] if "?" in self.path else ""
        for part in query.split("&"):
            if part.startswith("t="):
                given = part[2:]
        given = given or self.headers.get("X-CM", "")
        return bool(given) and hmac.compare_digest(given, want)

    def send(self, code, body, kind="application/json", extra=None):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        for key, value in (extra or []):
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path, _, query = self.path.partition("?")
        params: dict[str, str] = {}
        for part in query.split("&"):
            if part:
                key, _, value = part.partition("=")
                params[key] = value
        if path == "/work":  # nothing private in the page itself; everything it shows needs the password
            return self.send(200, PAGE.read_bytes(), "text/html; charset=utf-8", [("Content-Security-Policy", "frame-ancestors " + framers())])
        if path == "/":
            if not self.linked():
                return self.send(401, b"Open the full link, with the token.", "text/plain")
            cookie = f"{COOKIE}={CONFIG_DATA['token']}; Path=/; Max-Age=31536000; SameSite=Lax"
            return self.send(200, PAGE.read_bytes(), "text/html; charset=utf-8", [("Set-Cookie", cookie), ("Content-Security-Policy", "frame-ancestors 'none'")])
        if not self.allowed():
            return self.refuse()
        if path == "/api/chats":
            used_by(self.device().split(" (")[0])
        if path == "/api/record":
            return self.send(200, {"list": record()})
        if path == "/api/chats":
            return self.send(200, {"projects": scan()})
        if path == "/api/history":
            sid = re.sub(r"[^0-9a-fA-F-]", "", params.get("sid", ""))
            if not sid:
                return self.send(400, {"error": "sid"})
            return self.send(200, {**history(sid, min(int(params.get("limit", "200") or 200), 500)), "sides": sides(sid)})
        if path == "/api/side":
            name = params.get("id", "")
            found = next((SUPPORT / "side").glob(f"*.{name}.json"), None) if re.fullmatch(r"[0-9a-f]{16}", name) else None
            row = side(found.name) if found else None
            return self.send(200, row) if row else self.send(404, {"error": "side"})
        if path == "/api/tails":
            sids = [s for s in params.get("sids", "").split(",") if re.fullmatch(r"[0-9a-fA-F][0-9a-fA-F-]{7,63}", s)][:40]
            return self.send(200, {"tails": tails(sids)}) if sids else self.send(400, {"error": "sids"})
        if path == "/api/approvals":
            return self.send(200, {"list": [short(row) for row in waiting()]})
        if path == "/api/request":
            row = next((r for r in waiting() if r.get("tab") == params.get("tab") and r.get("request") == params.get("request")), None)
            return self.send(200, {"full": row["full"]}) if row else self.send(404, {"error": "answered"})
        if path == "/api/stalled":
            return self.send(200, read("stalled.json", {"list": []}))
        if path == "/api/setups":
            return self.send(200, {"setups": setups()})
        if path == "/api/state":
            return self.send(200, read("remote-state.json", {"setups": [], "providers": [], "efforts": [], "chats": {}}))
        if path == "/api/now":
            sid = re.sub(r"[^0-9a-fA-F-]", "", params.get("sid", ""))
            return self.send(200, now_in(sid)) if sid else self.send(400, {"error": "sid"})
        if path == "/api/agent":
            sid, key = re.sub(r"[^0-9a-fA-F-]", "", params.get("sid", "")), re.sub(r"[^\w-]", "", params.get("key", "")).lstrip("-")
            start = params.get("from", "0")
            if not sid or not key or not start.isdigit():
                return self.send(400, {"error": "agent"})
            return self.send(200, agents(sid, key, int(start)))
        if path == "/api/result":
            name = re.sub(r"[^0-9a-f]", "", params.get("id", ""))
            file = SUPPORT / "outbox" / (name + ".json")
            return self.send(200, read("outbox/" + name + ".json", {"ok": None}) if file.exists() else {"ok": None})
        return self.send(404, {"error": "not found"})

    def upload(self, name):
        """Keeps one photo or file until its message is sent; the Mac app then moves it into the chat's folder."""
        size = int(self.headers.get("Content-Length") or 0)
        if not 0 < size <= BIGGEST:
            self.close_connection = True
            return self.send(413, {"error": "That file is empty or over 50 MB."})
        waiting = SUPPORT / "uploads"
        waiting.mkdir(mode=0o700, parents=True, exist_ok=True)
        for old in waiting.iterdir():  # never sent, and more than a day old
            if re.fullmatch(r"[0-9a-f]{32}", old.name) and time.time() - old.stat().st_mtime > 86400:
                shutil.rmtree(old, ignore_errors=True)
        folder = waiting / uuid.uuid4().hex
        folder.mkdir(mode=0o700)
        file, left = folder / safe_name(name), size
        with file.open("wb") as out:
            while left:
                part = self.rfile.read(min(left, 1 << 20))
                if not part:
                    break
                out.write(part)
                left -= len(part)
        if left:  # the connection dropped part way
            shutil.rmtree(folder, ignore_errors=True)
            self.close_connection = True
            return None
        return self.send(200, {"id": folder.name, "name": file.name})

    def do_POST(self):
        if self.path == "/api/unlock":
            size = int(self.headers.get("Content-Length") or 0)
            if not 0 < size < 4000 or self.headers.get("Content-Type") != "application/json":  # a type other sites may not send
                self.close_connection = True
                return self.send(400, {"error": "bad"})
            try:
                password = str(json.loads(self.rfile.read(size))["password"])
            except (ValueError, KeyError, TypeError):
                return self.send(400, {"error": "bad"})
            return self.send(*unlock(password, self.device()))
        if not self.allowed():
            self.close_connection = True
            return self.refuse()
        if self.path == "/api/lock":
            SESSIONS.pop(self.headers.get("X-Session", ""), None)
            return self.send(200, {"ok": True})
        if self.path.startswith("/api/upload?name="):
            return self.upload(unquote(self.path.split("=", 1)[1].split("&")[0]))
        length = min(int(self.headers.get("Content-Length") or 0), 40000)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            return self.send(400, {"error": "bad json"})
        if self.path == "/api/say":
            text = str(body.get("text", ""))[:8000]
            sid = re.sub(r"[^0-9a-fA-F-]", "", str(body.get("sid", "")))
            files = [f for f in body.get("files") or [] if re.fullmatch(r"[0-9a-f]{32}", str(f))][:10]
            if not (text.strip() or files) or not sid:
                return self.send(400, {"error": "empty"})
            return self.send(200, {"id": put("inbox", {"sid": sid, "text": text, "files": files, "at": time.time()})})
        if self.path == "/api/new":
            text = str(body.get("text", ""))[:8000]
            folder = str(body.get("folder", ""))
            profile = re.sub(r"[^\w.-]", "", str(body.get("profile", "")))
            files = [f for f in body.get("files") or [] if re.fullmatch(r"[0-9a-f]{32}", str(f))][:10]
            if not (text.strip() or files) or not folder.startswith("/"):
                return self.send(400, {"error": "empty"})
            return self.send(200, {"id": put("inbox", {"new": True, "folder": folder, "files": files,
                                                       "profile": profile, "text": text, "at": time.time()})})
        if self.path == "/api/tune":
            sid = re.sub(r"[^0-9a-fA-F-]", "", str(body.get("sid", "")))
            patch = {k: str(body[k])[:200] for k in ("profile", "model", "effort", "mode", "ultracode") if k in body}
            if not sid or not patch:
                return self.send(400, {"error": "empty"})
            return self.send(200, {"id": put("inbox", {"tune": True, "sid": sid, **patch, "at": time.time()})})
        if self.path == "/api/side":
            sid, text = re.sub(r"[^0-9a-fA-F-]", "", str(body.get("sid", ""))), str(body.get("text", ""))[:8000].strip()
            halt = body.get("halt") is True
            if not sid or not re.fullmatch(r"[0-9a-f]{16}", str(body.get("id", ""))) or not (text or halt):
                return self.send(400, {"error": "side"})
            return self.send(200, {"id": put("inbox", {"side": body["id"], "sid": sid, "text": text, "halt": halt, "at": time.time()})})
        if self.path == "/api/pin":
            if isinstance(body.get("topsync"), bool):  # whether this phone shows the same chats pinned to the top
                return self.send(200, {"id": put("inbox", {"topsync": body["topsync"], "at": time.time()})})
            sid = re.sub(r"[^0-9a-fA-F-]", "", str(body.get("sid", "")))
            if not sid or not isinstance(body.get("on"), bool):
                return self.send(400, {"error": "pin"})
            return self.send(200, {"id": put("inbox", {"pin": True, "sid": sid, "on": body["on"],
                                                       **({"top": True} if body.get("top") is True else {}), "at": time.time()})})
        if self.path == "/api/fork":
            sid = re.sub(r"[^0-9a-fA-F-]", "", str(body.get("sid", "")))
            text = str(body.get("text", ""))[:8000]
            name = "".join(c for c in str(body.get("name", "")) if c.isprintable()).strip()[:80]
            files = [f for f in body.get("files") or [] if re.fullmatch(r"[0-9a-f]{32}", str(f))][:10]
            if not sid:
                return self.send(400, {"error": "sid"})
            return self.send(200, {"id": put("inbox", {"fork": True, "sid": sid, "name": name, "text": text, "files": files, "at": time.time()})})
        if self.path in ("/api/open", "/api/stop", "/api/now"):
            sid = re.sub(r"[^0-9a-fA-F-]", "", str(body.get("sid", "")))
            if not sid:
                return self.send(400, {"error": "sid"})
            agent = re.sub(r"[^\w-]", "", str(body.get("agent", "")))
            return self.send(200, {"id": put("inbox", {self.path[5:]: True, "sid": sid, "agent": agent, "at": time.time()})})
        if self.path == "/api/answer":
            v = body.get("v")
            answers = body.get("answers")
            told = isinstance(answers, dict) and 0 < len(answers) <= 10
            if v not in ("allow", "deny") and not (v == "answer" and told) or not body.get("tab") or not body.get("request"):
                return self.send(400, {"error": "bad answer"})
            extra = {"answers": {str(q)[:2000]: str(a)[:4000] for q, a in answers.items()}} if v == "answer" else {}
            put("decisions", {**extra, "tab": body["tab"], "request": body["request"], "v": v, "from": self.device()})
            return self.send(200, {"ok": True})
        return self.send(404, {"error": "not found"})


def watch_self():
    """Restart when this file changes, so an update only needs saving, not restarting by hand."""
    first = Path(__file__).stat().st_mtime
    while True:
        time.sleep(2)
        try:
            if Path(__file__).stat().st_mtime != first:
                os.execv(sys.executable, [sys.executable, str(Path(__file__).resolve())])
        except OSError:
            continue


def main():
    global CONFIG_DATA
    CONFIG_DATA = config()
    now = tailscale_ip()
    if not CONFIG_DATA.get("bind") or (now and now != CONFIG_DATA["bind"] and str(CONFIG_DATA["bind"]).startswith("100.")):  # Tailscale gave this Mac another address
        CONFIG_DATA["bind"] = now
        CONFIG.write_text(json.dumps(CONFIG_DATA, indent=2))
        CONFIG.chmod(0o600)
    if not CONFIG_DATA["bind"]:
        sys.exit("Tailscale is not on. Start it, then run this again.")
    bind, port = str(CONFIG_DATA["bind"]), int(CONFIG_DATA.get("port") or 8765)
    try:
        server = ThreadingHTTPServer((bind, port), Handler)
    except OSError as why:
        sys.exit("The phone page is already running." if why.errno == errno.EADDRINUSE else f"The phone page could not start: {why.strerror}")
    save(SUPPORT / "remote-server.json", {"pid": os.getpid()})
    threading.Thread(target=watch_self, daemon=True).start()
    print(f"Orrelis Remote on port {port}", flush=True)
    server.serve_forever()


CONFIG_DATA = {}
if __name__ == "__main__":
    main()
