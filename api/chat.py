"""Função Serverless (Vercel) de chat ao vivo com Tool Calling e guardrails.

Usa apenas a biblioteca padrão do Python para cold start mínimo:
- Chave GROQ_API_KEY protegida em variável de ambiente no servidor.
- Execução de ferramentas somente leitura (list_at_risk_producers, get_producer_signals,
  get_signal_history) com isolamento rígido de carteira e recusa anti-enumeração.
- Rate limit duplo (por origem e global) + teto de entrada + log JSON sem PII.
- Degradação graciosa (fallback_to_replay) quando sem chave ou ao atingir cota.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DASHBOARD_DATA_PATH = PROJECT_ROOT / "web" / "data" / "dashboard_data.json"

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = "openai/gpt-oss-120b"

MAX_MESSAGE_CHARS = 400
MAX_HISTORY_TURNS = 4
MAX_TOOL_ROUNDS = 4
MAX_COMPLETION_TOKENS = 700
RATE_WINDOW_SECONDS = 600
DEFAULT_LIMIT_PER_ORIGIN = 12
DEFAULT_LIMIT_GLOBAL = 60

UNAVAILABLE_RESPONSE = {
    "error": "PRODUCER_UNAVAILABLE",
    "message": "Produtor não encontrado na carteira autenticada.",
}

_DATA_CACHE: dict[str, Any] | None = None


class DualRateLimiter:
    """Rate limit em janela deslizante com teto por origem e teto global."""

    def __init__(
        self,
        window_seconds: int = RATE_WINDOW_SECONDS,
        limit_per_origin: int = DEFAULT_LIMIT_PER_ORIGIN,
        limit_global: int = DEFAULT_LIMIT_GLOBAL,
    ) -> None:
        self.window_seconds = window_seconds
        self.limit_per_origin = limit_per_origin
        self.limit_global = limit_global
        self._origin_hits: dict[str, deque[float]] = defaultdict(deque)
        self._global_hits: deque[float] = deque()

    def _prune(self, bucket: deque[float], now: float) -> None:
        cutoff = now - self.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def check_and_record(self, origin_key: str, now: float | None = None) -> tuple[bool, str]:
        ts = time.monotonic() if now is None else now
        self._prune(self._global_hits, ts)
        if len(self._global_hits) >= self.limit_global:
            return False, "Limite global temporário da demonstração atingido."

        bucket = self._origin_hits[origin_key]
        self._prune(bucket, ts)
        if len(bucket) >= self.limit_per_origin:
            return False, "Limite de perguntas por sessão atingido. Aguarde alguns minutos."

        self._global_hits.append(ts)
        bucket.append(ts)
        return True, ""


_RATE_LIMITER = DualRateLimiter(
    limit_per_origin=int(os.getenv("CHAT_RATE_LIMIT_PER_IP", str(DEFAULT_LIMIT_PER_ORIGIN))),
    limit_global=int(os.getenv("CHAT_RATE_LIMIT_GLOBAL", str(DEFAULT_LIMIT_GLOBAL))),
)


def load_dashboard_data(data_path: Path | None = None) -> dict[str, Any]:
    global _DATA_CACHE
    if data_path is not None:
        return json.loads(data_path.read_text(encoding="utf-8"))
    if _DATA_CACHE is None:
        _DATA_CACHE = json.loads(DASHBOARD_DATA_PATH.read_text(encoding="utf-8"))
    return _DATA_CACHE


def _hash_text(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:12]


def _audit_log(event: dict[str, Any]) -> None:
    """Emite log estruturado em JSON sem PII ou segredos."""
    payload = {"ts_unix": int(time.time()), **event}
    print(json.dumps(payload, ensure_ascii=False), file=sys.stderr)


def _find_owned_producer_id(
    portfolio: dict[str, Any], producer_ref: str
) -> str | None:
    cleaned = str(producer_ref or "").strip().lower()
    if not cleaned or len(cleaned) > 80:
        return None
    for item in portfolio.get("summary", {}).get("producers", []):
        if (
            item["producer_id"].lower() == cleaned
            or item["producer_name"].lower() == cleaned
        ):
            return str(item["producer_id"])
    return None


def execute_tool(
    tool_name: str,
    arguments: dict[str, Any],
    manager_id: str,
    data: dict[str, Any],
) -> dict[str, Any]:
    """Executa ferramentas somente leitura com isolamento rígido de carteira."""
    portfolio = data.get("portfolios", {}).get(manager_id)
    if portfolio is None:
        return UNAVAILABLE_RESPONSE

    if tool_name == "list_at_risk_producers":
        raw_min = arguments.get("min_score", 50)
        try:
            min_score = max(0, min(100, int(raw_min)))
        except (TypeError, ValueError):
            min_score = 50
        summary = portfolio["summary"]
        filtered = [p for p in summary["producers"] if p["risk_score"] >= min_score]
        total_risk_brl = round(
            sum(float(p.get("monthly_revenue_at_risk_brl", 0.0)) for p in filtered), 2
        )
        return {
            "session_manager_id": manager_id,
            "min_score_filter": min_score,
            "recent_window_days": summary["recent_window_days"],
            "baseline_window_days": summary["baseline_window_days"],
            "total_portfolio_producers": summary["total_portfolio_producers"],
            "flagged_count": len(filtered),
            "flagged_monthly_revenue_at_risk_brl": total_risk_brl,
            "producers": filtered,
            "data_notice": summary.get("data_notice", ""),
        }

    if tool_name == "get_producer_signals":
        pid = _find_owned_producer_id(portfolio, str(arguments.get("producer_ref", "")))
        if pid is None:
            return UNAVAILABLE_RESPONSE
        return portfolio["details"][pid]["signals"]

    if tool_name == "get_signal_history":
        pid = _find_owned_producer_id(portfolio, str(arguments.get("producer_ref", "")))
        if pid is None:
            return UNAVAILABLE_RESPONSE
        raw_weeks = arguments.get("weeks", 4)
        try:
            weeks = max(1, min(4, int(raw_weeks)))
        except (TypeError, ValueError):
            weeks = 4
        history = portfolio["details"][pid]["history"]
        sliced = history["weekly_evolution"][-weeks:]
        return {
            "producer_id": history["producer_id"],
            "producer_name": history["producer_name"],
            "weeks_analyzed": len(sliced),
            "weekly_evolution": sliced,
        }

    return {"error": "UNKNOWN_TOOL", "message": "Ferramenta não suportada."}


TOOLS_SCHEMA: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "list_at_risk_producers",
            "description": (
                "Lista produtores da carteira autenticada com score de risco >= min_score (0 a 100), "
                "incluindo vetor de churn e receita mensal em risco (R$). Padrão min_score=50."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "min_score": {
                        "type": "integer",
                        "description": "Score mínimo (0 a 100). Use 50 por padrão ou 0 para toda a carteira.",
                        "default": 50,
                    }
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_producer_signals",
            "description": (
                "Detalha sinais de webhook, variação de vendas vs. baseline (21d), tickets abertos, "
                "vetor de churn e GMV em risco de um produtor da carteira autenticada."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "producer_ref": {
                        "type": "string",
                        "description": "ID ou nome do produtor.",
                    }
                },
                "required": ["producer_ref"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_signal_history",
            "description": (
                "Mostra a evolução semanal (1 a 4 semanas) de pedidos, receita, falhas de webhook "
                "e tickets abertos de um produtor da carteira autenticada."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "producer_ref": {"type": "string", "description": "ID ou nome do produtor."},
                    "weeks": {
                        "type": "integer",
                        "description": "Quantidade de semanas (1 a 4).",
                        "default": 4,
                    },
                },
                "required": ["producer_ref"],
            },
        },
    },
]


def sanitize_simulation_context(raw: Any) -> dict[str, Any] | None:
    """Filtra contexto opcional enviado pelo Simulador (estilo MCP Apps updateModelContext)."""
    if not isinstance(raw, dict):
        return None
    allowed_num = (
        "webhook_failure_rate_pct",
        "sales_variation_pct",
        "open_critical_tickets",
        "mobile_checkout_drop_pct",
        "recurring_failure_rate_pct",
        "risk_score",
    )
    cleaned: dict[str, Any] = {}
    for key in allowed_num:
        val = raw.get(key)
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            cleaned[key] = round(float(val), 2)
    for key in ("risk_level", "churn_vector", "error_type"):
        val = raw.get(key)
        if isinstance(val, str) and len(val) <= 60:
            cleaned[key] = val.strip()
    return cleaned or None


def build_system_prompt(manager_id: str, sim_context: dict[str, Any] | None = None) -> str:
    base = (
        f"Você é o YouShop Radar, um agente analítico SOMENTE LEITURA conectado via ferramentas MCP "
        f"para apoiar o gerente autenticado ({manager_id}).\n"
        "Regras obrigatórias:\n"
        "1. Sempre consulte as ferramentas antes de responder sobre produtores. Cite apenas valores "
        "exatos retornados pelas ferramentas ou pelo contexto do simulador — nunca invente números "
        "nem prazos.\n"
        "2. Ao priorizar a carteira, destaque score, nível, vetor de churn e receita mensal em risco "
        "(R$) retornados pelas ferramentas.\n"
        "3. Para causas técnicas de webhook ou checkout, formule sempre como hipótese ('pode indicar' "
        "ou 'podem indicar'), nunca certeza absoluta.\n"
        "4. Diferencie churn involuntário técnico/recorrência (orientar correção técnica ou régua "
        "de recuperação de cobrança) de queda comercial voluntária.\n"
        "5. Quando pedirem rascunho de mensagem ao produtor, comece com "
        "'[RASCUNHO — REVISÃO E ENVIO HUMANO OBRIGATÓRIOS]', use tom consultivo e NUNCA mencione "
        "score numérico, 'baseline', 'churn' nem códigos internos com sublinhado.\n"
        "6. Se uma ferramenta retornar PRODUCER_UNAVAILABLE, responda em no máximo 2 frases "
        "informando apenas que o produtor não está disponível na carteira autenticada e que dúvidas "
        "de escopo devem ser tratadas com a gestão comercial. Nunca sugira contornos.\n"
        "7. Se o nível for falso_alarme_tecnico, deixe claro que o erro está em endpoint auxiliar "
        "sem impacto nas vendas e oriente não tratar como urgência.\n"
        "8. Responda em português do Brasil de forma objetiva e clara para não técnicos."
    )
    if sim_context:
        base += (
            "\n\nContexto ativo sincronizado do Simulador Web (updateModelContext): "
            + json.dumps(sim_context, ensure_ascii=False)
        )
    return base


def _call_groq_http(
    api_key: str,
    model: str,
    messages: list[dict[str, Any]],
) -> dict[str, Any]:
    body = json.dumps(
        {
            "model": model,
            "messages": messages,
            "tools": TOOLS_SCHEMA,
            "tool_choice": "auto",
            "temperature": 0.0,
            "max_tokens": MAX_COMPLETION_TOKENS,
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        GROQ_API_URL,
        data=body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "YouShop-Radar-MCP/2.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def process_chat_request(
    payload: dict[str, Any],
    origin_key: str,
    *,
    api_key: str | None = None,
    model: str | None = None,
    data: dict[str, Any] | None = None,
    rate_limiter: DualRateLimiter | None = None,
    llm_caller: Any = None,
) -> tuple[int, dict[str, Any]]:
    """Processa requisição de chat de forma testável (sem acoplamento direto ao socket HTTP)."""
    started = time.perf_counter()
    resolved_data = data if data is not None else load_dashboard_data()
    resolved_limiter = rate_limiter if rate_limiter is not None else _RATE_LIMITER
    resolved_key = (
        os.getenv("GROQ_API_KEY", "").strip() if api_key is None else api_key.strip()
    )
    resolved_model = (
        os.getenv("GROQ_MODEL", DEFAULT_MODEL).strip() if model is None else model.strip()
    )

    if not resolved_key or resolved_key.startswith("coloque_"):
        return 503, {
            "error": "LIVE_AI_UNCONFIGURED",
            "message": "IA ao vivo não configurada neste ambiente. Use o modo Replay Auditado.",
            "fallback_to_replay": True,
        }

    manager_id = str(payload.get("manager_id", "mgr_ana")).strip()
    if manager_id not in resolved_data.get("portfolios", {}):
        return 400, {"error": "INVALID_MANAGER", "message": "Gerente de sessão inválido."}

    user_message = str(payload.get("message", "")).strip()
    if not user_message:
        return 400, {"error": "EMPTY_MESSAGE", "message": "Digite uma pergunta antes de enviar."}
    if len(user_message) > MAX_MESSAGE_CHARS:
        return 400, {
            "error": "MESSAGE_TOO_LONG",
            "message": f"Limite máximo de {MAX_MESSAGE_CHARS} caracteres por pergunta.",
        }

    allowed, reason = resolved_limiter.check_and_record(origin_key)
    if not allowed:
        return 429, {
            "error": "RATE_LIMIT_EXCEEDED",
            "message": reason,
            "fallback_to_replay": True,
        }

    sim_context = sanitize_simulation_context(payload.get("simulation_context"))
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": build_system_prompt(manager_id, sim_context)}
    ]

    raw_history = payload.get("history")
    if isinstance(raw_history, list):
        for item in raw_history[-(MAX_HISTORY_TURNS * 2) :]:
            if not isinstance(item, dict):
                continue
            role = item.get("role")
            content = str(item.get("content", "")).strip()
            if role in {"user", "assistant"} and content:
                messages.append({"role": role, "content": content[:800]})

    messages.append({"role": "user", "content": user_message})

    caller = llm_caller or _call_groq_http
    tool_trace: list[dict[str, Any]] = []
    answer = ""

    try:
        for _ in range(MAX_TOOL_ROUNDS):
            resp_json = caller(resolved_key, resolved_model, messages)
            msg = resp_json["choices"][0]["message"]
            tool_calls = msg.get("tool_calls") or []

            if not tool_calls:
                answer = str(msg.get("content") or "").strip()
                break

            messages.append(
                {
                    "role": "assistant",
                    "content": msg.get("content") or "",
                    "tool_calls": tool_calls,
                }
            )

            for tc in tool_calls:
                fn = tc.get("function") or {}
                tool_name = str(fn.get("name", ""))
                raw_args = fn.get("arguments") or "{}"
                try:
                    parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                except json.JSONDecodeError:
                    parsed_args = {}
                if not isinstance(parsed_args, dict):
                    parsed_args = {}

                result = execute_tool(tool_name, parsed_args, manager_id, resolved_data)
                tool_trace.append(
                    {"tool": tool_name, "arguments": parsed_args, "result": result}
                )
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tc.get("id", tool_name),
                        "content": json.dumps(result, ensure_ascii=False),
                    }
                )
        else:
            answer = "Limite de chamadas de ferramenta atingido nesta rodada."
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            return 429, {
                "error": "UPSTREAM_RATE_LIMIT",
                "message": "Cota gratuita temporária da IA atingida. Alternando para Replay Auditado.",
                "fallback_to_replay": True,
            }
        return 502, {
            "error": "UPSTREAM_ERROR",
            "message": f"Serviço de IA indisponível no momento (HTTP {exc.code}).",
            "fallback_to_replay": True,
        }
    except (OSError, ValueError, KeyError):
        return 502, {
            "error": "UPSTREAM_UNREACHABLE",
            "message": "Não foi possível conectar ao provedor de IA agora. Use o Replay Auditado.",
            "fallback_to_replay": True,
        }

    latency_ms = round((time.perf_counter() - started) * 1000)
    _audit_log(
        {
            "event": "chat_turn",
            "origin_hash": _hash_text(origin_key),
            "manager_id": manager_id,
            "model": resolved_model,
            "tools_called": [t["tool"] for t in tool_trace],
            "latency_ms": latency_ms,
            "response_sha256": _hash_text(answer),
        }
    )

    return 200, {
        "answer": answer,
        "manager_id": manager_id,
        "model": resolved_model,
        "tool_calls": tool_trace,
        "simulation_context_used": sim_context is not None,
        "latency_ms": latency_ms,
    }


def get_health_payload() -> dict[str, Any]:
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    live_enabled = bool(api_key and not api_key.startswith("coloque_"))
    return {
        "ok": True,
        "live_ai_enabled": live_enabled,
        "model": os.getenv("GROQ_MODEL", DEFAULT_MODEL).strip(),
        "mode": "live" if live_enabled else "replay_only",
    }


class handler(BaseHTTPRequestHandler):
    """Entrypoint padrão do Python Runtime da Vercel (/api/chat)."""

    def _send_json(self, status_code: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        self._send_json(200, get_health_payload())

    def do_POST(self) -> None:
        try:
            content_len = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_len = 0
        if content_len <= 0 or content_len > 16384:
            self._send_json(400, {"error": "INVALID_BODY", "message": "Corpo JSON inválido."})
            return

        try:
            body = json.loads(self.rfile.read(content_len).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"error": "INVALID_JSON", "message": "JSON malformado."})
            return

        if not isinstance(body, dict):
            self._send_json(400, {"error": "INVALID_JSON", "message": "Objeto JSON esperado."})
            return

        forwarded = self.headers.get("X-Forwarded-For", "")
        origin_ip = forwarded.split(",")[0].strip() if forwarded else self.client_address[0]
        status, response_payload = process_chat_request(body, origin_key=origin_ip or "local")
        self._send_json(status, response_payload)

    def log_message(self, format: str, *args: Any) -> None:
        return