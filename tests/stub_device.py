"""Stub device for tests. Shapes follow the ttt device client and the Tiiny
device API; there is no real device behind it, and the key is fake.

Rows run against this stub prove the harness, not the device. Differences from
the device as measured (the 2026-12-29 browser reach measurement):

| What | Device | Stub |
|---|---|---|
| Streaming POST /v1/chat/completions | never measured (inferred to be SSE) | SSE with CORS headers; the stub's own assumption |
| Vary: Origin on actual responses | not recorded | absent (set on the preflight only) |
| /api/v1/sys/storage, /api/services | need a key (401, no CORS) | storage answers 200 with no key; /api/services is 404 |
| /statistics/week_usage | not measured for a key | no key check |
| OPTIONS on a system route | 404 or 401 | 404 |
| device_info | 11 fields | one field (no device id, on purpose) |
| HTTP version | HTTP/1.1 behind nginx (inferred) | HTTP/1.0, Connection: close |
| CORS route match | /v1/* and /api/v1/models/* | prefix match: /api/v1/modelsX also counts |

Aligned to the measurement: ACAO "*" on actual responses, the preflight echoes
the Origin with the measured Allow-Methods, Max-Age and Vary, and both 401 bodies.
"""
import json
import socket
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlsplit

KEY = "test-key-kitchen-0000"
TURBO = "Qwen/Qwen3.6-35B-A3B-Turbo"
GEMMA = "google/gemma-4-26B-A4B-it"
MODELS = [TURBO, GEMMA, "big/model-x", "cut/model", "empty/model", "trunc/model", "err/model",
          "slow/model", "stall/model", "busy/model", "drop/model", "noload/model", "think/fixed", "markup/model"]
RUNNING = [TURBO]
EXPOSE = ("x-tiiny-trace-id, x-request-id, request-id, x-token-usage, Content-Disposition, "
          "X-Content-SHA256, Retry-After")


def _is_model_route(path):
    return path.startswith("/v1/") or path.startswith("/api/v1/models")


def route_class(path):
    """The CORS class of a route: model, system, account, or None (Task 9b, plan unlock route)."""
    if _is_model_route(path):
        return "model"
    if path.startswith("/api/v1/sys/") or path.startswith("/api/services"):
        return "system"
    if path.startswith("/api/v1/account/") or path == "/api/v1/connect":
        return "account"
    return None


DEFAULT_CORS_CLASSES = {"model": True, "system": False, "account": False}


def _thinking(model):
    # TTt docs/device-api.md section 5b: supported, toggleable, enabled_by_default
    return {"supported": True, "toggleable": model != "think/fixed", "enabled_by_default": True,
            "levels": [], "default_level": None}


class StubDevice:
    def __init__(self, cors_classes=None, locked=False):
        # cors_classes: a class with False sends no CORS header and answers OPTIONS 404
        self.cors_classes = dict(DEFAULT_CORS_CLASSES, **(cors_classes or {}))
        self.locked = locked           # model routes answer 502 until the unlock call succeeds (unmeasured shape)
        self.interrupted = []          # test aid: the model ids of interrupt calls
        self.last_body = None          # test aid: the last request body, in memory only (not an unlock body)
        self.requests = []
        self.running = list(RUNNING)   # test aid: what /models/running reports
        self.chat_models = []          # test aid: the model of each chat POST (never the key)
        self.model_entries = None      # test aid: the /v1/models data (dicts); None: every model, bare id
        self.key = KEY                 # test aid: the key the stub accepts
        self.models_fail = False       # test aid: /v1/models answers 500
        self.chat_error_body = None    # test aid: a chat POST answers 400 with this text
        self.hang_running = False      # test aid: /models/running blocks until release_slow()
        self.loading = []              # test aid: model ids that /models/running reports with status "loading" (unmeasured shape)
        self.last_auth = None
        self.unlock_redirect = None    # test aid: (status, absolute url): the unlock route answers with this redirect
        self.unlock_keys = []          # test aid: the auth_key of each unlock call, in memory only (the request log never holds it)
        self._slow = threading.Event()
        self._server = None

    def start(self):
        stub = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            # -- helpers
            def _send(self, status, body=b"", ctype="application/json", extra=()):
                if not isinstance(body, bytes):
                    body = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
                for k, v in extra:
                    self.send_header(k, v)
                self._cors()
                self.end_headers()
                self.wfile.write(body)

            def _cors(self):
                origin = self.headers.get("Origin")
                if origin and stub._cors_ok(urlsplit(self.path).path):
                    self.send_header("Access-Control-Allow-Origin", "*")
                    self.send_header("Access-Control-Allow-Credentials", "true")
                    self.send_header("Access-Control-Expose-Headers", EXPOSE)

            def _read_body(self):
                n = int(self.headers.get("Content-Length") or 0)
                return self.rfile.read(n) if n else b""

            def _log(self, body):
                auth = self.headers.get("Authorization")
                stub.last_auth = auth
                stub.last_headers = {k.lower(): v for k, v in self.headers.items()}   # test aid
                if body and not urlsplit(self.path).path.startswith("/api/v1/account/"):
                    stub.last_body = body   # never the unlock body, which holds a key
                stub.requests.append({"method": self.command, "path": self.path,
                                      "had_auth": bool(auth), "body_len": len(body)})
                return auth

            # -- dispatch
            def do_OPTIONS(self):
                body = self._read_body()
                self._log(body)
                path = urlsplit(self.path).path
                if not stub._cors_ok(path):
                    return self._send(404, {"error": "not_found"})
                self.send_response(200)
                self.send_header("Content-Length", "0")
                self.send_header("Access-Control-Allow-Headers", "authorization,content-type")
                self.send_header("Access-Control-Allow-Methods", "DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT")
                self.send_header("Access-Control-Max-Age", "600")
                self.send_header("Vary", "Origin")
                origin = self.headers.get("Origin")
                if origin:
                    self.send_header("Access-Control-Allow-Origin", origin)
                self.end_headers()

            def do_GET(self):
                self._handle()

            def do_POST(self):
                self._handle()

            def _handle(self):
                body = self._read_body()
                auth = self._log(body)
                parts = urlsplit(self.path)
                path, query = parts.path, parse_qs(parts.query)
                if path == "/__test/redirect":
                    return self._send(302, b"", extra=[("Location", query["to"][0])])
                if path == "/__test/slow":
                    stub._slow.wait(30)
                    return self._send(200, {"ok": True})
                if path == "/api/v1/sys/device_info":
                    return self._send(200, {"data": {"model": "stub"}})
                if path == "/api/v1/sys/storage":
                    return self._send(200, {"data": {"total_bytes": 1000, "used_bytes": 400,
                                                     "remaining_bytes": 600}})
                if path == "/api/v1/statistics/week_usage":
                    return self._send(200, {"2026-01-01": {TURBO: {
                        "request_count": 3, "prompt_tokens": 30, "completion_tokens": 60}}})
                if path == "/api/v1/connect" and self.command in ("GET", "POST"):
                    return self._send(200, {"data_state": "locked" if stub.locked else "unlocked"})
                if path == "/api/v1/account/unlock_with_auth_key" and self.command == "POST":
                    try:
                        given = json.loads(body or b"{}").get("auth_key")
                    except ValueError:
                        given = None
                    stub.unlock_keys.append(given)
                    if stub.unlock_redirect:
                        return self._send(stub.unlock_redirect[0], b"", extra=[("Location", stub.unlock_redirect[1])])
                    if given != stub.key:
                        return self._send(401, {"error": "auth_failed"})
                    stub.locked = False
                    return self._send(200, {"status": "ok", "data_state": "unlocking"})
                if _is_model_route(path) and auth != "Bearer " + stub.key and not auth:
                    return self._send(401, {"error": "unauthorized", "reason": "missing_token"})
                if _is_model_route(path) and auth != "Bearer " + stub.key:
                    return self._send(401, {"error": "auth_failed"})
                if _is_model_route(path) and stub.locked:
                    return self._send(502, {"error": "bad_gateway"})
                if path == "/api/v1/models":
                    return self._send(307, b"", extra=[("Location", "/api/v1/models/")])
                if path == "/v1/models" and stub.models_fail:
                    return self._send(500, {"error": "internal"})
                if path == "/v1/models":
                    return self._send(200, {"object": "list", "data": stub.model_entries or [{"id": m} for m in MODELS]})
                if path == "/api/v1/models/":
                    return self._send(200, {"models": [{"model_id": m, "installed": True,
                                                        "thinking": _thinking(m)} for m in MODELS]})
                if path == "/api/v1/models/running":
                    if stub.hang_running:
                        stub._slow.wait(30)
                    return self._send(200, {"running": stub.running, "instances": {"running": [
                        {"model_id": m, "npu_usage": 0.5, "status": "loading" if m in stub.loading else "running"}
                        for m in stub.running]}})
                if path.startswith("/api/v1/models/"):
                    rest = path[len("/api/v1/models/"):]
                    if rest.endswith("/start/stream") and self.command == "POST":
                        return self._start_stream(unquote(rest[:-len("/start/stream")]))
                    if rest.endswith("/interrupt") and self.command == "POST":
                        stub.interrupted.append(unquote(rest[:-len("/interrupt")]))
                        return self._send(200, {"status": "interrupted"})   # unmeasured shape
                    mid, _, action = rest.rpartition("/")
                    mid = unquote(mid)
                    if action == "unload_candidate" and self.command == "GET":
                        need = mid == "big/model-x"
                        out = {"unload_required": need, "npu_required": 0.6,
                               "npu_available": 0.3 if need else 0.9,
                               "candidate": {"model_id": GEMMA} if need else None,
                               "target_model": {"npu_usage": 0.6}}
                        return self._send(200, out)
                    if action == "start" and self.command == "POST":
                        return self._send(200, {"status": "starting", "model_id": mid})
                    return self._send(404, {"error": "not_found"})
                if path == "/v1/chat/completions" and self.command == "POST":
                    return self._chat(json.loads(body or b"{}"))
                return self._send(404, {"error": "not_found"})

            def _start_stream(self, mid):
                # unmeasured: the progress line shape and the failure body
                if mid == "noload/model":
                    return self._send(500, {"error": "load_failed"})
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Connection", "close")
                self._cors()
                self.end_headers()
                self.close_connection = True
                for pct in (0, 50, 100):
                    self.wfile.write(("data: %s\n\n" % json.dumps({"model_id": mid, "progress": pct})).encode())
                    self.wfile.flush()
                if mid not in stub.running:
                    stub.running.append(mid)

            def _chat(self, req):
                model = req.get("model")
                stub.chat_models.append(model)
                if model == "busy/model":
                    return self._send(429, {"error": "queue_full"})
                if stub.chat_error_body is not None:
                    return self._send(400, stub.chat_error_body.encode(), ctype="text/plain")
                if model == "slow/model":
                    stub._slow.wait(30)  # nothing is sent until release_slow()
                if not req.get("stream"):
                    msg = {"role": "assistant", "content": "hi"}
                    finish = "stop"
                    if model == "cut/model":
                        finish = "length"
                    if model == "empty/model":
                        msg = {"role": "assistant", "reasoning_content": "thinking only"}
                    return self._send(200, {"choices": [{"message": msg, "finish_reason": finish}]})
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Connection", "close")
                self._cors()
                self.end_headers()
                self.close_connection = True

                def ev(delta, finish=None):
                    d = {"choices": [{"delta": delta, "finish_reason": finish}]}
                    self.wfile.write(("data: %s\n\n" % json.dumps(d)).encode())
                    self.wfile.flush()

                if model == "empty/model":   # reasoning only, no content (source: Device.ask)
                    ev({"reasoning_content": "thinking only"})
                    ev({}, "stop")
                    self.wfile.write(b"data: [DONE]\n\n")
                    self.wfile.flush()
                    return
                if model == "markup/model":   # an answer that holds markup and control characters: the page must show it as text
                    ev({"content": '<img src=x onerror="window.__xss=1"> <b>bold</b> a\u202eb\x1bc'})
                    ev({}, "stop")
                    self.wfile.write(b"data: [DONE]\n\n")
                    self.wfile.flush()
                    return
                ev({"content": "hi"})
                if model == "drop/model":   # the connection ends mid-answer: no finish, no DONE, no event
                    self.connection.shutdown(socket.SHUT_RDWR)
                    return
                if model == "stall/model":
                    stub._slow.wait(30)  # first event sent; the rest waits for release_slow()
                if model == "err/model":
                    self.wfile.write(b'event: error\ndata: {"error":"stub_error"}\n\n')
                elif model == "trunc/model":
                    ev({"content": " there"})
                else:
                    ev({"content": " there"}, "length" if model == "cut/model" else "stop")
                    self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()

        class Server(ThreadingHTTPServer):
            def handle_error(self, request, client_address):
                pass  # a client that gives up (a timeout test) is not an error here

        self._server = Server(("127.0.0.1", 0), Handler)
        self._server.daemon_threads = True
        threading.Thread(target=self._server.serve_forever, daemon=True).start()
        return "127.0.0.1:%d" % self._server.server_address[1]

    def _cors_ok(self, path):
        cls = route_class(path)
        return bool(cls and self.cors_classes.get(cls))

    def stop(self):
        self._slow.set()
        if self._server:
            self._server.shutdown()
            self._server.server_close()

    def release_slow(self):
        self._slow.set()
