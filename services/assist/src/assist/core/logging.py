"""统一 JSON 行日志：schema 与主站一致，敏感字段一律脱敏。

固定四字段 ts/level/event/traceId（tasks.md 1.3），traceId 取自 core.trace
的上下文绑定，使一次请求的 API 日志与出向调用日志同值可串。ts 为 UTC
ISO8601（形如 2026-01-15T10:30:00.123Z），与主站 Envelope 的 timestamp 口径一致。
"""

from __future__ import annotations

import json
import logging
import sys
from datetime import datetime, timezone

from assist.core.trace import current_trace_id

LOG_SCHEMA_FIELDS = ("ts", "level", "event", "traceId")

# 用户输入/身份类字段：原文不落日志（er.md R-06 留痕三档）
SENSITIVE_KEYS = frozenset(
    {
        "phone",
        "idcard",
        "bankcard",
        "name",
        "address",
        "password",
        "token",
        "api_key",
        "message",
        "comment",
        "text",
        "content",
    }
)

MASK = "***"

# LogRecord 内建属性，不属于业务字段，不进 JSON
_STANDARD_ATTRS = frozenset(
    vars(logging.LogRecord("assist", logging.INFO, __file__, 0, "", None, None))
) | {"message", "asctime"}

# schema 字段与 event 由固定位置承载，不再重复出现在扩展字段中
_RESERVED_FIELDS = frozenset(LOG_SCHEMA_FIELDS) | {"event"}

# logging 拒绝 extra 覆盖内建属性（含 message），业务字段撞名时先挂前缀再剥回，
# 保证 message 之类敏感字段仍以原键名出现在行内且值已脱敏。
_FIELD_ALIAS_PREFIX = "__field_"


def _field_name(key: str) -> str:
    """业务字段实际挂到 LogRecord 上的键名（撞保留字时加前缀）。"""
    return f"{_FIELD_ALIAS_PREFIX}{key}" if key in _STANDARD_ATTRS or key == "event" else key


class _JsonFormatter(logging.Formatter):
    """把 LogRecord 渲染成单行 JSON。"""

    def format(self, record: logging.LogRecord) -> str:
        return format_record(record)


def _coerce_level(level: str | int) -> int:
    """把 "INFO" 之类的级别名转成 logging 数值。"""
    if isinstance(level, int):
        return level
    numeric = getattr(logging, str(level).upper(), None)
    if not isinstance(numeric, int):
        raise ValueError(f"未知日志级别: {level!r}")
    return numeric


def _iso_utc(created: float) -> str:
    """epoch 秒转 UTC ISO8601（毫秒精度，Z 结尾）。"""
    return (
        datetime.fromtimestamp(created, timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _masked(key: str, value: object) -> object:
    """敏感键的字符串值整值替换为 ***（不截断、不保留前缀）。"""
    if key in SENSITIVE_KEYS and isinstance(value, str):
        return MASK
    return value


def _find_json_handler(logger: logging.Logger) -> logging.Handler | None:
    for handler in logger.handlers:
        if getattr(handler, "_assist_json_handler", False):
            return handler
    return None


AUDIT_LOGGER_NAME = "assist.audit"


class _AuditFormatter(logging.Formatter):
    """审计行格式：时间 + 级别 + 事件 + traceId + extra；**不含任何对话内容**。"""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, object] = {
            "ts": _iso_utc(record.created),
            "level": record.levelname,
            "event": getattr(record, "event", None) or record.getMessage(),
            "traceId": current_trace_id(),
            "channel": "audit",
        }
        for key, value in vars(record).items():
            if key in _STANDARD_ATTRS or key in _RESERVED_FIELDS:
                continue
            aliased = key.startswith(_FIELD_ALIAS_PREFIX)
            name = key[len(_FIELD_ALIAS_PREFIX) :] if aliased else key
            payload[name] = _masked(name, value)
        return json.dumps(payload, ensure_ascii=False, default=str)


def build_audit_handler(sink_path: str | None = None) -> logging.Handler:
    """构造审计 handler：`sink_path` 非空落 append-only 文件，否则 stderr。

    生产环境应把 `sink_path` 指向 WORM 挂载点（对象存储/只写卷）；本地/测试用
    stderr，保证审计通道与业务 JSON 通道分离（er.md §5.6）。
    """

    if sink_path:
        handler: logging.Handler = logging.FileHandler(sink_path, encoding="utf-8")
    else:
        handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(_AuditFormatter())
    handler._assist_audit_handler = True  # type: ignore[attr-defined]
    return handler


def configure_audit_logging(level: str = "INFO", sink_path: str | None = None) -> logging.Logger:
    """装配**独立**审计通道：不挂业务 JSON handler、不向 root 传播。

    依据 er.md §5.6「对话业务日志与安全审计日志分通道」与 README §4.2 ③（安全审计走 WORM 通道、
    且不含对话内容）。生产环境由部署把 `sink_path` 指向 WORM 存储，这里只保证「分通道」与「脱敏」。
    """
    audit = logging.getLogger(AUDIT_LOGGER_NAME)
    audit.setLevel(_coerce_level(level))
    audit.propagate = False
    existing = [h for h in audit.handlers if getattr(h, "_assist_audit_handler", False)]
    if existing:
        # 已装配则不重复挂；sink_path 变化时由调用方显式移除旧 handler 后重建
        return audit
    audit.addHandler(build_audit_handler(sink_path))
    return audit


def get_audit_logger() -> logging.Logger:
    """取审计 logger（首次访问即装配独立通道，避免「只有名字、没有通道」）。"""
    return configure_audit_logging()


def configure_logging(
    level: str = "INFO", *, takeover_uvicorn: bool = True, audit_sink: str | None = None
) -> None:
    """在 root logger 上装配 JSON 行 handler；幂等，重复调用只更新级别。

    同时装配独立审计通道（两者不共用 handler）。`takeover_uvicorn=True` 时把
    uvicorn 的 error/access logger 收编到 root：清掉 uvicorn 自带的 handler 并
    打开 propagate，避免「uvicorn 一份 + root 一份」的双份输出（任务 10.7）。
    `audit_sink` 非空时把审计通道落该文件（生产指向 WORM 挂载点），否则 stderr。
    生产入口 `assist.run` 以 `log_config=None` 启动，保证这套装配不被 uvicorn 覆盖。
    """
    numeric = _coerce_level(level)
    root = logging.getLogger()
    root.setLevel(numeric)
    if audit_sink:
        audit = logging.getLogger(AUDIT_LOGGER_NAME)
        for existing in list(audit.handlers):
            if getattr(existing, "_assist_audit_handler", False):
                audit.removeHandler(existing)
                existing.close()
        audit.setLevel(numeric)
        audit.propagate = False
        audit.addHandler(build_audit_handler(audit_sink))
    else:
        configure_audit_logging(level)
    if takeover_uvicorn:
        for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
            uvicorn_logger = logging.getLogger(name)
            uvicorn_logger.handlers.clear()
            uvicorn_logger.propagate = True
            uvicorn_logger.setLevel(numeric)
    if _find_json_handler(root) is not None:
        return
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(_JsonFormatter())
    handler._assist_json_handler = True  # type: ignore[attr-defined]
    root.addHandler(handler)


def get_logger(name: str = "assist") -> logging.Logger:
    """取服务内 logger；记录经 propagate 汇到 root 的 JSON handler。

    审计通道（assist.audit*）首次取用时自动装配为**独立**通道，不并入业务日志。
    """
    if name == AUDIT_LOGGER_NAME or name.startswith(AUDIT_LOGGER_NAME + "."):
        return configure_audit_logging()
    return logging.getLogger(name)


def format_record(record: logging.LogRecord) -> str:
    """渲染单行 JSON：四字段在前，其余 extra 字段按登记顺序追加。"""
    payload: dict[str, object] = {
        "ts": _iso_utc(record.created),
        "level": record.levelname,
        "event": getattr(record, "event", None) or record.getMessage(),
        "traceId": current_trace_id(),
    }
    for key, value in vars(record).items():
        if key in _STANDARD_ATTRS or key in _RESERVED_FIELDS:
            continue
        aliased = key.startswith(_FIELD_ALIAS_PREFIX)
        name = key[len(_FIELD_ALIAS_PREFIX) :] if aliased else key
        payload[name] = _masked(name, value)
    return json.dumps(payload, ensure_ascii=False, default=str)


def log_event(
    logger: logging.Logger, event: str, level: str = "INFO", **fields: object
) -> None:
    """记录一条结构化事件；敏感键的字符串值替换为 ***。"""
    numeric = _coerce_level(level)
    if not logger.isEnabledFor(numeric):
        return
    extra: dict[str, object] = {"event": event}
    extra.update(
        {_field_name(key): _masked(key, value) for key, value in fields.items()}
    )
    logger.log(numeric, event, extra=extra, stacklevel=2)
