"""`POST /aicore/ocr/uploads` 的契约与校验用例（P-42 缺口①）。

契约来源：`docs/openapi.yaml` 的 `/aicore/ocr/uploads`、`OcrUploadRequest`、
`OcrUploadTicket`（期望值**现读**契约，不抄常量）。

本文件只验**签发**这一层：对象键由服务端生成、上传地址是占位 OSS（真实对象存储未接入，
见 `service/ocr_upload.py` 的模块 docstring）。故这里**不**断言「字节真的上传成功」——
那是一句在本机无法证明的话。
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient

from aicore.api.deps import ACCOUNT_ID_HEADER

PROJECT_ROOT = Path(__file__).resolve().parents[2]
OPENAPI = PROJECT_ROOT / "docs" / "openapi.yaml"

ACCOUNT_ID = "acc_upload_owner"
OTHER_ACCOUNT_ID = "acc_upload_other"

#: 对象键形状（`service/ocr_upload.py` 的模块 docstring）：
#: `cert/oss/<YYYY>/<MM>/<docType 小写>/<account 哈希 12 位>/<16 hex>.<ext>`
IMAGE_KEY_PATTERN = re.compile(
    r"^cert/oss/\d{4}/\d{2}/[a-z_]+/[0-9a-f]{12}/[0-9a-f]{16}\.[a-z0-9]{1,10}$"
)


def _openapi_schema(name: str) -> dict[str, Any]:
    """现读 `components.schemas[name]`（契约是唯一权威）。"""
    document = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    return document["components"]["schemas"][name]


def _post(
    client: TestClient,
    *,
    user: str = ACCOUNT_ID,
    file_name: str | None = "license.jpg",
    doc_type: str | None = "BUSINESS_LICENSE",
) -> Any:
    payload: dict[str, Any] = {}
    if file_name is not None:
        payload["fileName"] = file_name
    if doc_type is not None:
        payload["docType"] = doc_type
    return client.post(
        "/aicore/ocr/uploads", json=payload, headers={ACCOUNT_ID_HEADER: user}
    )


def test_ticket_matches_the_contract_shape_and_is_server_generated(
    api_client: TestClient,
) -> None:
    """成功档：`200 + code=0`，`data` 字段集合 == 契约 `OcrUploadTicket.properties`。"""
    response = _post(api_client)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["code"] == 0, body
    data = body["data"]

    contract = _openapi_schema("OcrUploadTicket")
    assert set(data) == set(contract["properties"]), (
        f"data 字段集合与契约 OcrUploadTicket.properties 不一致：{sorted(data)}"
    )
    assert set(contract["required"]) <= set(data), "契约必填字段缺失"
    assert isinstance(data["imageKey"], str) and IMAGE_KEY_PATTERN.match(data["imageKey"]), (
        f"imageKey 不是服务端生成的对象键形状：{data['imageKey']!r}"
    )
    assert data["uploadUrl"].startswith("https://"), data["uploadUrl"]
    assert data["imageKey"] in data["uploadUrl"], "uploadUrl 与本次签发的 imageKey 不对应"
    assert "Expires=" in data["uploadUrl"] and "Signature=" in data["uploadUrl"], (
        f"uploadUrl 不是短时签名 URL 形状：{data['uploadUrl']!r}"
    )


def test_file_name_is_the_only_required_field_and_doc_type_is_optional(
    api_client: TestClient,
) -> None:
    """契约 `required: [fileName]`：只给文件名也能签发（docType 缺省走 general 段）。"""
    response = _post(api_client, doc_type=None)

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert "/general/" in data["imageKey"], data["imageKey"]


def test_object_key_buckets_by_account_without_leaking_the_account_id(
    api_client: TestClient,
) -> None:
    """对象键按账号分桶，但**不含**账号原文（账号只以 sha256 前缀出现）。"""
    first = _post(api_client, user=ACCOUNT_ID).json()["data"]["imageKey"]
    second = _post(api_client, user=OTHER_ACCOUNT_ID).json()["data"]["imageKey"]

    assert ACCOUNT_ID not in first
    assert OTHER_ACCOUNT_ID not in second
    assert first.split("/")[5] != second.split("/")[5], "不同账号应落到不同前缀"


@pytest.mark.parametrize(
    ("file_name", "expected_code"),
    [
        (None, 1001),  # 缺失
        ("", 1003),  # 空白
        ("../etc/passwd", 1003),  # 含路径（合同：不得含路径）
        ("dir/license.jpg", 1003),
        ("dir\\license.jpg", 1003),
        ("x" * 256, 1003),  # 超长
    ],
)
def test_invalid_file_name_is_rejected_with_the_param_code(
    api_client: TestClient, file_name: str | None, expected_code: int
) -> None:
    response = _post(api_client, file_name=file_name)

    assert response.status_code == 400, response.text
    assert response.json()["code"] == expected_code, response.text


def test_invalid_doc_type_is_1003(api_client: TestClient) -> None:
    response = _post(api_client, doc_type="NOT_A_DOC_TYPE")

    assert response.status_code == 400, response.text
    assert response.json()["code"] == 1003, response.text


def test_missing_identity_is_401(api_client: TestClient) -> None:
    response = api_client.post("/aicore/ocr/uploads", json={"fileName": "license.jpg"})

    assert response.status_code == 401, response.text
    assert response.json()["code"] == 2001, response.text
