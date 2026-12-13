"""core.security 单测：身份头解析与角色/内部 Token 校验。"""

from __future__ import annotations

import pytest

from assist.core.errors import Forbidden, Unauthorized
from assist.core.security import (
    IDENTITY_HEADERS,
    INTERNAL_TOKEN_HEADER,
    ROLES,
    Identity,
    identity_from_headers,
    require_internal_token,
    require_role,
)

GOOD_HEADERS = {
    "X-User-Id": "acc_1001",
    "X-User-Role": "consumer",
    "X-User-Mfa": "true",
    "X-User-Jti": "jti-7f3a",
}


def test_identity_parsed_from_identity_headers() -> None:
    identity = identity_from_headers(GOOD_HEADERS)

    assert identity == Identity(
        account_id="acc_1001", role="consumer", mfa=True, jti="jti-7f3a"
    )


def test_header_names_are_case_insensitive() -> None:
    lowered = {name.lower(): value for name, value in GOOD_HEADERS.items()}

    identity = identity_from_headers(lowered)

    assert identity.account_id == "acc_1001"
    assert identity.role == "consumer"


def test_missing_user_id_raises_unauthorized() -> None:
    with pytest.raises(Unauthorized) as excinfo:
        identity_from_headers({"X-User-Role": "consumer"})

    assert excinfo.value.code == 2001


def test_unknown_role_raises_forbidden() -> None:
    with pytest.raises(Forbidden) as excinfo:
        identity_from_headers({"X-User-Id": "acc_1001", "X-User-Role": "admin"})

    assert excinfo.value.code == 2002


@pytest.mark.parametrize(
    ("raw_role", "normalized_role"),
    [
        ("CONSUMER", "consumer"),  # ACC 令牌原样（网关透传的大写）
        ("MERCHANT", "merchant"),
        ("SUPPLIER", "supplier"),
        ("WORKER", "worker"),
        ("REGULATOR", "regulator"),
        ("Merchant", "merchant"),  # 大小写混合
        ("  Regulator  ", "regulator"),  # 带空白
    ],
)
def test_role_case_is_normalized_at_entry_and_passes_whitelist(
    raw_role: str, normalized_role: str
) -> None:
    """P-57：入口把 `X-User-Role` 归一为小写，归一后能过白名单（与直连小写等价）。"""

    identity = identity_from_headers({"X-User-Id": "acc_1001", "X-User-Role": raw_role})

    assert identity.role == normalized_role
    # 归一后与配置里的小写角色白名单等价：不会因为大小写被挡成 2002
    require_role(identity, {normalized_role})


def test_unknown_role_after_normalization_still_forbidden() -> None:
    """P-57 红线：大小写归一不等于放宽白名单，未识别角色仍 2002，不落到 consumer。"""

    for raw_role in ("ADMIN", "Admin", "SUPERUSER", ""):
        with pytest.raises(Forbidden) as excinfo:
            identity_from_headers({"X-User-Id": "acc_1001", "X-User-Role": raw_role})
        assert excinfo.value.code == 2002, raw_role


def test_mfa_defaults_false_and_jti_optional() -> None:
    identity = identity_from_headers(
        {"X-User-Id": "acc_1001", "X-User-Role": "worker", "X-User-Mfa": "0"}
    )

    assert identity.mfa is False
    assert identity.jti is None


def test_require_role_accepts_allowed_role() -> None:
    identity = Identity(account_id="acc_1001", role="merchant", mfa=True, jti=None)

    require_role(identity, {"merchant", "consumer"})


def test_require_role_rejects_unlisted_role() -> None:
    identity = Identity(account_id="acc_1001", role="consumer", mfa=False, jti=None)

    with pytest.raises(Forbidden) as excinfo:
        require_role(identity, ["merchant"])

    assert excinfo.value.code == 2002
    assert excinfo.value.message == "无权限访问该资源"


def test_require_internal_token_accepts_match() -> None:
    require_internal_token({INTERNAL_TOKEN_HEADER: "s3cr3t"}, "s3cr3t")


def test_require_internal_token_rejects_mismatch() -> None:
    with pytest.raises(Unauthorized) as excinfo:
        require_internal_token({INTERNAL_TOKEN_HEADER: "wrong"}, "s3cr3t")

    assert excinfo.value.code == 2001


def test_require_internal_token_rejects_missing_header() -> None:
    with pytest.raises(Unauthorized) as excinfo:
        require_internal_token({}, "s3cr3t")

    assert excinfo.value.code == 2001


def test_require_internal_token_rejects_empty_expected() -> None:
    with pytest.raises(Unauthorized) as excinfo:
        require_internal_token({INTERNAL_TOKEN_HEADER: ""}, "")

    assert excinfo.value.code == 2001


def test_roles_and_header_names_are_frozen_by_contract() -> None:
    assert ROLES == frozenset({"consumer", "merchant", "supplier", "worker", "regulator"})
    assert IDENTITY_HEADERS == ("X-User-Id", "X-User-Role", "X-User-Mfa", "X-User-Jti")
    assert INTERNAL_TOKEN_HEADER == "X-Internal-Token"
