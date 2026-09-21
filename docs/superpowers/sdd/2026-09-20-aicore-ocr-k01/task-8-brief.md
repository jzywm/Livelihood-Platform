### Task 8: 模型与 Prompt 血缘留痕（Task 5.7）

**Files:**
- Modify: `services/aicore/src/aicore/repository/task_repo.py`（新增**只更新一列**的 `update_model_meta`）
- Modify: `services/aicore/src/aicore/service/ocr_service.py`（合并血缘并写回）
- Modify: `services/aicore/src/aicore/service/task/query.py` + `api/tasks.py`（按 Q3 裁定的分支）
- Test: `services/aicore/tests/unit/test_task_repo_lineage.py`、`services/aicore/tests/api/test_ocr_pipeline.py`（追加）、`services/aicore/tests/unit/test_habit_lineage.py`（习惯计算血缘**不写** `ai_task` 的断言）

**Interfaces:**
- Produces: `TaskRepo.update_model_meta(session, task_id: str, *, shard: ShardKey, model_meta: Mapping[str, Any]) -> None`。
  **只更新 `model_meta` 一列**，MUST NOT 触碰 `status` / `progress` / `finished_at`（那三个列归执行器的写回通道，`task_repo.py:69-76` 的列集合**不动**）。
- Consumes: `ProviderIdentity.as_model_meta()`（`provider/results.py:118-131`，键名 camelCase）；受理期已写入的阈值快照（`submit.py:204` 的 `{"thresholds": {...}}`）。

**合并语义（逐字）:** `model_meta = {**existing_thresholds_snapshot, **provider_identity_meta}` —— 受理期只有 `thresholds`，
执行期补 `channel`/`provider`/`modelVersion`/`promptVersion` 并**保留**受理时冻结的 `thresholds`（血缘分两段写，第二段 MUST NOT 覆盖第一段）。
写回与 `ocr_result` 插入在**同一个写会话**里（同分片跨表可合并事务，`er.md` §5.3）。

- [ ] **Step 1: 写红用例**

```python
def test_lineage_merges_provider_identity_into_the_submission_snapshot(...) -> None:
    """执行期写回后，`model_meta` 同时含 thresholds（受理期冻结值）与通道身份。"""
    ...
def test_lineage_write_touches_only_the_model_meta_column(...) -> None:
    """AST/语句断言：`update_model_meta` 的语句 MUST NOT 含 status / progress / finished_at。"""
    ...
def test_habit_summarize_lineage_is_not_written_to_ai_task(...) -> None:
    """`tasks.md` 5.7 的验收句：习惯计算的 `modelMeta`（算法版本/窗口/最小样本量）**不写 `ai_task`**。"""
    ...
```

- [ ] **Step 2: 跑它，确认红**（`AttributeError: update_model_meta`）

Run: `python -m pytest tests/unit/test_task_repo_lineage.py -q -o addopts=""`

- [ ] **Step 3: 实现**（`update_model_meta` + 处理器里的合并与写回；**MUST NOT** 用 `session.merge(row)`——`task_repo.py:52-53` 已逐字警告它会拿旧快照覆盖库里的现状）

- [ ] **Step 4: 按 Q3 裁定收口查询侧**（Q3-A：`query.py` 只加「血缘可查」的只读入口 + 登记部分满足；Q3-B：契约加 `modelMeta` 后 `api/tasks.py` 一并返回）

- [ ] **Step 5: 跑它 + repository 段**

Run: `python -m pytest tests/unit/test_task_repo_lineage.py tests/repository tests/api -q -o addopts=""`
Expected: PASS。

- [ ] **Step 6: commit**

```bash
git add services/aicore/src/aicore/repository/task_repo.py services/aicore/src/aicore/service/ocr_service.py \
        services/aicore/src/aicore/service/task/query.py services/aicore/tests/unit/test_task_repo_lineage.py \
        services/aicore/tests/unit/test_habit_lineage.py
git commit -m "feat(aicore): 血缘分两段写入 model_meta（受理期阈值快照 + 执行期通道身份）"
```

---
