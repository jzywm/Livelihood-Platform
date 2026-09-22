### Task 1: `ai_task.input_json` —— 让处理器拿到提交入参（Q1-A）

**Files:**
- Modify: `services/aicore/src/aicore/repository/models.py:104-151`（`AiTask` 加 `input_json`）
- Modify: `services/aicore/deploy/sql/ddl/10_ai_task.template.sql:24`（`idem_key` 之后加列）
- Modify: `services/aicore/docs/er.md`（§6.1 表加一行、§7.1 加一条、版本行 v1.3→v1.4）
- Create: `services/aicore/deploy/sql/migration/versions/<rev>_add_ai_task_input_json.py`
- Modify: `services/aicore/src/aicore/service/task/submit.py`（`new_task` / `submit_ocr_task` 写载荷）
- Modify: `services/aicore/src/aicore/api/ocr.py:188-203,241-260`（`scene` 从「校验后丢弃」改为进载荷）
- Modify: `services/aicore/src/aicore/service/task/query.py`（确认 `input_json` 不进对外快照）
- Test: `services/aicore/tests/api/test_ocr_submit.py`、`tests/unit/test_models.py`、`tests/repository/test_ddl_matches_er.py`、`tests/integration/test_submit_mysql.py`
- Docs sync（db-design §3 的 4 处）: `services/aicore/docs/README.md` §5、`docs/design/产品设计文档.md` §11.1 图清单 + 引言 + 版本历史

**Interfaces:**
- Produces: `AiTask.input_json: Mapped[dict[str, Any] | None]`；`new_task(..., input_payload: Mapping[str, Any]) -> AiTask`；`submit_ocr_task(..., scene: str | None) -> SubmitOutcome`；载荷键名**逐字**为 `imageKey` / `docType` / `scene`（camelCase，与契约一致）。
- Consumes: `service/task/submit.py` 的现有事务边界（单表一事务、写后立即读走主库）、`repository/base.py` 的 `ShardKey`。

**列定义（三源必须逐字一致）**

```sql
    `input_json`     json         NULL     DEFAULT NULL     COMMENT '提交入参载荷：{imageKey, docType, scene}；不含图像内容',
```

```python
    input_json: Mapped[dict[str, Any] | None] = mapped_column(JSON(), nullable=True)
```

er.md §6.1 行：

```
| input_json | JSON | YES | — | NULL | **提交入参载荷（v1.4 增）**：`{imageKey, docType, scene}`，供异步处理器据此取图与选通道；**不含任何图像内容**，日志与响应 MUST NOT 回显 |
```

er.md §7.1 追加条目：

```
- **入参载荷（v1.4 增）**：`input_json` 存提交时的原始入参（`imageKey`/`docType`/`scene`）——异步处理器经 `ClaimedTask` 只能拿到
  `task_id`/`type`/`account_id`/`created_at`，没有本列就无从知道「处理什么」（三路只读取证的 F1）。`imageKey` 是 OSS 对象键、
  **不是图像内容**，故本表仍满足「不存证件/人脸原始数据」（§7.1 安全条）。本列**不是**血缘（血缘归 `model_meta`），两者分工不同。
```

- [ ] **Step 1: 写红用例（受理后库里能看到载荷）**

`tests/api/test_ocr_submit.py` 追加：

```python
def test_submitted_payload_is_persisted_so_the_handler_can_read_it(
    api_client: TestClient, sandbox: SessionFactory
) -> None:
    """受理必须把「要处理什么」落库。

    处理器经 `ClaimedTask` 只拿得到 task_id/type/account_id/created_at（`task_runner.py:331-334`），
    若受理不落载荷，第 5 组的处理器无从知道 imageKey/docType —— 这条用例就是那个前置的守备。
    """
    response = api_client.post(
        "/aicore/ocr",
        json={
            "imageKey": "cert/oss/2026/07/abc123.jpg",
            "docType": "BUSINESS_LICENSE",
            "scene": "MERCHANT_ONBOARDING",
        },
        headers={"X-User-Id": "acc_payload_1"},
    )
    assert response.status_code == 202
    task_id = response.json()["data"]["taskId"]

    with sandbox.primary_read_session() as session:
        row = session.execute(
            select(AiTask).where(AiTask.task_id == task_id)
        ).scalar_one()
    assert row.input_json == {
        "imageKey": "cert/oss/2026/07/abc123.jpg",
        "docType": "BUSINESS_LICENSE",
        "scene": "MERCHANT_ONBOARDING",
    }
```

- [ ] **Step 2: 跑它，确认它因「没有这一列」而红**

Run: `python -m pytest tests/api/test_ocr_submit.py::test_submitted_payload_is_persisted_so_the_handler_can_read_it -q -o addopts=""`
Expected: FAIL（`AttributeError: input_json` 或 sqlite 报无此列）—— **MUST NOT** 接受「因为它还没写所以红」以外的红因。

- [ ] **Step 3: 实现（models → DDL → er.md → submit → api）**

`submit.py` 的 `new_task` 增加关键字参数 `input_payload: Mapping[str, Any]`，在构造实体处写入 `input_json=dict(input_payload)`；`submit_ocr_task` 增加 `scene: str | None`，把三个字段名**逐字**组成载荷。`api/ocr.py` 的 `validate_scene` 改为返回校验后的值（`str | None`）并把 `scene` 一路传到 `submit_ocr_task`（原「校验通过即丢弃」的三条理由随本列落地作废，须同步改写该模块 docstring 第 3 条）。

**MUST NOT**：把 `imageKey` 写进日志；把 `input_json` 加进 `query.py` 的对外快照（`TaskResult` 契约里没有它）。

- [ ] **Step 4: 跑它，确认绿；再跑三源比对**

Run: `python -m pytest tests/api/test_ocr_submit.py tests/unit/test_models.py tests/repository/test_ddl_matches_er.py tests/repository/test_schema_consistency.py -q -o addopts=""`
Expected: PASS。若三源比对红，说明 `models.py` / DDL 模板 / `er.md` 三者有一处没同步 —— 修到一致为止（这三处必须同一次提交内一致）。

- [ ] **Step 5: 迁移（订正既有月表）**

新建 Alembic 修订（`down_revision` 指向现有 baseline `2523574bd75d`），对**已存在的** `ai_task_YYYYMM` 执行幂等加列：先查 `information_schema.columns` 判断列是否存在，不存在才 `ALTER TABLE ... ADD COLUMN`；MUST NOT `DROP` / 重建表（er.md §5.6 expand-migrate-contract）。

Run（真库，MySQL 已在跑）: `python -m pytest tests/repository/test_migration.py -q -o addopts="" -m integration`
Expected: PASS，且重复执行幂等（用例已覆盖重复升级）。

- [ ] **Step 6: 文档同步（db-design §3 的 4 处）**

`services/aicore/docs/README.md` §5 的 er.md 口径行；`docs/design/产品设计文档.md` §11.1 图清单行 + 引言口径 + 版本历史新增当日行。四处都必须提到本次 `input_json` 增量，**相对路径可用、无断链**。

- [ ] **Step 7: commit**

```bash
git add services/aicore/docs/er.md services/aicore/docs/README.md services/aicore/deploy/sql \
        services/aicore/src/aicore/repository/models.py services/aicore/src/aicore/service/task/submit.py \
        services/aicore/src/aicore/api/ocr.py services/aicore/src/aicore/service/task/query.py \
        services/aicore/tests docs/design/产品设计文档.md
git commit -m "feat(aicore): ai_task 增 input_json 载荷，让异步处理器拿到提交入参"
```

---
