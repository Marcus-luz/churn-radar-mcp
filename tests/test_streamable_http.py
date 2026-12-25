"""Testes do transporte Streamable HTTP stateless e metadados MCP Apps."""

from __future__ import annotations

import json

from youshop_radar.data.repository import RadarRepository
from youshop_radar.transport.streamable_http import (
    MCP_APP_UI_RESOURCE_URI,
    StreamableHTTPApp,
)


def _rpc_body(method: str, params: dict | None = None, req_id: int = 1) -> bytes:
    payload = {"jsonrpc": "2.0", "id": req_id, "method": method}
    if params is not None:
        payload["params"] = params
    return json.dumps(payload).encode("utf-8")


def test_origin_validation_blocks_untrusted_origin(repo: RadarRepository) -> None:
    app = StreamableHTTPApp(repo, session_manager_id="mgr_ana")
    status, _, body = app.handle_request(
        "POST",
        "/mcp",
        {"Origin": "https://evil-site.example"},
        _rpc_body("initialize"),
    )
    assert status == 403
    assert body["error"] == "FORBIDDEN_ORIGIN"


def test_fails_closed_without_session_manager_id(repo: RadarRepository, monkeypatch) -> None:
    monkeypatch.delenv("SESSION_MANAGER_ID", raising=False)
    app = StreamableHTTPApp(repo)
    status, _, body = app.handle_request("POST", "/mcp", {}, _rpc_body("tools/list"))
    assert status == 401
    assert body["error"] == "session_unconfigured"


def test_tools_list_exposes_readonly_annotations_and_mcp_app_meta(
    repo: RadarRepository,
) -> None:
    app = StreamableHTTPApp(repo, session_manager_id="mgr_ana")
    status, headers, body = app.handle_request(
        "POST",
        "/mcp",
        {"Origin": "https://youshop-radar.vercel.app"},
        _rpc_body("tools/list"),
    )
    assert status == 200
    assert headers["Cache-Control"] == "no-store"
    tools = body["result"]["tools"]
    assert len(tools) == 3
    for tool in tools:
        assert tool["annotations"]["readOnlyHint"] is True
        assert tool["annotations"]["destructiveHint"] is False
        assert tool["_meta"]["ui"]["resourceUri"] == MCP_APP_UI_RESOURCE_URI


def test_tools_call_enforces_portfolio_isolation_and_anti_enumeration(
    repo: RadarRepository,
) -> None:
    app = StreamableHTTPApp(repo, session_manager_id="mgr_ana")

    status_ok, _, body_ok = app.handle_request(
        "POST",
        "/mcp",
        {},
        _rpc_body(
            "tools/call",
            {"name": "get_producer_signals", "arguments": {"producer_ref": "prod_aurora"}},
        ),
    )
    assert status_ok == 200
    assert body_ok["result"]["isError"] is False
    assert body_ok["result"]["structuredContent"]["risk_level"] == "alto"

    _, _, body_other = app.handle_request(
        "POST",
        "/mcp",
        {},
        _rpc_body(
            "tools/call",
            {"name": "get_producer_signals", "arguments": {"producer_ref": "BellaSuplementos"}},
        ),
    )
    _, _, body_missing = app.handle_request(
        "POST",
        "/mcp",
        {},
        _rpc_body(
            "tools/call",
            {"name": "get_producer_signals", "arguments": {"producer_ref": "EmpresaInexistente"}},
        ),
    )
    assert body_other["result"]["isError"] is True
    assert body_other["result"]["structuredContent"] == body_missing["result"]["structuredContent"]
    assert body_other["result"]["structuredContent"]["error"] == "PRODUCER_UNAVAILABLE"


def test_mcp_app_ui_resource_can_be_read(repo: RadarRepository) -> None:
    app = StreamableHTTPApp(repo, session_manager_id="mgr_ana")
    status, _, body = app.handle_request(
        "POST",
        "/mcp",
        {},
        _rpc_body("resources/read", {"uri": MCP_APP_UI_RESOURCE_URI}),
    )
    assert status == 200
    content = body["result"]["contents"][0]
    assert content["uri"] == MCP_APP_UI_RESOURCE_URI
    assert content["mimeType"] == "text/html+mcp"
    assert "YouShop Radar" in content["text"]