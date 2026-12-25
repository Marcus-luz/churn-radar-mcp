"""Transporte Streamable HTTP stateless (POST /mcp) com MCP Apps (sem OAuth 2.1).

Características:
- Stateless JSON-RPC 2.0 sobre POST /mcp.
- Validação estrita do header Origin contra DNS rebinding / CSRF.
- Sessão local fail-closed via SESSION_MANAGER_ID.
- Anotações readOnlyHint e metadados MCP Apps (_meta.ui.resourceUri) em todas as tools.
- Isolamento rígido de carteira e recusa padronizada anti-enumeração.
"""

from __future__ import annotations

import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from youshop_radar.data.repository import RadarRepository
from youshop_radar.domain.scoring import compute_producer_signals, compute_weekly_history

MCP_PROTOCOL_VERSION = "2025-06-18"
MCP_APP_UI_RESOURCE_URI = "ui://youshop-radar/dashboard"

DEFAULT_ALLOWED_ORIGINS: frozenset[str] = frozenset(
    {
        "http://127.0.0.1:8000",
        "http://localhost:8000",
        "http://127.0.0.1:8080",
        "http://localhost:8080",
        "https://youshop-radar.vercel.app",
    }
)

UNAVAILABLE_RESPONSE: dict[str, str] = {
    "error": "PRODUCER_UNAVAILABLE",
    "message": "Produtor não encontrado na carteira autenticada.",
}

READ_ONLY_ANNOTATIONS: dict[str, bool] = {
    "readOnlyHint": True,
    "destructiveHint": False,
    "idempotentHint": True,
    "openWorldHint": False,
}

MCP_APP_META: dict[str, Any] = {
    "ui": {
        "resourceUri": MCP_APP_UI_RESOURCE_URI,
    }
}


def _tool_definitions() -> list[dict[str, Any]]:
    return [
        {
            "name": "list_at_risk_producers",
            "description": (
                "Lista produtores da carteira autenticada com score de risco >= min_score (0-100), "
                "incluindo vetor de churn e receita mensal em risco (R$)."
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "min_score": {"type": "integer", "minimum": 0, "maximum": 100, "default": 50}
                },
            },
            "annotations": READ_ONLY_ANNOTATIONS,
            "_meta": MCP_APP_META,
        },
        {
            "name": "get_producer_signals",
            "description": (
                "Retorna sinais determinísticos de webhook, vendas vs. baseline (21d), "
                "tickets abertos, vetor de churn e GMV em risco de um produtor da carteira."
            ),
            "inputSchema": {
                "type": "object",
                "properties": {"producer_ref": {"type": "string"}},
                "required": ["producer_ref"],
            },
            "annotations": READ_ONLY_ANNOTATIONS,
            "_meta": MCP_APP_META,
        },
        {
            "name": "get_signal_history",
            "description": (
                "Retorna a evolução semanal (1 a 4 semanas) de pedidos, receita, falhas de "
                "webhook e tickets de um produtor da carteira autenticada."
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "producer_ref": {"type": "string"},
                    "weeks": {"type": "integer", "minimum": 1, "maximum": 4, "default": 4},
                },
                "required": ["producer_ref"],
            },
            "annotations": READ_ONLY_ANNOTATIONS,
            "_meta": MCP_APP_META,
        },
    ]


def _render_mcp_app_html() -> str:
    return (
        "<!DOCTYPE html><html lang='pt-BR'><head><meta charset='UTF-8'>"
        "<title>YouShop Radar MCP App</title></head>"
        "<body><h1>YouShop Radar — Painel Interativo MCP App</h1>"
        "<p>Visualização acoplada via <code>ui://youshop-radar/dashboard</code> "
        "(read-only, sincronizada via updateModelContext).</p></body></html>"
    )


class StreamableHTTPApp:
    """Manipulador stateless testável do servidor MCP via Streamable HTTP."""

    def __init__(
        self,
        repo: RadarRepository,
        *,
        allowed_origins: frozenset[str] = DEFAULT_ALLOWED_ORIGINS,
        session_manager_id: str | None = None,
    ) -> None:
        self.repo = repo
        self.allowed_origins = allowed_origins
        self.session_manager_id = session_manager_id

    def _resolve_manager_id(self) -> str | None:
        raw = (
            self.session_manager_id
            if self.session_manager_id is not None
            else os.getenv("SESSION_MANAGER_ID", "")
        )
        cleaned = raw.strip()
        return cleaned or None

    def _find_owned_producer(self, manager_id: str, producer_ref: str) -> dict[str, Any] | None:
        cleaned = str(producer_ref or "").strip().lower()
        if not cleaned or len(cleaned) > 80:
            return None
        for pid in self.repo.list_producer_ids_by_manager(manager_id):
            sig = compute_producer_signals(self.repo, pid)
            name = str(sig.get("producer_name", "")).strip().lower()
            if pid.lower() == cleaned or name == cleaned:
                return sig
        return None

    def _call_tool(
        self, name: str, arguments: dict[str, Any], manager_id: str
    ) -> tuple[dict[str, Any], bool]:
        if name == "list_at_risk_producers":
            try:
                min_score = max(0, min(100, int(arguments.get("min_score", 50))))
            except (TypeError, ValueError):
                min_score = 50
            all_ids = self.repo.list_producer_ids_by_manager(manager_id)
            scored = [compute_producer_signals(self.repo, pid) for pid in all_ids]
            scored.sort(key=lambda item: item["risk_score"], reverse=True)
            flagged = [item for item in scored if item["risk_score"] >= min_score]
            total_risk = round(
                sum(float(item.get("monthly_revenue_at_risk_brl", 0.0)) for item in flagged), 2
            )
            return {
                "session_manager_id": manager_id,
                "min_score_filter": min_score,
                "total_portfolio_producers": len(scored),
                "flagged_count": len(flagged),
                "flagged_monthly_revenue_at_risk_brl": total_risk,
                "producers": flagged,
            }, False

        if name == "get_producer_signals":
            sig = self._find_owned_producer(manager_id, str(arguments.get("producer_ref", "")))
            if sig is None:
                return UNAVAILABLE_RESPONSE, True
            return sig, False

        if name == "get_signal_history":
            sig = self._find_owned_producer(manager_id, str(arguments.get("producer_ref", "")))
            if sig is None:
                return UNAVAILABLE_RESPONSE, True
            try:
                weeks = max(1, min(4, int(arguments.get("weeks", 4))))
            except (TypeError, ValueError):
                weeks = 4
            pid = str(sig.get("producer_id", ""))
            history = compute_weekly_history(self.repo, pid, weeks=weeks)
            return {
                "producer_id": pid,
                "producer_name": sig.get("producer_name", pid),
                "weeks_analyzed": len(history),
                "weekly_evolution": history,
            }, False

        return {"error": "UNKNOWN_TOOL", "message": f"Ferramenta desconhecida: {name}"}, True

    def _dispatch_jsonrpc(self, payload: dict[str, Any], manager_id: str) -> dict[str, Any]:
        req_id = payload.get("id")
        method = payload.get("method")
        params = payload.get("params") if isinstance(payload.get("params"), dict) else {}

        if method == "initialize":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": MCP_PROTOCOL_VERSION,
                    "serverInfo": {"name": "youshop-radar-mcp", "version": "2.0.0"},
                    "capabilities": {
                        "tools": {"listChanged": False},
                        "resources": {"subscribe": False, "listChanged": False},
                    },
                },
            }

        if method == "tools/list":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"tools": _tool_definitions()},
            }

        if method == "resources/list":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "resources": [
                        {
                            "uri": MCP_APP_UI_RESOURCE_URI,
                            "name": "YouShop Radar Dashboard (MCP App)",
                            "mimeType": "text/html+mcp",
                        }
                    ]
                },
            }

        if method == "resources/read":
            uri = str(params.get("uri", ""))
            if uri != MCP_APP_UI_RESOURCE_URI:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32002, "message": "Recurso não encontrado."},
                }
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "contents": [
                        {
                            "uri": MCP_APP_UI_RESOURCE_URI,
                            "mimeType": "text/html+mcp",
                            "text": _render_mcp_app_html(),
                        }
                    ]
                },
            }

        if method == "tools/call":
            tool_name = str(params.get("name", ""))
            raw_args = params.get("arguments")
            args = raw_args if isinstance(raw_args, dict) else {}
            data, is_error = self._call_tool(tool_name, args, manager_id)
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}],
                    "structuredContent": data,
                    "isError": is_error,
                    "_meta": MCP_APP_META,
                },
            }

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32601, "message": f"Método não suportado: {method}"},
        }

    def handle_request(
        self,
        method: str,
        path: str,
        headers: dict[str, str],
        body: bytes = b"",
    ) -> tuple[int, dict[str, str], dict[str, Any]]:
        norm_headers = {k.lower(): v for k, v in headers.items()}
        resp_headers = {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
        }

        origin = norm_headers.get("origin")
        if origin and origin not in self.allowed_origins:
            return (
                403,
                resp_headers,
                {"error": "FORBIDDEN_ORIGIN", "message": "Origem HTTP não autorizada."},
            )

        clean_path = path.split("?", 1)[0]

        if method == "GET" and clean_path == "/health":
            return (
                200,
                resp_headers,
                {
                    "ok": True,
                    "transport": "streamable-http",
                    "stateless": True,
                    "protocol_version": MCP_PROTOCOL_VERSION,
                },
            )

        if method == "POST" and clean_path == "/mcp":
            manager_id = self._resolve_manager_id()
            if not manager_id:
                return (
                    401,
                    resp_headers,
                    {
                        "error": "session_unconfigured",
                        "message": "SESSION_MANAGER_ID não configurado (fail-closed).",
                    },
                )

            try:
                payload = json.loads(body.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                return 400, resp_headers, {
                    "jsonrpc": "2.0",
                    "id": None,
                    "error": {"code": -32700, "message": "JSON inválido."},
                }

            if not isinstance(payload, dict) or payload.get("jsonrpc") != "2.0":
                return 400, resp_headers, {
                    "jsonrpc": "2.0",
                    "id": None,
                    "error": {"code": -32600, "message": "Requisição JSON-RPC 2.0 inválida."},
                }

            return 200, resp_headers, self._dispatch_jsonrpc(payload, manager_id)

        return 404, resp_headers, {"error": "NOT_FOUND", "message": "Rota não encontrada."}


def run_http_server(
    db_path: Path,
    host: str = "127.0.0.1",
    port: int = 8080,
) -> None:
    """Inicia o servidor Streamable HTTP local."""
    app = StreamableHTTPApp(RadarRepository(db_path))

    class MCPRequestHandler(BaseHTTPRequestHandler):
        def _respond(self, status: int, headers: dict[str, str], payload: dict[str, Any]) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            for key, val in headers.items():
                self.send_header(key, val)
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:
            status, headers, payload = app.handle_request("GET", self.path, dict(self.headers))
            self._respond(status, headers, payload)

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(length) if length > 0 else b""
            status, headers, payload = app.handle_request(
                "POST", self.path, dict(self.headers), raw_body
            )
            self._respond(status, headers, payload)

    print(f"YouShop Radar MCP Streamable HTTP em http://{host}:{port}/mcp")
    ThreadingHTTPServer((host, port), MCPRequestHandler).serve_forever()