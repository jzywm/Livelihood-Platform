### Task 3: OCR 编排处理器（`service/ocr_service.py`，Task 5.3 + 接线）

**Files:**
- Modify: `services/aicore/src/aicore/service/ocr_service.py`（1 行空壳 → 真处理器）
- Modify: `services/aicore/src/aicore/main.py:129-177`（组合根：建 CPU 池 + 建处理器 + 注入 `handlers`）
- Test: `services/aicore/tests/api/test_ocr_pipeline.py`（新）
- Modify: `services/aicore/tests/conftest.py`（给接口用例留**注真处理器**的口子）

**Interfaces:**
- Consumes: `TaskHandler` Protocol（`handle` 是 `async def handle(self, task: ClaimedTask) -> None`；`timeout_s` 是**方法**，`task_runner.py:456/:466`）；`ClaimedTask{task_id, task_type, account_id, created_at}`（`:331-334`）；`run_cpu_bound(fn: Callable[[], U], *, executor)`（**零参可调用**、`executor` 必填 keyword，`:1360`）；`cpu_pool(max_workers)`（现成建池工厂，`:1343`）；`TaskRunner(..., executor=...)`（`:491-499`）；`OcrProvider.recognize(*, image_key, doc_type, timeout_s) -> ProviderResult`（`provider/base.py:116-122`）；`OcrRepo.insert(session, entity, *, shard)`（`repository/ocr_repo.py:39`）。
- Produces: `OcrTaskHandler(factory, provider, source, detector, sink, cpu_pool, settings, clock)`，`handle()` 的副作用 = 写一行 `ocr_result_YYYYMM`。

**处理器逐字流程（实现按此，MUST NOT 增删语义）:**

```
1. shard = ShardKey(account_id=task.account_id, created_at=task.created_at)      # R5：分片月只从 created_at 来
2. with factory.primary_read_session(): row = TaskRepo.get_by_id(session, task.task_id, shard=shard)
   → input_json 取 {imageKey, docType, scene}；取不到 ⇒ ParamError(1002)（受理与执行的契约不一致，属内部缺陷，不得静默跳过）
3. raw = source.fetch(image_key=imageKey)         ← 失败 ⇒ ChannelFailureError(reason="image-source-missing") ⇒ 4003
4. des = await run_cpu_bound(functools.partial(desensitize, raw, task_id=task.task_id, detector=detector,
                                                sink=sink), executor=cpu_pool)   # 零参可调用 + 显式池
   ← 失败/超时 ⇒ 4003（R2）；**此步失败时 MUST NOT 调用 provider**（5.1 的验收句）
5. result = await provider.recognize(image_key=des.image_key, doc_type=docType, timeout_s=...)
   ← provider 抛 ProviderError 子类时**不 catch**：让它冒泡到执行器（core.errors 基类自带 4003/5002 映射），
     service MUST NOT import aicore.provider.errors（契约 2）
6. fields = _to_contract_fields(result)   ← R3：无置信度的字段剔除；若结果为空集 ⇒ ChannelFailureError
7. match = evaluate_match(fields, doc_type=docType, expiring_days=settings.cert_expiring_days,
                          today=clock().date())   # Task 4；`today` 是**必填**参数（纯函数 MUST NOT 读时钟）
8. needs_manual_review = _needs_manual_review(fields, match)   ← 复用 service/task/confidence.py 的分级（None/LOW ⇒ True）
9. with factory.write_session(): OcrRepo.insert(session, OcrResult(task_id=..., fields_json=..., validity=...,
   category_match=..., summary=..., suggestions_json=..., needs_manual_review=...), shard=shard)
```

- [ ] **Step 1: 写红用例（端到端：受理 → 执行器 → `ocr_result` 有行）**

`tests/api/test_ocr_pipeline.py`：

```python
def test_pipeline_writes_one_ocr_result_row_with_desensitized_values(
    api_client: TestClient, sandbox: SessionFactory, handler_runner: RunnerHarness
) -> None:
    """一条链路走通：受理落载荷 → 处理器读载荷 → 脱敏 → Mock 通道 → 落 ocr_result。

    `handler_runner` 是 conftest 新增的口子：把**真处理器**放进一个可在测试里手动驱动一轮的执行器，
    使接口用例不必连 Redis（env=test 不装配执行器，见 main.py:133）。
    """
    task_id = _submit(api_client, image_key="cert/oss/2026/07/ok.jpg", doc_type="BUSINESS_LICENSE")

    handler_runner.run_one()                      # 领一轮：等价于执行器领到这条任务

    with sandbox.primary_read_session() as session:
        result = OcrRepo().get_by_id(session, task_id, shard=SHARD_JULY)
    assert result is not None
    assert result.fields_json, "fields 不能为空（契约 required）"
    assert all("confidence" in field for field in result.fields_json)
    assert result.needs_manual_review in (0, 1)
    assert result.validity in {"VALID", "EXPIRING", "EXPIRED", "UNKNOWN"}
```

```python
def test_provider_is_never_called_when_desensitization_fails(
    api_client: TestClient, handler_runner: RunnerHarness, spy_provider: SpyOcrProvider
) -> None:
    """5.1 的验收句逐字：**脱敏失败时 Provider 未被调用**。"""
    task_id = _submit(api_client, image_key="cert/oss/2026/07/no-declaration.jpg",
                      doc_type="BUSINESS_LICENSE")   # 该图没有脱敏声明 ⇒ 脱敏必失败

    handler_runner.run_one()

    assert spy_provider.calls == [], "脱敏失败却调用了 Provider —— 违反 D4/R-03"
    assert handler_runner.last_error_code == "4003"
```

- [ ] **Step 2: 跑它，确认红因是「处理器还不存在」**

Run: `python -m pytest tests/api/test_ocr_pipeline.py -q -o addopts=""`
Expected: FAIL（`ImportError`：`OcrTaskHandler` 不存在）。**MUST NOT** 接受「因为任务被 5000 判失败所以红」这种红因——那是今天的现状（`handlers={}`），不是本任务要修的缺陷。

- [ ] **Step 3: 组合根接线（唯一允许装配具体实现的位置）**

`main.py`：`settings.env != "test"` 分支里建池 —— **复用现成工厂** `cpu_pool(settings.concurrency_limit)`
（`core/task_runner.py:1343`，线程名带 `CPU_THREAD_PREFIX`；MUST NOT 在组合根另写一份 `ThreadPoolExecutor(...)`，
两份建池方式会让"这次脱敏跑在哪个池里"失去可判定性），把该池**同时**注入
`TaskRunner(..., executor=pool)`（**参数名是 `executor`**，不是 `cpu_pool`；`task_runner.py:491-499`）
与 `OcrTaskHandler(..., cpu_pool=pool)`；`handlers={"OCR": ocr_handler}`。
关停时由组合根 `pool.shutdown(wait=False)`（**外部传入的池不归执行器关**：谁创建谁释放，见 `TaskRunner.__init__` 的
docstring `task_runner.py:506-507` 与 `main.py:211` 的既有注释——两处口径必须一致）。

`conftest.py`：新增 `handler_runner` 夹具（不连 Redis：直接构造 `TaskRunner` 的 store 替身或调用 `handler.handle(task)` 的薄包装，并记录异常里的 `code` 供断言 `last_error_code`），以及 `spy_provider`（记录 `calls` 的 `OcrProvider` 替身）。**MUST NOT** 为测试给生产类加「可替换引擎」入口。

- [ ] **Step 4: 跑它，确认绿；并跑受影响的既有用例**

Run: `python -m pytest tests/api tests/unit/test_task_registry.py -q -o addopts=""`
Expected: PASS。**两条会自己过期的判据会在此变红，必须按它们的要求补齐**（它们就是为此存在的）：
- `tests/api/test_confidence_grading.py:330` —— 要求补 ① `ocr_result.needs_manual_review` 的断言 ② 分级随输出返回（在 Task 7 完成后补端到端，本步骤先读该用例 docstring 并把要求抄进本任务的报告）；
- `tests/integration/test_main_assembly.py:462` —— `registered_handlers == ()` 需改为断言 `{"OCR"}`。

- [ ] **Step 5: 三源/分层门禁**

Run: `python -m pytest tests/structural -q -o addopts="" && python -m mypy --strict src && python -m importlinter.cli lint-imports`
Expected: 全绿（特别是「service 只可 import `provider.base`」——处理器 MUST NOT import `provider.errors`）。

- [ ] **Step 6: commit**

```bash
git add services/aicore/src/aicore/service/ocr_service.py services/aicore/src/aicore/main.py \
        services/aicore/tests/api/test_ocr_pipeline.py services/aicore/tests/conftest.py \
        services/aicore/tests/integration/test_main_assembly.py
git commit -m "feat(aicore): 落地 OCR 编排处理器并接上执行器（脱敏前置失败即拒外发）"
```

---
