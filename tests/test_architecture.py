"""Testes de fronteira arquitetural (Ports & Adapters) do domínio."""

from __future__ import annotations

import ast
from pathlib import Path

from youshop_radar.data.repository import RadarRepository
from youshop_radar.domain.ports import ProducerRepository

DOMAIN_DIR = Path(__file__).resolve().parents[1] / "src" / "youshop_radar" / "domain"


def test_radar_repository_implements_producer_repository_port() -> None:
    """Garante que o adaptador SQLite cumpre o contrato ProducerRepository."""
    assert isinstance(RadarRepository(), ProducerRepository)


def test_domain_modules_do_not_import_data_or_mcp_at_top_level() -> None:
    """Impede acoplamento de topo do domínio com camadas de infraestrutura."""
    forbidden_prefixes = ("youshop_radar.data", "youshop_radar.mcp_server")

    for filename in ("ports.py", "scoring.py", "security.py"):
        source = (DOMAIN_DIR / filename).read_text(encoding="utf-8")
        tree = ast.parse(source, filename=filename)

        for node in tree.body:
            if isinstance(node, ast.ImportFrom) and node.module:
                assert not node.module.startswith(forbidden_prefixes), (
                    f"{filename} importa camada externa no topo: {node.module}"
                )
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    assert not alias.name.startswith(forbidden_prefixes), (
                        f"{filename} importa camada externa no topo: {alias.name}"
                    )