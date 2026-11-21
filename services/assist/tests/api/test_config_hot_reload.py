"""任务 1.4 验收：改配置不重启即生效（配置源 → ConfigStore.reload → 重建派生组件）。"""

import json

from fastapi.testclient import TestClient

from assist.core.config_source import FileConfigSource
from assist.main import create_app

from tests.api.conftest import build_ctx

HEADERS = {"X-User-Id": "u-2002", "X-User-Role": "consumer", "X-User-Mfa": "false"}

SRC_ONE = [
    {
        "key": "secret_one",
        "question_pattern": ["暗号一"],
        "answer": "答案一（以页面为准）",
        "roles": ["consumer"],
        "source": "PDD §5.7",
    }
]
SRC_TWO = SRC_ONE + [
    {
        "key": "secret_two",
        "question_pattern": ["暗号二"],
        "answer": "答案二（以页面为准）",
        "roles": ["consumer"],
        "source": "PDD §5.7.1",
    }
]


def _write(path, rows):
    path.write_text(json.dumps({"assist.faq.rules": rows}, ensure_ascii=False), encoding="utf-8")


def test_new_faq_rule_takes_effect_without_restart(tmp_path):
    config_file = tmp_path / "assist.json"
    _write(config_file, SRC_ONE)

    ctx = build_ctx(config_source=FileConfigSource(config_file))
    client = TestClient(create_app(ctx))

    first = client.post("/assist/chat", json={"message": "暗号一是什么"}, headers=HEADERS).json()
    assert first["data"]["intentType"] == "FAQ"
    assert first["data"]["reply"] == "答案一（以页面为准）"

    # 运营侧下发新版本配置（同一个进程、同一个 app 实例，不重启）
    _write(config_file, SRC_TWO)
    changes = ctx.watcher.apply()
    assert [c["key"] for c in changes] == ["assist.faq.rules"]
    assert changes[0]["at"].endswith("Z")

    second = client.post("/assist/chat", json={"message": "暗号二是什么"}, headers=HEADERS).json()
    assert second["data"]["intentType"] == "FAQ"
    assert second["data"]["reply"] == "答案二（以页面为准）"
    assert ctx.llm.calls == 0, "FAQ 命中不应触达 LLM"


def test_reload_without_change_records_nothing(tmp_path):
    config_file = tmp_path / "assist.json"
    _write(config_file, SRC_ONE)
    ctx = build_ctx(config_source=FileConfigSource(config_file))
    assert ctx.watcher.apply() == [], "同值下发不应产生变更留痕"


def test_broken_config_file_keeps_previous_version(tmp_path):
    config_file = tmp_path / "assist.json"
    _write(config_file, SRC_ONE)
    ctx = build_ctx(config_source=FileConfigSource(config_file))
    config_file.write_text("{ 这不是合法 JSON", encoding="utf-8")
    assert ctx.watcher.apply() == []
    client = TestClient(create_app(ctx))
    still = client.post("/assist/chat", json={"message": "暗号一是什么"}, headers=HEADERS).json()
    assert still["data"]["reply"] == "答案一（以页面为准）"
