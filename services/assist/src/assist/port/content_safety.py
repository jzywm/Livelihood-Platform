"""外部内容安全通道端口（design G14）。

本服务的内容安全是双闸：本地词表始终生效，外部通道**可注入、默认关**。端口只约定
一个最小能力，真实实现（第三方内容安全 SDK / 内部审核服务）由部署装配，服务内不绑定
具体厂商。

故障语义由调用方（`assist.core.content_safety.ContentSafety.check`）兜底：实现方抛异常
不会阻断普通问答，只会降级为仅本地词表。
"""

from __future__ import annotations

from typing import Protocol


class ContentSafetyPort(Protocol):
    """返回 True 表示命中违规；无命中返回 False。"""

    async def check(self, text: str) -> bool: ...
