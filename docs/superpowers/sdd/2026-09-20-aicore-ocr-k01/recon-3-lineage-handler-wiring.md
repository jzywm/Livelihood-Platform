# R3 只读取证：处理器接线 / 血缘写回 / 错误码链路（AICORE 第 5 组 K-01）

- 工作区：`D:\progrom\.worktrees\aicore-architecture`，分支 `feature/aicore-ocr-k01`，HEAD `2a9d6dd`（`git rev-parse HEAD` 已核）。
- 路径约定：仓库根 = 上述 worktree 根；源码在 `services/aicore/src/aicore/...`，用例在 `services/aicore/tests/...`。
- 纪律：本文件只登记**事实**与**出处**；每条结论均带 `文件:行号` 与逐字引用。未找到的一律写「代码里没有」。**不含实现建议。**
- 三类标注：`【权威文档】` 规定 · `【代码现状】` · `【不一致】` 文档/代码互相冲突。

---

## A. 处理器的契约

### A1 `TaskHandler` Protocol 的逐字定义

`services/aicore/src/aicore/core/task_runner.py:453-481`：

```python
class TaskHandler(Protocol):
    """任务处理器（由注册表的 `handler_ref` 经组合根解析后注入，见模块 docstring §三）。"""

    def timeout_s(self) -> float:
        """本处理器声明的**任务级**超时（`design.md:185`：处理器需声明自身超时）。
        ...
        """
        raise NotImplementedError

    async def handle(self, task: ClaimedTask) -> None:
        """执行任务。**成功即正常返回；失败 MUST 抛 `AiCoreError`（带业务码）**。
        ...
        """
        ...
```

| 问题 | 结论 | 出处 |
|---|---|---|
| `handle` 是 `async def` 还是 `def` | **`async def`**，逐字 `async def handle(self, task: ClaimedTask) -> None:` | `core/task_runner.py:466` |
| 入参类型 | `ClaimedTask`（位置参数，名 `task`） | 同上 |
| 返回类型 | `None` | 同上 |
| `timeout_s` 是属性还是方法 | **实例方法**，逐字 `def timeout_s(self) -> float:`（不是 `@property`、不是属性、不是 `async def`） | `core/task_runner.py:456` |
| 可选性（声明面） | Protocol 里是**必需成员**（无默认值、无 `Optional`） | `core/task_runner.py:456` |
| 可选性（运行面） | 执行器容错：`getattr(handler, "timeout_s", None)`；缺失 / 不可调用 / 调用抛异常 / 非数值 / `nan`·`inf` / `<= 0` 六类一律退 `FALLBACK_HANDLER_TIMEOUT_S = 1.0` 并记 ERROR | `core/task_runner.py:220`、`1068-1118` |
| `handle` 失败契约 | 逐字「**成功即正常返回；失败 MUST 抛 `AiCoreError`（带业务码）**」；非 `AiCoreError`（`ValueError` 等）「执行器**不吞**也不改写」、终态**不写** | `core/task_runner.py:467-472` |

### A2 `ClaimedTask` 的全部字段与「处理器能拿到什么」

`services/aicore/src/aicore/core/task_runner.py:322-334` 逐字：

```python
@dataclass(frozen=True, slots=True)
class ClaimedTask:
    """可领取任务的**最小**信息（不含 handler——handler 由注册表按类型解析后注入）。"""
    task_id: str
    task_type: str
    account_id: str
    created_at: datetime
```

| 字段 | 类型 | 含义（出处） |
|---|---|---|
| `task_id` | `str` | 任务号（主键） |
| `task_type` | `str` | 任务类型（`OCR` / …，来自 `ai_task.type`） |
| `account_id` | `str` | **分片键之一**；逐字「`account_id` 与 `created_at` 是**分片键**（`er.md` §5.2）」`core/task_runner.py:326` |
| `created_at` | `datetime` | 分片键之二（决定查/写哪张月表） |

**处理器能拿到哪些信息**（`handle(self, task: ClaimedTask)` 只收这一个参数，`core/task_runner.py:466`）：

- **能不能拿到 `account_id`**：**能**。`account_id: str` 就在 `ClaimedTask` 里（`core/task_runner.py:333`），由 `SqlTaskLeaseStore._to_claimable` 从行里取出（`repository/task_lease_store.py:431-435`）。
- **能不能拿到提交时的入参（`imageKey`/`docType`）**：**代码里没有**。三条独立证据：
  1. `ClaimedTask` 只有上述四个字段，无图像键、无证照类型（`core/task_runner.py:331-334`）；
  2. `ai_task` 的行列里没有 `image_key` / `doc_type` 列——`AiTask` 全列见 `repository/models.py:104-151`（`task_id`/`account_id`/`idem_key`/`type`/`status`/`progress`/`error_code`/`model_meta`/`is_eval_sample`/`created_at`/`finished_at`）；全库唯一的 `image_key` 列属于 `vision_qa_log`（`repository/models.py:485`），与 `ai_task` 无关；
  3. 提交侧只把二者用于**派生幂等键**：逐字 `digest = hashlib.sha256(f"{image_key}\x00{doc_type}".encode()).hexdigest()`（`service/task/submit.py:151`），落库的是 `idem_key`（`submit.py:199`），`image_key` / `doc_type` 本身不落 `ai_task`（`submit.py:196-208` 的 `AiTask(...)` 实参里没有它们）。

### A3 `TaskStore` 协议与 `SqlTaskLeaseStore` 的写回方法（逐字签名 + 可写列）

协议（`core/task_runner.py:337-404`）与实现（`repository/task_lease_store.py:193-401`）：

| 方法 | 协议逐字签名（行号） | 实现逐字签名（行号） | 能写的列（实现落点） |
|---|---|---|---|
| `list_claimable` | `def list_claimable(self, *, limit: int, now: datetime) -> Sequence[ClaimedTask]:`（`task_runner.py:360`） | `def list_claimable(self, *, limit: int, now: datetime) -> Sequence[ClaimedTask]:`（`task_lease_store.py:209`） | 只读（`SELECT`，`task_lease_store.py:227-236`） |
| `begin_attempt` | `def begin_attempt(self, task_id: str, *, account_id: str, created_at: datetime) -> None:`（`task_runner.py:371`） | 同签名（`task_lease_store.py:239`） | `status=PROCESSING`、`progress=1`、`finished_at=None` ⇒ **三列**（`task_lease_store.py:246-253`） |
| `mark_succeeded` | `def mark_succeeded(self, task_id: str, *, account_id: str, created_at: datetime, progress: int, finished_at: datetime) -> None:`（`task_runner.py:375-383`） | 同签名（`task_lease_store.py:255-263`） | `status=SUCCEEDED`、`progress=入参`、`finished_at` ⇒ **三列**（`task_lease_store.py:269-276`） |
| `mark_failed` | `def mark_failed(self, task_id: str, *, account_id: str, created_at: datetime, error_code: str, finished_at: datetime) -> None:`（`task_runner.py:387-395`） | 同签名（`task_lease_store.py:278-286`） | `status=FAILED`、`progress=读回的旧值`、`finished_at`、`error_code` ⇒ **四列**（`task_lease_store.py:305-316`） |
| `requeue` | `def requeue(self, task_id: str, *, account_id: str, created_at: datetime) -> None:`（`task_runner.py:399`） | 同签名（`task_lease_store.py:324`） | `status=PROCESSING`、`progress=0`、`finished_at=None` ⇒ **三列**（`task_lease_store.py:335-342`） |
| `_write_back`（内部唯一出口，非协议成员） | 代码里没有（协议里没有它） | `def _write_back(self, task_id: str, *, account_id: str, created_at: datetime, status: str, progress: int, finished_at: datetime | None, error_code: str | None = None) -> None:`（`task_lease_store.py:347-357`） | `status` / `progress` / `finished_at` + 可选 `error_code` ⇒ **三或四列**（`task_lease_store.py:375-385`） |

**能否写 `model_meta`（血缘）与 `progress`：**

| 列 | 现有写回能力 | 出处 |
|---|---|---|
| `progress` | **能写**：`begin_attempt` 写 1、`mark_succeeded` 写入参（执行器传 `SUCCEEDED_PROGRESS = 100`，`task_runner.py:269`、`1214`）、`requeue` 写 0；`mark_failed` 在**同一个写会话**里先读回现值再写回（`task_lease_store.py:305-307`、`393-401`） | `task_lease_store.py:246-253`、`269-276`、`305-316`、`335-342` |
| `model_meta` | **代码里没有任何写回入口**。五个方法的列集合里都没有它；`_write_back` 的形参也没有；协议也没有 | 同上各行 |
| `mark_failed` 的 progress 写回**不是原子保留** | 逐字：「**MUST NOT 读成"原子地保住了并发写入"**（评审用真 MySQL 实测过**丢失更新**：读到 `progress=10` → 另一个事务提交 `80` → 本方法把 `10` 写回去 → 最终 `10`）。它只是把**旧快照**写回去，读与写之间没有锁。」并登记：「真正的修复要给 `update_status` 一个"不动这一列"的表达（`progress` 不进展开列），那属于**共享列契约**的改动，应与 5.x「处理器开始回写进度」一起设计——本轮**不做**（控制者裁定）」 | `task_lease_store.py:292-303` |

另一个既有约束：写回 0 行必须炸出来——`TaskRowMissingError`（`task_lease_store.py:138-146`、`317-322`、`386-391`）。

### A4 `task_repo.py` 的 `update_status` / `status_update_statement`（Task 4.11 加过 `error_code`）

`services/aicore/src/aicore/repository/task_repo.py:34-42` 逐字：

```python
def status_update_statement(
    month: str,
    task_id: str,
    *,
    status: str,
    progress: int,
    finished_at: datetime | None,
    error_code: str | None = None,
) -> Update:
```

`task_repo.py:131-141` 逐字：

```python
    def update_status(
        self,
        session: Session,
        task_id: str,
        *,
        shard: ShardKey,
        status: str,
        progress: int,
        finished_at: datetime | None,
        error_code: str | None = None,
    ) -> int:
```

支持的列（`task_repo.py:69-76` 逐字）：

```python
    values: dict[str, object] = {
        "status": status,
        "progress": progress,
        "finished_at": finished_at,
    }
    if error_code is not None:
        values["error_code"] = error_code
```

⇒ 列集合 = `status` / `progress` / `finished_at`（+ 仅当 `error_code is not None` 时第四列）。逐字口径：「**不传时不出现该列**」「**传了时恰好四列**」（`task_repo.py:64-66`）。

**第 5 组若要把 `model_meta` 血缘合并写回 `ai_task`，现有能力够不够？**

【代码现状】**不够**。事实清单（只报事实）：

1. `status_update_statement` 的 `.values(...)` 里**没有** `model_meta`（`task_repo.py:69-76`）；`update_status` 也没有 `model_meta` 形参（`task_repo.py:131-141`）。
2. `TaskRepo` 内**没有第二个更新入口**（`task_repo.py` 全文只有 `insert` / `get_by_id` / `list_by_account` / `update_status` / `find_by_idem_key`，行号 `85` / `96` / `107` / `131` / `174`）。
3. 执行侧 `TaskStore` 协议 / `SqlTaskLeaseStore` **没有任何带 `model_meta` 形参的方法**（`core/task_runner.py:337-404`、`repository/task_lease_store.py:209-401`）。
4. 全 `src/` 里写 `model_meta` 的**唯一**落点在建行期：`model_meta={MODEL_META_THRESHOLDS_KEY: dict(thresholds)}`（`service/task/submit.py:204`）。
5. 该出处同时说明后续血缘来源：「另外四个血缘键（`channel` / `provider` / `modelVersion` / `promptVersion`）**要等真正调用通道之后才知道**，故这里**只**写 `thresholds` 一个键——第 5 组拿到 `ProviderResult.identity` 后用 `ProviderIdentity.as_model_meta()` 合并写回。」（`submit.py:185-187`）
6. `TaskRepo` 明确禁止整行覆盖：逐字「MUST NOT 用 `session.merge(entity)` 这类整行覆盖写法：`merge` 会把内存里那份实体的 `created_at` / `model_meta` / `is_eval_sample` 一起写回…（`model_meta` 是血缘快照，覆盖掉再也回不来）」`task_repo.py:51-53`。
7. 【权威文档】`services/aicore/docs/er.md:470` 逐字：「**血缘（2026-09-16 增）**：`model_meta` 必须随任务落库（通道/供应商/modelVersion/promptVersion/阈值快照）」；`er.md:330` 给出列形态：`{channel, provider, modelVersion, promptVersion, thresholds（high/medium）}`。

**最小缺口（事实陈述）**：缺一个能写/合并写 `model_meta` 这一 JSON 列的更新入口——`update_status` / `status_update_statement` 的列集合不含它，且既有契约强制每次写回都必带 `progress`（`task_repo.py:69-72`），而 `progress` 的「不动这一列」表达能力已被登记为「应与 5.x「处理器开始回写进度」一起设计」（`task_lease_store.py:299-301`）。

### A5 `main.py` 注入 `handlers={}` 的确切位置与 `TaskRunner` 构造形状

组合根 `services/aicore/src/aicore/main.py:139-159` 逐字（`handlers={}` 在 **`main.py:146`**）：

```python
        runner = TaskRunner(
            store=SqlTaskLeaseStore(engine_factory),
            locks=locks,
            # **空 mapping 是 M1 的事实，MUST NOT 用假处理器填满它**（工单 §2.8）：
            # `service/ocr_service.py` 此刻仍是空壳，注册表的 `handler_ref` 只是**字符串位置**。
            # 执行器遇到「没有对应处理器」的任务会**显式失败**（ERROR + `5000`），
            # 而不是静默跳过——故空映射是**可观测的现状**，不是被藏起来的缺口。
            handlers={},
            # 策略映射由**组合根**注入（这是唯一允许跨层装配的位置）：
            ...
            policies=dict(REGISTRY),
            config=RunnerConfig(
                lease_ms=settings.lease_ms,
                max_retries=settings.max_retries,
                concurrency_limit=settings.concurrency_limit,
            ),
        )
```

上下文：该构造在 `lifespan` 的 `if settings.env != "test":` 分支内（`main.py:133`），其上是 `RedisLockStore(...)`（`:134-138`），其下是 `runner_stop` / `runner_task` / `add_done_callback` / `app.state.task_runner = runner`（`:161-168`）。

`TaskRunner.__init__` 的形状要求（`core/task_runner.py:491-500` 逐字）：

```python
    def __init__(
        self,
        *,
        store: TaskStore,
        locks: LockStore,
        handlers: Mapping[str, TaskHandler],
        config: RunnerConfig,
        policies: Mapping[str, TaskPolicy] | None = None,
        executor: Executor | None = None,
    ) -> None:
```

| 形参 | 形状要求 | 出处 |
|---|---|---|
| `handlers` | `Mapping[str, TaskHandler]`，**必填**（无默认值）、keyword-only；拷贝进 `self._handlers = dict(handlers)` | `core/task_runner.py:496`、`533` |
| `policies` | `Mapping[str, TaskPolicy] | None = None`；`None` = 空映射，语义「失败一律按不可重试分流」 | `core/task_runner.py:498`、`509-513`、`534-536` |
| 策略的结构要求 | 本层只读两个成员：`task_type`（只进日志/文案）与 `retryable`（分流判据）；**刻意不声明 `timeout_s`** | `core/task_runner.py:407-450`、`427-435` |
| 装配事实可读 | `registered_handlers` / `registered_policy_types` 两个属性返回**排序后的元组** | `core/task_runner.py:561-570`、`572-582` |
| 注册表 → 解析约定 | 逐字「注册表（`service/task/registry.py`）给的是 `handler_ref` **字符串位置**，**由组合根 `main.py` 解析**：`importlib.import_module(module)` + `getattr(module, attr)` → 构造实例 → 以 `Mapping[str, TaskHandler]` 注入本类」 | `core/task_runner.py:85-87` |
| `handler_ref` 现状 | `OCR` 行为 `handler_ref="service.ocr_service"`；`service/ocr_service.py` 全文仅 1 行 docstring（空壳） | `service/task/registry.py:137`、`service/ocr_service.py:1` |

### A6 `tests/conftest.py` 的接口夹具如何装配；有没有可注入 handlers 的口子

`services/aicore/tests/conftest.py:381-394` 逐字：

```python
@pytest.fixture
def api_client(sandbox_engine: Engine) -> Iterator[TestClient]:
    """**经真组合根** + sqlite 沙盒的 API 客户端。

    顺序是硬要求：先 `with TestClient(app)` 触发 lifespan（装配 `app.state.settings`），
    **再**覆盖 `app.state.engine_factory` 为沙盒替身。
    反过来（先注入）会在 lifespan 里被真装配覆盖掉，而真装配指向 MySQL。
    """
    from fastapi.testclient import TestClient

    app = create_app()
    with TestClient(app) as client:
        app.state.engine_factory = _SandboxSessionFactory(sandbox_engine)
        yield client
```

| 事项 | 事实 | 出处 |
|---|---|---|
| 装配方式 | `create_app()` + `with TestClient(app)` 触发**真 lifespan**，然后覆盖 `app.state.engine_factory` 为 `_SandboxSessionFactory(sandbox_engine)` | `conftest.py:391-393` |
| 沙盒引擎 | `build_sqlite_engine()`，每用例一个内存库（`tests/support/db_sandbox.py`） | `conftest.py:371-378`、`24` |
| 替身形状 | 只实现 `write_session` / `primary_read_session` 两个上下文管理器 | `conftest.py:346-368` |
| 设计意图 | 逐字「注入 `app.state.engine_factory`（**组合根约定的装配点**），而不是 patch 某个函数」；「**MUST NOT** 为测试给 `repository.session.EngineFactory` 加"可替换引擎"的入口」 | `conftest.py:335-342` |
| **有没有 handlers 注入口** | **代码里没有**。`api_client` 只替换 `engine_factory` 一个装配点；且默认 env 是 `test`（`conftest.py:46` `"AICORE_ENV": "test"`），而 `main.py:133` 的 `if settings.env != "test"` 使执行器**根本不装配**、`app.state` 上也没有 `task_runner` | `conftest.py:381-394`、`conftest.py:46`、`main.py:133`、`tests/integration/test_main_assembly.py:421-424` |

**现有的三种「注入处理器」手法（都不在 conftest，且都不经 lifespan）**：

1. 用例自建 `TaskRunner(store=..., locks=..., handlers={TASK_TYPE: handler}, policies=..., config=...)`：`tests/api/test_ocr_submit.py:552-560`（`handlers={SUBMITTED_TASK_TYPE: handler}`，:555）、`tests/integration/test_failure_codes_mysql.py:142-148`（`handlers={TASK_TYPE: handler}`，:145）、`tests/unit/test_task_runner.py:412-435`（`Harness`）、`tests/unit/test_cpu_pool.py:263`、`tests/integration/test_runner_redis.py:183`、`:391`。
2. 用例直接调 `SqlTaskLeaseStore(...)` + `InMemoryLockStore` 佐证（`tests/api/test_ocr_submit.py:550-551`）。
3. 替换组合根**构造类**：`monkeypatch.setattr("aicore.main.TaskRunner", runner_cls)`（`tests/integration/test_main_assembly.py:285`，配套 :282-289 还替换 `get_settings` / `EngineFactory` / `RedisLockStore` / `SqlTaskLeaseStore` / `flush_logging`）。

### A7 会自己过期的判据（断言 `main.py` 仍是 `handlers={}`）

`services/aicore/tests/api/test_confidence_grading.py:315-334`。断言原文（`:330-334`）：

```python
    assert "handlers={}" in main_source, (
        "main.py 不再注入空 handlers ⇒ M1 的 OCR 执行可能已经落地："
        "请补两条端到端判据（① ocr_result.needs_manual_review ② 分级随输出返回），"
        "并删掉本用例与报告里的『待第 5 组补』"
    )
```

判定输入：`main_source = (Path(__file__).resolve().parents[2] / "src" / "aicore" / "main.py").read_text(encoding="utf-8")`（`:327-329`）。

docstring 逐字要求补的两条端到端断言（`:320-325`）：

```python
    - 今天：`main.py` 注的是 `handlers={}`（M1 的事实，Task 4.7 的 §2.8）⇒
      "通道 → 落库 `needs_manual_review` → 轮询返回分级"这条端到端链路**不存在**；
    - 第 5 组注入真实 OCR 处理器之后，这条会**自动变红**，提示必须补：
      ① 端到端断言 `ocr_result.needs_manual_review`；② 端到端断言分级随输出返回。
```

**同类的第二条（本问题未问，但同样会变红，登记为事实）**：`tests/integration/test_main_assembly.py:462-465`

```python
        assert runner.registered_handlers == (), (
            f"装配时注入了处理器 {runner.registered_handlers}：M1 的注册表此刻解析不出任何处理器，"
            f"MUST NOT 用假处理器填满它（工单 §2.8）"
        )
```

（该用例在 `env="dev"` 下跑装配线，`settings = _assembly_settings(env="dev", ...)`，`test_main_assembly.py:449`。）

---

## B. 错误码链路

### B8 通道失败 / 超时 / 熔断分别抛什么异常类（逐字类名 + 业务码）

`services/aicore/src/aicore/provider/errors.py:8-13` 逐字表：

```
| 异常 | 业务码 | 语义 | 谁产生 |
|---|---|---|---|
| `ProviderChannelFailureError` | `4003` | 等到了失败 | 真实通道、合规门 |
| `ProviderTimeoutError` | `5002` | 没等到响应（超时） | 超时护栏 |
| `ProviderCircuitOpenError` | `5002` | 熔断打开，未发请求 | 熔断器 |
```

| 异常类 | 逐字定义行 | 业务码出处 | 类 docstring 逐字 |
|---|---|---|---|
| `ProviderError`（基类） | `provider/errors.py:79-90` | 无码；逐字「**MUST NOT 被直接抛出**——它不带业务码，抛出去会落到 `5000`」 | `:83-84` |
| `ProviderChannelFailureError` | `provider/errors.py:93-108`（`class ProviderChannelFailureError(ProviderError, ChannelFailureError):`） | `4003`（继承 `ChannelFailureError`） | `:94`「等到了失败（`4003`）。三方失败 / 通道未就绪 / 合规门拒绝。」 |
| `ProviderTimeoutError` | `provider/errors.py:111-116`（`class ProviderTimeoutError(ProviderError, DependencyTimeoutError):`） | `5002`（继承 `DependencyTimeoutError`） | `:112`「没等到响应（`5002`）——**请求已发出**，对端没在时限内回应。」 |
| `ProviderCircuitOpenError` | `provider/errors.py:119-128`（`class ProviderCircuitOpenError(ProviderError, DependencyTimeoutError):`） | `5002` | `:120`「熔断打开（`5002`），**未发出任何请求**。」 |

`provider/guard.py` 的**抛出点**（护栏三件套）：

| 形态 | 抛/归类 | 行号 |
|---|---|---|
| 熔断 OPEN（发请求之前） | `raise ProviderCircuitOpenError(provider, operation, reason="circuit-open")` | `guard.py:263` |
| 半开期已有探测在飞 | `raise ProviderCircuitOpenError(provider, operation, reason="circuit-probe-in-flight")` | `guard.py:267` |
| `asyncio.wait_for` 超时（内建 `TimeoutError`） | `_Failure(kind="timeout", reason="timeout")` ⇒ 重试耗尽后 `ProviderTimeoutError`（`5002`） | `guard.py:349-353`、`380`、`219-223` |
| `httpx.TimeoutException` | 同上 | `guard.py:354-355` |
| `send` 自己抛 `ProviderError` | 「原样上抛」（记失败、不重试） | `guard.py:356-359` |
| `httpx.HTTPStatusError` 5xx / 429 | `_Failure(kind="channel", ...)` ⇒ `ProviderChannelFailureError`（`4003`） | `guard.py:360-363` |
| `httpx.HTTPStatusError` 4xx（非 429） | `raise ProviderChannelFailureError(..., reason=f"http-{status}")`（不重试） | `guard.py:364-369` |
| `httpx.TransportError` | `_Failure(kind="channel", reason="transport-error")` ⇒ `ProviderChannelFailureError`（`4003`） | `guard.py:370-371` |
| `ValueError` / `TypeError` 等编程错误 | 「**原样上抛**」（不计入熔断窗口） | `guard.py:30`、`:36-39` |
| 合规门拒绝（既有先例） | `raise ProviderChannelFailureError(NAME, operation, reason="compliance-missing")` ⇒ `4003` | `provider/cloud_ocr.py:335`、`cloud_vision.py:291`、`deepseek.py:315` |

【不一致】**`guard.py:60` 的 docstring 把熔断写成 `4003`**，与同文件代码、与 `provider/errors.py` 都冲突。逐字：

> `cooldown_s` 内所有调用在**发请求之前**被拒（`ProviderCircuitOpenError`，`4003`：熔断的成因是「通道已经坏了」，与 `errors.py` 的归属口径一致）；（`guard.py:58-60`）

而 `ProviderCircuitOpenError` 实际继承 `DependencyTimeoutError` ⇒ `5002`（`provider/errors.py:119-128`、`core/errors.py:395-398`）；`provider/errors.py:16-40` 已把「熔断归 `5002`」记为「控制者的**一处已修正错误**」，并点名 `_common/openapi.yaml:208 - 5002 # 依赖超时 / 熔断`。

### B9 `core/errors.py` 中与本次相关的四个码

`services/aicore/src/aicore/core/errors.py:22-33` 逐字表（摘相关四行）：

```
| `1003` | 400（框架校验为 422） | 枚举或范围非法 | `ParamError(code=1003)` / 校验枚举或范围失败 |
| `4003` | 502 | 大模型 / 视觉 API 失败 | `ChannelFailureError` |
| `5000` | 500 | 内部错误 | 未预期异常的兜底处理器 |
| `5002` | 504 | 依赖超时 / 熔断 | `DependencyTimeoutError` |
```

| 码 | 类名 | 常量与类定义行 | 语义原句 |
|---|---|---|---|
| `1003` | `ParamError(code=1003)` | 常量 `PARAM_VALUE_CODE: Final = 1003`（`:137`）；类 `:313-335`，构造期只接受 `PARAM_ERROR_CODES`（`:328-334`） | `:26`「枚举或范围非法」；`get_policy` 对未注册类型抛它（`service/task/registry.py:199-203`） |
| `4003` | `ChannelFailureError` | `:386-392` | `:387`「大模型 / 视觉 API 失败（`4003`，HTTP 502）：**等到响应但响应是失败**。」`：389`「与 `DependencyTimeoutError` 严格区分：两者计数与告警口径不同。」 |
| `5000` | 常量 `INTERNAL_ERROR_CODE: Final = 5000`（`:152`） | 基类缺省码 `AiCoreError.code: int = INTERNAL_ERROR_CODE`（`:301`）；执行器侧 `HandlerNotResolvedError.code: int = INTERNAL_ERROR_CODE`（`core/task_runner.py:275-297`，`:297`） | `:32`「内部错误 | 未预期异常的兜底处理器」；`HandlerNotResolvedError` docstring `core/task_runner.py:285-295` 逐字给出「为什么是 `5000` 而不是 `1003` / `4003` / `5002`」 |
| `5002` | `DependencyTimeoutError` | `:395-398` | `:396`「依赖超时 / 熔断（`5002`，HTTP 504）：**没等到响应**。」 |

执行器取 `5002` 的具体落点：任务级超时构造 `DependencyTimeoutError(f"任务 {claimed.task_id} 超过处理器声明的超时 {declared_timeout}s")`（`core/task_runner.py:779-782`）。

### B10 处理器异常 → `FAILED` + `error_code` 的确切链路

逐跳（均在 `services/aicore/src/aicore/core/task_runner.py`）：

| # | 位置 | 逐字 / 说明 |
|---|---|---|
| 1 | `:766` | `handler_task = asyncio.create_task(handler.handle(claimed))` |
| 2 | `:767-771` | `done, _pending = await asyncio.wait({handler_task, heartbeat}, timeout=declared_timeout, return_when=asyncio.FIRST_COMPLETED)` |
| 3 | `:772-782` | `if not done:` ⇒ `timed_out = True`；`error = DependencyTimeoutError(...)`（`5002`） |
| 4 | `:783-785` | `elif heartbeat in done:` ⇒ `lease_lost = True`（不写任何终态） |
| 5 | `:787-790` | `handler_task.result()` → `except AiCoreError as exc: error = exc` （**唯一的异常捕获点**） |
| 6 | `:791-792` | `else: succeeded = True` |
| 7 | `:804-810` | `if not lease_lost:` → 成功走 `_mark_succeeded`，否则 `assert error is not None` + `await self._handle_failure(claimed, policy, resolved, error)` |
| 8 | `:1120-1126` | `async def _handle_failure(self, claimed: ClaimedTask, policy: TaskPolicy | None, claim: TaskClaim, error: AiCoreError) -> None:` |
| 9 | `:1135-1136` | 逐字「`error_code` MUST 取异常自带的 `AiCoreError.code`，MUST NOT 由本层猜」 |
| 10 | `:1164` | `if retryable and attempt <= self._config.max_retries:` ⇒ `requeue` + `defer` + `release`（`:1165-1187`） |
| 11 | `:1188-1195` | 否则 `await run_in_threadpool(self._store.mark_failed, claimed.task_id, account_id=..., created_at=..., error_code=str(error.code), finished_at=self.now())` |
| 12 | `repository/task_lease_store.py:278-322` | `mark_failed` 开写会话、读回 `progress`、调 `self._repo.update_status(..., error_code=error_code)`；`affected == 0` ⇒ `TaskRowMissingError` |
| 13 | `repository/task_repo.py:163-172` → `:69-76` | `update_status` 组语句；`values["error_code"]` 仅非 `None` 时进列 |

**「两个码分别计数」的既有证据**（`services/aicore/tests/integration/test_failure_codes_mysql.py`）：

| 用例名 / 位置 | 覆盖 |
|---|---|
| `test_two_failure_codes_land_separately_on_the_real_db`（`:227`） | §3.1 + §3.2 + §3.4：两行码各自正确、互不串 + `GROUP BY error_code` ⇒ `{4003: 1, 5002: 1}`（`:248-253`） |
| `test_failure_code_classification_guard_discriminates`（`:283`） | 判别力自证：把 `error_code=str(error.code)`（`:300`）变异成 `error_code="4003"`（`:301`）⇒ 判据必红（`:318-326`） |
| `test_timeout_path_comes_from_a_real_timeout_not_a_reused_channel_failure`（`:413`） | §3.4 来源对：`error_exc.code == 4003`、`timeout_exc.code == 5002`、且 `not isinstance(timeout_exc, ProviderChannelFailureError)`（`:444-450`） |
| 计数本体 | `_counts_by_error_code`（裸 SQL `WHERE status='FAILED' GROUP BY error_code`，`:168-183`）+ `_assert_counts_are_separated`（`:215-221`） |

配套的测试替身：`_FaultingOcrHandler`（`:90-107`，真调 mock 通道、不 try/except）+ `MockFault(kind="error"/"timeout")`（`provider/mock.py:134-154`，表逐字 `kind="timeout"` ⇒ `exc.code == 5002`、`kind="error"` ⇒ `exc.code == 4003`）。

### B11 「脱敏失败」该抛哪个异常 / 码

**有没有「脱敏」专用的类**：【代码现状】**代码里没有**。`services/aicore/src/aicore/service/desensitize.py` 全文 9 行、只有模块 docstring，**没有 import、没有 class、没有函数**（`:1-9`）。逐字首两行：

```
"""图像脱敏前置阶段。

【合规红线 D4 / R-03】脱敏失败或超时 MUST 拒绝外发，MUST NOT 出现「异常后继续执行」
```

**权威文档规定**：

| 出处 | 逐字 |
|---|---|
| `openspec/changes/implement-aicore-service/tasks.md:61`（5.1 原始行） | 「实现图像脱敏前置阶段（人脸 / 车牌检测后不可逆处理，产出脱敏后对象；**脱敏失败或超时即拒绝外发**，任务转 `MANUAL_REVIEW` + `4003`，不得放行原图）【R-03/R-05】」 |
| `tasks.md:62`（2026-09-20 口径更正，用户裁定 (a)） | 「本行「任务转 `MANUAL_REVIEW` + `4003`」与用户 2026-09-20 裁定 **(a)** 冲突，**以裁定 (a) 为准**：M1 的失败终态**只有 `FAILED`**，`4003` 是它的 `error_code`……故 5.1 的落地形态是：脱敏失败/超时 → **拒绝外发** + 任务置 `FAILED` + `error_code='4003'`；**MUST NOT** 写 `MANUAL_REVIEW`。」 |
| `design.md:62`（D4） | 「若脱敏失败或超时，任务直接转人工复核（`4003` / `MANUAL_REVIEW`），**不得以「脱敏失败但先发出去」的方式继续**。」 |
| 机械约束 | 「**没有任何代码路径会把任务置成 `MANUAL_REVIEW`**」（`tests/structural/test_no_manual_review_writes.py:1`、`:100-119`） |

【不一致】`design.md:62` 仍写 `4003` / `MANUAL_REVIEW`，未同步 `tasks.md:62` 更正后的「只有 `FAILED`，`4003` 是 `error_code`」。

**现有异常类里哪个语义最贴**（逐字引用各自 docstring 的适用场景）：

| 候选 | docstring 逐字适用场景 | 与「脱敏失败」的语义距离（事实） |
|---|---|---|
| `ChannelFailureError`（`core/errors.py:386-392`，`4003`） | `:387`「大模型 / 视觉 API 失败（`4003`，HTTP 502）：**等到响应但响应是失败**。」 | 脱敏失败**没有发出任何通道请求**、也没有等到响应 |
| `ProviderChannelFailureError`（`provider/errors.py:93-108`，`4003`） | `:94`「等到了失败（`4003`）。三方失败 / 通道未就绪 / **合规门拒绝**。」——「合规门拒绝」是本服务里语义最近的先例（合规前置拒绝 ⇒ 4003，`provider/cloud_ocr.py:335`） | 同上；且 **service 层不能 import 它**（见下） |
| `DependencyTimeoutError`（`core/errors.py:395-398`，`5002`） | `:396`「依赖超时 / 熔断（`5002`，HTTP 504）：**没等到响应**。」 | 脱敏既非超时也非熔断（除非脱敏本身超时，此时 `tasks.md:61` 也把它归 4003 一档） |
| `HandlerNotResolvedError`（`core/task_runner.py:275-297`，`5000`） | 逐字「任务类型**没有可用处理器**（业务码 `5000`，内部错误）」 | 与脱敏无关 |
| 脱敏专用类 | **代码里没有** | — |

**分层约束（事实）**：`services/aicore/.importlinter:34-52` 的契约 2 `service-provider-impl` 把 `aicore.provider` **整包**列为 `aicore.service` 的 forbidden，`ignore_imports` 只放行 `aicore.service.** -> aicore.provider.base`（`:62-63`）。故 service 层若要抛 `4003` 的既有类，可用的只有 `aicore.core.errors.ChannelFailureError`（`core` 不在该禁令面内），**不能**用 `aicore.provider.errors.ProviderChannelFailureError`。

---

## C. 超时与并发口径

### C12 `Settings` 里与执行相关的字段（名 / 类型 / 默认值 / 校验）

`services/aicore/src/aicore/core/config.py`：

| 字段 | 类型与校验（逐字） | 默认值 | 行号 |
|---|---|---|---|
| `ai_call_timeout_s` | `float = Field(default=5.0, gt=0)` | `5.0` | `:362`（docstring `:363-370`：单次模型调用超时，出处《高并发》L317「AI 5s」/ L423） |
| `provider_max_retries` | `int = Field(default=5, ge=0)` | `5` | `:372`（docstring `:378-382` 明确与 `max_retries` 的区别：本字段是**单次调用内**的通道重试） |
| `circuit_error_ratio` | `float = Field(default=0.5, gt=0, le=1)` | `0.5` | `:384` |
| `circuit_cooldown_s` | `float = Field(default=10.0, gt=0)` | `10.0` | `:396` |
| `concurrency_limit` | `int = Field(default=4, ge=1)` | `4` | `:405` |
| `lease_ms` | `int = Field(default=30000, ge=1)` | `30000` | `:406` |
| `max_retries` | `int = Field(default=3, ge=0)` | `3` | `:407`（**任务级**重试，转人工的判据） |
| `confidence_high` | `float = Field(default=0.9, ge=0, le=1)` | `0.9` | `:419` |
| `confidence_medium` | `float = Field(default=0.7, ge=0, le=1)` | `0.7` | `:422` |
| `budget_alert_ratio` | `float = Field(default=0.8, gt=0, lt=1)` | `0.8` | `:403` |
| `budget_degrade_ratio` | `float = Field(default=1.0, gt=0, le=1)` | `1.0` | `:404` |
| `daily_quota_per_account` | `int = Field(ge=1)`（**无默认值**） | 必填 | `:401` |
| `daily_budget_total` | `int = Field(ge=1)`（**无默认值**） | 必填 | `:402` |
| `env` | `Env = "dev"`（`type Env = Literal["dev", "test", "prod"]`，`:80`） | `dev` | `:293` |

跨字段校验（`model_validator(mode="after")`，`:487-589`）：`confidence_medium > confidence_high` 拒绝启动（`:575-582`）；`budget_degrade_ratio < budget_alert_ratio` 拒绝启动（`:538-544`）；`env=prod` + `provider=mock` 拒绝（`:503-507`）。

【代码现状】**`Settings` 里没有任何任务级超时字段**（全字段见 `:292-427`），这是事实；任务级超时只由处理器声明（见 C13）。

### C13 任务级超时 vs 单次模型调用超时分别取自哪里

| 口径 | 取值来源（逐字） | 行号 |
|---|---|---|
| **任务级超时** | `handler.timeout_s()`——`TaskHandler` 协议成员；执行器经 `declared_timeout = self._declared_timeout_s(handler)` 取，再 `await asyncio.wait(..., timeout=declared_timeout, ...)` | `core/task_runner.py:456`、`:758`、`:767-771` |
| 任务级超时的兜底 | `FALLBACK_HANDLER_TIMEOUT_S: Final = 1.0`（六类不可用声明一律退它） | `core/task_runner.py:220`、`:1068-1118` |
| 任务级超时**不**取策略里的 `timeout_s` | 逐字「`timeout_s` **刻意不在本 Protocol 里**（这是一条被用例钉住的纪律）……注册表行内的 `timeout_s` 是**配置默认值快照、不是权威值**」，并由 `tests/unit/test_task_runner.py::test_runner_never_reads_policy_timeout` 用 AST 断言钉住 | `core/task_runner.py:427-435` |
| **单次模型调用超时** | `await asyncio.wait_for(send(), timeout=config.timeout_s)`（`guarded_call`）；`config` 由 `guard_config_from(settings)` 映射 `timeout_s=settings.ai_call_timeout_s` | `provider/guard.py:349`、`:181-186` |
| 通道侧再取较小值 | 逐字「调用侧声明的超时与平台护栏 `ai_call_timeout_s` 取**较小值**」⇒ `return min(declared_s, self._config.ai_call_timeout_s)` | `provider/deepseek.py:208-214` |

**两者是否可能互相冲突**：可能，且量级实测可算（事实 + 出处，不做方案）：

- 通道护栏的单次调用允许 **6 次尝试**：逐字「`attempts = config.max_retries + 1`」（`guard.py:346`），`provider_max_retries` 默认 5（`config.py:372`）；退避逐字「第 n 次失败后睡 `backoff_base_s * backoff_factor ** (n - 1)`，n 从 1 起（`max_retries = 5` → 睡 `[1, 2, 4, 8, 16]`，尝试共 6 次）」（`guard.py:329-330`、`:382`）。
- 故一次通道调用的最坏耗时 ≈ `6 × 5.0s`（每次 `wait_for` 上限）+ `1+2+4+8+16 = 31s`（退避）= **≈61s**。
- 而注册表 `OCR` 行的超时是**借来的** `Settings.ai_call_timeout_s` 快照（默认 5.0s）：`registry.py:117`、`:135`、注释 `:46-53` 逐字「这是**从调用级超时借用**的值，不是独立定档的任务超时」。
- 即：若处理器按该借用值声明任务级 `timeout_s() = 5.0`，任务级超时会在**通道重试序列尚未跑完**时先到，执行器判 `DependencyTimeoutError`（`5002`）并写 `FAILED`（`core/task_runner.py:772-782`、`:1188-1195`），此后 `_dissolve_task` 取消处理器（`:801-802`）。
- 文档侧已登记这个风险：逐字「**风险已登记**：Task 4.7 实现执行器时若发现借用值不合适，需要回来改这里。」（`registry.py:53`）

### C14 `service/task/registry.py` 里 `OCR` 行的 `timeout_s` 取自什么，以及 `get_policy` 现读配置的机制

| 事项 | 逐字 / 事实 | 出处 |
|---|---|---|
| `OCR` 行 | `"OCR": TaskPolicy(task_type="OCR", result_schema="OcrResult", timeout_s=_BORROWED_TIMEOUT_S, retryable=True, handler_ref="service.ocr_service", implemented=True,)` | `registry.py:132-139` |
| `timeout_s` 取自 | `_BORROWED_TIMEOUT_S: Final[float] = float(Settings.model_fields["ai_call_timeout_s"].default)`（⇒ 默认 `5.0`） | `registry.py:117`、`:135` |
| 快照性质 | 逐字「行内 `timeout_s` 是 `_BORROWED_TIMEOUT_S` 快照，**不是权威值**；权威超时经 `get_policy` 现读。」 | `registry.py:129` |
| 现读机制 | `get_policy(task_type, *, settings: Settings | None = None) -> TaskPolicy`；未注册 ⇒ `ParamError(code=PARAM_VALUE_CODE)`（`1003`）；末行逐字 `return replace(REGISTRY[task_type], timeout_s=_resolve_timeout_s(settings))` | `registry.py:179`、`:198-203`、`:204-205` |
| 现读实现 | `_resolve_timeout_s(settings)`：`resolved = get_settings() if settings is None else settings` → `return resolved.ai_call_timeout_s`；docstring 逐字「**每次调用都读**（`get_settings()` 本身有 `lru_cache`，故这是"读缓存"而非"每次重建"）」 | `registry.py:168-176` |
| 为什么行内不直接调 `get_settings()` | 逐字「那会让「import 本模块」变成一次配置解析……绕过 `core/config.py` 的启动期 `ConfigRejected` 路径」 | `registry.py:105-108` |

### C15 `core/task_runner.py` 中与「处理器执行」直接相关的可用入口

| 入口（逐字签名） | 行号 | 与处理器执行的关系 |
|---|---|---|
| `def timeout_s(self) -> float:` | `:456` | 处理器声明的任务级超时（协议成员） |
| `async def handle(self, task: ClaimedTask) -> None:` | `:466` | 处理器执行体（协议成员） |
| `async def execute(self, claimed: ClaimedTask, *, claim: TaskClaim | None = None) -> None:` | `:632` | 单任务执行全流程（含处理器 task 与心跳） |
| `def _declared_timeout_s(self, handler: TaskHandler | None) -> float:` | `:1068` | 解析处理器超时声明 + 六类兜底 |
| `async def _handle_failure(self, claimed: ClaimedTask, policy: TaskPolicy | None, claim: TaskClaim, error: AiCoreError) -> None:` | `:1120-1126` | 失败分流（`requeue` / `mark_failed`） |
| `async def _mark_succeeded(self, claimed: ClaimedTask, claim: TaskClaim) -> None:` | `:1207` | 成功终态 + 释放租约 |
| `async def _dissolve_task(task: asyncio.Task[None] | None, *, deadline: float | None = None) -> None:` | `:1263-1265` | 取消处理器 task 并**有界**等待（租约丢失 / 超时 / `finally` 兜底） |
| `def cpu_pool(max_workers: int) -> ThreadPoolExecutor:` | `:1343` | 专用 CPU 池（线程名前缀 `aicore-cpu`） |
| `async def run_cpu_bound[U](fn: Callable[[], U], *, executor: Executor) -> U:` | `:1360` | CPU 密集下池机制；**`executor` 必须显式传入、MUST NOT 有默认值**（`:1366-1371`） |
| `def executor(self) -> Executor:`（`@property`） | `:551-554` | 「本实例使用的执行器（供用例与排障断言「用的是哪个池」）」 |
| `FALLBACK_HANDLER_TIMEOUT_S: Final = 1.0` | `:220` | 超时兜底值 |
| `async def claim_once(self) -> ClaimedTask | None:` | `:594` | 领取（处理器拿到的那份快照由此产生） |
| `async def run_once(self) -> bool:` | `:827` | 跑一轮（用例与集成侧的最小驱动入口） |
| `def registered_handlers(self) -> tuple[str, ...]:` | `:561-570` | 「已注册处理器的类型名（**排序后的元组**，供组合根打启动日志与用例断言）」 |

**被废弃 / 未接线的命名**：与「处理器执行」直接相关的范围内，**代码里没有**发现废弃或未接线的命名——`CANCEL_WAIT_TIMEOUT_S`（`:263`）在用（`:801`、`:1315`），`_dissolve_task`（`:1263`）在用（`:802`、`:825`）。（背压 / 信号量本体 `run_forever` / `_execute_with_permit` / `_drain_inflight`（`:840`、`:988`、`:1254`）属领取与并发封顶，按要求不展开。）

**一条接线事实**：`run_cpu_bound` 在 `src/` 下**零调用点**——【权威文档】`openspec/changes/implement-aicore-service/tasks.md:48` 缩进登记行逐字：「`run_cpu_bound`（`src/aicore/core/task_runner.py`）在 `src/` 下**零调用点**（唯一出现处是它的定义与文档）⇒ CPU 密集链路（图像解码 / 脱敏 / 哈希存证）**本阶段根本没接上**」；而处理器只拿到 `ClaimedTask`（`:466`），拿不到 `TaskRunner` 或 `executor`（`:551-554` 是 `TaskRunner` 的属性）。

---

## 缺口 / 冲突 清单

> 只登记事实与出处，不含处置方案。

**缺口（代码里没有的能力）**

| # | 缺口 | 出处 |
|---|---|---|
| G1 | `ClaimedTask` 不含提交入参：`imageKey` / `docType` 既不在快照类型里，也不在 `ai_task` 任何列上（全库唯一的 `image_key` 列属 `vision_qa_log`），提交侧只把它们用于派生 `idem_key` ⇒ 处理器无从得知「要识别哪张图 / 哪种证照」 | `core/task_runner.py:331-334`；`repository/models.py:104-151`、`:485`；`service/task/submit.py:151`、`:199` |
| G2 | 执行侧**没有** `model_meta` 的写/合并写入口：`TaskStore` 协议、`SqlTaskLeaseStore` 五个方法、`_write_back`、`update_status` / `status_update_statement` 的列集合都没有它；全 `src/` 只在建行期写一次 | `core/task_runner.py:337-404`；`repository/task_lease_store.py:239-401`；`repository/task_repo.py:69-76`；`service/task/submit.py:204` |
| G3 | 写回语句**必带 `progress`**，没有「不动这一列」的表达；`mark_failed` 只能读回旧值再写回，且其非原子性已被真库实测登记 | `repository/task_repo.py:69-72`；`repository/task_lease_store.py:292-303`（逐字：「真正的修复要给 `update_status` 一个"不动这一列"的表达……应与 5.x「处理器开始回写进度」一起设计——本轮**不做**」） |
| G4 | 接口夹具**没有**处理器注入口：`api_client` 只替换 `app.state.engine_factory`；且默认 `env=test` 使执行器根本不装配（`app.state` 上无 `task_runner`）。现存注入手法只有「用例自建 `TaskRunner`」与「`monkeypatch.setattr("aicore.main.TaskRunner", ...)`」 | `tests/conftest.py:381-394`、`:46`；`main.py:133`；`tests/integration/test_main_assembly.py:285`、`:421-424`；`tests/api/test_ocr_submit.py:552-560` |
| G5 | `service/desensitize.py` 是**纯 docstring 空壳**（9 行，无 import / class / 函数），没有任何「脱敏专用」异常类 | `service/desensitize.py:1-9` |
| G6 | `run_cpu_bound` 在 `src/` 下零调用点，且处理器拿不到 `TaskRunner.executor`（唯一持有 CPU 池的引用） | `tasks.md:48`；`core/task_runner.py:1360`、`:551-554`、`:466` |

**冲突 / 会自过期的判据**

| # | 冲突 | 出处 |
|---|---|---|
| C1 | 两条**会自己过期**的判据：`assert "handlers={}" in main_source`；`assert runner.registered_handlers == ()` | `tests/api/test_confidence_grading.py:330-334`（要求补 `① ocr_result.needs_manual_review` / `② 分级随输出返回`，docstring `:320-325`）；`tests/integration/test_main_assembly.py:462-465` |
| C2 | 文档对「脱敏失败」的终态与码**不一致**：`tasks.md:62` 的口径更正为「只有 `FAILED`，`4003` 是它的 `error_code`」，而 `design.md:62` 仍写 `4003` / `MANUAL_REVIEW`；`MANUAL_REVIEW` 被结构用例机械拦死 | `tasks.md:61-62`；`design.md:62`；`tests/structural/test_no_manual_review_writes.py:1`、`:100-119` |
| C3 | `guard.py:60` 的 docstring 把熔断写成 `4003`，与同文件代码（`ProviderCircuitOpenError` ⇒ `5002`）及 `provider/errors.py:11-12` 表冲突；`provider/errors.py:16-40` 已把「熔断归 `5002`」记为已修正错误 | `provider/guard.py:58-60`；`provider/errors.py:11-12`、`:119-128`；`core/errors.py:395-398` |
| C4 | 任务级超时（处理器声明）与通道级最坏耗时量级不一致：通道 6 次尝试 + `[1,2,4,8,16]` 退避 ≈ 61s，而注册表借用的 `timeout_s` 是 `ai_call_timeout_s`（默认 5.0s）；`registry.py:53` 已逐字登记「风险已登记」 | `provider/guard.py:329-330`、`:346`、`:349`、`:382`；`core/config.py:362`、`:372`；`service/task/registry.py:46-53`、`:117`、`:135`；`core/task_runner.py:767-782` |
| C5 | service 层**不能**抛 `ProviderChannelFailureError`（契约 2 禁 `aicore.service → aicore.provider` 整包，只放行 `provider.base`）；语义最近的「合规门拒绝 ⇒ `4003`」恰在该被禁的模块里 | `.importlinter:34-52`、`:62-63`；`provider/errors.py:94`；`provider/cloud_ocr.py:335` |
