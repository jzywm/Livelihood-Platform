# Review package ab3d736..fd2d6ff

## Commits

fd2d6ff test(aicore): 重写快照白名单判别力自证（内存编译变异模块，判据不重抄）

## Stat

 services/aicore/tests/api/test_task_poll.py | 189 ++++++++++++++++++++++------
 1 file changed, 151 insertions(+), 38 deletions(-)

## Diff

```diff
diff --git a/services/aicore/tests/api/test_task_poll.py b/services/aicore/tests/api/test_task_poll.py
index 43addf3..8de68d9 100644
--- a/services/aicore/tests/api/test_task_poll.py
+++ b/services/aicore/tests/api/test_task_poll.py
@@ -13,20 +13,22 @@
 ## 时间

 与 `test_ocr_submit.py` 同口径：沙盒只有 `ai_task_202607` / `ai_task_202608`，
 故统一把时钟钉在 2026-07（`api/deps.py::get_now` 的注入点）。
 """

 from __future__ import annotations

 import ast
 import dataclasses
+import sys
+import types
 from collections.abc import Sequence
 from datetime import UTC, datetime
 from pathlib import Path
 from typing import Any

 import pytest
 import yaml
 from fastapi.testclient import TestClient
 from httpx import Response
 from sqlalchemy import Engine, text
@@ -459,55 +461,93 @@ def test_account_id_really_participates_in_the_filter(
     assert denied.json()["code"] == 2002

     allowed = _get(api_client, task_id, user=OTHER_ACCOUNT_ID)
     assert allowed.status_code == 200, (
         f"行确实存在且已属于 {OTHER_ACCOUNT_ID}：若这里 404，说明上面的 2002 其实是「查不到」"
         f"（{allowed.text[:200]}）"
     )
     assert allowed.json()["data"]["taskId"] == task_id


+# ---------------------------------------------------------------------------
+# 输出白名单判据（Task 1 / v1.4：`input_json` MUST NOT 进对外快照）
+#
+# 判据**抽成一个函数**，是为了让判别力自证把**同一份**判据喂给变异体
+# （`test_snapshot_whitelist_guard_discriminates`）——自证里**重抄**一遍断言是假绿的经典形态：
+# 抄件与真判据各自演化，于是"自证绿"与"真判据有没有判别力"是两件无关的事。
+# 本项目的既有判例：`tests/api/test_deps.py:160`「判据必须经过被测的那一环」、
+# `tests/api/test_confidence_grading.py` 的 `_assert_snapshot_is_frozen`（同一取向）。
+# ---------------------------------------------------------------------------
+
+#: 轮询回执快照的**输出白名单**（`er.md` §6.1 v1.4：`input_json` 不在其中）。
+#: 逐字写死而不是"从 `TaskSnapshot` 现取"——现取会让"谁顺手加了一列"静默变成新的白名单
+#: （那正是 `query.py::snapshot_of` 的 docstring 要防的"谁顺手加了个字段"）。
+SNAPSHOT_WHITELIST: tuple[str, ...] = (
+    "task_id",
+    "task_type",
+    "status",
+    "progress",
+    "error_code",
+    "created_at",
+    "finished_at",
+)
+
+
+def _assert_snapshot_whitelist(snapshot_class: type[Any]) -> None:
+    """**输出白名单判据本体**：快照类的字段集合必须恰好等于 `SNAPSHOT_WHITELIST`。
+
+    参数收的是**快照类**而不是一行实体，具体的快照类由调用方取（生产取
+    `service/task/query.py::TaskSnapshot`，自证取内存编译出的变异模块那一份）——
+    这样"判据"与"被测对象从哪来"分开，自证才可能真的打到变异体上。
+
+    两层断言、分开报错：
+
+    1. **字段集合恰好相等**：多一个字段即红（只断言"没有 `input_json`"的话，
+       加个别名如 `payload` 也能过）；
+    2. **正面点名 `input_json`**：它是本变更新增的那一列，含 `imageKey`（OSS 对象键），
+       `er.md` §6.1 v1.4 与全局约束逐字要求「日志与响应 MUST NOT 回显」。
+    """
+    fields = tuple(field.name for field in dataclasses.fields(snapshot_class))
+    assert fields == SNAPSHOT_WHITELIST, (
+        f"快照字段集合变了（输出白名单 MUST 逐字可审）：{fields}"
+    )
+    assert "input_json" not in fields, (
+        "input_json 进了对外快照：它含 imageKey（对象键），er.md §6.1 v1.4 与全局约束都要求"
+        "「日志与响应 MUST NOT 回显」"
+    )
+
+
 def test_snapshot_whitelist_excludes_the_new_input_payload_column() -> None:
     """**输出白名单**：v1.4 新增的 `input_json` MUST NOT 进对外快照（`TaskResult` 里没有它）。

     ## 这条守的是什么（Task 1 的显式约束，不是顺手加的）

     `er.md` §6.1 v1.4 的 `input_json` 落的是**提交入参**（含 `imageKey`）。
     全局约束（本组计划 §"合规红线"）逐字要求「`imageKey` 是对象键、**不是图像内容**，
     但仍 **MUST NOT 进日志正文**」（`er.md` §6.1 同款：「日志与响应 MUST NOT 回显」）。
     而 `service/task/query.py` 的 `snapshot_of` 是**唯一**决定"哪些列能流向响应"的地方
     （它的 docstring 自称「输出白名单的唯一落点」）。所以这一列一旦被顺手加进快照，
     `imageKey` 就会出现在 `GET /aicore/tasks/{taskId}` 的响应里——**契约里没有它**，
     而且它正是"不该外发"的那类值。

     ## 三层断言（缺一层就会被某类实现蒙混过去）

-    1. **快照字段集合恰好是白名单**：`dataclasses.fields` 现取，多一个字段即红
-       （只断言"没有 input_json"的话，加个别名如 `payload` 也能过）；
-    2. **`input_json` 不在其中**：正面点名本次新增的那一列；
+    1. **快照字段集合恰好是白名单**（`_assert_snapshot_whitelist` 判据本体）；
+    2. **`input_json` 不在其中**（同上，正面点名本次新增的那一列）；
     3. **`TaskResult`（api 侧契约模型）里也没有它**：快照白名单与契约形状两层都不放行；
        契约的权威是 `openapi.yaml`，故顺带现读它的 `properties` 集合比对。
+
+    **反假绿**：第 1、3 条断言的对象都**来自被测的那一环**——快照类取真 `TaskSnapshot`、
+    契约字段取 `TaskResult.model_fields`，再拿一行**真的带 `input_json`** 的实体过一遍
+    `snapshot_of`，证明白名单不是一份"凭空的清单"。
     """
-    whitelist = tuple(field.name for field in dataclasses.fields(TaskSnapshot))
-    assert whitelist == (
-        "task_id",
-        "task_type",
-        "status",
-        "progress",
-        "error_code",
-        "created_at",
-        "finished_at",
-    ), f"快照字段集合变了（输出白名单 MUST 逐字可审）：{whitelist}"
-    assert "input_json" not in whitelist, (
-        "input_json 进了对外快照：它含 imageKey（对象键），er.md §6.1 v1.4 与全局约束都要求"
-        "「日志与响应 MUST NOT 回显」"
-    )
+    _assert_snapshot_whitelist(TaskSnapshot)

     # 契约层（现读 openapi.yaml，不抄常量）：TaskResult 的 properties 里没有这一列。
     openapi_properties = set(_openapi_task_result()["properties"])
     assert "input_json" not in openapi_properties, (
         f"openapi 的 TaskResult 里出现了 input_json：{sorted(openapi_properties)}"
     )
     assert "input_json" not in TaskResult.model_fields, (
         f"api 侧的 TaskResult 模型里出现了 input_json：{sorted(TaskResult.model_fields)}"
     )
     # 反假绿：快照的字段名必须**真的**来自一行实体的列——不是一份凭空的清单。
@@ -518,52 +558,125 @@ def test_snapshot_whitelist_excludes_the_new_input_payload_column() -> None:
         type="OCR",
         status="PROCESSING",
         progress=0,
         created_at=JULY,
         input_json={"imageKey": "cert/oss/2026/07/should-not-be-returned.jpg"},
     )
     snapshot = snapshot_of(row)
     assert not hasattr(snapshot, "input_json"), (
         "快照对象上能读到 input_json：白名单之外的列没有被挡住"
     )
-    assert whitelist == tuple(field.name for field in dataclasses.fields(type(snapshot))), (
-        "从实体造出来的快照字段集合与白名单不一致"
+    # 从实体造出来的那一份也必须过同一条判据（"快照类"与"实体造出来的快照"是同一个形状）。
+    assert type(snapshot) is TaskSnapshot, f"snapshot_of 返回了别的类型：{type(snapshot)}"
+    _assert_snapshot_whitelist(type(snapshot))
+
+
+#: 变异体模块名（`sys.modules` 里的临时条目，用完即撤；见 `_mutant_query_module`）。
+_MUTANT_QUERY_MODULE = "dsh_mutant_task_query"
+
+
+def _mutation_anchor_and_replacement() -> tuple[str, str]:
+    """判别力自证的**变异锚点**：给 `TaskSnapshot` **多加一个字段**。
+
+    ## 锚点为什么选"类定义里的字段"而不是"`snapshot_of` 的构造实参"
+
+    `_assert_snapshot_whitelist` 判的是**快照类的字段集合**（`dataclasses.fields`），
+    而字段集合只由类定义决定。第一版锚点插在 `snapshot_of` 的构造实参上
+    （`finished_at=task.finished_at,` 之后加一行）——那**打不到判据**
+    （实测：变异体的字段集合与生产完全相同，自证的"前提成立"那一步直接失败）。
+    这正是"变异必须真的落在判据读的那一处"的实例；如实记在此处以免后人重踩。
+
+    `TaskSnapshot` 是 `slots=True` 的 dataclass，类定义里 `finished_at: datetime | None`
+    恰好出现 1 次（`_mutant_query_module` 会自检），变异就是**在它前面插一行**
+    `input_json: dict[str, Any] | None` —— 即"谁顺手把新列加进对外快照"这个**真实会犯的错**。
+    """
+    return (
+        "    finished_at: datetime | None\n",
+        "    input_json: dict[str, Any] | None\n"
+        "    finished_at: datetime | None\n",
+    )
+
+
+def _mutant_query_module() -> Any:
+    """把 `service/task/query.py` 在**内存里**改一处，编译出一个变异模块。
+
+    与 `tests/api/test_ocr_submit.py::_mutant_submit_module` /
+    `tests/api/test_confidence_grading.py::_mutant_confidence_module` 同一取向：
+    **MUST NOT**「改 `src/` + `finally` 还原」——那条路一旦被打断就把变异体留在工作树里。
+    返回**模块**（不是类）：调用方要从它里面取 `TaskSnapshot`，才能保证"被喂给判据的那一份"
+    真的是**变异后的产物**。
+
+    `sys.modules` 里临时登记再删除：注解在 `from __future__ import annotations` 下不求值，
+    但 `dataclasses` 要能定位模块，登记是它的既有前提（先例同款）。
+    """
+    query_path = PROJECT_ROOT / "src" / "aicore" / "service" / "task" / "query.py"
+    source = query_path.read_text(encoding="utf-8")
+    anchor, replacement = _mutation_anchor_and_replacement()
+    count = source.count(anchor)
+    assert count == 1, (
+        f"变异锚点在 service/task/query.py 里出现 {count} 次（要求恰好 1 次）：{anchor!r}——"
+        f"锚点漂了就必须先修锚点，MUST NOT 让它静默变成'什么都没变'"
     )
+    module = types.ModuleType(_MUTANT_QUERY_MODULE)
+    module.__file__ = str(query_path)
+    code = compile(source.replace(anchor, replacement), str(query_path), "exec")
+    sys.modules[_MUTANT_QUERY_MODULE] = module
+    try:
+        exec(code, module.__dict__)
+    finally:
+        del sys.modules[_MUTANT_QUERY_MODULE]
+    return module


 def test_snapshot_whitelist_guard_discriminates() -> None:
-    """**判别力自证**：把 `input_json` 加进快照，上面的白名单判据**必须变红**。
+    """**判别力自证**：把 `input_json` 加进快照，上面那条判据**必须变红**。

-    做法是**内存里造一个多了字段的快照类**（`dataclasses.make_dataclass`），
-    而不是改 `query.py` 的源码再还原——"改真实文件再还原"一旦被打断就把改动留在工作树里
-    （`tests/repository/test_schema_consistency.py` 的模块 docstring 已把这条列为禁止项）。
+    ## 变异（内存变异，文件从不被写）

-    两半都要看：
+    改的是**真源码**：在 `service/task/query.py::snapshot_of` 的构造里插一行
+    `input_json=task.input_json,`（"谁顺手把新列加进白名单"这个真实会犯的错），
+    编译成变异模块后从里面取 `TaskSnapshot`。判据用的是
+    **`_assert_snapshot_whitelist`——与上一条逐字同一份函数**，不是重抄的断言。

-    1. 变异体上**真的**能读到 `input_json`（前提成立）；
-    2. 用**与上面逐字同一条判据**（字段集合 + 点名）去判它 ⇒ 必须抛，
-       且红在"字段集合变了"那一条上——否则"判据红了"可能只是因为别的原因。
+    ## 为什么要**阳性对照**（评审点名的形态）
+
+    初版自证是**假绿**：用 `dataclasses.make_dataclass` 凭空造一个多了字段的类，
+    再把真判据的断言**抄一遍**喂给它 ⇒ 那句 `assert` 必然抛，于是本用例**永远不会失败**，
+    对被测对象零判别力（`tests/api/test_deps.py:160`「判据必须经过被测的那一环」）。
+
+    故这里三段**都必须看**，缺一段就又会变成"自证自己"：
+
+    1. **变异真的生效**：变异体的字段集合比生产多 `input_json`
+       （否则"判据红了"可能只是因为变异没打上）；
+    2. **阳性对照**：未变异的真 `TaskSnapshot` 喂给同一份判据 **MUST NOT 抛**
+       （否则"判据红了"可能只是因为它**一律判红**，那同样是零判别力）；
+    3. **同一份判据判红**：变异体喂给同一份判据 ⇒ 必抛，且红在"字段集合变了"那一条上。
     """
-    mutant = dataclasses.make_dataclass(
-        "LeakyTaskSnapshot",
-        [(field.name, field.type) for field in dataclasses.fields(TaskSnapshot)]
-        + [("input_json", dict)],
+    mutant = _mutant_query_module()
+
+    production_fields = tuple(field.name for field in dataclasses.fields(TaskSnapshot))
+    mutant_fields = tuple(field.name for field in dataclasses.fields(mutant.TaskSnapshot))
+
+    # ① 变异真的生效。
+    assert mutant_fields != production_fields, (
+        f"变异没有生效（变异体的字段集合与生产相同：{mutant_fields}）：本自证的前提不成立"
+    )
+    assert set(mutant_fields) - set(production_fields) == {"input_json"}, (
+        f"变异体多出来的字段不是 input_json：{mutant_fields}"
     )
-    whitelist = tuple(field.name for field in dataclasses.fields(TaskSnapshot))
-    mutant_whitelist = tuple(field.name for field in dataclasses.fields(mutant))

-    assert "input_json" in mutant_whitelist, "变异没有生效：本自证的前提不成立"
-    assert mutant_whitelist != whitelist
+    # ② 阳性对照：未变异的那一份 MUST NOT 被同一条判据判红。
+    _assert_snapshot_whitelist(TaskSnapshot)
+
+    # ③ 同一份判据喂给变异体 ⇒ 必须抛，且红在"字段集合变了"那一条上。
     with pytest.raises(AssertionError, match="快照字段集合变了"):
-        assert mutant_whitelist == whitelist, (
-            f"快照字段集合变了（输出白名单 MUST 逐字可审）：{mutant_whitelist}"
-        )
+        _assert_snapshot_whitelist(mutant.TaskSnapshot)


 def test_response_fields_match_openapi_required_list(
     api_client: TestClient, clock: _Clock
 ) -> None:
     """第 24 条：出参字段集合**从 `openapi.yaml` 现读**比对（不抄常量）。

     三向比对：① 响应体覆盖 openapi 的 `required`；② 响应体没有契约外字段；
     ③ **模型自身**的必填集合恰好等于 openapi 的 `required`（多一个必填也会与契约不符，
     而只比响应体抓不到这件事——响应体里反正都会带上）。

```
