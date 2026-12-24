"""Testes da função serverless api/chat.py (sem chamadas externas de rede)."""

from __future__ import annotations

import json
from typing import Any

from api.chat import (
    DualRateLimiter,
    execute_tool,
    load_dashboard_data,
    process_chat_request,
    sanitize_simulation_context,
)


def test_execute_tool_enforces_portfolio_isolation_and_anti_enumeration() -> None:
    data = load_dashboard_data()

    own = execute_tool(
        "get_producer_signals", {"producer_ref": "Aurora Cosméticos"}, "mgr_ana", data
    )
    assert own["producer_id"] == "prod_aurora"
    assert own["monthly_revenue_at_risk_brl"] > 0

    other = execute_tool(
        "get_producer_signals", {"producer_ref": "BellaSuplementos"}, "mgr_ana", data
    )
    nonexistent = execute_tool(
        "get_producer_signals", {"producer_ref": "EmpresaInexistente"}, "mgr_ana", data
    )
    assert other == nonexistent
    assert other["error"] == "PRODUCER_UNAVAILABLE"


def test_chat_returns_graceful_fallback_when_api_key_missing() -> None:
    status, payload = process_chat_request(
        {"manager_id": "mgr_ana", "message": "Quem precisa de atenção hoje?"},
        origin_key="127.0.0.1",
        api_key="",
    )
    assert status == 503
    assert payload["fallback_to_replay"] is True


def test_chat_dual_rate_limiter_enforces_origin_and_global_caps() -> None:
    limiter = DualRateLimiter(window_seconds=60, limit_per_origin=2, limit_global=3)

    assert limiter.check_and_record("ip_a", now=10.0)[0] is True
    assert limiter.check_and_record("ip_a", now=11.0)[0] is True
    assert limiter.check_and_record("ip_a", now=12.0)[0] is False  # teto por origem
    assert limiter.check_and_record("ip_b", now=13.0)[0] is True
    assert limiter.check_and_record("ip_c", now=14.0)[0] is False  # teto global


def test_chat_rejects_oversized_message_and_invalid_manager() -> None:
    status_mgr, _ = process_chat_request(
        {"manager_id": "mgr_invalido", "message": "Oi"},
        origin_key="127.0.0.1",
        api_key="test_key",
    )
    assert status_mgr == 400

    status_len, _ = process_chat_request(
        {"manager_id": "mgr_ana", "message": "a" * 401},
        origin_key="127.0.0.1",
        api_key="test_key",
    )
    assert status_len == 400


def test_chat_executes_tool_calling_loop_with_mock_llm() -> None:
    calls: list[int] = []

    def fake_llm(api_key: str, model: str, messages: list[dict[str, Any]]) -> dict[str, Any]:
        calls.append(len(messages))
        if len(calls) == 1:
            return {
                "choices": [
                    {
                        "message": {
                            "content": "",
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {
                                        "name": "list_at_risk_producers",
                                        "arguments": json.dumps({"min_score": 50}),
                                    },
                                }
                            ],
                        }
                    }
                ]
            }
        return {
            "choices": [
                {
                    "message": {
                        "content": "Aurora Cosméticos (score 93) lidera a prioridade hoje."
                    }
                }
            ]
        }

    status, payload = process_chat_request(
        {
            "manager_id": "mgr_ana",
            "message": "Quem precisa de atenção hoje?",
            "simulation_context": {"risk_score": 72, "risk_level": "alto", "ignorado": "x"},
        },
        origin_key="127.0.0.1",
        api_key="test_key",
        rate_limiter=DualRateLimiter(limit_per_origin=10, limit_global=10),
        llm_caller=fake_llm,
    )
    assert status == 200
    assert "Aurora Cosméticos" in payload["answer"]
    assert payload["simulation_context_used"] is True
    assert len(payload["tool_calls"]) == 1
    assert payload["tool_calls"][0]["tool"] == "list_at_risk_producers"
    assert payload["tool_calls"][0]["result"]["flagged_count"] == 3


def test_sanitize_simulation_context_strips_unknown_fields() -> None:
    cleaned = sanitize_simulation_context(
        {"risk_score": 68, "churn_vector": "involuntario_recorrencia", "secret": "leak"}
    )
    assert cleaned == {"risk_score": 68.0, "churn_vector": "involuntario_recorrencia"}