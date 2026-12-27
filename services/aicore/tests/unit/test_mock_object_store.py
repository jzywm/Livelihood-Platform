"""`service/mock_object_store.py`（W154 本机 mock 对象存储替身）的单元级判据。

判据分五组：① 对象键形态（正反例）；② HMAC-SHA256 签名/校验/窗口；
③ 签发地址形状（与 `ocr_upload` 的 TTL 同值）；④ 内存存取/过期/取图失败；
⑤ 红线：失败日志不打印对象键与字节、密钥随机且不落盘。
"""

from __future__ import annotations

import hashlib
import hmac
import logging
from datetime import UTC, datetime, timedelta

import pytest

from aicore.core.errors import CHANNEL_FAILURE_CODE, ChannelFailureError
from aicore.service import ocr_upload
from aicore.service.mock_object_store import (
    IMAGE_KEY_PATTERN,
    MAX_IMAGE_BYTES,
    MAX_SIGNED_URL_WINDOW_SECONDS,
    MOCK_OSS_PATH_PREFIX,
    MockObjectStore,
    is_valid_image_key,
)

#: 固定测试密钥（仅测试用，非任何部署密钥）。
SECRET = b"unit-test-secret-0123456789abcdef"
#: 固定时钟起点（epoch 秒与其 datetime 双形态）。
NOW = datetime(2026, 12, 20, 12, 0, 0, tzinfo=UTC)
NOW_TS = int(NOW.timestamp())
#: 形状合法的对象键（与 `ocr_upload._image_key` 同形）。
VALID_KEY = "cert/oss/2026/12/business_license/0123456789ab/0123456789abcdef.jpg"


def _store(*, secret: bytes | None = SECRET, clock: datetime = NOW) -> MockObjectStore:
    """构造替身（显式 secret 与固定时钟，判据不依赖随机密钥/墙上时钟）。"""
    return MockObjectStore(
        base_url="http://127.0.0.1:8083/", clock=lambda: clock, secret=secret
    )


# ---------------------------------------------------------------------------
# ① 对象键形态
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "key",
    [
        VALID_KEY,
        "cert/oss/2026/01/general/abcdef012345/0123456789abcdef.png",
        "cert/oss/1999/12/id_card/000000000000/ffffffffffffffff.webp",
    ],
)
def test_valid_image_key_shapes_are_accepted(key: str) -> None:
    assert is_valid_image_key(key) is True


@pytest.mark.parametrize(
    "key",
    [
        "",
        None,
        123,
        "cert/oss/2026/12/business_license/0123456789ab/0123456789abcdef.JPG",  # 大写扩展名
        "cert/oss/2026/12/business_license/0123456789AB/0123456789abcdef.jpg",  # 账号段非小写 hex
        "cert/oss/2026/12/business_license/0123456789ab/0123456789abcde.jpg",  # 文件名 15 hex
        "cert/oss/2026/12/business_license/0123456789ab/0123456789abcdef",  # 缺扩展名
        "cert/oss/2026/12/business_license/0123456789ab/0123456789abcdef.jpg/../x",
        "cert/oss/2026/12/business_license/../0123456789ab/0123456789abcdef.jpg",
        "cert/oss/2026/12/business_license\\0123456789ab/0123456789abcdef.jpg",
        "cert/oss/2026/12//0123456789ab/0123456789abcdef.jpg",  # 空段
        "/cert/oss/2026/12/business_license/0123456789ab/0123456789abcdef.jpg",
        "cert/oss/26/12/business_license/0123456789ab/0123456789abcdef.jpg",  # 年份 2 位
        "cert/oss/2026/12/Business-License/0123456789ab/0123456789abcdef.jpg",
        "cert/oss/" + "a" * 260 + "/0123456789ab/0123456789abcdef.jpg",  # 超长
    ],
)
def test_invalid_image_key_shapes_are_rejected(key: object) -> None:
    assert is_valid_image_key(key) is False  # type: ignore[arg-type]


def test_image_key_pattern_is_anchored_full_match_and_matches_generated_keys() -> None:
    """正则形状与 `ocr_upload` 生成器产出的键逐段一致（不是测试自己编的形状）。"""
    import re

    from aicore.service.ocr_upload import issue_upload_ticket

    ticket = issue_upload_ticket(
        account_id="acc_unit_mock_store",
        file_name="license.jpg",
        doc_type="BUSINESS_LICENSE",
        now=NOW,
    )
    assert re.fullmatch(IMAGE_KEY_PATTERN, ticket.image_key)
    assert is_valid_image_key(ticket.image_key) is True


# ---------------------------------------------------------------------------
# ② 签名 / 校验 / 窗口
# ---------------------------------------------------------------------------
def test_sign_is_hmac_sha256_over_key_and_expires() -> None:
    """签名是 HMAC-SHA256 的**独立可复算**值（不是调用自身再断言自身）。"""
    store = _store()
    expires = NOW_TS + 600
    expected = hmac.new(
        SECRET, f"{VALID_KEY}\x00{expires}".encode(), hashlib.sha256
    ).hexdigest()

    signature = store.sign(image_key=VALID_KEY, expires=expires)

    assert signature == expected
    assert len(signature) == 64
    assert signature == signature.lower()
    int(signature, 16)  # 全 hex


def test_verify_accepts_only_the_exact_key_expires_and_signature() -> None:
    store = _store()
    expires = NOW_TS + 600
    signature = store.sign(image_key=VALID_KEY, expires=expires)

    assert store.verify(image_key=VALID_KEY, expires=expires, signature=signature) is True
    assert store.verify(image_key=VALID_KEY + "x", expires=expires, signature=signature) is False
    assert store.verify(image_key=VALID_KEY, expires=expires + 1, signature=signature) is False
    assert store.verify(image_key=VALID_KEY, expires=expires, signature=signature[:-1]) is False
    assert store.verify(image_key=VALID_KEY, expires=expires, signature=signature.upper()) is False
    assert store.verify(image_key=VALID_KEY, expires=expires, signature=123) is False  # type: ignore[arg-type]


def test_default_secret_is_random_per_instance_and_signatures_differ() -> None:
    first = MockObjectStore(base_url="http://127.0.0.1:8083", clock=lambda: NOW)
    second = MockObjectStore(base_url="http://127.0.0.1:8083", clock=lambda: NOW)
    expires = NOW_TS + 600

    assert first.sign(image_key=VALID_KEY, expires=expires) != second.sign(
        image_key=VALID_KEY, expires=expires
    )


@pytest.mark.parametrize(
    ("delta", "expected"),
    [
        (-1, False),  # 已过期
        (0, True),  # 恰在 now
        (1, True),
        (MAX_SIGNED_URL_WINDOW_SECONDS, True),  # 恰在 600s 窗口上界
        (MAX_SIGNED_URL_WINDOW_SECONDS + 1, False),  # 超出签发窗口
        (10_000, False),
    ],
)
def test_is_within_window_boundaries(delta: int, expected: bool) -> None:
    assert MockObjectStore.is_within_window(expires=NOW_TS + delta, now_ts=NOW_TS) is expected


# ---------------------------------------------------------------------------
# ③ 签发地址
# ---------------------------------------------------------------------------
def test_issue_url_shape_carries_expires_and_signature_and_normalizes_base() -> None:
    store = _store()
    url = store.issue_url(image_key=VALID_KEY, at=NOW)
    expires = NOW_TS + MAX_SIGNED_URL_WINDOW_SECONDS
    signature = store.sign(image_key=VALID_KEY, expires=expires)

    assert url == (
        f"http://127.0.0.1:8083{MOCK_OSS_PATH_PREFIX}/{VALID_KEY}"
        f"?Expires={expires}&Signature={signature}"
    )
    assert store.base_url == "http://127.0.0.1:8083"


def test_issue_url_ttl_equals_upload_ticket_ttl() -> None:
    """签发窗口（600s）与 `ocr_upload.UPLOAD_URL_TTL_SECONDS` 同值（两处独立定义，必须相等）。"""
    assert ocr_upload.UPLOAD_URL_TTL_SECONDS == MAX_SIGNED_URL_WINDOW_SECONDS == 600


def test_store_without_clock_uses_wall_clock_utc() -> None:
    store = MockObjectStore(base_url="http://127.0.0.1:8083", secret=SECRET)
    before = int(datetime.now(UTC).timestamp())
    url = store.issue_url(image_key=VALID_KEY, at=datetime.now(UTC))
    after = int(datetime.now(UTC).timestamp())

    expires = int(url.split("Expires=")[1].split("&")[0])
    assert (
        before + MAX_SIGNED_URL_WINDOW_SECONDS
        <= expires
        <= after + MAX_SIGNED_URL_WINDOW_SECONDS
    )


# ---------------------------------------------------------------------------
# ④ 存取 / 过期 / 取图失败
# ---------------------------------------------------------------------------
def test_put_then_fetch_returns_same_bytes() -> None:
    store = _store()
    image = b"\x89PNG\r\n\x1a\nfake-bytes-for-unit-test"
    expires = NOW_TS + 600

    store.put(image_key=VALID_KEY, image=image, expires_at=expires)

    assert store.fetch(image_key=VALID_KEY) == image


def test_put_validates_bytes_size_and_key() -> None:
    store = _store()

    with pytest.raises(ValueError, match="bytes"):
        store.put(image_key=VALID_KEY, image=bytearray(b"x"), expires_at=NOW_TS + 600)  # type: ignore[arg-type]
    with pytest.raises(ValueError, match="上限"):
        store.put(
            image_key=VALID_KEY, image=b"x" * (MAX_IMAGE_BYTES + 1), expires_at=NOW_TS + 600
        )
    with pytest.raises(ValueError, match="对象键"):
        store.put(image_key="../escape.jpg", image=b"x", expires_at=NOW_TS + 600)


def test_put_accepts_exactly_max_image_bytes() -> None:
    store = _store()
    image = b"x" * MAX_IMAGE_BYTES

    store.put(image_key=VALID_KEY, image=image, expires_at=NOW_TS + 600)

    assert store.fetch(image_key=VALID_KEY) == image


def test_fetch_missing_raises_4003_without_leaking_the_key_or_bytes(
    caplog: pytest.LogCaptureFixture,
) -> None:
    store = _store()

    with (
        caplog.at_level(logging.ERROR, logger="aicore.service.mock_object_store"),
        pytest.raises(ChannelFailureError) as excinfo,
    ):
        store.fetch(image_key=VALID_KEY)

    failure = excinfo.value
    assert failure.code == CHANNEL_FAILURE_CODE == 4003
    assert failure.reason == "image-source-missing"
    # 硬约束：reason MUST NOT 进用户可见 message。
    assert "image-source-missing" not in (failure.message or "")
    assert VALID_KEY not in (failure.message or "")
    # 日志含固定 reason，但不含对象键。
    messages = [record.getMessage() for record in caplog.records]
    assert any("image-source-missing" in message for message in messages)
    assert all(VALID_KEY not in message for message in messages)


def test_expired_entry_is_purged_and_fetch_then_fails() -> None:
    store = _store()
    store.put(image_key=VALID_KEY, image=b"img", expires_at=NOW_TS)

    # `Expires == now` 尚未过期（`Expires < now` 才算过期）。
    assert store.purge_expired(now_ts=NOW_TS) == 0
    assert store.fetch(image_key=VALID_KEY) == b"img"

    # 推进 1 秒：`Expires < now` ⇒ 清理并取不到。
    assert store.purge_expired(now_ts=NOW_TS + 1) == 1
    assert store.purge_expired(now_ts=NOW_TS + 1) == 0
    with pytest.raises(ChannelFailureError) as excinfo:
        store.fetch(image_key=VALID_KEY)
    assert excinfo.value.reason == "image-source-missing"


def test_fetch_purges_expired_entries_lazily_using_store_clock() -> None:
    """不显式调 `purge_expired`：时钟跨过 Expires 后 `fetch` 自己判过期。"""
    late = NOW + timedelta(seconds=601)
    holder = {"now": NOW}
    store = MockObjectStore(
        base_url="http://127.0.0.1:8083", clock=lambda: holder["now"], secret=SECRET
    )
    store.put(image_key=VALID_KEY, image=b"img", expires_at=NOW_TS + 600)

    holder["now"] = late
    with pytest.raises(ChannelFailureError):
        store.fetch(image_key=VALID_KEY)
    assert store.purge_expired() == 0  # fetch 时已被惰性清掉


def test_put_overwrites_same_key() -> None:
    store = _store()
    store.put(image_key=VALID_KEY, image=b"first", expires_at=NOW_TS + 600)
    store.put(image_key=VALID_KEY, image=b"second", expires_at=NOW_TS + 600)

    assert store.fetch(image_key=VALID_KEY) == b"second"
