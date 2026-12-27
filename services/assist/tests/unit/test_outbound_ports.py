"""出方向端口适配（ACC / CRED / TRACE / TICKET）与 PROFILE 适配器单测。

验收依据：tasks.md 5.1「ACC/CRED/TRACE/PROFILE/TICKET 端口适配（内部 Token + traceId +
超时/熔断/降级）……每个端口有替身测试与超时降级用例；内部调用不直连数据库」；
er.md §7.8「只读引用，不复制权威数据」；design.md G1（端口可替换）。
网络一律用 httpx.MockTransport 替身，离线可跑（design G10）。

说明（待确认）：仓库文档未给 ACC/CRED/TRACE/TICKET 的内部接口 schema，故本组适配器只做
「通用 JSON 透传 + 关键字段取用」，路径与字段名都可由构造函数/本测试注入。
"""

from __future__ import annotations

import re
from pathlib import Path

import httpx
import pytest

from assist.core.errors import DependencyUnavailable
from assist.core.http import InternalHttpClient
from assist.port.acc import HttpAccPort
from assist.port.cred import HttpCreditPort
from assist.port.ticket import HttpTicketPort
from assist.port.trace_data import HttpTracePort
from assist.provider.http_profile import HttpProfile

_BASE = "http://deps.assist.internal"
_TOKEN = "internal-secret"

_PORT_MODULES = ("acc.py", "cred.py", "trace_data.py", "ticket.py")


class _Recorder:
    """记录请求并回放预设响应。"""

    def __init__(self, response: httpx.Response | None = None, exc: Exception | None = None) -> None:
        self.calls: list[httpx.Request] = []
        default = httpx.Response(200, json={"code": 0, "data": {}})
        self._response = response if response is not None else default
        self._exc = exc

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        if self._exc is not None:
            raise self._exc
        return self._response


def _client(recorder: _Recorder) -> InternalHttpClient:
    return InternalHttpClient(_BASE, internal_token=_TOKEN, transport=httpx.MockTransport(recorder))


def _ok(data: dict | None = None) -> httpx.Response:
    return httpx.Response(200, json={"code": 0, "message": "成功", "data": data or {}})


# ---------------------------------------------------------------------------
# ACC
# ---------------------------------------------------------------------------


async def test_acc_port_returns_account_payload() -> None:
    """账户只读引用：Envelope 的 data 被取出后原样返回（不猜字段）。"""

    recorder = _Recorder(_ok({"account_id": "a_1", "role": "consumer", "realname": True}))
    result = await HttpAccPort(_client(recorder), "/internal/accounts").account("a_1")

    assert result == {"account_id": "a_1", "role": "consumer", "realname": True}
    assert recorder.calls[0].url.path == "/internal/accounts"
    assert recorder.calls[0].url.params["account_id"] == "a_1"


async def test_acc_port_supports_path_template() -> None:
    """路径模板由构造函数给出：含 {account_id} 时替换进路径，不再拼查询参数。"""

    recorder = _Recorder(_ok({"account_id": "a_9"}))
    result = await HttpAccPort(_client(recorder), "/internal/accounts/{account_id}").account("a_9")

    assert result == {"account_id": "a_9"}
    assert recorder.calls[0].url.path == "/internal/accounts/a_9"
    assert "account_id" not in recorder.calls[0].url.params


async def test_acc_port_degrades_to_empty_dict_on_dependency_failure() -> None:
    """依赖不可用 → 空字典降级，不把 5002 抛给调用方（只读引用可缺省）。"""

    recorder = _Recorder(httpx.Response(503, json={}))
    assert await HttpAccPort(_client(recorder), "/internal/accounts").account("a_1") == {}


# ---------------------------------------------------------------------------
# CRED
# ---------------------------------------------------------------------------


async def test_cred_port_extracts_credit_score_and_trusted() -> None:
    """信用分与放心供应商标识被取出（字段名待确认：credit_score / trusted）。"""

    recorder = _Recorder(_ok({"credit_score": 88.5, "trusted": True, "subject": "m_1"}))
    result = await HttpCreditPort(_client(recorder), "/internal/credit").credit("m_1")

    assert result["credit_score"] == pytest.approx(88.5)
    assert result["trusted"] is True
    assert result["subject"] == "m_1"
    assert recorder.calls[0].url.params["merchant_id"] == "m_1"


async def test_cred_port_missing_fields_return_none() -> None:
    """字段缺失 → 关键字段为 None，不抛异常。"""

    recorder = _Recorder(_ok({}))
    result = await HttpCreditPort(_client(recorder), "/internal/credit").credit("m_1")

    assert result["credit_score"] is None
    assert result["trusted"] is None


async def test_cred_port_degrades_on_dependency_failure() -> None:
    """超时 → 关键字段 None 降级。"""

    recorder = _Recorder(exc=httpx.ConnectTimeout("timeout"))
    result = await HttpCreditPort(_client(recorder), "/internal/credit").credit("m_1")

    assert result["credit_score"] is None
    assert result["trusted"] is None


async def test_cred_port_normalizes_loose_json_values() -> None:
    """上游把 bool/数字序列化成字符串时仍归一（松散 JSON 容错）。"""

    recorder = _Recorder(_ok({"credit_score": "92.0", "trusted": "true"}))
    result = await HttpCreditPort(_client(recorder), "/internal/credit").credit("m_1")

    assert result["credit_score"] == pytest.approx(92.0)
    assert result["trusted"] is True


# ---------------------------------------------------------------------------
# TRACE
# ---------------------------------------------------------------------------


async def test_trace_port_extracts_trace_complete() -> None:
    """溯源完整度被取出（字段名待确认：trace_complete）。"""

    recorder = _Recorder(_ok({"trace_complete": True, "batch_id": "b_1"}))
    result = await HttpTracePort(_client(recorder), "/internal/trace").trace("b_1")

    assert result["trace_complete"] is True
    assert result["batch_id"] == "b_1"
    assert recorder.calls[0].url.params["batch_id"] == "b_1"


async def test_trace_port_missing_field_returns_none() -> None:
    recorder = _Recorder(_ok({}))
    result = await HttpTracePort(_client(recorder), "/internal/trace").trace("b_1")

    assert result["trace_complete"] is None


# ---------------------------------------------------------------------------
# TICKET
# ---------------------------------------------------------------------------


async def test_ticket_port_posts_payload_and_unwraps_reply() -> None:
    """人工兜底建单：payload 原样 POST，返回 data 透传。"""

    recorder = _Recorder(_ok({"ticket_id": "t_1", "status": "OPEN"}))
    result = await HttpTicketPort(_client(recorder), "/internal/tickets").create_ticket(
        {"subject": "投诉", "detail": "未收到货"}
    )

    assert result == {"ticket_id": "t_1", "status": "OPEN"}
    request = recorder.calls[0]
    assert request.method == "POST"
    assert b'"subject"' in request.content
    assert b'"detail"' in request.content


async def test_ticket_port_propagates_dependency_failure() -> None:
    """建单是写操作：失败必须上抛，不能静默丢掉人工兜底（不吞 5002）。"""

    recorder = _Recorder(httpx.Response(503, json={}))
    with pytest.raises(DependencyUnavailable):
        await HttpTicketPort(_client(recorder), "/internal/tickets").create_ticket({"subject": "x"})


# ---------------------------------------------------------------------------
# PROFILE 适配器
# ---------------------------------------------------------------------------


async def test_http_profile_reads_minor_flag_and_age_band() -> None:
    """MinorProfile 取 minorFlag + ageBand（PROFILE v1.2.0 字段）。"""

    recorder = _Recorder(_ok({"minorFlag": True, "ageBand": "14-17"}))
    profile = HttpProfile(_client(recorder), "/internal/profile/minor")

    result = await profile.minor_profile("a_1")

    assert result.minor is True
    assert result.age_band == "14-17"
    assert recorder.calls[0].url.params["account_id"] == "a_1"


async def test_http_profile_accepts_snake_case_fields() -> None:
    """另一种命名（minor / age_band）同样识别，避免上游命名差异导致静默缺失。"""

    recorder = _Recorder(_ok({"minor": False, "age_band": None}))
    result = await HttpProfile(_client(recorder), "/internal/profile/minor").minor_profile("a_1")

    assert result.minor is False
    assert result.age_band is None


async def test_http_profile_missing_fields_fall_back() -> None:
    """字段缺失 → MinorProfile(False, None)，不抛异常（标识缺失≠非未成年，由下游决定加严）。"""

    recorder = _Recorder(_ok({}))
    result = await HttpProfile(_client(recorder), "/internal/profile/minor").minor_profile("a_1")

    assert result.minor is False
    assert result.age_band is None


async def test_http_profile_degrades_on_dependency_failure() -> None:
    """依赖不可用 → 同缺省回退，不阻断推荐链路。"""

    recorder = _Recorder(httpx.Response(503, json={}))
    profile = HttpProfile(_client(recorder), "/internal/profile/minor")

    assert (await profile.minor_profile("a_1")).minor is False
    assert await profile.recommend_weights("a_1") == []


async def test_http_profile_maps_weights() -> None:
    """weights[] → ProfileWeight 列表（系数语义：1 为中性，design G5）。"""

    recorder = _Recorder(
        _ok(
            {
                "weights": [
                    {"factor_code": "price_sensitivity", "weight": 1.2, "source": "HABIT"},
                    {"factorCode": "credit_pref", "weight": 0.8, "confidence": 0.7, "sampleSize": 42},
                ]
            }
        )
    )
    profile = HttpProfile(
        _client(recorder), "/internal/profile/minor", weights_path="/internal/profile/weights"
    )

    weights = await profile.recommend_weights("a_1")

    assert [(w.factor_code, w.weight) for w in weights] == [
        ("price_sensitivity", pytest.approx(1.2)),
        ("credit_pref", pytest.approx(0.8)),
    ]
    assert weights[0].source == "HABIT"
    assert weights[1].confidence == pytest.approx(0.7)
    assert weights[1].sample_size == 42
    assert recorder.calls[0].url.path == "/internal/profile/weights"


async def test_http_profile_skips_malformed_weights() -> None:
    """权重条目坏数据跳过而不是整条链路炸掉；缺失 weights → 空列表（等价纯规则排序）。"""

    recorder = _Recorder(
        _ok({"weights": ["x", {"weight": 1.1}, {"factor_code": "ok", "weight": "1.05"}]})
    )
    profile = HttpProfile(_client(recorder), "/internal/profile/minor")

    weights = await profile.recommend_weights("a_1")

    assert [(w.factor_code, w.weight) for w in weights] == [("ok", pytest.approx(1.05))]


async def test_http_profile_empty_weights_when_missing() -> None:
    recorder = _Recorder(_ok({}))
    assert await HttpProfile(_client(recorder), "/internal/profile/minor").recommend_weights("a_1") == []


async def test_http_profile_ignores_weights_when_personalized_marker_is_false() -> None:
    """AC-15：PROFILE 对已删除/关闭个性化返回 personalized=false，即使带权重也不得使用。"""
    recorder = _Recorder(
        _ok(
            {
                "personalized": False,
                "weights": [{"factorCode": "CREDIT", "weight": 1.5, "source": "PROFILE_TAG"}],
            }
        )
    )
    assert await HttpProfile(_client(recorder), "/internal/profile/minor").recommend_weights("a_1") == []


# ---------------------------------------------------------------------------
# 结构断言：路径不得写死在模块里（tasks 5.1「路径一律由构造函数传入」）
# ---------------------------------------------------------------------------


def test_port_modules_have_no_hardcoded_business_path() -> None:
    """结构性断言：四个端口模块与 PROFILE 适配器内不出现硬编码业务路径字面量。"""

    literal = re.compile(r'"/[a-z]+/')
    root = Path(__file__).resolve().parents[2] / "src" / "assist"

    modules = [root / "port" / name for name in _PORT_MODULES] + [root / "provider" / "http_profile.py"]
    for module in modules:
        text = module.read_text(encoding="utf-8")
        assert not literal.search(text), f"{module.name} 出现硬编码业务路径"


async def test_changing_constructor_path_changes_request_path() -> None:
    """换构造参数即换请求路径：证明路径不在代码里。"""

    recorder = _Recorder(_ok({}))
    client = _client(recorder)

    await HttpAccPort(client, "/internal/accounts").account("a_1")
    await HttpAccPort(client, "/other/accounts").account("a_1")

    assert recorder.calls[0].url.path != recorder.calls[1].url.path


async def test_ports_do_not_touch_database_layer() -> None:
    """结构性断言：端口模块不 import 任何存储/驱动（内部调用不直连数据库）。"""

    root = Path(__file__).resolve().parents[2] / "src" / "assist" / "port"
    for name in _PORT_MODULES:
        text = (root / name).read_text(encoding="utf-8")
        for forbidden in ("sqlalchemy", "pymysql", "aiomysql", "redis", "MySQLdb"):
            assert forbidden not in text, f"{name} 引用存储层 {forbidden}"
