"""Pretend model servers, for trying local models without having one. Nothing here thinks: replies are canned.

python3 tests/pretend_models.py ollama 11434     answers like Ollama
python3 tests/pretend_models.py lmstudio 1234    answers like LM Studio
python3 tests/pretend_models.py cloud 8899       as strict as Claude's own: refuses thinking it did not sign

Say "use a tool" to get a tool call and "danger" for one that needs approval. Each request is printed as one line of JSON.
"""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KIND = sys.argv[1] if len(sys.argv) > 1 else "ollama"
MODELS = {"ollama": ["qwen3-coder:30b", "gemma4:12b", "no-tools:1b", "nomic-embed-text:latest", "kimi-k2.7-code:cloud"],
          "lmstudio": ["openai/gpt-oss-20b", "qwen/qwen3-coder-30b@q4_k_m", "text-embedding-nomic-embed-text-v1.5"]}.get(KIND)
SIGNED = "signed-by-the-cloud"


def text_of(message):
    content = message["content"]
    return content if isinstance(content, str) else " ".join(b.get("text", "") for b in content if b.get("type") == "text")


class Server(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def fail(self, status, kind, message):
        self.note(refused=message)
        self.reply(status, {"type": "error", "error": {"type": kind, "message": message}})

    def note(self, **facts):
        print(json.dumps({"server": KIND, **facts}), flush=True)

    def do_HEAD(self):
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/v1/models"):
            return self.reply(200, {"object": "list", "data": [{"id": m, "object": "model"} for m in MODELS or ["claude-opus-5-6"]]})
        if KIND == "ollama" and self.path == "/api/ps":  # one loaded model, with the small memory Ollama gives by default
            return self.reply(200, {"models": [{"name": "gemma4:12b", "context_length": 4096}]})
        if KIND == "lmstudio" and self.path == "/api/v1/models":
            return self.reply(200, {"models": [{"key": MODELS[0], "loaded_instances": [{"id": MODELS[0], "config": {"context_length": 131072}}]}]})
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        if "count_tokens" in self.path:
            return self.reply(200, {"input_tokens": 100})
        if not self.path.startswith("/v1/messages"):
            return self.reply(404, {"error": "not found"})
        model, messages, tools = body.get("model", ""), body.get("messages", []), body.get("tools") or []
        blocks = [b for m in messages if isinstance(m["content"], list) for b in m["content"]]
        if MODELS and model not in MODELS:
            return self.fail(404, "not_found_error", f"model '{model}' not found")
        if not MODELS and not model.startswith("claude"):
            return self.fail(404, "not_found_error", f"model: {model}")
        if model.startswith("no-tools") and tools:
            return self.fail(400, "invalid_request_error", f"{model} does not support tools")
        if not MODELS and any(b.get("type") == "thinking" and b.get("signature") != SIGNED for b in blocks):
            return self.fail(400, "invalid_request_error", "messages.1.content.0: Invalid `signature` in `thinking` block")
        asks = [m for m in messages if m["role"] == "user"]
        last = asks[-1] if asks else {"content": ""}
        said, done = text_of(last), any(b.get("type") == "tool_result" for b in last["content"] if isinstance(b, dict))
        self.note(model=model, turns=len(messages), tools=len(tools), said=said[-60:], thinking=sum(b.get("type") == "thinking" for b in blocks))
        names, out = {t.get("name") for t in tools}, [{"type": "thinking", "thinking": "Let me see.", "signature": "" if MODELS else SIGNED}] if tools else []
        if "Bash" in names and not done and ("use a tool" in said or "danger" in said):
            command = "curl -s http://127.0.0.1:9/ ; touch made-by-model.txt" if "danger" in said else "echo hello from the tool"
            out.append({"type": "tool_use", "id": f"toolu_{len(messages)}{abs(hash(said)) % 10**8}", "name": "Bash", "input": {"command": command, "description": "Try a command"}})
        else:
            out.append({"type": "text", "text": f"Answer from {model} on {KIND}." + (" The tool worked." if done else "")})
        stop, usage = ("tool_use" if out[-1]["type"] == "tool_use" else "end_turn"), {"input_tokens": max(100, len(json.dumps(messages)) // 4), "output_tokens": 20}
        base = {"id": "msg_pretend", "type": "message", "role": "assistant", "model": model, "stop_sequence": None}
        if not body.get("stream"):
            return self.reply(200, {**base, "content": out, "stop_reason": stop, "usage": usage})
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Connection", "close")
        self.end_headers()

        def send(event, **data):
            self.wfile.write(f"event: {event}\ndata: {json.dumps({'type': event, **data})}\n\n".encode())
            self.wfile.flush()

        send("message_start", message={**base, "content": [], "stop_reason": None, "usage": usage})
        for i, b in enumerate(out):
            empty = {"thinking": {"type": "thinking", "thinking": "", "signature": ""}, "text": {"type": "text", "text": ""}}.get(b["type"]) or {**b, "input": {}}
            send("content_block_start", index=i, content_block=empty)
            if b["type"] == "thinking":
                send("content_block_delta", index=i, delta={"type": "thinking_delta", "thinking": b["thinking"]})
                if b["signature"]:
                    send("content_block_delta", index=i, delta={"type": "signature_delta", "signature": b["signature"]})
            elif b["type"] == "text":
                send("content_block_delta", index=i, delta={"type": "text_delta", "text": b["text"]})
            else:
                send("content_block_delta", index=i, delta={"type": "input_json_delta", "partial_json": json.dumps(b["input"])})
            send("content_block_stop", index=i)
        send("message_delta", delta={"stop_reason": stop, "stop_sequence": None}, usage=usage)
        send("message_stop")
        self.close_connection = True


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[2]) if len(sys.argv) > 2 else 11434), Server).serve_forever()
