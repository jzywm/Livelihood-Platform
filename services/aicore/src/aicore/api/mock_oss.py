"""本机 mock 对象存储上传端点（W154 / 08 商户 OCR mock 闭环，**非产品契约**）。

## 端点

`POST /aicore/mock-oss/{imageKey:path}?Expires=...&Signature=...`，`multipart/form-data`
的 `file` 字段。**不写入 `docs/openapi.yaml`、不进产品契约**（`include_in_schema=False`），
`/aicore/ocr/uploads` 与 `/aicore/ocr` 的对外契约不变。

## 校验顺序（PLAN A-3，逐条 fail-closed）

1. `Expires` 在签发窗口内（`now <= Expires <= now + 600s`）；
2. `Signature` 用 HMAC-SHA256 + `compare_digest` 匹配；
   **（1)(2) 任一不满足统一 403**，不泄露是过期、签名错还是 key 错；
3. `imageKey` 形状合法（`cert/oss/...`，禁 `..` / 反斜杠 / 空段）→ 不合法 400；
4. 文件大小 ≤ 10 MiB → 超限 413；
5. `file` 缺失或不是文件字段 → 422（FastAPI 表单校验路径，平台信封）。

成功 200（`{"code": 0}`），字节写入**进程内** `MockObjectStore`（不落盘/不写库/不写文件）。

## 授权与 CORS 边界

- **不要求 `X-User-Id`、不查 JWT**：签名即授权（语义对齐 OSS 直传）。JWT 与限流只在网关的
  uploads 签发与 OCR 提交路径上，本端点没有放开任何网关侧限制。
- **scoped CORS**：只对 `/aicore/mock-oss/` 前缀生效（`MockOssCorsMiddleware`），
  允许来源精确为 H5（`http://127.0.0.1:5173`、`http://localhost:5173`）、
  PC（`http://127.0.0.1:5174`、`http://localhost:5174`）与
  Electron 打包承载（`http://127.0.0.1:17321`、`http://localhost:17321`）共 6 个 origin，
  方法 `POST, OPTIONS`，
  请求头只放行 `Content-Type`；`allow_credentials=false`；**不得 `*`**，**不得放行 `X-User-Id`**。
  `create_app` **不加全局 `CORSMiddleware`**：其他路径（`/health`、`/aicore/ocr` 等）不出现
  任何 `Access-Control-Allow-*` 头。
- 日志只记 `imageKey`（其账号段是 sha256 前 12 位，非账号明文；形状非法时只记 `<invalid>`）
  与结果码；**不打印字节、签名、完整 URL 或密钥**。
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Annotated, Final

from fastapi import APIRouter, Depends, File, Path, Request, UploadFile
from fastapi.responses import JSONResponse, Response
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from aicore.api.deps import get_now
from aicore.core.errors import PARAM_VALUE_CODE, ForbiddenError, NotFoundError, ParamError
from aicore.service.mock_object_store import (
    MAX_IMAGE_BYTES,
    MOCK_OSS_PATH_PREFIX,
    is_valid_image_key,
)

#: 业务日志器（stdlib；被 root 上的 JSON 处理器收编）。
_logger = logging.getLogger(__name__)

router = APIRouter()

#: scoped CORS：允许的本机 origin（H5 5173 / PC 5174 / Electron 17321，
#: 各 127.0.0.1 与 localhost 两个，精确匹配，不做通配/后缀匹配）。
ALLOWED_ORIGINS: Final[frozenset[str]] = frozenset(
    {
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:5174",
        "http://localhost:5174",
        "http://127.0.0.1:17321",
        "http://localhost:17321",
    }
)
#: scoped CORS：允许的方法（只读用不到；上传只有 POST 与预检 OPTIONS）。
ALLOWED_METHODS: Final[frozenset[str]] = frozenset({"POST", "OPTIONS"})
#: 预检响应里 `Access-Control-Allow-Methods` 的固定取值。
ALLOWED_METHODS_HEADER: Final = "POST, OPTIONS"
#: scoped CORS：允许的请求头（实际预检最小放行；H5 上传未传自定义头）。
ALLOWED_HEADERS: Final[tuple[str, ...]] = ("Content-Type",)

#: 路径前缀（含末尾斜杠）：中间件只对以此为前缀的路径生效。
_CORS_PATH_PREFIX: Final = MOCK_OSS_PATH_PREFIX + "/"

#: 路由路径（`imageKey` 含 `/`，故用 `:path` 转换器）。
_POST_PATH: Final = MOCK_OSS_PATH_PREFIX + "/{imageKey:path}"


class _ImageTooLargeError(ParamError):
    """上传文件超过 `MAX_IMAGE_BYTES`（业务码 `1003`、HTTP **413**，本端点专用）。"""

    code = PARAM_VALUE_CODE
    http_status = 413

    def __init__(self) -> None:
        super().__init__(f"图像大小超过上限 {MAX_IMAGE_BYTES} 字节（10 MiB）")


def _forbidden() -> ForbiddenError:
    """统一的 403：过期、签名不匹配、资源不存在都用同一条文案（不泄露差异）。"""
    return ForbiddenError("上传签名无效或已过期")


def _parse_signed_params(request: Request) -> tuple[int, str]:
    """从查询串解析 `Expires`（十进制整数）与 `Signature`；缺失/畸形统一 403。"""
    expires_raw = request.query_params.get("Expires")
    signature = request.query_params.get("Signature")
    if expires_raw is None or signature is None:
        raise _forbidden()
    if not (expires_raw.isascii() and expires_raw.isdigit() and len(expires_raw) <= 12):
        raise _forbidden()
    return int(expires_raw), signature


def _loggable_key(image_key: str) -> str:
    """日志里可打印的 key：形状合法才打印（账号段是哈希前缀），否则固定占位。"""
    return image_key if is_valid_image_key(image_key) else "<invalid>"


@router.post(_POST_PATH, include_in_schema=False)
async def upload_mock_object(
    request: Request,
    image_key: Annotated[str, Path(alias="imageKey")],
    file: Annotated[UploadFile, File(...)],
    now: Annotated[datetime, Depends(get_now)],
) -> JSONResponse:
    """接收一张图像写入进程内 mock 对象存储（签名即授权，不读 `X-User-Id`）。"""
    store = getattr(request.app.state, "mock_object_store", None)
    if store is None:
        # fail-closed：未启用时不暴露端点存在（404），也不接受任何字节。
        _logger.info("mock 上传被拒（result=404）：mock 对象存储替身未启用")
        raise NotFoundError("mock 对象存储替身未启用")

    expires, signature = _parse_signed_params(request)
    now_ts = int(now.astimezone(UTC).timestamp())
    # 校验 ① 过期/窗口 ② 签名：两者任一失败统一 403，文案与响应相同。
    if not store.is_within_window(expires=expires, now_ts=now_ts) or not store.verify(
        image_key=image_key, expires=expires, signature=signature
    ):
        _logger.info(
            "mock 上传被拒（result=403，imageKey=%s）：签名无效、已过期或超出签发窗口",
            _loggable_key(image_key),
        )
        raise _forbidden()

    # 校验 ③ 对象键形状（签名已通过，只有签发方能走到这里）。
    if not is_valid_image_key(image_key):
        _logger.info("mock 上传被拒（result=400）：对象键形状非法")
        raise ParamError("对象键形状非法（须符合 cert/oss/... 形状）", code=PARAM_VALUE_CODE)

    # 校验 ④ 大小：最多读 MAX+1 字节，超限 413（内存有界）。
    image = await file.read(MAX_IMAGE_BYTES + 1)
    if len(image) > MAX_IMAGE_BYTES:
        _logger.info("mock 上传被拒（result=413，imageKey=%s）：超过大小上限", image_key)
        raise _ImageTooLargeError()

    # 写入同一实例（main.py 注入的 store 即 OCR 任务处理器的 ImageSource）。
    store.put(image_key=image_key, image=image, expires_at=expires)
    _logger.info("mock 上传成功（result=200，imageKey=%s）", image_key)
    return JSONResponse(status_code=200, content={"code": 0})


# ---------------------------------------------------------------------------
# scoped CORS（纯 ASGI 中间件，只作用于 `/aicore/mock-oss/` 前缀）
#
# 为什么不用 `CORSMiddleware`：Starlette 的 `CORSMiddleware` 挂在 app 上就是**全局**的；
# 而这里的允许来源与头只应属于 mock 上传路径。`/health`、`/aicore/ocr` 等任何其他路径
# 不得出现 `Access-Control-Allow-*`。
#
# 为什么不用路由内加头：403/413/422 是异常处理器生成的响应，路由里拿不到它们；
# 用中间件包住响应才能让**成功与失败**都带上同一套白名单头。
# ---------------------------------------------------------------------------


def _scope_header(scope: Scope, name: bytes) -> str | None:
    """从 ASGI scope 取第一个同名请求头（latin-1 解码）。"""
    raw_headers: list[tuple[bytes, bytes]] = scope.get("headers", [])
    for header_name, header_value in raw_headers:
        if header_name == name:
            return header_value.decode("latin-1")
    return None


def _apply_cors_headers(headers: MutableHeaders, origin: str | None) -> None:
    """只有白名单 origin 才加 ACAO；只要带 Origin 就加 `Vary: Origin`。"""
    if origin is not None:
        headers.append("vary", "Origin")
    if origin in ALLOWED_ORIGINS:
        headers["access-control-allow-origin"] = origin
        # allow_credentials=false：明确**不**加 Access-Control-Allow-Credentials。


class MockOssCorsMiddleware:
    """仅对 mock 上传前缀生效的 scoped CORS（`allow_credentials=false`，无 `*`）。

    行为：
    - 白名单 origin 的实际请求：响应追加 `Access-Control-Allow-Origin: <origin>` 与
      `Vary: Origin`（成功与错误响应都加）；
    - 白名单 origin 且 `Access-Control-Request-Method` ∈ {POST, OPTIONS} 的预检：
      204 + `Access-Control-Allow-Origin` / `Access-Control-Allow-Methods: POST, OPTIONS` /
      `Access-Control-Allow-Headers: Content-Type` / `Vary: Origin`；
    - 其他 origin 或非允许方法的预检：400，且**不带任何 ACAO**；
    - 非 mock 前缀的请求：原样透传（不读不写任何 CORS 头）。
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith(_CORS_PATH_PREFIX):
            await self.app(scope, receive, send)
            return
        origin = _scope_header(scope, b"origin")
        if scope.get("method") == "OPTIONS":
            await self._preflight(scope, send, origin)
            return

        async def send_with_cors(message: Message) -> None:
            if message["type"] == "http.response.start":
                _apply_cors_headers(MutableHeaders(scope=message), origin)
            await send(message)

        await self.app(scope, receive, send_with_cors)

    async def _preflight(self, scope: Scope, send: Send, origin: str | None) -> None:
        requested_method = (_scope_header(scope, b"access-control-request-method") or "").upper()
        if origin not in ALLOWED_ORIGINS or requested_method not in ALLOWED_METHODS:
            response = Response(status_code=400)
            await response(scope, _discard, send)
            return
        response = Response(
            status_code=204,
            headers={
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Allow-Methods": ALLOWED_METHODS_HEADER,
                "Access-Control-Allow-Headers": ", ".join(ALLOWED_HEADERS),
                "Vary": "Origin",
            },
        )
        await response(scope, _discard, send)


async def _discard() -> Message:  # pragma: no cover - 仅满足 ASGI 签名
    """预检响应不需要读请求体；给 `Response.__call__` 一个不阻塞的 receive。"""
    return {"type": "http.disconnect"}
