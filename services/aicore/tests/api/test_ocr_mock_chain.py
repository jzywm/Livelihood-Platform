"""08 商户 OCR 本机 mock 闭环的完整链路用例（W154）。

链路：`POST /aicore/ocr/uploads`（签发本机 mock 上传地址）→ multipart 上传带脱敏声明的
真 PNG 到 `/aicore/mock-oss/...` → `POST /aicore/ocr`（202）→ 真执行器驱动真
`OcrTaskHandler`（`source=` 同一个 `MockObjectStore` 实例）→ `GET /aicore/tasks/{taskId}`
为 `SUCCEEDED` 且 `result.fields` 非空。

边界（如实登记）：这是**本机 mock 闭环**，不是真实 OSS、不是真实视觉检测；
`fields` 的值来自 `MockOcrProvider` 的哈希模拟（`mock-ocr-v1`），不是真实识别结果。
"""

from __future__ import annotations

import io
import uuid
from collections.abc import Callable
from datetime import UTC, date, datetime, time
from typing import Any
from urllib.parse import urlsplit

import pytest
from fastapi.testclient import TestClient

from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.core.config import Settings
from aicore.service.desensitize import (
    DECLARATION_KEY,
    DeclaredRegionDetector,
    InProcessImageSink,
)
from aicore.service.mock_object_store import MOCK_OSS_PATH_PREFIX, MockObjectStore
from aicore.service.ocr_service import OcrTaskHandler

ACCOUNT_ID = "acc_ocr_mock_chain"
JULY = datetime(2026, 7, 15, 10, 30, tzinfo=UTC)
TODAY = date(2026, 7, 15)
DOC_TYPE = "BUSINESS_LICENSE"
DECLARATION = "face:2,2,5,5"
BASE_URL = "http://127.0.0.1:8083"


class _FakeClock:
    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


def _handler_now() -> datetime:
    return datetime.combine(TODAY, time.min, tzinfo=UTC)


def _png_with_declared_region(declaration: str) -> bytes:
    from PIL import Image
    from PIL.PngImagePlugin import PngInfo

    image = Image.new("RGB", (20, 20), "white")
    buffer = io.BytesIO()
    pnginfo = PngInfo()
    pnginfo.add_text(DECLARATION_KEY, declaration)
    image.save(buffer, format="PNG", pnginfo=pnginfo)
    return buffer.getvalue()


@pytest.fixture
def clock(api_client: TestClient) -> _FakeClock:
    holder = _FakeClock(JULY)
    api_client.app.dependency_overrides[get_now] = holder
    return holder


@pytest.fixture
def mock_store(api_client: TestClient) -> MockObjectStore:
    """挂到 app.state：uploads 签发与 mock 上传路由读的是**同一个** store 实例。"""
    store = MockObjectStore(base_url=BASE_URL, clock=lambda: JULY)
    api_client.app.state.mock_object_store = store
    return store


@pytest.fixture
def build_handler(
    api_client: TestClient, mock_store: MockObjectStore
) -> Callable[[Any, Any], OcrTaskHandler]:
    """交给 `handler_runner` 的真处理器构造器（`source` 是同一个 store 实例）。"""

    def _build(provider: Any, pool: Any) -> OcrTaskHandler:
        settings: Settings = api_client.app.state.settings
        return OcrTaskHandler(
            factory=api_client.app.state.engine_factory,
            provider=provider,
            source=mock_store,
            detector=DeclaredRegionDetector(),
            sink=InProcessImageSink(),
            cpu_pool=pool,
            settings=settings,
            clock=_handler_now,
        )

    return _build


async def test_uploads_to_mock_store_then_ocr_succeeds_end_to_end(
    api_client: TestClient,
    clock: _FakeClock,
    mock_store: MockObjectStore,
    handler_runner: Any,
    spy_provider: Any,
) -> None:
    # ① 签发：uploadUrl 指向本机 mock 上传端点（同一 store、同一时钟）。
    ticket = api_client.post(
        "/aicore/ocr/uploads",
        json={"fileName": "license.png", "docType": DOC_TYPE},
        headers={ACCOUNT_ID_HEADER: ACCOUNT_ID},
    )
    assert ticket.status_code == 200, ticket.text
    data = ticket.json()["data"]
    image_key = data["imageKey"]
    upload_url = data["uploadUrl"]
    assert upload_url.startswith(f"{BASE_URL}{MOCK_OSS_PATH_PREFIX}/"), upload_url

    parts = urlsplit(upload_url)
    # ② 把带 `aicore_redactions` 声明 PNG 上传到 mock 端点（无 X-User-Id：签名即授权）。
    png = _png_with_declared_region(DECLARATION)
    uploaded = api_client.post(
        f"{parts.path}?{parts.query}",
        files={"file": ("license.png", png, "image/png")},
    )
    assert uploaded.status_code == 200, uploaded.text
    assert uploaded.json() == {"code": 0}
    assert mock_store.fetch(image_key=image_key) == png

    # ③ 提交 OCR 任务（202）。
    submitted = api_client.post(
        "/aicore/ocr",
        json={"imageKey": image_key, "docType": DOC_TYPE},
        headers={
            ACCOUNT_ID_HEADER: ACCOUNT_ID,
            "Idempotency-Key": f"idem-ocr-mock-{uuid.uuid4().hex}",
        },
    )
    assert submitted.status_code == 202, submitted.text
    task_id = submitted.json()["data"]["taskId"]

    # ④ 真执行器驱动真处理器一轮：取图走同一个 MockObjectStore。
    await handler_runner.run_one(now=JULY)
    assert handler_runner.last_error_code is None

    # ⑤ 轮询任务：SUCCEEDED 且 result.fields 非空。
    polled = api_client.get(
        f"/aicore/tasks/{task_id}", headers={ACCOUNT_ID_HEADER: ACCOUNT_ID}
    )
    assert polled.status_code == 200, polled.text
    task = polled.json()["data"]
    assert task["status"] == "SUCCEEDED", task
    result = task["result"]
    assert result is not None, "SUCCEEDED 的任务必须有 result"
    fields = result["fields"]
    assert fields, "fields 不能为空"
    assert all("confidence" in field for field in fields), fields
    # Provider 拿到的是脱敏后的键（不是原图键）：合规红线 D4/R-03。
    assert len(spy_provider.calls) == 1
    assert spy_provider.calls[0]["image_key"] != image_key
    assert spy_provider.calls[0]["doc_type"] == DOC_TYPE
