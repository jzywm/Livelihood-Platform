"""任务 1.1 验收之一：分层依赖方向（api → service → port → core）。

与 .importlinter 的两条契约等价：分层顺序，以及 service 不得直接依赖 provider。
这里用 ast 静态检查，避免依赖 import-linter 的运行时环境。
"""

import ast
from pathlib import Path

SRC = Path(__file__).resolve().parents[2] / "src" / "assist"

FORBIDDEN = {
    "core": {"service", "port", "provider", "api"},
    "port": {"service", "provider", "api"},
    "service": {"provider", "api"},
    "provider": {"service", "api"},
}


def _layer_of(path: Path) -> str | None:
    rel = path.relative_to(SRC)
    return rel.parts[0] if len(rel.parts) > 1 else None


def _imported_layers(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    found: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module and node.module.startswith("assist."):
            parts = node.module.split(".")
            if len(parts) > 1:
                found.add(parts[1])
        elif isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name.startswith("assist."):
                    parts = alias.name.split(".")
                    if len(parts) > 1:
                        found.add(parts[1])
    return found


def test_importlinter_config_exists():
    assert (SRC.parents[1] / ".importlinter").exists()


def test_no_upward_layer_imports():
    violations = []
    for path in SRC.rglob("*.py"):
        layer = _layer_of(path)
        if layer not in FORBIDDEN:
            continue
        for target in _imported_layers(path) & FORBIDDEN[layer]:
            violations.append(f"{path.relative_to(SRC)} (layer={layer}) → assist.{target}")
    assert not violations, "分层违规：" + "; ".join(violations)
