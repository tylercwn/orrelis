"""Checks for the setup, spending and credit reader, using a made-up router. Run: python3 tests/test_info.py"""
import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

TMP = Path(tempfile.mkdtemp())
os.environ["CC_CCR"] = str(TMP)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
import info  # pyright: ignore[reportMissingImports]  (the path above must be set first)

SECRET = "sk-or-made-up-key"


def database(name, table, rows):
    (TMP / name).parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(TMP / name)
    con.execute(f"create table {table}")
    for row in rows:
        con.execute(f"insert into {table.split('(')[0]} values ({','.join('?' * len(row))})", row)
    con.commit()
    con.close()


config = {"Providers": [{"name": "openrouter", "api_base_url": "https://openrouter.ai/api/v1", "api_key": SECRET, "models": ["a/b"]},
                        {"name": "elsewhere", "api_base_url": "https://example.com/v1", "api_key": SECRET, "models": []}],
          "profile": {"profiles": [{"id": "own", "name": "own", "agent": "claude-code", "enabled": True, "scope": "own", "model": "openrouter/a/b"}]}}
database("config.sqlite", "app_config(key, value_json)", [("default", json.dumps(config))])
database(info.LOGS, "request_logs(id, client, created_at, requested_model, resolved_model, status_code, cost_usd)",
         [(1, "Profile: own", "2026-12-19T10:00:00Z", "other/x", "openrouter::m/x", 500, None),
          (2, "Profile: own", "2026-12-19T10:00:01Z", "other/x", "openrouter::m/a/b", 200, 0.5)])


class Info(unittest.TestCase):
    def test_setups_never_include_keys(self):
        found = info.setups()
        self.assertNotIn(SECRET, json.dumps(found))
        self.assertEqual(found["setups"][0]["store"], "own")

    def test_swapped_model_is_reported(self):
        got = info.turn("Profile: own", "2026-12-19T09:00:00Z")
        self.assertEqual((got["requests"], got["cost"], got["failed"]), (2, 0.5, 1))
        self.assertEqual(got["swaps"], [{"asked": "other/x", "used": "openrouter/a/b"}])

    def test_key_only_ever_goes_to_openrouter(self):
        asked = []
        info.fetch = lambda what, key: asked.append(what) or {"total_credits": 10, "total_usage": 4}
        self.assertEqual(info.balance("elsewhere")["why"], "unsupported")
        self.assertEqual(asked, [])
        got = info.balance("openrouter")
        self.assertEqual((got["total"], got["used"]), (10, 4))
        self.assertNotIn(SECRET, json.dumps(got))


class Local(unittest.TestCase):
    """Ollama and LM Studio, played by tests/pretend_models.py on spare ports."""

    @classmethod
    def setUpClass(cls):
        cls.real, cls.servers = info.LOCAL, []
        spare = []
        for server in info.LOCAL:
            with socket.socket() as s:
                s.bind(("127.0.0.1", 0))
                port = s.getsockname()[1]
            cls.servers.append(subprocess.Popen([sys.executable, str(Path(__file__).with_name("pretend_models.py")), server["id"], str(port)], stdout=subprocess.DEVNULL))
            spare.append({**server, "url": f"http://127.0.0.1:{port}"})
            for _ in range(100):
                with socket.socket() as s:
                    if s.connect_ex(("127.0.0.1", port)) == 0:
                        break
                time.sleep(0.05)
        info.LOCAL = tuple(spare)

    @classmethod
    def tearDownClass(cls):
        for server in cls.servers:
            server.kill()
            server.wait()
        info.LOCAL = cls.real

    def test_models_that_can_chat_are_listed_and_the_usual_one_stays_on_this_mac(self):
        ollama, studio = info.local()
        self.assertEqual([m["id"] for m in ollama["models"]], ["qwen3-coder:30b", "gemma4:12b", "no-tools:1b", "kimi-k2.7-code:cloud"])
        self.assertEqual([m["cloud"] for m in ollama["models"]], [False, False, False, True])
        self.assertEqual([m["memory"] for m in ollama["models"]][:2], [0, 4096])
        self.assertEqual([(m["id"], m["memory"]) for m in studio["models"]], [("openai/gpt-oss-20b", 131072), ("qwen/qwen3-coder-30b@q4_k_m", 0)])

    def test_an_app_that_is_not_running_is_said_to_be_so(self):
        gone = {**info.LOCAL[0], "url": "http://127.0.0.1:9", "app": "Nothing.app", "tool": "true"}
        here, info.LOCAL = info.LOCAL, (gone,)
        try:
            got = info.local("ollama")[0]
        finally:
            info.LOCAL = here
        self.assertEqual((got["installed"], got["running"], got["models"]), (True, False, []))


class Fork(unittest.TestCase):
    def test_a_fork_is_a_separate_named_chat(self):
        old, new = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
        source, target = TMP / "a" / f"{old}.jsonl", TMP / "b" / f"{new}.jsonl"
        source.parent.mkdir()
        rows = [{"type": "queue-operation", "sessionId": old}, {"type": "user", "sessionId": old, "message": {"content": f'see "sessionId":"{old}"'}},
                {"type": "bridge-session", "sessionId": old}, {"type": "assistant", "sessionId": old, "session_id": old}]
        source.write_text("\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + '\n{"type":"assistant","half')
        before = source.read_bytes()
        self.assertEqual(info.fork(str(source), str(target), "My – fork"), {"ok": True})
        got = [json.loads(line) for line in target.read_text().splitlines()]
        self.assertEqual([g["type"] for g in got], ["user", "assistant", "custom-title"])
        self.assertEqual({g["sessionId"] for g in got} | {got[1]["session_id"]}, {new})
        self.assertIn(old, got[0]["message"]["content"])  # what was said is left as it was
        self.assertEqual((got[2]["customTitle"], source.read_bytes()), ("My – fork", before))
        with self.assertRaises(FileExistsError):
            info.fork(str(source), str(target), "Again")
        self.assertEqual([p.name for p in target.parent.iterdir()], [target.name])

class Style(unittest.TestCase):
    def test_only_styles_that_can_be_given_once(self):
        folder = TMP / "work"
        styles = folder / ".claude" / "output-styles"
        styles.mkdir(parents=True)
        (styles / "a.md").write_text("---\nname: Short one\nkeep-coding-instructions: true\n---\n\nBe brief.\n")
        (styles / "b.md").write_text("---\nname: other\n---\nTeach me.\n")

        def pick(name):
            (folder / ".claude" / "settings.json").write_text(json.dumps({"outputStyle": name}))
            return info.style(str(folder), "none")

        self.assertEqual(pick("Short one"), {"name": "Short one", "text": "Be brief."})
        self.assertEqual(pick("a")["text"], "Be brief.")
        self.assertEqual([pick("other"), pick("Explanatory")], [{}, {}])


if __name__ == "__main__":
    unittest.main()
