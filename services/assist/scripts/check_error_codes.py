"""校验 ASSIST 的 Python 错误码集合是平台错误码枚举的子集。

依据：PDD §6.2「错误码分段」与 services/_common/openapi.yaml 的 ErrorCode 枚举（权威源）。
断言方向是**子集**而非相等——平台枚举覆盖 15 个服务，本服务只登记自己用到的码。
"""

from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
COMMON_OPENAPI = REPO_ROOT / "services" / "_common" / "openapi.yaml"


def platform_error_codes(openapi_path: Path = COMMON_OPENAPI) -> set[int]:
    """从 _common/openapi.yaml 的 components.schemas.ErrorCode.enum 读出平台业务码集合。"""
    import yaml  # 只在脚本内使用，服务运行时不依赖 PyYAML

    document = yaml.safe_load(openapi_path.read_text(encoding="utf-8"))
    enum = document["components"]["schemas"]["ErrorCode"]["enum"]
    return {int(item) for item in enum}


def implemented_error_codes() -> set[int]:
    from assist.core.errors import ERROR_CODES

    return set(ERROR_CODES)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    path = Path(argv[0]) if argv else COMMON_OPENAPI
    if not path.exists():
        print(f"[FAIL] 找不到平台错误码源：{path}", file=sys.stderr)
        return 1
    platform = platform_error_codes(path)
    own = implemented_error_codes()
    missing = sorted(own - platform)
    if missing:
        print(f"[FAIL] 以下业务码不在平台枚举中：{missing}", file=sys.stderr)
        return 1
    print(f"[OK] 本服务 {len(own)} 个业务码均为平台枚举子集（平台共 {len(platform)} 个）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
