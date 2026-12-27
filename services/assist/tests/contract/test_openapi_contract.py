"""契约测试：实现与 `services/assist/docs/openapi.yaml` 逐条对照（tasks.md 8.1，覆盖 R1/R2/R3/R4/R5）。

口径来源（均真读文档，不臆造路径与字段）：
- `docs/openapi.yaml` v1.2.0：`paths` 的 8 个前端接口 + `x-external-interfaces.endpoints` 的
  `GET /assist/internal/metrics`（内部只读，供 DASH 读脱敏聚合治理指标）= tasks.md 8.1 的「8 + 1」。
- `openspec/specs/smart-assistant/spec.md` R1/R2（未成年人标识口径、限流 429+2004 与治理指标口径）
  与本变更 delta 的 R3/R4/R5（配置化路由/快捷卡、推荐候选取数端口与演示数据标注、FAQ 内容治理）。
- tasks.md 8.1 验收口径：「9 个接口的 schema 逐条断言通过；契约与实现不一致即失败」——
  因此文档与实现不一致时**既不改文档也不放宽断言**，红灯上报。

$ref 解析口径（只解析一层；解析不到按空 schema 处理）：
- Envelope 取 `../../_common/openapi.yaml#/components/schemas/Envelope` 的 required
  （code/message/traceId/timestamp；`data` 由各响应 allOf 覆写，故不在 Envelope.required 内）；
- 200 响应的 `data` 若为 `#/components/schemas/<X>` 则取 `<X>.required`；若为内联 object 则取自身
  required（内部指标接口的 data 为内联 object：date/intentHitRate/navigateSuccessRate/recommendAcceptRate）；
- 某层解析不出 required（缺文件 / 缺指针 / schema 本身未声明 required，如 `GuideResult`）时该层按空
  schema 处理、跳过字段断言，但 HTTP 200 与 data 为对象的断言仍然保留，避免「空 schema」掩盖接口缺失。
"""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient

from assist.core.security import INTERNAL_TOKEN_HEADER
from assist.main import create_app

from tests.api.conftest import build_ctx

DOCS = Path(__file__).resolve().parents[2] / "docs"
ASSIST_OPENAPI = DOCS / "openapi.yaml"
#: services/_common/openapi.yaml（Envelope / 通用错误响应的事实源）
COMMON_OPENAPI = DOCS.parents[1] / "_common" / "openapi.yaml"

HTTP_METHODS = ("get", "post", "put", "patch", "delete")

IDENTITY_HEADERS = {"X-User-Id": "u-9001", "X-User-Role": "consumer", "X-User-Mfa": "false"}

#: 「怎么投诉」命中 FAQ 规则库（docs/openapi.yaml 的 ChatRequest 示例同款问法；FAQ 命中不触达 LLM）
FAQ_MESSAGE = "怎么投诉"

#: 非业务/框架端点：不属于 openapi 声明的接口，反向断言时白名单放行。
#: `/assist/health` 供网关与部署探活；`/metrics`（Prometheus 端点，任务 6.4）尚未落地时自然缺席。
UNDOCUMENTED_BY_DESIGN = frozenset(
    {
        ("/assist/health", "get"),
        ("/metrics", "get"),
        ("/openapi.json", "get"),
        ("/docs", "get"),
        ("/docs/oauth2-redirect", "get"),
        ("/redoc", "get"),
    }
)


def _load(path: Path) -> dict:
    with path.open(encoding="utf-8") as handle:
        return yaml.safe_load(handle)


def _documented_operations() -> set[tuple[str, str]]:
    """openapi 声明的全部 (path, method)：paths + x-external-interfaces.endpoints。"""
    document = _load(ASSIST_OPENAPI)
    operations: set[tuple[str, str]] = set()
    for path, item in document.get("paths", {}).items():
        for method in item:
            if method.lower() in HTTP_METHODS:
                operations.add((path, method.lower()))
    for endpoint in document.get("x-external-interfaces", {}).get("endpoints", []):
        operations.add((endpoint["path"], endpoint["method"].lower()))
    return operations


def _iter_mounted_routes(routes):
    """展开路由树：新版 FastAPI（0.141）的 include_router 记录惰性 _IncludedRouter，
    真正的 APIRoute 挂在它的 original_router.routes 上；两种形态都支持，老版本直接可读。
    """
    for route in routes:
        path = getattr(route, "path", None)
        methods = getattr(route, "methods", None)
        if path and methods:
            yield path, methods
            continue
        nested = getattr(route, "original_router", None)
        inner = getattr(nested, "routes", None) or getattr(route, "routes", None)
        if inner:
            yield from _iter_mounted_routes(inner)


def _app_operations(app) -> set[tuple[str, str]]:
    """FastAPI 实际挂载的 (path, method)。

    HEAD 是 FastAPI 给 GET 路由自动补的别名（不是被声明的接口），比较前剔除，否则反向断言恒假。
    """
    operations: set[tuple[str, str]] = set()
    for path, methods in _iter_mounted_routes(app.routes):
        for method in methods:
            lowered = method.lower()
            if lowered in HTTP_METHODS:
                operations.add((path, lowered))
    return operations


def _pointer(document: dict, pointer: str):
    node = document
    for part in pointer.strip("/").split("/"):
        node = node[part]
    return node


def _resolve_ref(ref: str, current_file: Path):
    """只解析一层 $ref：`#/...` 留在当前文件，`../../_common/openapi.yaml#/...` 切到相对文件。"""
    location, _, pointer = ref.partition("#")
    target = (current_file.parent / location).resolve() if location else current_file
    document = _load(target)
    return _pointer(document, pointer) if pointer else document


def _required_fields(schema, current_file: Path) -> set[str]:
    """schema 的 required 集合；$ref 只解析一层，解析不到按空 schema 处理。"""
    if not isinstance(schema, dict):
        return set()
    if "$ref" in schema:
        try:
            resolved = _resolve_ref(schema["$ref"], current_file)
        except (KeyError, OSError, yaml.YAMLError):
            return set()
        return _required_fields(resolved, current_file)
    return {str(field) for field in schema.get("required", [])}


def _operation(path: str, method: str) -> dict:
    document = _load(ASSIST_OPENAPI)
    if path in document.get("paths", {}):
        return document["paths"][path][method]
    for endpoint in document.get("x-external-interfaces", {}).get("endpoints", []):
        if endpoint["path"] == path and endpoint["method"].lower() == method:
            return endpoint
    raise AssertionError(f"openapi.yaml 未声明 {method.upper()} {path}")


def _response_contract(operation: dict) -> tuple[set[str], set[str]]:
    """从 200 的 application/json schema 拆出 (Envelope required, data required)。"""
    schema = operation["responses"]["200"]["content"]["application/json"]["schema"]
    envelope_required: set[str] = set()
    data_required: set[str] = set()
    for member in schema.get("allOf", [schema]):
        if "$ref" in member:
            envelope_required |= _required_fields(member, ASSIST_OPENAPI)
            continue
        data_schema = member.get("properties", {}).get("data")
        if data_schema is not None:
            data_required |= _required_fields(data_schema, ASSIST_OPENAPI)
    return envelope_required, data_required


def _client(ctx):
    return TestClient(create_app(ctx), raise_server_exceptions=False)


def _faq_chat(client):
    """FAQ 命中的最小对话请求（不触达 LLM，避免契约用例依赖外部模型）。"""
    return client.post("/assist/chat", json={"message": FAQ_MESSAGE}, headers=IDENTITY_HEADERS)


def _seed_metric_row(ctx) -> None:
    """为内部指标接口准备一行「最近一个已完成聚合日」（tasks.md 6.1 的日聚合产出）。

    该接口的 200 分支要求当日聚合行已存在；行内即 er.md §6.2 的 5 个脱敏聚合字段，无个体明细。
    """
    from datetime import datetime, timedelta, timezone

    from assist.core.metrics import DailyMetrics, utc_date

    yesterday = datetime.now(timezone.utc) - timedelta(days=1)
    ctx.metrics_store.put(
        DailyMetrics(
            date=utc_date(yesterday.timestamp()),
            intent_hit_rate=0.66,
            navigate_success_rate=0.92,
            recommend_accept_rate=0.31,
            sample_count=1240,
        )
    )


def _exercise(path: str, method: str, client, ctx):
    """对单个接口发一次最小合法请求，返回 response（各接口的最小合法入参见 openapi 的 requestBody）。"""
    if (path, method) == ("/assist/chat", "post"):
        return _faq_chat(client)
    if (path, method) == ("/assist/session", "delete"):
        # 无会话时清空返回 3006；先建会话再清空才走到 200 分支
        _faq_chat(client)
        return client.delete(path, headers=IDENTITY_HEADERS)
    if (path, method) == ("/assist/navigate", "post"):
        return client.post(path, json={"intent": "complaint"}, headers=IDENTITY_HEADERS)
    if (path, method) == ("/assist/recommend", "post"):
        return client.post(path, json={"category": "食材"}, headers=IDENTITY_HEADERS)
    if (path, method) == ("/assist/guide", "post"):
        return client.post(path, json={"query": "帮我选个化肥"}, headers=IDENTITY_HEADERS)
    if (path, method) == ("/assist/operate", "post"):
        return client.post(path, json={"intent": "complaint"}, headers=IDENTITY_HEADERS)
    if (path, method) == ("/assist/quick-actions", "get"):
        return client.get(path, headers=IDENTITY_HEADERS)
    if (path, method) == ("/assist/feedback", "post"):
        message_id = _faq_chat(client).json()["data"]["messageId"]
        return client.post(path, json={"messageId": message_id, "useful": True}, headers=IDENTITY_HEADERS)
    if (path, method) == ("/assist/internal/metrics", "get"):
        _seed_metric_row(ctx)
        return client.get(path, headers={INTERNAL_TOKEN_HEADER: ctx.settings.internal_token})
    raise AssertionError(f"契约用例缺少 {method.upper()} {path} 的最小合法请求")


CASES = [
    pytest.param(path, method, id=f"{method.upper()} {path}")
    for path, method in sorted(_documented_operations())
]


def test_openapi_declares_the_eight_frontend_and_one_internal_interface():
    """8 个前端接口 + 1 个内部接口 = 9（tasks.md 8.1 的「8 + 1」）。"""
    operations = _documented_operations()
    assert len(operations) == 9, f"openapi 声明数应为 9，实际 {len(operations)}：{sorted(operations)}"
    assert ("/assist/internal/metrics", "get") in operations
    assert all(path.startswith("/assist/") for path, _ in operations)


def test_common_openapi_reference_target_is_present():
    """相对 $ref 的目标文件必须存在，否则 required 解析会静默降级为空 schema。"""
    assert COMMON_OPENAPI.is_file(), f"缺少公共组件文件：{COMMON_OPENAPI}"


def test_error_response_refs_resolve():
    """各接口 400/401/403/404/429/502 引用的公共响应 $ref 必须能解析（引用错即契约失效）。"""
    document = _load(ASSIST_OPENAPI)
    unresolved: list[str] = []
    for path, item in document.get("paths", {}).items():
        for method, operation in item.items():
            if method.lower() not in HTTP_METHODS:
                continue
            for status, response in (operation.get("responses") or {}).items():
                ref = response.get("$ref") if isinstance(response, dict) else None
                if not ref:
                    continue
                try:
                    _resolve_ref(ref, ASSIST_OPENAPI)
                except (KeyError, OSError, yaml.YAMLError):
                    unresolved.append(f"{method.upper()} {path} {status} -> {ref}")
    assert not unresolved, "公共错误响应 $ref 解析失败：" + "; ".join(unresolved)


def test_every_documented_interface_is_mounted_in_app():
    """正向：openapi 声明的每个 (path, method) 都必须在 app.routes 中。"""
    app_operations = _app_operations(create_app(build_ctx()))
    missing = sorted(_documented_operations() - app_operations)
    assert not missing, "openapi 已声明但实现未挂载：" + ", ".join(
        f"{method.upper()} {path}" for path, method in missing
    )


def test_every_app_business_route_is_declared_in_openapi():
    """反向：app 内业务路由必须声明在 openapi；仅放行框架端点与探活端点。"""
    undeclared = sorted(_app_operations(create_app(build_ctx())) - _documented_operations())
    unexpected = [item for item in undeclared if item not in UNDOCUMENTED_BY_DESIGN]
    assert not unexpected, "实现已挂载但 openapi 未声明：" + ", ".join(
        f"{method.upper()} {path}" for path, method in unexpected
    )


@pytest.mark.parametrize("path,method", CASES)
def test_response_carries_required_fields_of_documented_schema(path, method):
    """字段级：9 个接口各发一次最小合法请求，断言 200 体含该响应 schema 的 required 字段。"""
    ctx = build_ctx()
    response = _exercise(path, method, _client(ctx), ctx)
    assert response.status_code == 200, (
        f"{method.upper()} {path} 未返回 200：{response.status_code} {response.text[:300]}"
    )
    body = response.json()
    envelope_required, data_required = _response_contract(_operation(path, method))
    missing_envelope = sorted(field for field in envelope_required if field not in body)
    assert not missing_envelope, f"{method.upper()} {path} 响应缺 Envelope 字段：{missing_envelope}"
    data = body.get("data")
    assert isinstance(data, dict), f"{method.upper()} {path} 的 data 应为对象，实际 {type(data).__name__}"
    missing_data = sorted(field for field in data_required if field not in data)
    assert not missing_data, f"{method.upper()} {path} 的 data 缺字段：{missing_data}"


def test_rate_limited_request_returns_429_with_code_2004():
    """限流口径（R2 / 任务 1.7）：HTTP 429 + 业务码 2004，且 429 已在 openapi 中声明。"""
    assert "429" in _operation("/assist/chat", "post")["responses"], "openapi 未声明 429 响应"
    ctx = build_ctx(rate_limit_max=1)
    client = _client(ctx)
    assert _faq_chat(client).status_code == 200
    limited = _faq_chat(client)
    assert limited.status_code == 429
    body = limited.json()
    assert body["code"] == 2004
    assert {"code", "message", "traceId", "timestamp"} <= set(body)


def test_recommend_schema_declares_new_fields_and_matches_response():
    """tasks 2.1：新增 mode/degraded/demo/personalized 在 openapi 声明，且响应类型与枚举一致。"""
    document = _load(ASSIST_OPENAPI)
    schema = document["components"]["schemas"]["RecommendResult"]
    assert set(schema["required"]) == {
        "candidates",
        "insufficient",
        "mode",
        "degraded",
        "demo",
        "personalized",
    }, "旧字段 candidates/insufficient 保留，新字段全部为必返"
    properties = schema["properties"]
    assert properties["candidates"]["type"] == "array"
    assert properties["insufficient"]["type"] == "boolean"
    assert properties["mode"]["enum"] == ["PERSONALIZED", "GENERAL"]
    assert properties["degraded"]["type"] == "string" and properties["degraded"]["nullable"] is True
    assert properties["demo"]["type"] == "boolean"
    assert properties["personalized"]["type"] == "boolean"

    ctx = build_ctx()
    response = _exercise("/assist/recommend", "post", _client(ctx), ctx)
    assert response.status_code == 200
    data = response.json()["data"]
    assert set(schema["required"]) <= set(data)
    assert isinstance(data["candidates"], list) and isinstance(data["insufficient"], bool)
    assert data["mode"] in properties["mode"]["enum"]
    assert data["degraded"] is None or isinstance(data["degraded"], str)
    assert isinstance(data["demo"], bool) and isinstance(data["personalized"], bool)
    assert data["personalized"] is (data["mode"] == "PERSONALIZED")
    assert properties["notice"]["type"] == "string"
