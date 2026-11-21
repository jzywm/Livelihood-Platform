"""任务 1.2 验收：Python 错误码集合必须是平台枚举的子集。"""

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _load_script():
    path = ROOT / "scripts" / "check_error_codes.py"
    spec = importlib.util.spec_from_file_location("check_error_codes", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def test_script_exit_code_is_zero():
    assert _load_script().main([]) == 0


def test_every_implemented_code_exists_in_platform_enum():
    module = _load_script()
    platform = module.platform_error_codes()
    own = module.implemented_error_codes()
    assert own, "本服务至少应登记自己的业务码"
    assert own <= platform, f"未登记的平台码：{sorted(own - platform)}"
    assert 0 in platform and 2004 in platform, "平台枚举应含 0 与 2004"


def test_unknown_code_is_reported(monkeypatch):
    module = _load_script()
    monkeypatch.setattr(module, "implemented_error_codes", lambda: {9999})
    assert module.main([]) == 1
