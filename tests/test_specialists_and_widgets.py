"""Testes da Etapa 3: especialistas coordenados, widgets MCP Apps e memória de tratativas."""

from __future__ import annotations

from typing import Any

from api.chat import (
    DualRateLimiter,
    build_ui_widget,
    process_chat_request,
    resolve_specialist,
    sanitize_account_memory,
)


def test_resolve_specialist_auto_and_manual_routing() -> None:
    spec_out, _, mode_out = resolve_specialist("auto", "Gere um rascunho de WhatsApp para Aurora")
    assert spec_out == "outreach"
    assert mode_out == "auto"

    spec_pay, _, mode_pay = resolve_specialist(
        "auto", "Por que os webhooks Pix estão dando erro 504?"
    )
    assert spec_pay == "payments"
    assert mode_pay == "auto"

    spec_rad, _, mode_rad = resolve_specialist("auto", "Quem da minha carteira precisa de atenção?")
    assert spec_rad == "radar"
    assert mode_rad == "auto"

    spec_man, _, mode_man = resolve_specialist("payments", "Quem precisa de atenção?")
    assert spec_man == "payments"
    assert mode_man == "manual"


def test_sanitize_account_memory_masks_pii_and_limits_items() -> None:
    raw = [
        {
            "producer_name": "Aurora Cosméticos",
            "date": "2026-11-19",
            "note": f"Nota {i} enviada para contato{i}@aurora.com.br tel (11) 98765-4321",
        }
        for i in range(8)
    ]
    cleaned, counts = sanitize_account_memory(raw)
    assert len(cleaned) == 5
    assert counts["email"] == 5
    assert counts["telefone"] == 5
    for item in cleaned:
        assert "@aurora.com.br" not in item["note"]
        assert "[EMAIL_OCULTADO]" in item["note"]
        assert "[TELEFONE_OCULTADO]" in item["note"]


def test_build_ui_widget_for_portfolio_producer_and_simulation() -> None:
    portfolio_widget = build_ui_widget(
        [
            {
                "tool": "list_at_risk_producers",
                "result": {
                    "flagged_count": 2,
                    "flagged_monthly_revenue_at_risk_brl": 150000.0,
                    "producers": [{"producer_id": "prod_aurora", "risk_score": 93}],
                },
            }
        ]
    )
    assert portfolio_widget is not None
    assert portfolio_widget["type"] == "portfolio_overview"
    assert portfolio_widget["flagged_count"] == 2

    producer_widget = build_ui_widget(
        [
            {
                "tool": "get_producer_signals",
                "result": {
                    "producer_id": "prod_aurora",
                    "producer_name": "Aurora Cosméticos",
                    "risk_score": 93,
                },
            },
            {
                "tool": "get_signal_history",
                "result": {
                    "producer_id": "prod_aurora",
                    "producer_name": "Aurora Cosméticos",
                    "weekly_evolution": [{"week_range": "2026-11-13 a 2026-11-19"}],
                },
            },
        ]
    )
    assert producer_widget is not None
    assert producer_widget["type"] == "producer_card"
    assert producer_widget["producer_id"] == "prod_aurora"
    assert len(producer_widget["weekly_evolution"]) == 1

    sim_widget = build_ui_widget([], {"risk_score": 78, "recoverable_brl": 35000.0})
    assert sim_widget is not None
    assert sim_widget["type"] == "simulation_recovery"


def test_process_chat_request_returns_specialist_and_mcp_widget_from_tool_call() -> None:
    calls = {"count": 0}

    def fake_llm(_key: str, _model: str, _messages: list[dict[str, Any]]) -> dict[str, Any]:
        calls["count"] += 1
        if calls["count"] == 1:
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
                                        "name": "get_producer_signals",
                                        "arguments": '{"producer_ref": "Aurora Cosméticos"}',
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
                        "content": "A Aurora apresenta falhas de webhook que podem indicar erro de assinatura."
                    }
                }
            ]
        }

    status, resp = process_chat_request(
        {
            "manager_id": "mgr_ana",
            "specialist": "auto",
            "message": "Analise os erros de webhook da Aurora Cosméticos.",
        },
        origin_key="test-client-widget",
        api_key="test-fake-key-for-unit",
        rate_limiter=DualRateLimiter(),
        llm_caller=fake_llm,
    )

    assert status == 200
    assert resp["specialist"] == "payments"
    assert resp["specialist_tag"] == "#payments"
    assert resp["ui_widget"] is not None
    assert resp["ui_widget"]["type"] == "producer_card"
    assert resp["ui_widget"]["producer_name"] == "Aurora Cosméticos"


def test_process_chat_request_scrubs_account_memory_before_llm() -> None:
    captured: list[dict[str, Any]] = []

    def fake_llm(_key: str, _model: str, messages: list[dict[str, Any]]) -> dict[str, Any]:
        captured.extend(messages)
        return {"choices": [{"message": {"content": "Continuidade considerada na recomendação."}}]}

    status, resp = process_chat_request(
        {
            "manager_id": "mgr_ana",
            "specialist": "outreach",
            "message": "Qual deve ser o próximo passo com a Aurora?",
            "account_memory": [
                {
                    "producer_name": "Aurora Cosméticos",
                    "date": "2026-11-19",
                    "note": "Alinhado com dona@aurora.com.br (CPF 123.456.789-00) sobre revisão técnica.",
                }
            ],
        },
        origin_key="test-client-memory",
        api_key="test-fake-key-for-unit",
        rate_limiter=DualRateLimiter(),
        llm_caller=fake_llm,
    )

    assert status == 200
    assert resp["specialist"] == "outreach"
    assert resp["account_memory_used"] == 1
    assert resp["pii_redactions"]["email"] == 1
    assert resp["pii_redactions"]["cpf"] == 1

    sys_prompt = captured[0]["content"]
    assert "dona@aurora.com.br" not in sys_prompt
    assert "123.456.789-00" not in sys_prompt
    assert "[EMAIL_OCULTADO]" in sys_prompt
    assert "[CPF_OCULTADO]" in sys_prompt