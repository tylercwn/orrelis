"""Checks for the setup, spending and credit reader, using a made-up router. Run: python3 tests/test_info.py"""
import json
import os
import sqlite3
import sys
import tempfile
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

if __name__ == "__main__":
    unittest.main()
