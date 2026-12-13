"""身份头解析与越权校验：网关下发的 `X-User-*` 可信，服务内仍按角色收口。

入口由网关剥离客户端伪造的身份头（tasks 5.3），本模块只负责把可信头解析成
`Identity` 并给出统一的 2001/2002 拒绝口径。
"""

from __future__ import annotations

import hmac
from dataclasses import dataclass
from typing import Iterable, Mapping

from assist.core.errors import Forbidden, Unauthorized

#: 五个登录角色（快捷卡与推荐按角色下发）
ROLES = frozenset({"consumer", "merchant", "supplier", "worker", "regulator"})

IDENTITY_HEADERS = ("X-User-Id", "X-User-Role", "X-User-Mfa", "X-User-Jti")
INTERNAL_TOKEN_HEADER = "X-Internal-Token"

_MFA_TRUE = frozenset({"1", "true", "yes", "on"})
_USER_ID = IDENTITY_HEADERS[0].lower()
_USER_ROLE = IDENTITY_HEADERS[1].lower()
_USER_MFA = IDENTITY_HEADERS[2].lower()
_USER_JTI = IDENTITY_HEADERS[3].lower()
_INTERNAL_TOKEN = INTERNAL_TOKEN_HEADER.lower()


@dataclass(frozen=True)
class Identity:
    """调用方身份：由网关转发的四个身份头解析而来。"""

    account_id: str
    role: str
    mfa: bool
    jti: str | None


def _normalized(headers: Mapping[str, str]) -> dict[str, str]:
    """头名统一小写并去空白：不同客户端的大小写写法都要识别。"""

    return {str(name).lower(): str(value).strip() for name, value in headers.items()}


def identity_from_headers(headers: Mapping[str, str]) -> Identity:
    """解析身份头：缺 `X-User-Id` → 2001，角色不在 `ROLES` → 2002。

    角色头在此**入口**统一归一为小写（P-57，口径 `口径 P-57`）：ACC 令牌里的角色是六方
    枚举的大写形态，网关原样转发，而服务内白名单是小写码表。
    归一放在本入口一处，网关不改、端侧也不做大小写转换；白名单本身不放宽，归一后仍
    不认识的取值照样 2002（**不**当成 `consumer` 放行）。
    """

    normalized = _normalized(headers)
    account_id = normalized.get(_USER_ID, "")
    if not account_id:
        raise Unauthorized("缺少身份头 X-User-Id")
    # _normalized 已去空白，这里再 strip() 一次并把大小写归一，保证只按小写码表比对
    role = normalized.get(_USER_ROLE, "").strip().lower()
    if role not in ROLES:
        raise Forbidden("角色不在允许范围内")
    return Identity(
        account_id=account_id,
        role=role,
        mfa=normalized.get(_USER_MFA, "").lower() in _MFA_TRUE,
        jti=normalized.get(_USER_JTI) or None,
    )


def require_role(identity: Identity, allowed: Iterable[str]) -> None:
    """角色白名单校验：不满足 → 2002。"""

    if identity.role not in set(allowed):
        raise Forbidden("无权限访问该资源")


def require_internal_token(headers: Mapping[str, str], expected: str) -> None:
    """内部接口校验：未配置或与 `X-Internal-Token` 不一致 → 2001。"""

    provided = _normalized(headers).get(_INTERNAL_TOKEN, "")
    if not expected or not provided:
        raise Unauthorized("内部调用凭证无效")
    if not hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
        raise Unauthorized("内部调用凭证无效")
