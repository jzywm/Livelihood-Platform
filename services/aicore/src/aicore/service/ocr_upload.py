"""证照图像直传凭证（`POST /aicore/ocr/uploads`，P-42 缺口①）。

## M1 的诚实形态：对象存储未接入

契约要求返回 `OcrUploadTicket{imageKey, uploadUrl}`，其中 `uploadUrl` 是「短时有效的一次性
签名地址」。**本机没有 MinIO / S3，仓内也没有对象存储依赖**，故 M1 沿用既有
「图像源是进程内替身、真实 OSS 未接入」口径（`main.py` 启动 WARNING + `service/desensitize.py`
的模块登记）：

- `imageKey` 是**服务端生成**的对象键（按 `docType` + 账号归属 + 月份 + 随机段），
  端侧 MUST 原样回传给 `POST /aicore/ocr`；
- `uploadUrl` 指向契约示例里的占位 OSS 域名（`oss.example.com`），带 `Expires` / `Signature`，
  **不能真实上传**。真实直传在本机不可验证，真实 OSS 接入前 MUST NOT 声称「上传已闭环」；
  P-42 的收口判据因此落在「签发字段与契约一致」这件事上，而不是「字节真的到了 OSS」。

**为什么仍要写 `Signature`**：契约的形状是一份**短期签名 URL**，端侧 `uni.uploadFile`
只认这个地址。占位域名 + 过期参数让形状完整可验收；真实接入时只替换
`upload_url_for` 的实现，路由与契约字段都不用动。

## W154：启用本机 mock 对象存储替身时（默认关闭）

当 `AICORE_MOCK_OBJECT_STORE_BASE_URL` 显式设置（见 `core/config.py` 的 fail-closed 校验，
仅非生产、仅 mock 通道、仅 http 回环基址）时，路由器把 `main.py` 创建的唯一
`MockObjectStore` 实例传入 `issue_upload_ticket(mock_store=...)`：

- `uploadUrl` 改为 `http://<回环基址>/aicore/mock-oss/{imageKey}?Expires=...&Signature=...`，
  TTL 仍 600s；`Signature` 改为 `HMAC-SHA256`（进程内随机密钥，见 `service/mock_object_store.py`）；
- `imageKey` 形状、三条校验与 `OcrUploadTicket` 字段**一律不变**；
- 原占位分支（`mock_store is None`）逐字保持原实现与 `_warn_stand_in_once` 告警。

**这是本机 mock 闭环，不是真实 OSS**：真实 OSS 接入前 F4 / G-1 仍开，
启用模式下也 MUST NOT 声称「图像上传已闭环」「真实 OSS 已验证」。

## 三条校验（都在本模块，路由只做收编）

1. **`fileName` 必填**（契约 `required: [fileName]`）：缺失 → `1001`；
2. **不得含路径**（契约逐字「仅用于生成对象键与扩展名，不得含路径」）：
   含 `/` 或 `\\` → `1003`。**不做「先清洗再放行」**——静默清洗会把一次越界输入
   变成一次看似成功的签发，调用方永远不知道自己的输入被改写；
3. **`docType` 可选，给了就必须是枚举值**（非法 → `1003`）：取值域复用
   `api/ocr.py` 的 `DocType` 单点定义，本模块不另抄一份字符串清单。
   为了让 service 不反向依赖 api，枚举取值域以**调用方传入的字符串**为准，
   由路由先用 `DocType(...)` 校验；本模块只把它拼进对象键。

## 对象键的形状（不新增契约字段，只是 `imageKey: string` 的取值约定）

`cert/oss/<YYYY>/<MM>/<docType 小写>/<account sha256 前 12 位>/<16 hex>.<ext>`

账号只以**哈希前缀**出现：`account_id` 来自网关头，直接拼进对象键会把账号暴露给
对象存储与前端；哈希前缀足以分桶，又不构成 PII 外泄。
"""

from __future__ import annotations

import hashlib
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import lru_cache

from aicore.core.errors import PARAM_MISSING_CODE, PARAM_VALUE_CODE, ParamError
from aicore.service.mock_object_store import MockObjectStore

#: 业务日志器（stdlib；被 root 上的 JSON 处理器收编）。
_logger = logging.getLogger(__name__)

#: 契约 `OcrUploadRequest.fileName` 的 `maxLength`（`openapi.yaml` 的组件定义）。
MAX_FILE_NAME_LENGTH = 255

#: 占位对象存储域名（契约 `OcrUploadTicket.uploadUrl` 的 example 同款）。
#: **真实 OSS 未接入**：这里不是可上传地址，见模块 docstring。
PLACEHOLDER_OSS_BASE = "https://oss.example.com"

#: 签名 URL 的有效期（秒）：「短时有效」的落地值；真实 OSS 接入时由签发 SDK 决定。
UPLOAD_URL_TTL_SECONDS = 600

#: 扩展名白名单：只允许字母/数字，长度 1~10。其余一律回落 `jpg`。
#: **不信任用户扩展名**：`fileName` 是不可信输入，扩展名会拼进对象键。
_EXTENSION_RE = re.compile(r"[A-Za-z0-9]{1,10}")

#: 路径分隔符（Windows 反斜杠与 POSIX 斜杠都算）。
_PATH_SEPARATOR_RE = re.compile(r"[\\/]")


@dataclass(frozen=True, slots=True)
class UploadTicket:
    """签发结果（service → api 的 DTO；形状逐字对应契约 `OcrUploadTicket`）。"""

    image_key: str
    upload_url: str


def validate_file_name(file_name: str | None) -> str:
    """校验并返回 `fileName`（去首尾空白后）。缺失 → `1001`，含路径/超长 → `1003`。"""
    if file_name is None:
        raise ParamError("缺少必填字段 fileName（待上传证照图像的文件名）", code=PARAM_MISSING_CODE)
    cleaned = file_name.strip()
    if cleaned == "":
        raise ParamError("fileName 不能为空白（仅用于生成对象键与扩展名）", code=PARAM_VALUE_CODE)
    if _PATH_SEPARATOR_RE.search(cleaned):
        raise ParamError(
            "fileName 不得包含路径分隔符（契约 OcrUploadRequest.fileName：不得含路径）",
            code=PARAM_VALUE_CODE,
        )
    if len(cleaned) > MAX_FILE_NAME_LENGTH:
        raise ParamError(
            f"fileName 超过长度上限 {MAX_FILE_NAME_LENGTH}（契约 OcrUploadRequest.fileName）",
            code=PARAM_VALUE_CODE,
        )
    return cleaned


def issue_upload_ticket(
    *,
    account_id: str,
    file_name: str,
    doc_type: str | None,
    now: datetime,
    mock_store: MockObjectStore | None = None,
) -> UploadTicket:
    """签发一次直传凭证（纯函数：不读时钟、不访问存储、无副作用）。

    `mock_store is None`（默认）：原占位实现（`https://oss.example.com`）与占位告警不动。
    传入 `MockObjectStore`（W154 启用分支）：`uploadUrl` 指向本机 mock 端点、签名改 HMAC。
    """
    at = now if now.tzinfo is not None else now.replace(tzinfo=UTC)
    at = at.astimezone(UTC)
    image_key = _image_key(account_id=account_id, file_name=file_name, doc_type=doc_type, at=at)
    if mock_store is not None:
        _warn_mock_store_once()
        return UploadTicket(
            image_key=image_key,
            upload_url=mock_store.issue_url(image_key=image_key, at=at),
        )
    _warn_stand_in_once()
    return UploadTicket(image_key=image_key, upload_url=_upload_url(image_key, at=at))


def _image_key(*, account_id: str, file_name: str, doc_type: str | None, at: datetime) -> str:
    """生成对象键（形状见模块 docstring）。"""
    account_bucket = hashlib.sha256(account_id.encode("utf-8")).hexdigest()[:12]
    type_segment = (doc_type or "GENERAL").lower()
    return (
        f"cert/oss/{at.year:04d}/{at.month:02d}/{type_segment}/"
        f"{account_bucket}/{uuid.uuid4().hex[:16]}.{_extension_of(file_name)}"
    )


def _extension_of(file_name: str) -> str:
    """取扩展名（不含点）；没有/非法一律 `jpg`。"""
    dot = file_name.rfind(".")
    if dot < 0 or dot == len(file_name) - 1:
        return "jpg"
    candidate = file_name[dot + 1 :]
    return candidate.lower() if _EXTENSION_RE.fullmatch(candidate) else "jpg"


def _upload_url(image_key: str, *, at: datetime) -> str:
    """占位签名 URL（真实 OSS 未接入；见模块 docstring）。"""
    expires = int(at.timestamp()) + UPLOAD_URL_TTL_SECONDS
    signature = hashlib.sha256(f"{image_key}\x00{expires}".encode()).hexdigest()[:32]
    return f"{PLACEHOLDER_OSS_BASE}/{image_key}?Expires={expires}&Signature={signature}"


@lru_cache(maxsize=1)
def _warn_stand_in_once() -> None:
    """**只警告一次**：真实对象存储未接入是部署形态，不是偶发故障。

    与 `main.py` 启动时那条 WARNING 同一取向（裁定 R27「静默不可接受」）：
    签发成功**不等于**图像真的能上传。按进程只打一次，避免每次签发刷屏。
    """
    _logger.warning(
        "证照直传凭证的对象存储是**占位实现**（真实 OSS 未接入）：返回的 uploadUrl 指向 "
        "%s，只能用于契约联调、不能真实上传；在真实 OSS 接入前 MUST NOT 声称"
        "「图像上传已闭环」（台账 F4 / P-42 缺口①）",
        PLACEHOLDER_OSS_BASE,
    )


@lru_cache(maxsize=1)
def _warn_mock_store_once() -> None:
    """启用 mock 对象存储替身时**只警告一次**：mock 闭环不是真实 OSS。

    与 `_warn_stand_in_once` 同一取向（裁定 R27「静默不可接受」）：签发地址变成
    可真实上传的本机地址，不等于真实 OSS 已接入。按进程只打一次，避免每次签发刷屏。
    """
    _logger.warning(
        "证照直传启用的是**本机 mock 对象存储替身**（仅回环可达、单进程、重启即丢）："
        "这是 mock 闭环、**不是真实 OSS**，uploadUrl 只是本机占位上传地址；"
        "真实 OSS 接入前 F4 / G-1 仍开（MUST NOT 声称「图像上传已闭环」"
        "或「真实 OSS 已验证」）"
    )
