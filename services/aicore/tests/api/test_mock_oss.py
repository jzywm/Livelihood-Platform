"""本机 mock 对象存储上传端点（W154）的接口级判据。

覆盖：成功 200 + 字节真的进同一 store；过期/错签/篡改 key/缺参统一 403 且响应相同；
合法签名 + 非法键形状 400；超过 10 MiB 413；缺 file 422；未启用 404 fail-closed；
scoped CORS 的白名单/非白名单/预检/其他路径；端点不进 openapi；日志不泄露签名。
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.api.mock_oss import ALLOWED_ORIGINS
from aicore.core.errors import ChannelFailureError
from aicore.service.mock_object_store import (
    MAX_IMAGE_BYTES,
    MOCK_OSS_PATH_PREFIX,
    MockObjectStore,
)

BASE_URL = "http://127.0.0.1:8083"
NOW = datetime(2026, 12, 20, 12, 0, 0, tzinfo=UTC)
NOW_TS = int(NOW.timestamp())
VALID_KEY = "cert/oss/2026/12/business_license/0123456789ab/0123456789abcdef.jpg"
IMAGE_BYTES = b"\x89PNG\r\n\x1a\nmock-image-for-api-test"
ALLOWED_ORIGIN = "http://127.0.0.1:5173"
OTHER_ALLOWED_ORIGIN = "http://localhost:5173"
FORBIDDEN_ORIGIN = "http://evil.example"
FORBIDDEN_MESSAGE = "上传签名无效或已过期"
#: 缺陷 3（W297 走查）：mock OSS 必须精确放行的 6 个本机 origin——H5 5173 / PC 5174 /
#: Electron 打包承载 17321，各含 127.0.0.1 与 localhost 两种写法。
EXPECTED_ALLOWED_ORIGINS = frozenset(
    {
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:5174",
        "http://localhost:5174",
        "http://127.0.0.1:17321",
        "http://localhost:17321",
    }
)


def _clock() -> datetime:
    return NOW


@pytest.fixture
def patched_clock(api_client: TestClient) -> None:
    """把 `get_now` 钉在 NOW（与 store 的固定时钟一致，窗口判定确定性）。"""
    api_client.app.dependency_overrides[get_now] = _clock


def _attach_store(api_client: TestClient) -> MockObjectStore:
    store = MockObjectStore(base_url=BASE_URL, clock=_clock)
    api_client.app.state.mock_object_store = store
    return store


def _signed_url(
    store: MockObjectStore,
    *,
    image_key: str = VALID_KEY,
    expires: int = NOW_TS + 600,
    **kwargs: str,
) -> str:
    signature = kwargs.pop("signature", None) or store.sign(image_key=image_key, expires=expires)
    return f"{MOCK_OSS_PATH_PREFIX}/{image_key}?Expires={expires}&Signature={signature}"


def _post_file(
    api_client: TestClient,
    url: str,
    *,
    content: bytes = IMAGE_BYTES,
    headers: dict[str, str] | None = None,
) -> object:
    return api_client.post(
        url,
        files={"file": ("license.png", content, "image/png")},
        headers=headers or {},
    )


# ---------------------------------------------------------------------------
# 成功路径 / 未启用 fail-closed
# ---------------------------------------------------------------------------
def test_valid_signed_upload_stores_bytes_into_the_same_store(
    api_client: TestClient, patched_clock: None
) -> None:
    store = _attach_store(api_client)

    response = _post_file(api_client, _signed_url(store))

    assert response.status_code == 200, response.text
    assert response.json() == {"code": 0}
    assert store.fetch(image_key=VALID_KEY) == IMAGE_BYTES


def test_without_store_mock_upload_is_404_and_uploads_stays_https(
    api_client: TestClient, patched_clock: None
) -> None:
    """默认关闭：mock 端点 404 fail-closed，既有 uploads 仍签 https 占位地址。"""
    assert not hasattr(api_client.app.state, "mock_object_store")

    mock_response = _post_file(api_client, _signed_url(MockObjectStore(base_url=BASE_URL)))
    assert mock_response.status_code == 404, mock_response.text
    assert mock_response.json()["code"] == 3006

    ticket = api_client.post(
        "/aicore/ocr/uploads",
        json={"fileName": "license.jpg", "docType": "BUSINESS_LICENSE"},
        headers={ACCOUNT_ID_HEADER: "acc_mock_oss_default"},
    )
    assert ticket.status_code == 200, ticket.text
    assert ticket.json()["data"]["uploadUrl"].startswith("https://")


# ---------------------------------------------------------------------------
# 403 统一档：过期 / 错签 / 篡改 key / 缺参
# ---------------------------------------------------------------------------
def test_expired_wrong_signature_and_tampered_key_share_the_same_403(
    api_client: TestClient, patched_clock: None
) -> None:
    store = _attach_store(api_client)

    expired = _post_file(api_client, _signed_url(store, expires=NOW_TS - 1))
    wrong_signature = _post_file(
        api_client,
        _signed_url(store, signature=store.sign(image_key=VALID_KEY, expires=NOW_TS - 5)),
    )
    # 用 VALID_KEY 的合法签名，但路径里换成另一个键（签名与键不匹配 ⇒ 403）。
    tampered_url = _signed_url(store).replace(
        VALID_KEY, VALID_KEY.replace("abcdef.jpg", "abcdee.jpg")
    )
    tampered_key = _post_file(api_client, tampered_url)

    bodies = []
    for response in (expired, wrong_signature, tampered_key):
        assert response.status_code == 403, response.text
        body = response.json()
        bodies.append((body["code"], body["message"]))
    assert bodies == [(2002, FORBIDDEN_MESSAGE)] * 3, bodies
    # 未写入任何字节。
    with pytest.raises(ChannelFailureError):
        store.fetch(image_key=VALID_KEY)


@pytest.mark.parametrize(
    "query",
    [
        f"Signature={'a' * 64}",
        f"Expires={NOW_TS + 60}",
        f"Expires=notanumber&Signature={'a' * 64}",
        f"Expires=-1&Signature={'a' * 64}",
    ],
)
def test_missing_or_malformed_signed_params_are_403(
    api_client: TestClient, patched_clock: None, query: str
) -> None:
    _attach_store(api_client)

    response = _post_file(api_client, f"{MOCK_OSS_PATH_PREFIX}/{VALID_KEY}?{query}")

    assert response.status_code == 403, response.text
    assert response.json()["code"] == 2002
    assert response.json()["message"] == FORBIDDEN_MESSAGE


def test_valid_signature_with_illegal_key_shape_is_400(
    api_client: TestClient, patched_clock: None
) -> None:
    store = _attach_store(api_client)
    bad_key = "cert/oss/2026/12/business_license/0123456789ab/0123456789abcdef.JPG"
    expires = NOW_TS + 600
    signature = store.sign(image_key=bad_key, expires=expires)

    response = _post_file(
        api_client,
        f"{MOCK_OSS_PATH_PREFIX}/{bad_key}?Expires={expires}&Signature={signature}",
    )

    assert response.status_code == 400, response.text
    assert response.json()["code"] == 1003
    assert "对象键形状非法" in response.json()["message"]


# ---------------------------------------------------------------------------
# 413 / 422
# ---------------------------------------------------------------------------
def test_oversize_image_is_413_and_nothing_is_stored(
    api_client: TestClient, patched_clock: None
) -> None:
    store = _attach_store(api_client)

    response = _post_file(
        api_client, _signed_url(store), content=b"x" * (MAX_IMAGE_BYTES + 1)
    )

    assert response.status_code == 413, response.text
    body = response.json()
    assert body["code"] == 1003
    assert "上限" in body["message"]
    with pytest.raises(ChannelFailureError):
        store.fetch(image_key=VALID_KEY)


def test_missing_file_field_is_422_platform_envelope(
    api_client: TestClient, patched_clock: None
) -> None:
    store = _attach_store(api_client)

    response = api_client.post(_signed_url(store))

    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 1001, body
    assert body["data"] is None
    assert body["traceId"]


# ---------------------------------------------------------------------------
# scoped CORS
# ---------------------------------------------------------------------------
def test_allowed_origins_cover_h5_pc_and_electron_loopback_exactly() -> None:
    assert ALLOWED_ORIGINS == EXPECTED_ALLOWED_ORIGINS
    assert "*" not in ALLOWED_ORIGINS


def test_allowed_origins_get_acao_without_credentials_on_success_and_403(
    api_client: TestClient, patched_clock: None
) -> None:
    store = _attach_store(api_client)
    assert len(ALLOWED_ORIGINS) == 6
    for origin in sorted(ALLOWED_ORIGINS):
        ok = _post_file(api_client, _signed_url(store), headers={"Origin": origin})
        assert ok.status_code == 200, ok.text
        assert ok.headers.get("access-control-allow-origin") == origin
        assert "access-control-allow-credentials" not in ok.headers
        assert "Origin" in ok.headers.get("vary", "")

    denied = _post_file(
        api_client,
        _signed_url(store, expires=NOW_TS - 1),
        headers={"Origin": ALLOWED_ORIGIN},
    )
    assert denied.status_code == 403, denied.text
    assert denied.headers.get("access-control-allow-origin") == ALLOWED_ORIGIN


@pytest.mark.parametrize(
    "origin",
    [
        "http://127.0.0.1:5174",
        "http://localhost:5174",
        "http://127.0.0.1:17321",
        "http://localhost:17321",
    ],
)
def test_pc_and_electron_origins_pass_preflight(
    api_client: TestClient, origin: str
) -> None:
    response = api_client.options(
        f"{MOCK_OSS_PATH_PREFIX}/{VALID_KEY}",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )

    assert response.status_code == 204, response.text
    assert response.headers.get("access-control-allow-origin") == origin
    assert response.headers.get("access-control-allow-methods") == "POST, OPTIONS"
    assert response.headers.get("access-control-allow-headers") == "Content-Type"
    assert "access-control-allow-credentials" not in response.headers


@pytest.mark.parametrize(
    "origin",
    [
        "http://127.0.0.1:5174.evil.example",
        "http://127.0.0.1:51740",
        "http://localhost:17321.evil.example",
        "https://127.0.0.1:5174",
        "http://127.0.0.1:5173.evil.example",
    ],
)
def test_origin_matching_is_exact_not_prefix_or_wildcard(
    api_client: TestClient, patched_clock: None, origin: str
) -> None:
    store = _attach_store(api_client)

    response = _post_file(api_client, _signed_url(store), headers={"Origin": origin})

    assert response.status_code == 200, response.text
    assert "access-control-allow-origin" not in response.headers
    assert "access-control-allow-credentials" not in response.headers
    assert "Origin" in response.headers.get("vary", "")


def test_disallowed_origin_gets_no_acao(
    api_client: TestClient, patched_clock: None
) -> None:
    store = _attach_store(api_client)

    response = _post_file(api_client, _signed_url(store), headers={"Origin": FORBIDDEN_ORIGIN})

    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers
    assert "access-control-allow-credentials" not in response.headers
    assert "Origin" in response.headers.get("vary", "")


def test_preflight_for_allowed_origin_returns_204_with_exact_headers(
    api_client: TestClient,
) -> None:
    response = api_client.options(
        f"{MOCK_OSS_PATH_PREFIX}/{VALID_KEY}",
        headers={
            "Origin": ALLOWED_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )

    assert response.status_code == 204, response.text
    assert response.headers.get("access-control-allow-origin") == ALLOWED_ORIGIN
    assert response.headers.get("access-control-allow-methods") == "POST, OPTIONS"
    assert response.headers.get("access-control-allow-headers") == "Content-Type"
    assert "access-control-allow-credentials" not in response.headers
    assert "X-User-Id" not in response.headers.get("access-control-allow-headers", "")
    assert "Origin" in response.headers.get("vary", "")
    assert response.content == b""


@pytest.mark.parametrize(
    ("origin", "requested_method"),
    [
        (FORBIDDEN_ORIGIN, "POST"),
        (ALLOWED_ORIGIN, "GET"),
        (ALLOWED_ORIGIN, "PUT"),
        (ALLOWED_ORIGIN, ""),
        ("", "POST"),
    ],
)
def test_preflight_for_disallowed_origin_or_method_is_400_without_acao(
    api_client: TestClient, origin: str, requested_method: str
) -> None:
    headers: dict[str, str] = {}
    if origin:
        headers["Origin"] = origin
    if requested_method:
        headers["Access-Control-Request-Method"] = requested_method

    response = api_client.options(f"{MOCK_OSS_PATH_PREFIX}/{VALID_KEY}", headers=headers)

    assert response.status_code == 400, response.text
    assert "access-control-allow-origin" not in response.headers
    assert "access-control-allow-methods" not in response.headers


@pytest.mark.parametrize("path", ["/health", "/aicore/ocr/uploads"])
def test_non_mock_paths_never_get_cors_headers(api_client: TestClient, path: str) -> None:
    """scoped：只有 mock 上传前缀有 CORS；`/health` 等路径带 Origin 也不出现 ACAO。"""
    response = api_client.get(path, headers={"Origin": ALLOWED_ORIGIN})

    assert "access-control-allow-origin" not in response.headers
    assert "access-control-allow-credentials" not in response.headers


def test_mock_upload_does_not_require_user_header_and_returns_no_cors_wildcard(
    api_client: TestClient, patched_clock: None
) -> None:
    store = _attach_store(api_client)

    response = _post_file(api_client, _signed_url(store), headers={"Origin": ALLOWED_ORIGIN})

    assert response.status_code == 200, response.text
    assert response.headers.get("access-control-allow-origin") != "*"
    assert "x-user-id" not in {name.lower() for name in response.headers}


# ---------------------------------------------------------------------------
# 不进 openapi / 日志不泄露签名
# ---------------------------------------------------------------------------
def test_mock_oss_endpoint_is_not_in_openapi(api_client: TestClient) -> None:
    response = api_client.get("/openapi.json")

    assert response.status_code == 200
    text = response.text
    assert "/aicore/mock-oss" not in text
    assert "mock-oss" not in text


def test_upload_log_never_contains_signature_or_bytes(
    api_client: TestClient, patched_clock: None, caplog: pytest.LogCaptureFixture
) -> None:
    store = _attach_store(api_client)
    url = _signed_url(store)
    signature = url.split("Signature=")[1]

    with caplog.at_level(logging.INFO, logger="aicore.api.mock_oss"):
        response = _post_file(api_client, url)

    assert response.status_code == 200, response.text
    messages = [record.getMessage() for record in caplog.records]
    assert any("mock 上传成功" in message for message in messages), messages
    assert all(signature not in message for message in messages)
    assert all("Signature=" not in message for message in messages)
    assert all(IMAGE_BYTES.decode("latin-1") not in message for message in messages)
