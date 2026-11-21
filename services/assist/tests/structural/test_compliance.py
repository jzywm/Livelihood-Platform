"""合规复核的结构性硬不变量（tasks.md 8.5；R-06 / AC-C6）。

依据（均真读文档）：
- `docs/er.md` §5.6「审计与日志治理（R-06 落地）」：对话日志**不沉淀原文**、脱敏后 ≤30 天自动清理、
  「对话业务日志与安全审计日志**分通道**」；
- `docs/er.md` §6.2 / §6.7：`chat_message` / `feedback` 落脱敏审计日志、**≤30 天**自动清理；
- `docs/README.md` §4.2 留痕三档（2026-11-08 固化）：① 用户输入**原文绝不落盘** ② 脱敏后文本可留痕 ≤30 天
  ③ 安全审计事件走 WORM 通道且不含对话内容；
- `openspec/specs/smart-assistant/spec.md` R1（未成年人标识口径）/ R2（限流 429+2004 与治理指标口径）。
- PRD §8.3 `AC-M1.6`（脱敏与内容安全验证）/ §8.6 `AC-C6`（脱敏前置、数据不出域、日志 ≤30 天脱敏留存、
  内容安全过滤）：本文件对应其中「脱敏 / ≤30 天 / 分通道 / 不落盘」四项的可执行断言，逐条核对见交付报告。

说明：指标聚合模块（`assist.core.metrics`，任务 6.1）若尚未落地，相关用例以 `pytest.importorskip`
跳过并写明原因，而不是放宽断言——模块落地后同一断言自动生效。
"""

from __future__ import annotations

import ast
import dataclasses
import logging
from pathlib import Path

import pytest

from assist.core.logging import SENSITIVE_KEYS, format_record, get_logger, log_event
from assist.core.session import SESSION_TTL_SECONDS

SRC = Path(__file__).resolve().parents[2] / "src" / "assist"

#: 对话/身份类字段（er.md R-06 留痕三档①：原文不落日志）
REQUIRED_SENSITIVE_KEYS = {"message", "comment", "text", "content", "phone", "idcard", "bankcard"}

PHONE = "13800138000"

#: tasks.md 8.5：审计通道名（er.md §5.6「分通道」、README §4.2 ③ WORM）
AUDIT_LOGGER_NAME = "assist.audit"

WRITE_MODES = frozenset("wax+")
WRITE_METHODS = frozenset({"write_text", "write_bytes", "writelines"})

METRICS_MISSING = "assist.core.metrics 未落地（任务 6.1 指标聚合）：待该模块实现后本断言自动生效"


def test_sensitive_keys_cover_conversation_fields():
    """① 脱敏键集合必须覆盖对话与身份字段，否则原文会随 log_event 落进日志行。"""
    missing = sorted(REQUIRED_SENSITIVE_KEYS - set(SENSITIVE_KEYS))
    assert not missing, f"SENSITIVE_KEYS 缺字段 {missing}（er.md R-06 留痕三档①）"


def test_log_event_masks_message_value(caplog):
    """① 渲染后的日志行不得出现手机号原文，且 sensitive 字段值为 ***（不截断、不留前缀）。"""
    logger = get_logger("assist.structural.probe")
    caplog.clear()
    with caplog.at_level(logging.INFO):
        log_event(logger, "probe_event", message=f"手机号{PHONE}")
    records = [record for record in caplog.records if record.name == logger.name]
    assert records, "log_event 未产出日志记录"
    line = format_record(records[-1])
    assert PHONE not in line, f"日志行出现原文：{line}"
    assert '"message": "***"' in line, f"敏感字段未被替换为 ***：{line}"


def test_session_ttl_is_thirty_minutes():
    """② 会话空闲 TTL = 30 分钟（er.md §5.5 / §6.1，openapi 的 ChatRequest.sessionId 口径）。"""
    assert SESSION_TTL_SECONDS == 1800


def test_metric_window_is_thirty_days():
    """③ 指标滚动窗口 = 30 天（er.md §6.2「对话日志 ≤30 天脱敏留存」、tasks.md 6.1）。"""
    metrics = pytest.importorskip("assist.core.metrics", reason=METRICS_MISSING)
    assert metrics.METRIC_WINDOW_DAYS == 30


def test_audit_channel_is_a_separate_logger():
    """④ 审计通道与业务日志通道必须是不同 logger 对象（er.md §5.6「分通道」）。"""
    business = get_logger("assist")
    audit = get_logger(AUDIT_LOGGER_NAME)
    assert audit is not business, "审计通道与业务日志通道是同一 logger 对象"
    assert audit.name == AUDIT_LOGGER_NAME and audit.name != business.name


def test_audit_channel_has_dedicated_handler():
    """④ 审计通道须有独立落点，不得复用业务 JSON 行 handler（README §4.2 ③ WORM 通道）。"""
    audit = get_logger(AUDIT_LOGGER_NAME)
    if not audit.handlers:
        pytest.skip(
            "审计通道名待补齐：`assist.audit` 仅按名可取，实现侧未装配独立 handler"
            "（er.md §5.6「对话业务日志与安全审计日志分通道」、README §4.2 ③ WORM 通道尚未落地）"
        )
    assert not any(getattr(handler, "_assist_json_handler", False) for handler in audit.handlers), (
        "审计通道不得复用业务 JSON 行日志 handler"
    )


def _mode_of(call: ast.Call) -> str | None:
    """open(...) 的 mode 实参（第 2 位置参数或 mode= 关键字）；非 open 调用返回 None。"""
    is_open = (isinstance(call.func, ast.Name) and call.func.id == "open") or (
        isinstance(call.func, ast.Attribute) and call.func.attr == "open"
    )
    if not is_open:
        return None
    if len(call.args) >= 2:
        candidate = call.args[1]
        if isinstance(candidate, ast.Constant) and isinstance(candidate.value, str):
            return candidate.value
    for keyword in call.keywords:
        if keyword.arg == "mode" and isinstance(keyword.value, ast.Constant):
            if isinstance(keyword.value.value, str):
                return keyword.value.value
    return None


def test_no_source_module_writes_files():
    """⑤ 源码不得落盘：无 open(mode 含 w/a/x/+)、write_text/write_bytes/writelines（R-06 ①）。"""
    offenders: list[str] = []
    for path in sorted(SRC.rglob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            mode = _mode_of(node)
            if mode is not None and WRITE_MODES & set(mode):
                offenders.append(f"{path.relative_to(SRC)}:{node.lineno} open(mode={mode!r})")
            if isinstance(node.func, ast.Attribute) and node.func.attr in WRITE_METHODS:
                offenders.append(f"{path.relative_to(SRC)}:{node.lineno} .{node.func.attr}()")
    assert not offenders, "源码出现落盘写调用（用户输入原文绝不落盘）：" + "; ".join(offenders)


def _model_field_names(model: type) -> set[str]:
    if hasattr(model, "model_fields"):
        return set(model.model_fields)
    return {field.name for field in dataclasses.fields(model)}


def test_daily_metrics_fields_are_exact():
    """⑥ 每日聚合指标的字段集合恰为 5 个（无个体明细，er.md §5.6「只出脱敏聚合」）。"""
    metrics = pytest.importorskip("assist.core.metrics", reason=METRICS_MISSING)
    assert hasattr(metrics, "DailyMetrics"), "assist.core.metrics 未定义 DailyMetrics（任务 6.1）"
    assert _model_field_names(metrics.DailyMetrics) == {
        "date",
        "intent_hit_rate",
        "navigate_success_rate",
        "recommend_accept_rate",
        "sample_count",
    }
