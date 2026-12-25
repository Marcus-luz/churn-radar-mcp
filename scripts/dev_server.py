"""Servidor local unificado: serve web/ + rota /api/chat usando o .env local."""

from __future__ import annotations

import json
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
WEB_DIR = PROJECT_ROOT / "web"
sys.path.insert(0, str(PROJECT_ROOT))

load_dotenv(PROJECT_ROOT / ".env")

from api.chat import get_health_payload, process_chat_request


class LocalDevServer(ThreadingHTTPServer):
    # Impede dois servidores Python competindo pela mesma porta 8000 no Windows
    allow_reuse_address = False


class LocalDevHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(WEB_DIR), **kwargs)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def _send_json(self, status_code: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/chat":
            self._send_json(200, get_health_payload())
            return
        if parsed.path == "/demo/":
            self.send_response(302)
            self.send_header("Location", "/demo")
            self.end_headers()
            return
        if parsed.path == "/demo":
            self.path = "/demo.html" + (f"?{parsed.query}" if parsed.query else "")
        super().do_GET()

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/chat":
            self._send_json(404, {"error": "NOT_FOUND"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            self._send_json(400, {"error": "INVALID_JSON", "message": "JSON inválido."})
            return
        status, payload = process_chat_request(body, origin_key=self.client_address[0])
        self._send_json(status, payload)


def main() -> None:
    host, port = "127.0.0.1", 8000
    health = get_health_payload()
    mode_label = (
        f"IA AO VIVO ({health['model']})"
        if health["live_ai_enabled"]
        else "SOMENTE REPLAY (sem GROQ_API_KEY)"
    )
    try:
        server = LocalDevServer((host, port), LocalDevHandler)
    except OSError:
        print(
            f"Erro: a porta {port} já está em uso por outro processo. "
            "Encerre o servidor antigo (netstat -ano | findstr :8000) e tente novamente.",
            file=sys.stderr,
        )
        raise SystemExit(1) from None

    print(f"YouShop Radar dev server em http://{host}:{port}/  [{mode_label}]")
    print(f"Demo direta: http://{host}:{port}/demo")
    server.serve_forever()


if __name__ == "__main__":
    main()