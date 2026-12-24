"""Contratos (Ports) que desacoplam o domínio da camada de dados e transporte."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol, runtime_checkable


@dataclass(frozen=True, slots=True)
class SessionContext:
    """Identidade e permissões do gerente autenticado na sessão."""

    manager_id: str
    scopes: frozenset[str] = frozenset({"mcp.read"})
    auth_mode: str = "stdio"


@runtime_checkable
class ProducerRepository(Protocol):
    """Interface somente leitura para acesso a produtores, vendas, webhooks e tickets."""

    def list_producer_ids_by_manager(self, manager_id: str) -> list[str]: ...

    def get_producer(self, producer_ref: str) -> dict[str, Any] | None: ...

    def get_producer_for_manager(
        self, manager_id: str, producer_ref: str
    ) -> dict[str, Any] | None: ...

    def get_sales_summary(
        self, producer_id: str, start_iso: str, end_exclusive_iso: str
    ) -> dict[str, Any]: ...

    def get_webhook_summary(
        self, producer_id: str, start_iso: str, end_exclusive_iso: str
    ) -> dict[str, Any]: ...

    def get_open_tickets_by_category(
        self, producer_id: str, up_to_exclusive_iso: str
    ) -> dict[str, int]: ...

    def count_tickets_opened(
        self, producer_id: str, start_iso: str, end_exclusive_iso: str
    ) -> int: ...


@runtime_checkable
class SessionProvider(Protocol):
    """Resolve o contexto de sessão (env local em stdio ou JWT em Streamable HTTP)."""

    def get_session(self) -> SessionContext: ...