#!/usr/bin/env python3
"""Orrelis Remote: your chats, on your phone, over Tailscale.

Serves one small page and a few JSON calls. It only ever listens on your Tailscale
address, and every request must carry the long random token from remote.json.
Reading uses backend/scan.py; sending writes a small file to the app's inbox
folder, and the Mac app runs the message in a chat that is already open.
"""
import hmac, json, os, re, secrets, subprocess, sys, threading, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOME = Path.home()
SUPPORT = HOME / "Library/Application Support/Orrelis"
HERE = Path(__file__).resolve().parent
SCAN = HERE / "scan.py"
PAGE = HERE / "index.html"
CONFIG = SUPPORT / "remote.json"
COOKIE = "orrelis"
OLD_COOKIE = "chatmander"  # phones linked before the app was renamed stay linked
CACHE = {"projects": None, "at": 0}


def config():
    """The token, port and address, made once and kept (only you can read it)."""
    if CONFIG.exists():
        return json.loads(CONFIG.read_text())
    made = {"token": secrets.token_urlsafe(24), "port": 8765, "bind": tailscale_ip()}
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
    env = dict(os.environ, CC_HOME=str(SUPPORT / "remote-cache"))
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
    path = target / (uuid.uuid4().hex + ".json")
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
        if path == "/":
            if not self.allowed():
                return self.send(401, b"Open the full link, with the token.", "text/plain")
            cookie = f"{COOKIE}={CONFIG_DATA['token']}; Path=/; Max-Age=31536000; SameSite=Lax"
            return self.send(200, PAGE.read_bytes(), "text/html; charset=utf-8", [("Set-Cookie", cookie)])
        if not self.allowed():
            return self.send(401, {"error": "token"})
        if path == "/api/chats":
            return self.send(200, {"projects": scan()})
        if path == "/api/history":
            sid = re.sub(r"[^0-9a-fA-F-]", "", params.get("sid", ""))
            if not sid:
                return self.send(400, {"error": "sid"})
            return self.send(200, history(sid, min(int(params.get("limit", "200") or 200), 500)))
        if path == "/api/approvals":
            return self.send(200, read("approvals.json", {"list": [], "at": ""}))
        if path == "/api/stalled":
            return self.send(200, read("stalled.json", {"list": []}))
        if path == "/api/setups":
            return self.send(200, {"setups": setups()})
        if path == "/api/state":
            return self.send(200, read("remote-state.json", {"setups": [], "providers": [], "efforts": [], "chats": {}}))
        if path == "/api/result":
            name = re.sub(r"[^0-9a-f]", "", params.get("id", ""))
            file = SUPPORT / "outbox" / (name + ".json")
            return self.send(200, read("outbox/" + name + ".json", {"ok": None}) if file.exists() else {"ok": None})
        return self.send(404, {"error": "not found"})

    def do_POST(self):
        if not self.allowed():
            return self.send(401, {"error": "token"})
        length = min(int(self.headers.get("Content-Length") or 0), 20000)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            return self.send(400, {"error": "bad json"})
        if self.path == "/api/say":
            text = str(body.get("text", ""))[:8000]
            sid = re.sub(r"[^0-9a-fA-F-]", "", str(body.get("sid", "")))
            if not text.strip() or not sid:
                return self.send(400, {"error": "empty"})
            return self.send(200, {"id": put("inbox", {"sid": sid, "text": text, "at": time.time()})})
        if self.path == "/api/new":
            text = str(body.get("text", ""))[:8000]
            folder = str(body.get("folder", ""))
            profile = re.sub(r"[^\w.-]", "", str(body.get("profile", "")))
            if not text.strip() or not folder.startswith("/"):
                return self.send(400, {"error": "empty"})
            return self.send(200, {"id": put("inbox", {"new": True, "folder": folder,
                                                       "profile": profile, "text": text, "at": time.time()})})
        if self.path == "/api/tune":
            sid = re.sub(r"[^0-9a-fA-F-]", "", str(body.get("sid", "")))
            patch = {k: str(body[k])[:200] for k in ("profile", "model", "effort", "mode", "ultracode") if k in body}
            if not sid or not patch:
                return self.send(400, {"error": "empty"})
            return self.send(200, {"id": put("inbox", {"tune": True, "sid": sid, **patch, "at": time.time()})})
        if self.path in ("/api/open", "/api/stop"):
            sid = re.sub(r"[^0-9a-fA-F-]", "", str(body.get("sid", "")))
            if not sid:
                return self.send(400, {"error": "sid"})
            return self.send(200, {"id": put("inbox", {self.path[5:]: True, "sid": sid, "at": time.time()})})
        if self.path == "/api/answer":
            v = body.get("v")
            if v not in ("allow", "deny") or not body.get("tab") or not body.get("request"):
                return self.send(400, {"error": "bad answer"})
            put("decisions", {"tab": body["tab"], "request": body["request"], "v": v})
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
    if not CONFIG_DATA.get("bind"):
        CONFIG_DATA["bind"] = tailscale_ip()
        CONFIG.write_text(json.dumps(CONFIG_DATA, indent=2))
        CONFIG.chmod(0o600)
    if not CONFIG_DATA["bind"]:
        sys.exit("Tailscale is not on. Start it, then run this again.")
    bind, port = str(CONFIG_DATA["bind"]), int(CONFIG_DATA.get("port") or 8765)
    server = ThreadingHTTPServer((bind, port), Handler)
    threading.Thread(target=watch_self, daemon=True).start()
    print(f"Orrelis Remote on port {port}", flush=True)
    server.serve_forever()


CONFIG_DATA = {}
if __name__ == "__main__":
    main()
