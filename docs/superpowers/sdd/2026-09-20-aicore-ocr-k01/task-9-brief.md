### Task 9: 验收 AC-M1.11「OCR 结果可追溯」+ 本组收口（Task 5.8）

**Files:**
- Create: `services/aicore/tests/integration/test_ocr_pipeline_mysql.py`
- Modify: `openspec/changes/implement-aicore-service/tasks.md`（勾选 5.1~5.8 + 5.4 与 5.7 的登记行）
- Modify: `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/progress.md`（完成线与裁定）

**四段串联（`tasks.md` 5.8 逐字「任务 → 结果 → 血缘 → 纠错记录」）:**

| 段 | 取证方式 |
|---|---|
| 任务 | `ai_task` 行：`task_id` / `type=OCR` / `model_meta.thresholds` |
| 结果 | `ocr_result` 行（同月同分片）：`fields_json` / `validity` / `needs_manual_review` |
| 血缘 | `ai_task.model_meta` 的 `channel`/`provider`/`modelVersion`/`promptVersion`/`thresholds` 五项齐全 |
| 纠错记录 | `ocr_correction` 行：用 `CorrectionRepo.insert(...)` **直接构造**一条（本组无该接口的生产者——`6.1` 的缺口已登记），断言四段可由 `task_id` 串起来 |

**如实登记的边界（MUST 写进报告，MUST NOT 读成已闭环）：** 第 4 段的生产者（人工核验结果写入口）在 M1 不存在
（唯一契约入口是 M2 的 `POST /aicore/vision/reviews/{reviewId}/verdict`，`openapi.yaml:353-356`）⇒ 本任务只证明
**四段可串联**（数据模型与查询能力就位），不证明「人工核验回流已可用」。该缺口已在 `tasks.md` 的 `6.1`/`8.1` 下登记为待裁定。

- [ ] **Step 1: 写真库端到端用例（四段 + 幂等 + 越权）**

```python
@pytest.mark.integration
def test_ocr_task_is_traceable_across_four_segments(integration_engine_factory) -> None:
    """AC-M1.11：一次完整 OCR 任务，四段可由 task_id 串联（真 MySQL，真分表）。"""
    ...
@pytest.mark.integration
def test_duplicate_submit_does_not_create_a_second_task_or_result(...) -> None:
    """5.1/4.9 的字面判据在此补真：`uk_idem` 命中 ⇒ 只有一行 ai_task、一行 ocr_result。"""
    ...
```

- [ ] **Step 2: 跑它**（真库；MySQL 由用户在沙箱外启动）

Run: `python -m pytest tests/integration/test_ocr_pipeline_mysql.py -q -o addopts="" -m integration`
Expected: PASS。

- [ ] **Step 3: 全量门禁（**不加 `-m` 的混跑也必须跑一次**——第 3 组 L1 的教训：混跑才暴露日志器被告警禁用那类缺陷）**

```
python -m pytest -q -o addopts="" -m "not integration"     # 期望：全绿，skip 数不高于基线的 13
python -m pytest -q -o addopts="" -m integration           # 期望：全绿，0 skipped
python -m pytest -q -o addopts=""                          # 混跑：期望全绿；若有红项必须解释
python -m ruff check . ; python -m mypy --strict src ; python -m importlinter.cli lint-imports
python -m pytest --cov --cov-report=term-missing           # 期望：≥80%
```

- [ ] **Step 4: 收口登记**

`tasks.md`：勾选 5.1~5.8；在 5.4 下方加**缓期登记**（类目比对缓期到 M2：契约无申报类目入参，Q2-A 裁定）；
在 5.7 下方按 Q3 裁定加登记行；`5.1` 的「口径更正」行如与实际实现有出入则一并更正（原句保留）。
台账补「P/G 阶段完成线 + 全部裁定 + 未做清单」。

- [ ] **Step 5: commit + commit-check**

```bash
git add services/aicore/tests/integration/test_ocr_pipeline_mysql.py \
        openspec/changes/implement-aicore-service/tasks.md \
        docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/
git commit -m "test(aicore): AC-M1.11 四段可追溯的真库取证，并收口第 5 组登记"
```

---

## Self-Review

**1. Spec 覆盖（逐条对 `spec.md`）**

| `spec.md` 需求 / Scenario | 落在哪个 Task |
|---|---|
| 证照 OCR 自动核验 —— 识别成功返回字段与比对结论 | Task 3（字段提取）+ Task 4（比对）+ Task 7（回执） |
| 证照 OCR 自动核验 —— 识别失败或图像模糊转人工 | Task 6 |
| 图像脱敏前置与数据合规 —— 脱敏后方可对外调用 | Task 2（+ Task 3 的「脱敏失败时 Provider 未被调用」判据） |
| 图像脱敏前置与数据合规 —— 无合规协议不得调用 | **不在本组**：合规协议门在 `provider/guard.py`（Task 4.3 已实现，`compliance-missing` → `4003`），本组不重复 |
| 置信度分级 —— 输出附带分级 | Task 3（落库）+ Task 7（随输出返回） |
| AI 通道失败降级 —— 4003 与 5002 区分 | Task 6 |
| 模型与提示词血缘留痕 | Task 8（+ Q3 决定「随任务返回」的落法） |
| 人工复核驱动的准确率闭环 | **不在本组**（第 6 组）；本组只提供 `ocr_correction` 的**读**链路取证（Task 9 第 4 段） |
| 日志不含未脱敏数据 | Task 2/3（MUST NOT 记 `imageKey` 与字段值）；完整判据归第 11 组 `11.2` |
| **`tasks.md` 5.1~5.8** | Task 2 / 1+5 / 3 / 4 / 6 / 7 / 8 / 9 一一对应 |

**2. 占位符扫描**：全文无 `TBD` / 「类似 Task N」/ 无代码的代码步骤。两处**决策点**（Q3、`categoryMatch` 的 Q2-A）
都以「两条分支 + 各自的具体做法」写明，不是占位符。第 5.2 项的真实工作量是「补判据」而非重写，已在 Task 5 开头显式说明。

**3. 类型一致性**：`Desensitized.image_key`（Task 2 产出）↔ `provider.recognize(image_key=...)`（Task 3 消费）同名同型；
`MatchOutcome`（Task 4 产出）↔ 处理器 `match` 变量与 `ocr_result` 五列（Task 3）逐字段对应；
`load_task_result`（Task 7 产出）↔ `OcrResult.model_validate`（Task 7 消费）；
`update_model_meta`（Task 8 产出）↔ 处理器血缘写回（Task 8 消费）。跨任务无命名漂移。

**4. 已知缺口（如实登记，MUST NOT 读成已完成）**：
① 真实人脸/车牌检测器与真实 OSS 取图在 M1 **不引入**（无依赖、无配置）⇒ 本组交付的是
「Protocol + 确定性 fail-closed 实现 + 真实位置预留」，`M1 的 dev/prod 链路在没有真实图源时必然 4003`；
② `categoryMatch` 在 M1 恒 `false`（Q2-A）；
③ 纠错回流的生产者不在本组（`6.1` 缺口）；
④ 中间进度回写不在本组（终态写入由 4.5/4.7 的写回通道承担）。

## Execution Handoff

执行方式**已由用户裁定**（2026-09-20 方案 A）：Subagent-Driven（`subagent-driven-development`），
P 阶段 → 用户确认检查点 → G 阶段；工作区 `D:\progrom\.worktrees\aicore-architecture`（分支 `feature/aicore-ocr-k01`）。
本计划的台账：`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/progress.md`。
