### Task 6: 识别失败与图像模糊的转人工路径（Task 5.5）

**Files:**
- Create: `services/aicore/tests/api/test_ocr_degrade.py`
- Modify: `services/aicore/src/aicore/service/ocr_service.py`（模糊/低置信时的 `suggestions` 文案与 `needsManualReview`）

**Interfaces:**
- Consumes: `MockOcrProvider(script=MockScript(...))`（`provider/mock.py:321-336`）——**真实可注入的故障词汇只有三档**
  `MockFault(kind=Literal["timeout","error","empty"], on_call: int = 1)`（`:134-168`）：`timeout` / `error` 由 `_enter` 抛
  `ProviderTimeoutError`(5002) / `ProviderChannelFailureError`(4003)，`empty` 由调用方处理成**正常返回但载荷为空（空元组）**；
  另有 `MockScript.latency_s > timeout_s ⇒ ProviderTimeoutError`（**不睡**，`:362-382`）。
  **`on_call` 从 1 起算**（`on_call=0` 在构造期即抛 `ValueError`——"永不触发的故障脚本会让演练空跑"）。
  执行器的失败分流（`4003`/`5002` → `FAILED` + `error_code`，已有集成判据 `tests/integration/test_failure_codes_mysql.py`）。
- Produces: 无新接口；本任务固化**三种降级形态及其可分辨性**。

**三种形态（逐条一个用例）:**

| 形态 | 触发 | 期望 |
|---|---|---|
| **图像不可辨识**（M1 的"模糊"档） | **`fault=MockFault(kind="empty")`** ⇒ 抽取到**空字段集** | 任务 `SUCCEEDED`；`needsManualReview == true`；`suggestions` 含提示**重传**的文案（R22）；**MUST NOT** 判 `4003`（空 ≠ 通道失败） |
| 通道失败 | `fault=MockFault(kind="error")` ⇒ Mock 抛 `ProviderChannelFailureError` | 任务 `FAILED`；`errorCode == "4003"`；`result` 为空（契约：FAILED 时为空） |
| 依赖超时 | `fault=MockFault(kind="timeout")` ⇒ Mock 抛 `ProviderTimeoutError` | 任务 `FAILED`；`errorCode == "5002"`（与 `4003` 必须可分辨） |
| **低置信（LOW 档）** | ⚠️ **Mock 产不出来**——`_CONFIDENCE_FLOOR = 0.70`（`mock.py:91-92`）⇒ 它的置信度恒在 `[0.70, 0.99]` | 要测 LOW 档**必须注入一个 Protocol 形状的 fake `OcrProvider`**（`recognize` 返回 `confidence=0.5` 的字段）⇒ 任务 `SUCCEEDED` + `needsManualReview == true`。**MUST NOT 为了让 Mock 产出低置信而改它的地板值**（那等于改通道契约） |

> **勘误（控制者 2026-09-21，符号核对发现）**：本表初稿第一行写的是"Mock 返回全部字段 `confidence < 0.7`"，
> **照原样不可实现**：Mock 的置信度地板是 `0.70`，且故障词汇里没有"低置信"这一档。已按上表改正
> （"模糊/不可辨识"走 `kind="empty"`；"低置信"走注入 fake provider）。
> 这正是 R16「派发前做符号存在性核对」要拦的形态——**判据的触发条件必须是真能造出来的**。

- [ ] **Step 1: 写红用例（3 条 + 1 条「不阻塞」）**

```python
def test_blurry_low_confidence_goes_to_manual_review_not_failed(...) -> None:
    """图像模糊 = 识别成功但不可信 ⇒ 转人工兜底，MUST NOT 判失败（预审流程不因此阻塞）。"""
    ...

def test_channel_failure_and_dependency_timeout_are_distinguishable(...) -> None:
    """两条链路的 `errorCode` 必须不同（`4003` vs `5002`），且 `result` 都为空。"""
    ...

def test_a_failed_task_does_not_block_new_submissions(...) -> None:
    """5.5 的「预审流程不因 OCR 失败而阻塞」：上一个任务失败后，新提交仍返回 202。"""
    ...
```

- [ ] **Step 2: 跑它，确认红因**（`ImportError` 或断言失败，MUST NOT 是「没连上 Redis」这类环境红）

Run: `python -m pytest tests/api/test_ocr_degrade.py -q -o addopts=""`

- [ ] **Step 3: 实现最小改动**（`_suggestions_for` / `_needs_manual_review` 的文案与阈值判定，复用 `service/task/confidence.py`，MUST NOT 复制第二份分级规则）

- [ ] **Step 4: 跑它 + 既有降级用例**

Run: `python -m pytest tests/api/test_ocr_degrade.py tests/unit/test_confidence.py tests/api/test_confidence_grading.py -q -o addopts=""`
Expected: PASS。

- [ ] **Step 5: commit**

```bash
git add services/aicore/src/aicore/service/ocr_service.py services/aicore/tests/api/test_ocr_degrade.py
git commit -m "feat(aicore): OCR 降级三形态（模糊转人工 / 4003 / 5002 可分辨且不阻塞受理）"
```

---
