"""Testes do Escudo LGPD (PII Scrubber), validação de anexos e contexto financeiro no /api/chat."""

from __future__ import annotations

from typing import Any

from api.chat import (
    MAX_ATTACHMENT_CHARS,
    DualRateLimiter,
    process_chat_request,
    sanitize_attachment,
    sanitize_simulation_context,
    scrub_pii,
)


def test_scrub_pii_masks_all_sensitive_categories() -> None:
    raw = (
        "Contato: maria.silva@aurora.com.br | CPF: 123.456.789-00 | "
        "CNPJ: 12.345.678/0001-99 | Tel: +55 (11) 98765-4321 | "
        "Cartao: 4532 1234 5678 9010 | Secret: whsec_9a8b7c6d5e4f3a2b1c | "
        "Data segura: 2026-11-19 | Score: 93"
    )
    cleaned, counts = scrub_pii(raw)

    assert "maria.silva@aurora.com.br" not in cleaned
    assert "123.456.789-00" not in cleaned
    assert "12.345.678/0001-99" not in cleaned
    assert "98765-4321" not in cleaned
    assert "4532 1234 5678 9010" not in cleaned
    assert "whsec_9a8b7c6d5e4f3a2b1c" not in cleaned

    assert "[EMAIL_OCULTADO]" in cleaned
    assert "[CPF_OCULTADO]" in cleaned
    assert "[CNPJ_OCULTADO]" in cleaned
    assert "[TELEFONE_OCULTADO]" in cleaned
    assert "[CARTAO_OCULTADO]" in cleaned
    assert "[TOKEN_OCULTADO]" in cleaned
    assert "2026-11-19" in cleaned
    assert "Score: 93" in cleaned

    assert counts["email"] == 1
    assert counts["cpf"] == 1
    assert counts["cnpj"] == 1
    assert counts["telefone"] == 1
    assert counts["cartao"] == 1
    assert counts["token"] == 1


def test_sanitize_attachment_validates_extension_path_and_truncation() -> None:
    _, err_ext = sanitize_attachment({"filename": "malware.exe", "content": "abc"})
    assert err_ext is not None
    assert "Formato não suportado" in err_ext

    _, err_empty = sanitize_attachment({"filename": "vazio.csv", "content": "   "})
    assert err_empty is not None

    long_content = "linha_log,status=504\n" * 400
    att, err_ok = sanitize_attachment(
        {"filename": "../../pasta/logs_aurora.csv", "content": long_content}
    )
    assert err_ok is None
    assert att is not None
    assert att["filename"] == "logs_aurora.csv"
    assert att["truncated"] is True
    assert len(att["content"]) <= MAX_ATTACHMENT_CHARS


def test_process_chat_request_scrubs_attachment_before_sending_to_llm() -> None:
    captured_messages: list[dict[str, Any]] = []

    def fake_llm(_key: str, _model: str, messages: list[dict[str, Any]]) -> dict[str, Any]:
        captured_messages.extend(messages)
        return {
            "choices": [
                {
                    "message": {
                        "content": "Log analisado com sucesso sem exposição de dados pessoais."
                    }
                }
            ]
        }

    status, resp = process_chat_request(
        {
            "manager_id": "mgr_ana",
            "message": "Analise este log e me diga o que pode indicar para a Aurora.",
            "attachment": {
                "filename": "webhook_aurora.csv",
                "content": (
                    "timestamp,erro,email_dono,cpf,chave\n"
                    "2026-11-18,assinatura_invalida,dona@aurora.com.br,111.222.333-44,"
                    "whsec_secretkey123456789\n"
                ),
            },
        },
        origin_key="test-client-lgpd",
        api_key="test-fake-key-for-unit",
        rate_limiter=DualRateLimiter(),
        llm_caller=fake_llm,
    )

    assert status == 200
    assert resp["attachment_used"] is True
    assert resp["attachment_filename"] == "webhook_aurora.csv"
    assert resp["pii_redactions"]["email"] == 1
    assert resp["pii_redactions"]["cpf"] == 1
    assert resp["pii_redactions"]["token"] == 1

    system_prompt = captured_messages[0]["content"]
    assert "<anexo_higienizado" in system_prompt
    assert "dona@aurora.com.br" not in system_prompt
    assert "111.222.333-44" not in system_prompt
    assert "whsec_secretkey123456789" not in system_prompt
    assert "[EMAIL_OCULTADO]" in system_prompt
    assert "[CPF_OCULTADO]" in system_prompt
    assert "[TOKEN_OCULTADO]" in system_prompt


def test_process_chat_request_rejects_invalid_attachment_extension() -> None:
    status, resp = process_chat_request(
        {
            "manager_id": "mgr_ana",
            "message": "Leia este arquivo",
            "attachment": {"filename": "script.bat", "content": "echo hi"},
        },
        origin_key="test-client-invalid-ext",
        api_key="test-fake-key-for-unit",
        rate_limiter=DualRateLimiter(),
    )
    assert status == 400
    assert resp["error"] == "INVALID_ATTACHMENT"


def test_sanitize_simulation_context_preserves_financial_recovery_fields() -> None:
    ctx = sanitize_simulation_context(
        {
            "risk_score": 83,
            "risk_level": "alto",
            "churn_vector": "involuntario_tecnico",
            "monthly_gmv_brl": 120000,
            "recovery_rate_pct": 45,
            "recoverable_brl": 44820.0,
            "net_risk_brl": 54780.0,
            "campo_desconhecido": "ignorar",
        }
    )
    assert ctx is not None
    assert ctx["monthly_gmv_brl"] == 120000.0
    assert ctx["recovery_rate_pct"] == 45.0
    assert ctx["recoverable_brl"] == 44820.0
    assert ctx["net_risk_brl"] == 54780.0
    assert "campo_desconhecido" not in ctx