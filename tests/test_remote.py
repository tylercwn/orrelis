"""Checks for the phone page's server, in a made-up home folder. Run: python3 tests/test_remote.py"""
import errno
import http.client
import json
import os
import socket
import sys
import tempfile
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

TMP = Path(tempfile.mkdtemp())
os.environ["HOME"] = str(TMP)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "remote"))
import lock  # pyright: ignore[reportMissingImports]
import remote  # pyright: ignore[reportMissingImports]  (HOME must be set first)

SID = "11111111-2222-3333-4444-555555555555"


class PhoneServer(unittest.TestCase):
    """The token, uploads, and the order messages are handed to the Mac app."""

    @classmethod
    def setUpClass(cls):
        remote.CONFIG_DATA = {"token": "made-up"}
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), remote.Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def post(self, path, body, token="made-up"):
        """Send one request the way the phone does."""
        link = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        link.request("POST", path, body, {"X-CM": token})
        answer = link.getresponse()
        return answer.status, json.loads(answer.read())

    def test_needs_the_token(self):
        self.assertEqual(self.post("/api/upload?name=a.txt", b"x", "wrong")[0], 401)
        self.assertEqual(self.post("/api/stop", json.dumps({"sid": SID}), "wrong")[0], 401)

    def test_last_words_need_the_token_and_real_ids(self):
        """Odd ids never reach the reader, and at most 40 are asked for."""
        if type(self) is not PhoneServer:
            self.skipTest("the password has its own checks")
        asked = []
        real, remote.tails = remote.tails, lambda sids: asked.append(sids) or {}
        try:
            for query, token, code in [(SID, "wrong", 401), ("../../etc/passwd,--limit", "made-up", 400), ("", "made-up", 400),
                                       (",".join([SID] * 60 + ["x;y"]), "made-up", 200)]:
                link = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
                link.request("GET", "/api/tails?sids=" + query, headers={"X-CM": token})
                self.assertEqual(link.getresponse().status, code)
        finally:
            remote.tails = real
        self.assertEqual(asked, [[SID] * 40])

    def test_file_names_are_made_safe(self):
        for given, kept in {"../../etc/passwd": "passwd", "..": "File from phone", ".zshrc": "zshrc",
                            "a\\b\nc.png": "bc.png", "my photo.png": "my photo.png"}.items():
            self.assertEqual(remote.safe_name(given), kept)
        self.assertLessEqual(len(remote.safe_name("x" * 400 + ".png")), 110)

    def test_upload_is_kept_and_never_leaves_its_folder(self):
        code, got = self.post("/api/upload?name=..%2F..%2Fmy%20photo.png", b"picture")
        self.assertEqual((code, got["name"]), (200, "my photo.png"))
        self.assertEqual((remote.SUPPORT / "uploads" / got["id"] / "my photo.png").read_bytes(), b"picture")
        self.assertEqual(self.post("/api/upload?name=a.txt", b"")[0], 413)

    def test_pin_and_fork_reach_the_mac_cleaned(self):
        if type(self) is not PhoneServer:
            self.skipTest("the password has its own checks")
        def left(answer):
            return json.loads((remote.SUPPORT / "inbox" / (answer[1]["id"] + ".json")).read_text())
        self.assertEqual(self.post("/api/pin", json.dumps({"sid": SID, "on": "yes"}))[0], 400)
        self.assertEqual(self.post("/api/fork", json.dumps({"sid": "", "text": "go"}))[0], 400)
        for path in ("/api/pin", "/api/fork", "/api/now"):
            self.assertEqual(self.post(path, json.dumps({"sid": SID, "on": True, "text": "x"}), "wrong")[0], 401)
        self.assertIs(left(self.post("/api/pin", json.dumps({"sid": SID, "on": False})))["on"], False)
        top = left(self.post("/api/pin", json.dumps({"sid": SID, "on": True, "top": True})))
        self.assertEqual((top["on"], top.get("top")), (True, True))
        self.assertNotIn("top", left(self.post("/api/pin", json.dumps({"sid": SID, "on": True, "top": "yes"}))))
        self.assertIs(left(self.post("/api/pin", json.dumps({"topsync": False})))["topsync"], False)
        fork = left(self.post("/api/fork", json.dumps({"sid": SID, "name": "A\nB\x1b" + "c" * 200, "text": "go", "files": ["../x"]})))
        self.assertEqual((fork["name"], fork["files"]), ("AB" + "c" * 78, []))
        self.assertIs(left(self.post("/api/now", json.dumps({"sid": SID})))["now"], True)
        for answers, code in (({"Which?": "Blue"}, 200), ({}, 400), ("Blue", 400)):
            self.assertEqual(self.post("/api/answer", json.dumps({"tab": "t", "request": "r", "v": "answer", "answers": answers}))[0], code)
        for file in [*(remote.SUPPORT / "inbox").iterdir(), *(remote.SUPPORT / "decisions").iterdir()]:
            file.unlink()

    def test_side_questions_stay_with_their_chat(self):
        """Odd ids are refused, each chat lists only its own, and one nobody is working on is not shown as busy."""
        if remote.LOCK.exists():
            self.skipTest("the password has its own checks")
        self.assertEqual(self.post("/api/side", json.dumps({"sid": SID, "id": "../x", "text": "hi"}))[0], 400)
        self.assertEqual(self.post("/api/side", json.dumps({"sid": SID, "id": "a" * 16, "text": " "}))[0], 400)
        folder = remote.SUPPORT / "side"
        folder.mkdir(parents=True, exist_ok=True)
        for sid, name, saved in [(SID, "a" * 16, time.time()), (SID, "b" * 16, 1), (SID.replace("1", "9"), "c" * 16, 1)]:
            (folder / f"{sid}.{name}.json").write_text(json.dumps({"id": name, "sid": sid, "at": 5, "saved": saved, "busy": True, "turns": [{"q": "Why?", "a": ""}]}))
        self.assertEqual({r["id"][0]: r["busy"] for r in remote.sides(SID)}, {"a": True, "b": False})

    def test_long_requests_come_whole_when_asked_for(self):
        row = {"tab": "t1", "request": "r1", "sid": SID, "full": "x" * 9000 + "end"}
        remote.SUPPORT.mkdir(parents=True, exist_ok=True)
        (remote.SUPPORT / "approvals.json").write_text(json.dumps({"list": [row]}))
        sent = remote.short(row)
        self.assertEqual((len(sent["full"]), sent["cut"], sent["size"]), (remote.LONGEST, True, 9003))
        for token, code in (("wrong", 401), ("made-up", 200)):
            link = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
            link.request("GET", "/api/request?tab=t1&request=r1", headers={"X-CM": token, **getattr(self, "headers", {})})
            answer = link.getresponse()
            body = json.loads(answer.read())
            if type(self) is PhoneServer:
                self.assertEqual(answer.status, code)
                self.assertEqual(body.get("full", "end")[-3:], "end")
        (remote.SUPPORT / "approvals.json").unlink()

    def test_stop_comes_after_its_message(self):
        ids = []
        for _ in range(10):
            ids.append(self.post("/api/say", json.dumps({"sid": SID, "text": "hi", "files": ["../x", "a" * 32]}))[1]["id"])
            ids.append(self.post("/api/stop", json.dumps({"sid": SID}))[1]["id"])
        waiting = sorted((remote.SUPPORT / "inbox").glob("*.json"))
        self.assertEqual([f.stem for f in waiting], ids)
        self.assertEqual(json.loads(waiting[0].read_text())["files"], ["a" * 32])


class StartUp(unittest.TestCase):
    """What the Mac app relies on: a free port, the right address, and who used the page last."""

    def test_takes_the_next_port_when_the_usual_one_is_busy(self):
        first = remote.free_port()
        with socket.socket() as other:
            other.bind(("", first))
            other.listen()
            self.assertGreater(remote.free_port(), first)

    def start(self, bind, address):
        """Run the server's start-up with a pretend Tailscale address; returns the address it chose."""
        remote.SUPPORT.mkdir(parents=True, exist_ok=True)
        remote.CONFIG.write_text(json.dumps({"token": "keep me", "port": 8765, "bind": bind}))
        real = remote.tailscale_ip, remote.ThreadingHTTPServer
        chosen = []

        def pretend(where, _):
            chosen.append(where[0])
            raise OSError(errno.EADDRINUSE, "busy")
        remote.tailscale_ip, remote.ThreadingHTTPServer = lambda: address, pretend
        try:
            with self.assertRaises(SystemExit):
                remote.main()
        finally:
            remote.tailscale_ip, remote.ThreadingHTTPServer = real
        kept = json.loads(remote.CONFIG.read_text())
        self.assertEqual((kept["token"], kept["bind"]), ("keep me", chosen[0]))
        remote.CONFIG.unlink()
        return chosen[0]

    def test_follows_a_new_tailscale_address_but_not_one_you_chose(self):
        self.assertEqual(self.start("100.64.0.1", "100.64.0.2"), "100.64.0.2")
        self.assertEqual(self.start("100.64.0.1", ""), "100.64.0.1")
        self.assertEqual(self.start("127.0.0.1", "100.64.0.2"), "127.0.0.1")

    def test_remembers_who_used_it_last_privately(self):
        remote.SUPPORT.mkdir(parents=True, exist_ok=True)
        remote.used_by("iPhone")
        note = remote.SUPPORT / "phone-used.json"
        self.assertEqual(json.loads(note.read_text())["who"], "iPhone")
        self.assertEqual(note.stat().st_mode & 0o777, 0o600)


class WorkPassword(PhoneServer):
    """The lock: nothing gets in without the password, guesses run out, and it locks itself."""

    def setUp(self):
        remote.SESSIONS.clear()
        remote.WRONG.clear()
        remote.SUPPORT.mkdir(parents=True, exist_ok=True)
        lock.save("a made-up password")

    def tearDown(self):
        remote.LOCK.unlink(missing_ok=True)

    def ask(self, path, body=None, **headers):
        """One request without the link's token, with any headers given."""
        link = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        extra = {k.replace("_", "-"): v for k, v in headers.items()}
        link.request("POST" if body is not None else "GET", path, json.dumps(body) if body is not None else None, {"Content-Type": "application/json", **extra})
        answer = link.getresponse()
        return answer.status, answer.read(), dict(answer.getheaders())

    def enter(self, password):
        code, body, _ = self.ask("/api/unlock", {"password": password})
        return code, json.loads(body)

    # the checks above are about the link's token, which no longer opens anything once a password is set
    test_needs_the_token = test_upload_is_kept_and_never_leaves_its_folder = test_stop_comes_after_its_message = test_file_names_are_made_safe = None

    def test_the_password_is_not_in_the_file(self):
        self.assertNotIn("made-up", remote.LOCK.read_text())
        self.assertEqual(remote.LOCK.stat().st_mode & 0o777, 0o600)

    def test_everything_is_shut_even_with_the_link(self):
        for path in ("chats", "approvals", "history?sid=" + SID, "now?sid=" + SID, "state", "record", "result?id=ab"):
            self.assertEqual(self.ask("/api/" + path, X_CM="made-up", Cookie="orrelis=made-up")[0], 401, path)
        for path in ("say", "answer", "new", "stop", "tune", "lock", "upload?name=a"):
            self.assertEqual(self.ask("/api/" + path, {"sid": SID, "text": "x"}, X_CM="made-up")[0], 401, path)

    def test_right_password_opens_and_lock_shuts(self):
        code, got = self.enter("a made-up password")
        self.assertEqual(code, 200)
        self.assertEqual(self.ask("/api/approvals", X_Session=got["key"])[0], 200)
        self.assertEqual(self.ask("/api/lock", {}, X_Session=got["key"])[0], 200)
        self.assertEqual(self.ask("/api/approvals", X_Session=got["key"])[0], 401)

    def test_five_wrong_tries_shut_out_the_right_one_too(self):
        self.assertEqual([self.enter("nope")[0] for _ in range(6)], [403] * 5 + [429])
        self.assertEqual(self.enter("a made-up password")[0], 429)
        remote.WRONG[:] = [t - remote.WAIT - 1 for t in remote.WRONG]
        self.assertEqual(self.enter("a made-up password")[0], 200)

    def test_many_guesses_at_once_do_not_slip_through(self):
        codes = []
        crowd = [threading.Thread(target=lambda: codes.append(self.enter("nope")[0])) for _ in range(12)]
        for one in crowd:
            one.start()
        for one in crowd:
            one.join()
        self.assertEqual(codes.count(403), 5)

    def test_checking_for_news_does_not_keep_it_open(self):
        key = self.enter("a made-up password")[1]["key"]
        remote.SESSIONS[key]["at"] -= remote.IDLE - 5
        before = remote.SESSIONS[key]["at"]
        self.ask("/api/approvals", X_Session=key)
        self.assertEqual(remote.SESSIONS[key]["at"], before)
        self.ask("/api/approvals", X_Session=key, X_Used="1")
        self.assertGreater(remote.SESSIONS[key]["at"], before)
        remote.SESSIONS[key]["at"] -= remote.IDLE + 1
        self.assertEqual(self.ask("/api/approvals", X_Session=key)[0], 401)

    def test_new_password_locks_every_phone(self):
        key = self.enter("a made-up password")[1]["key"]
        lock.save("another made-up one")
        self.assertEqual(self.ask("/api/approvals", X_Session=key)[0], 401)

    def test_damaged_lock_file_lets_nobody_in(self):
        remote.LOCK.write_text("{")
        self.assertEqual(self.enter("a made-up password")[0], 409)
        self.assertEqual(self.ask("/api/chats", X_CM="made-up")[0], 401)

    def test_only_home_assistant_may_frame_it(self):
        (remote.SUPPORT / "homeassistant.json").write_text('{"url": "http://ha.test:8123/x; script-src *"}')
        self.assertEqual(self.ask("/work")[2]["Content-Security-Policy"], "frame-ancestors http://ha.test:8123")

    def test_answers_say_where_they_came_from(self):
        key = self.enter("a made-up password")[1]["key"]
        self.ask("/api/answer", {"tab": "t", "request": "r", "v": "deny"}, X_Session=key, User_Agent="Home Assistant/2026 (iPhone)")
        saved = [json.loads(p.read_text()) for p in (remote.SUPPORT / "decisions").glob("*.json")]
        self.assertEqual(saved[0]["from"], "iPhone in Home Assistant (127.0.0.1)")


if __name__ == "__main__":
    unittest.main()
