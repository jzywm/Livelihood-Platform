"""本地 mock 对象存储替身（W154 / 08 商户 OCR mock 闭环，默认关闭）。

## 这是什么，不是什么

- **是**：一个**进程内**的可写图像源替身——接收 `POST /aicore/mock-oss/{imageKey:path}`
  上传的字节（`put`），并实现 `ImageSource.fetch` 供 OCR 任务处理器取原图；
  上传字节进入的实例与任务取图读取的实例**必须是同一个对象**（由 `main.py` 保证）。
- **不是**：真实 OSS / MinIO / S3。真实对象存储接入前台账 **F4 / G-1 仍开**；
  本替身只在**本机**、**单进程**、**默认关闭**（`AICORE_MOCK_OBJECT_STORE_BASE_URL`）下启用，
  仅用于把本机 mock 闭环（uploads 签发 → mock 上传 → `/aicore/ocr` → SUCCEEDED → fields）
  走通，MUST NOT 声称「真实 OSS 已验证」「图像上传已闭环」。

## 硬边界（PLAN A-2 / A-3）

1. **不落盘、不写库、不写文件**：全部字节只在本进程的内存 dict 里；进程重启即丢，
   已签发的 uploadUrl 随之全部失效（`Expires` 也仍在生效）。
2. **签名密钥进程内随机生成**（`secrets.token_bytes(32)`）：不写入仓库、不写配置、
   不落盘、不打印；重启即换密钥。
3. **HMAC-SHA256 + `hmac.compare_digest`**：
   `Signature = HMAC(secret, imageKey + "\\x00" + Expires)`，十六进制小写全长 64 位；
   校验恒定时间比较。
4. **对象键形态校验**：`cert/oss/<YYYY>/<MM>/<docType 小写>/<账号 sha256 前 12 位>/<16 hex>.<ext>`
   （与 `service/ocr_upload.py::_image_key` 同一形状），禁止 `..`、反斜杠、空段。
5. **大小上限** `MAX_IMAGE_BYTES = 10 MiB`（路由层超限返回 413；store 层再兜一道）。
6. **日志不打印字节、不打印签名、不打印完整 URL、不打印密钥**；取图失败只记固定 reason。

## 过期与签发窗口

`Expires` 是 epoch 秒。有效条件：`now <= Expires <= now + 600`（`MAX_SIGNED_URL_WINDOW_SECONDS`）——
既要求未过期，也要求不超过签发时的 600s 窗口（防止把 `Expires` 改到很远的将来）。
签名不匹配与已过期在路由层统一返回 403，不泄露差异。存储条目按 `Expires` 惰性清理：
`Expires < now` 的条目在每次 `put` / `fetch` / `purge_expired` 时被移除。
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import secrets
import threading
from collections.abc import Callable
from datetime import UTC, datetime

from aicore.core.errors import ChannelFailureError

#: 业务日志器（stdlib；被 root 上的 JSON 处理器收编）。
_logger = logging.getLogger(__name__)

#: 单张图像字节上限（10 MiB）。超过由上传路由返回 413，store 层同样拒绝。
MAX_IMAGE_BYTES = 10 * 1024 * 1024

#: 签名 URL 的最大有效窗口（秒）：与 `ocr_upload.UPLOAD_URL_TTL_SECONDS` 同值（600s）。
#: 校验要求 `Expires <= now + 600`，防止被篡改成很远的将来。
MAX_SIGNED_URL_WINDOW_SECONDS = 600

#: 对象键形状（与 `ocr_upload._image_key` 生成的形状逐段一致；整串匹配）。
IMAGE_KEY_PATTERN = (
    r"cert/oss/\d{4}/\d{2}/[a-z_]+/[0-9a-f]{12}/[0-9a-f]{16}\.[a-z0-9]{1,10}"
)
IMAGE_KEY_RE = re.compile(IMAGE_KEY_PATTERN)

#: 对象键最大长度（防止超长路径占用内存/日志；正常签发约 90 字符）。
_MAX_IMAGE_KEY_LENGTH = 255

#: mock 上传端点的路径前缀（签发 uploadUrl 用；路由模块拼在同一处定义上）。
MOCK_OSS_PATH_PREFIX = "/aicore/mock-oss"


def is_valid_image_key(image_key: str) -> bool:
    """对象键形态校验：必须匹配生成形状，且不含 `..` / 反斜杠 / 空段。

    这几条在正则里已基本被约束，但**显式再判一次**是刻意的：正则将来若被放宽，
    路径穿越仍必须被挡住（fail-closed，不靠单一判据）。
    """
    if not isinstance(image_key, str) or len(image_key) > _MAX_IMAGE_KEY_LENGTH:
        return False
    if not IMAGE_KEY_RE.fullmatch(image_key):
        return False
    if ".." in image_key or "\\" in image_key:
        return False
    return all(segment != "" for segment in image_key.split("/"))


def _now_epoch(now: datetime) -> int:
    """把时钟值归一成 epoch 秒（naive 按 UTC 解释，与 `ocr_upload` 同一口径）。"""
    at = now if now.tzinfo is not None else now.replace(tzinfo=UTC)
    return int(at.astimezone(UTC).timestamp())


class MockObjectStore:
    """进程内 mock 对象存储：既是可写的上传落点，也是 OCR 的 `ImageSource`。

    **线程安全**：上传路由在线程池里读表单/写字节，任务执行器在自己的线程池里 `fetch`，
    故内部 dict 由一把 `threading.Lock` 保护。
    """

    __slots__ = ("_base_url", "_clock", "_entries", "_lock", "_secret")

    def __init__(
        self,
        *,
        base_url: str,
        clock: Callable[[], datetime] | None = None,
        secret: bytes | None = None,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._clock = clock or (lambda: datetime.now(UTC))
        # 进程内随机密钥：不落盘、不写配置、不打印。测试可显式传入固定 secret。
        self._secret = secret if secret is not None else secrets.token_bytes(32)
        self._entries: dict[str, tuple[bytes, int]] = {}
        self._lock = threading.Lock()

    @property
    def base_url(self) -> str:
        """mock 站点的基址（不含末尾斜杠；由配置校验保证是 http 回环地址）。"""
        return self._base_url

    def _now_ts(self) -> int:
        return _now_epoch(self._clock())

    # ---- 签名 ----

    def _signature_hex(self, *, image_key: str, expires: int) -> str:
        message = f"{image_key}\x00{expires}".encode()
        return hmac.new(self._secret, message, hashlib.sha256).hexdigest()

    def sign(self, *, image_key: str, expires: int) -> str:
        """对 `imageKey` + `Expires` 计算 HMAC-SHA256（小写十六进制，64 位）。"""
        return self._signature_hex(image_key=image_key, expires=expires)

    def verify(self, *, image_key: str, expires: int, signature: str) -> bool:
        """恒定时间校验签名；`signature` 非字符串/长度不符一律 False。"""
        if not isinstance(signature, str):
            return False
        expected = self._signature_hex(image_key=image_key, expires=expires)
        return hmac.compare_digest(expected, signature)

    @staticmethod
    def is_within_window(*, expires: int, now_ts: int) -> bool:
        """`Expires` 必须未过期且不超过 `now + 600s` 的签发窗口。"""
        return now_ts <= expires <= now_ts + MAX_SIGNED_URL_WINDOW_SECONDS

    def issue_url(self, *, image_key: str, at: datetime) -> str:
        """签发 mock 上传地址：`{base_url}/aicore/mock-oss/{imageKey}?Expires&Signature`。"""
        expires = _now_epoch(at) + MAX_SIGNED_URL_WINDOW_SECONDS
        signature = self.sign(image_key=image_key, expires=expires)
        return (
            f"{self._base_url}{MOCK_OSS_PATH_PREFIX}/{image_key}"
            f"?Expires={expires}&Signature={signature}"
        )

    # ---- 存储 ----

    def put(self, *, image_key: str, image: bytes, expires_at: int) -> None:
        """写入一张原图（覆盖同键旧值）；超限或空键直接拒绝（ValueError，不静默）。"""
        if not isinstance(image, bytes):
            raise ValueError("mock 对象存储替身只接收 bytes 图像")
        if len(image) > MAX_IMAGE_BYTES:
            raise ValueError(f"图像超过上限 {MAX_IMAGE_BYTES} 字节")
        if not is_valid_image_key(image_key):
            raise ValueError("对象键形状非法")
        with self._lock:
            self._purge_locked(now_ts=self._now_ts())
            self._entries[image_key] = (image, expires_at)

    def fetch(self, *, image_key: str) -> bytes:
        """取回原图（`ImageSource.fetch`）；缺失或已过期 ⇒ `4003 / image-source-missing`。

        **不打印 `image_key` 与图像字节**（合规红线，与 `desensitize._fail` 同向）。
        已过期条目按 `Expires` 惰性清理，过期后取图与从未上传对外不可区分。
        """
        with self._lock:
            self._purge_locked(now_ts=self._now_ts())
            entry = self._entries.get(image_key)
        if entry is None:
            reason = "image-source-missing"
            _logger.error(
                "mock 对象存储替身取图失败，拒绝外发（reason=%s）",
                reason,
                extra={"reason": reason},
            )
            raise ChannelFailureError(reason=reason)
        return entry[0]

    def purge_expired(self, *, now_ts: int | None = None) -> int:
        """清理 `Expires < now` 的条目，返回清理数量（测试可用显式 `now_ts`）。"""
        with self._lock:
            return self._purge_locked(
                now_ts=self._now_ts() if now_ts is None else now_ts
            )

    def _purge_locked(self, *, now_ts: int) -> int:
        """在持有锁的前提下清理过期条目（`Expires < now` 才算过期）。"""
        stale = [key for key, (_, expires_at) in self._entries.items() if expires_at < now_ts]
        for key in stale:
            del self._entries[key]
        return len(stale)
