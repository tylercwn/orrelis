"""Checks for the phone page's server, in a made-up home folder. Run: python3 tests/test_remote.py"""
import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

TMP = Path(tempfile.mkdtemp())
os.environ["HOME"] = str(TMP)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "remote"))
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

    def test_stop_comes_after_its_message(self):
        ids = []
        for _ in range(10):
            ids.append(self.post("/api/say", json.dumps({"sid": SID, "text": "hi", "files": ["../x", "a" * 32]}))[1]["id"])
            ids.append(self.post("/api/stop", json.dumps({"sid": SID}))[1]["id"])
        waiting = sorted((remote.SUPPORT / "inbox").glob("*.json"))
        self.assertEqual([f.stem for f in waiting], ids)
        self.assertEqual(json.loads(waiting[0].read_text())["files"], ["a" * 32])


if __name__ == "__main__":
    unittest.main()
