"""Checks for the chat reader, using made-up chats and made-up keys only. Run: python3 tests/test_scan.py"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

TMP = Path(tempfile.mkdtemp())
os.environ["CC_HOME"], os.environ["CC_PROJECTS"] = str(TMP / "app"), str(TMP / "chats")
os.environ["CC_ROUTER"] = str(TMP / "router")
os.environ.pop("CC_CLAUDE", None)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
import scan  # pyright: ignore[reportMissingImports]  (the paths above must be set first)

SID = "11111111-2222-3333-4444-555555555555"


def line(kind, content, stamp="2026-12-10T10:00:00Z", **extra):
    message = {"content": content}
    if kind == "assistant":
        message["model"] = "claude-test-1"
    return json.dumps(dict(type=kind, cwd="/Users/x/Work/Demo", timestamp=stamp, message=message, **extra)) + "\n"


def bash(number, command):
    return line("assistant", [{"type": "tool_use", "id": f"t{number}", "name": "Bash", "input": {"command": command}}])


class Redaction(unittest.TestCase):
    """Made-up secrets must never survive; ordinary commands must stay readable."""

    def test_hides_keys(self):
        for command, secret in [
            ("export OPENAI_API_KEY=abcd1234efgh", "abcd1234efgh"),
            ('curl -H "X-N8N-API-KEY: qwerty99887766" http://x', "qwerty99887766"),
            ('curl -H "Authorization: Bearer abc.def-ghi123456" http://x', "abc.def-ghi123456"),
            ("echo sk-or-v1-000000000000000000000000", "000000000000000000000000"),
            ("echo ghp_1234567890abcdefghij", "1234567890abcdefghij"),
            ("git clone https://bob:hunter2pass@example.com/r.git", "hunter2pass"),
            ("sshpass -p 'S3cretPw!' ssh root@host", "S3cretPw!"),
            ("open 'http://127.0.0.1:3458/?ccr_web_token=Zz9aaBBccDD'", "Zz9aaBBccDD"),
            ("security add-generic-password -a me -s svc -w Pa55word123", "Pa55word123"),
            ("echo aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dE3fG5", "aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dE3fG5"),
        ]:
            self.assertNotIn(secret, scan.redact(command), command)

    def test_keeps_ordinary_commands(self):
        for command in ["git log --oneline -n 10", "TOKEN=$(cat ~/.config/ha_token)", 'curl -H "Authorization: Bearer $TOKEN" http://x',
                        "cd '/Users/x/Documents/Projects/My App' && ls", "git show 3f2a9c1b7d8e4f5a6b7c8d9e0f1a2b3c4d5e6f70",
                        "claude --resume 11111111-2222-3333-4444-555555555555"]:
            self.assertEqual(scan.redact(command), command)


class Following(unittest.TestCase):
    """Chats show in the folder's new place; ones begun after a change stay where they began."""

    def test_follow(self):
        a, b, c = "/u/A", "/u/B", "/u/C"
        moves = [{"from": a, "to": b, "at": 10}, {"from": b, "to": c, "at": 20}]
        self.assertEqual(scan.follow("/u/A/in", 5, moves), "/u/C/in")
        self.assertEqual(scan.follow("/u/AB", 5, moves), "/u/AB")
        self.assertEqual(scan.follow(a, 15, moves), a)  # a new folder that took the old name
        undone = [{"from": a, "to": b, "at": 10, "undone": True}, {"from": b, "to": a, "at": 20, "since": 10}]
        self.assertEqual([scan.follow(a, 5, undone), scan.follow(b, 15, undone), scan.follow(b, 5, undone)], [a, a, b])


class Reading(unittest.TestCase):
    """A chat file is read once, then only its new lines."""

    def test_reads_then_only_new_lines(self):
        folder = TMP / "chats/-demo"
        (folder / SID / "subagents").mkdir(parents=True)
        chat = folder / (SID + ".jsonl")
        chat.write_text(line("user", "please list the files") + bash(1, "ls") + line("user", [{"type": "tool_result", "tool_use_id": "t1"}])
                        + line("assistant", [{"type": "text", "text": "Done. Anything else?"}]) + line("user", "no thanks") + '{"half')
        (folder / SID / "subagents/agent-a.jsonl").write_text(bash(2, "whoami"))
        first = scan.scan()["projects"][0]["chats"][0]
        self.assertEqual((first["t"], first["n"], first["asks"], first["end"], first["does"], first["x"]), ("please list the files", 5, 2, "cut", "r", 1))
        self.assertEqual({r["cmd"] for r in scan.commands(SID)["rows"]}, {"ls", "whoami"})

        chat.write_text(chat.read_text()[:-len('{"half')] + line("assistant", [{"type": "text", "text": "Bye"}]) + bash(3, "pwd"))
        second = scan.scan()["projects"][0]["chats"][0]
        self.assertEqual((second["n"], second["end"]), (7, "approval"))
        self.assertEqual(scan.commands(SID)["total"], 3)

        (scan.APP / "cache.json").unlink()  # reading everything again must not save a command twice
        scan.scan()
        self.assertEqual(scan.commands(SID)["total"], 3)
        self.assertEqual(scan.commands(None, "whoami")["total"], 1)

        own = TMP / "router/other-setup/claude/projects/-demo"
        own.mkdir(parents=True)
        (own / "99999999-2222-3333-4444-555555555555.jsonl").write_text(line("user", "hello there") + line("user", "and again"))
        kept = {c["t"]: c["only"] for p in scan.scan()["projects"] for c in p["chats"]}
        self.assertEqual(kept, {"please list the files": "", "hello there": "other-setup"})

        chat.write_text(chat.read_text() + line("user", "my key is sk-or-v1-000000000000000000000000") + line("assistant", [{"type": "text", "text": "noted"}], isSidechain=True))
        recent = scan.history(SID, 2)
        self.assertEqual((len(recent["items"]), recent["earlier"] > 0), (2, True))
        self.assertNotIn("000000000000", json.dumps(recent))

        last = scan.tails({SID, "nothing"})  # a helper's words, steps and half-written lines do not count, and keys are hidden
        self.assertEqual(list(last), [SID])
        self.assertEqual((last[SID]["by"], last[SID]["text"]), ("you", "my key is [key hidden]"))
        chat.write_text(chat.read_text() + line("assistant", [{"type": "text", "text": "All **done**"}]) + bash(9, "ls") + '{"half')
        self.assertEqual({k: scan.last_words(chat)[k] for k in ("by", "text", "you")}, {"by": "claude", "text": "All **done**", "you": "my key is [key hidden]"})


class Moved(unittest.TestCase):
    """A chat moved with /cd belongs to its new folder, also after more is said."""

    def test_moved_chat(self):
        state = scan.blank_state()
        for record in (line("user", "hello"), json.dumps({"type": "relocated", "relocatedCwd": "/Users/x/Work/New"}), line("user", "more")):
            scan.take(state, json.loads(record))
        self.assertEqual(state["cwd"], "/Users/x/Work/New")


class Helpers(unittest.TestCase):
    """What a helper agent did is found by the step that started it, and read on from where the reader stopped."""

    def test_reads_one_agent(self):
        sid = SID.replace("1", "7")
        folder = TMP / "chats/-helpers" / sid / "subagents"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "agent-abc1.meta.json").write_text(json.dumps({"agentType": "Explore", "description": "Look around", "toolUseId": "use1", "finished": True}))
        (folder / "agent-abc1.jsonl").write_text(line("user", "Look at sk-or-v1-000000000000000000000000") + bash(1, "ls") + '{"half": "a line')
        self.assertEqual([(a["use"], a["state"]) for a in scan.helpers(sid)["agents"]], [("use1", "done")])
        whole = scan.helper(sid, "use1", 0)
        self.assertEqual((whole["steps"], whole["last"], whole["total"], len(whole["items"])), (1, "Bash: ls", 2, 2))
        self.assertNotIn("000000000000", json.dumps(whole))
        self.assertEqual(len(scan.helper(sid, "abc1", 1)["items"]), 1)
        self.assertTrue(scan.helper(sid, "../nothing", 0)["missing"])


class Browsers(unittest.TestCase):
    """Which browser a chat is using, and the tab, come from its latest browser step."""

    def follow(self, tool, answer, stamp="2026-12-10T10:00:00Z"):
        state = scan.blank_state()
        for text in [line("assistant", [{"type": "tool_use", "id": "b1", "name": tool, "input": {}}], stamp),
                     line("user", [{"type": "tool_result", "tool_use_id": "b1", "content": [{"type": "text", "text": answer}]}], stamp)]:
            scan.take(state, json.loads(text))
        return state["web"], state["tab"], state["page"]

    def test_finds_the_tab(self):
        tabs = 'Tab Context:\n- Executed on tabId: 72\n- Available tabs:\n  • tabId 71: "One" ("https://a.example/x")\n  • tabId 72: "Two (2)" ("https://b.example/y?token=abc#z")'
        self.assertEqual(self.follow("mcp__claude-in-chrome__navigate", tabs), ("chrome", "72", "https://b.example/y"))
        page = "### Page\n- Page URL: https://c.example/p?q=1\n- Page Title: C"
        self.assertEqual(self.follow("mcp__browser__browser_click", page), ("playwright", "", "https://c.example/p"))
        self.assertEqual(self.follow("mcp__plugin_playwright_playwright__browser_click", page)[0], "playwright")
        self.assertEqual(self.follow("mcp__Claude_Browser__navigate", page), ("", "", ""))



class NewMessages(unittest.TestCase):
    """The purple dot: something Claude wrote after you last looked."""

    def test_new_until_looked_at(self):
        """Old chats start as seen, a later reply is new, and looking clears it."""
        sid, folder = "77777777-2222-3333-4444-555555555555", TMP / "chats" / "-new"
        folder.mkdir(parents=True)
        chat = folder / (sid + ".jsonl")
        self.addCleanup(chat.unlink)  # the other tests count chats
        chat.write_text(json.dumps({"customTitle": "Pages"}) + "\n" + line("user", "Please check the pages") + line("assistant", "Done."))

        def new():
            """Whether the list marks this chat as having a new message."""
            return next(c["new"] for p in scan.scan()["projects"] for c in p["chats"] if c["sid"] == sid)
        self.assertEqual(new(), 0)
        os.utime(scan.SEEN / "start", (1, 1))
        self.assertEqual(new(), 1)
        (scan.SEEN / sid).touch()
        self.assertEqual(new(), 0)
        with chat.open("a") as out:
            out.write(line("user", "Thanks", stamp="2099-01-01T10:00:00Z"))
        self.assertEqual(new(), 0)  # your own message is never new
        with chat.open("a") as out:
            out.write(line("assistant", "You are welcome.", stamp="2099-01-01T10:00:05Z"))
        self.assertEqual(new(), 1)


class Compacted(unittest.TestCase):
    def test_sizes_go_with_the_summary(self):
        sid = SID.replace("1111", "7777")
        path = TMP / "chats" / "-Users-x-Work-Demo" / f"{sid}.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        edge = {"type": "system", "subtype": "compact_boundary", "compactMetadata": {"preTokens": 349398, "postTokens": 67454}}
        path.write_text(line("user", "hi") + json.dumps(edge) + "\n" + line("user", "The story so far", isCompactSummary=True) + line("user", "next"))
        found = scan.history(sid)
        self.assertEqual([i.get("sizes") for i in found["items"]], [None, [349398, 67454], None])
        self.assertEqual(found["used"], 67454)  # how full the chat is, until the next reply says
        reply = {"type": "assistant", "message": {"content": "ok", "usage": {"input_tokens": 2, "cache_read_input_tokens": 70000, "output_tokens": 98}}}
        helper = dict(reply, isSidechain=True, message={"content": "x", "usage": {"input_tokens": 5}})
        with path.open("a") as out:
            out.write(json.dumps(reply) + "\n" + json.dumps(helper) + "\n")
        self.assertEqual(scan.history(sid)["used"], 70100)
        path.unlink()


if __name__ == "__main__":
    unittest.main()
