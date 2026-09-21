### Task 7: `GET /aicore/tasks/{taskId}` 结果回执（Task 5.6）

**Files:**
- Modify: `services/aicore/src/aicore/api/tasks.py`（`result` 按 `type` 渲染：新增 `OcrResult` / `OcrField` / `MatchResult` 契约模型 + `_to_result` 扩展）
- Modify: `services/aicore/src/aicore/service/task/query.py`（新增 `load_task_result(...)`，把结果行映射成**契约形状的映射**，api 侧再进 pydantic）
- Test: `services/aicore/tests/api/test_task_poll.py`（三态）

**Interfaces:**
- Produces: `load_task_result(session, *, task_id: str, task_type: str, shard: ShardKey) -> Mapping[str, Any] | None`（`service` 层，只返回契约 camelCase 形状；`api` 侧 `OcrResult.model_validate(...)`）。
- Consumes: `OcrRepo.get_by_id(session, task_id, shard=shard)`；`TaskSnapshot`（`query.py` 既有）。

**三态逐字（`openapi.yaml:819-825`）：**

- `PROCESSING` ⇒ `result` 为 `None`；`progress` 有值；`finishedAt` 为 `None`。
- `SUCCEEDED` ⇒ `result` = `OcrResult`（`fields[]` 含 `fieldName`/`value`/`confidence`；`matchResult` 含 `validity`/`categoryMatch`/`summary`[/`suggestions`]；`needsManualReview`）。
- `FAILED` ⇒ `result` 为 `None`；`errorCode` 是**字符串**（`'4003'` / `'5002'`）。

- [ ] **Step 1: 写红用例（三态 + 1 条「result 与状态一致」）**

```python
def test_processing_task_has_null_result_and_no_finished_at(...) -> None: ...
def test_succeeded_ocr_task_returns_the_full_ocr_result_shape(...) -> None:
    """`result` 必须与 `OcrResult` 契约同形（required: fields + matchResult）。"""
    ...
def test_failed_task_has_null_result_and_a_string_error_code(...) -> None:
    assert body["data"]["result"] is None
    assert body["data"]["errorCode"] == "4003" and isinstance(body["data"]["errorCode"], str)
def test_result_is_read_from_the_same_month_shard_as_the_task(...) -> None:
    """分片：结果与任务同月（R5：月从 created_at 来），跨月不得互相看见。"""
    ...
```

- [ ] **Step 2: 跑它，确认红**（今天 `result` 恒 `None`，`test_succeeded_*` 必红 —— 这正是 5.6 要修的现状）

Run: `python -m pytest tests/api/test_task_poll.py -q -o addopts=""`

- [ ] **Step 3: 实现**（`api/tasks.py` 的模块 docstring「已知边界」第 3 条须随之改写：`result` 不再是本任务边界内为空；`query.py` 的越权判定 MUST NOT 因为多读一张表而泄露内容——跨账号时连 `fields` 都不返回）

- [ ] **Step 4: 补齐** `tests/api/test_confidence_grading.py` 的两条端到端断言（该用例自带的过期提示）：① `ocr_result.needs_manual_review` 随分级落库 ② 分级随输出返回（`confidence` 字段出现在 `fields[]`）

- [ ] **Step 5: 跑它 + 全 api 段**

Run: `python -m pytest tests/api -q -o addopts=""`
Expected: PASS，且 `test_confidence_grading.py` 里那条「M1 没有 handler 所以分级不是端到端」的 skip/断言已按新事实**删除或改写**（MUST NOT 留一条永远为真的空判据）。

- [ ] **Step 6: commit**

```bash
git add services/aicore/src/aicore/api/tasks.py services/aicore/src/aicore/service/task/query.py \
        services/aicore/tests/api/test_task_poll.py services/aicore/tests/api/test_confidence_grading.py
git commit -m "feat(aicore): 轮询按任务类型返回 OcrResult（三态与契约逐字一致）"
```

---
