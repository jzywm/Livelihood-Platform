# Task 7 独立评审：`GET /aicore/tasks/{taskId}` 结果回执（tasks.md 5.6）

**结论：`Changes requested`**

源码功能正确、五项门禁全绿（默认段 `1472 passed`、集成段 `64 passed`、ruff/mypy --strict/lint-imports 均通过），
**无 Critical**。判 `Changes requested` 的唯一理由是本任务**自己的验收判据**有两条 Important 缺陷：
① 三态里 `PROCESSING` 那一态的判据**没有判别力**（第 5 次"恒真假绿"，我由变异实证）；
② "先判归属、再读结果"这条越权红线**没有任何判据**（我把顺序反转后，跨账号 + 违约结果行的响应从 `403/2002` 变成 `500/5000`，而**全量默认段仍 1472 全绿**）。
两条都只需要加/改用例与登记，**不需要改功能代码**。

---

## 0. 评审对象与环境

| 项 | 值（我自己核过） |
|---|---|
| 仓库/工作树 | `D:\progrom\.worktrees\aicore-architecture`（分支 `feature/aicore-ocr-k01`） |
| HEAD | `015fd03b1327d3b4695d9ff3e3d9595ee6e6afac` = `015fd03` |
| 交付变更集 | `git diff --shortstat 56ca576..015fd03` → ` 4 files changed, 1317 insertions(+), 84 deletions(-)` |
| 交付文件（`git diff --name-only 56ca576..015fd03`） | `services/aicore/src/aicore/api/tasks.py`、`services/aicore/src/aicore/service/task/query.py`、`services/aicore/tests/api/test_confidence_grading.py`、`services/aicore/tests/api/test_task_poll.py` |
| 工作树状态 | `git status --porcelain` → 仅 `?? docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-7-report.md`（报告未入库，本轮也未入库） |
| 评审报告落点 | `.superpowers/sdd/2026-09-20-aicore-ocr-k01/review-task-7.md`（`git check-ignore -v` → `.superpowers/sdd/.gitignore:1:*`，已忽略） |

**本轮纪律**：只读受控文件（两次为复现 F 做的源码变异均为**临时**且已按字节还原，见 §6）；未 `commit`、未 `git add`、未 `git stash`；唯一写入的仓库内文件是本报告。

### 0.1 证据索引（仓库外，可复跑）

| 路径 | 内容 |
|---|---|
| `D:\progrom\.gate-default.txt` | 默认段门禁原始输出 |
| `D:\progrom\.gate-integration.txt` | 集成段门禁原始输出 |
| `D:\progrom\.review-scratch\test_zz_probe_f.py` | 我的独立探针（12 passed；本报告引用的 `PROBE ...` 行都出自它） |
| `D:\progrom\.probe-final.txt` | 探针完整输出（含各场景的原始响应体） |
| `D:\progrom\.probe-out3.txt` / `.probe-mm.txt` | 变异/单测场景的中间输出 |

探针跑法（`cwd = services/aicore`，**必须在仓库外**，故用 `-p tests.conftest` 手工挂夹具）：

```
$ $env:PYTHONPATH='D:\progrom\.worktrees\aicore-architecture\services\aicore'
$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -q -s -p no:randomly -p tests.conftest `
      -p no:cacheprovider D:\progrom\.review-scratch\test_zz_probe_f.py
12 passed, 4 warnings in 0.59s
```

---

## 1. 门禁（原始输出，各跑一次、不并发）

```
$ cd services/aicore
$ $env:PYTHONUTF8='1'
$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration" -q
........................................................................ [  4%]
...
1472 passed, 13 skipped, 64 deselected, 2 warnings in 76.79s (0:01:16)

$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -m integration -q
................................................................         [100%]
64 passed, 1485 deselected in 30.87s

$ .\.venv\Scripts\python.exe -m ruff check .
All checks passed!

$ .\.venv\Scripts\python.exe -m mypy --strict src
Success: no issues found in 62 source files

$ .\.venv\Scripts\lint-imports.exe
Analyzed 62 files, 123 dependencies.
api 层不得直接依赖 repository / provider KEPT
service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 ignored import)
repository / provider / port 不得反向依赖 service KEPT
core 不得依赖任何业务层 KEPT

Contracts: 4 kept, 0 broken.
```

**默认段是 `1472 passed`，不是工单预期的 `1471`**。差异可归因，且**报告 §6 的 1472 是对的**：

```
$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -q --collect-only tests/api/test_task_poll.py
25 tests collected in 0.04s

$ git show 56ca576:services/aicore/tests/api/test_task_poll.py > D:\progrom\.base_test_task_poll.py
$ (Select-String -Path D:\progrom\.base_test_task_poll.py -Pattern "^def test").Count
15
$ (Select-String -Path D:\progrom\.base_test_task_poll.py -Pattern "parametrize").Count
0
```

即 base 该文件 **15 个收集项**、现在 **25 个收集项**（24 个函数 + `test_failed_task_reports_error_code_as_a_string[4003]/[5002]` 参数化的第 2 档）⇒ 本文件 **+10** ⇒ `1462 + 10 = 1472`。
（仓库级基线 `1462` 我**没有**回滚到 `56ca576` 重跑，见 §7「未能验证的项」。）

提交卫生（工单用 `.githooks/*` 的等价人工项，我在冻结态复跑）：

```
$ git diff --check 56ca576..015fd03 ;  echo $LASTEXITCODE
0                      # 无行尾空白/冲突标记
$ (Select-String -Path <四个交付文件> -Pattern "^(<<<<<<<|=======|>>>>>>>)").Count
0
```

---

## 2. 发现（按严重度）

### Critical
无。

---

### Important

#### I-1 `tests/api/test_task_poll.py:482-506`：`PROCESSING` 态的判据**恒真假绿**（第 5 次）

**证据（我自己造的变异 + 我自己的探针）**

变异：把 `service/task/query.py:252` 的状态闸门拆掉（内存变异，文件从不被写）：

```
anchor      = "    if not is_terminal(snapshot.status) or snapshot.status == FAILED:\n"
replacement = "    if snapshot.status == FAILED:\n"
```

① 变异**真的生效**：给一个 `PROCESSING` 任务写一行**合法**结果行，响应里结果被返回（契约「PROCESSING 时为空」被违反）：

```
PROBE processing_with_row_under_mutant status=PROCESSING result_is_none=False
```

② 同一个变异体下，既有判据 `test_processing_task_polls_with_empty_result` **仍然全绿**：

```
PROBE existing_processing_test_green_under_mutant=True
```

**为什么是问题**：`tasks.md:74` 的验收句逐字点名「`PROCESSING` 时 `result` 为空」，而这条判据喂的是**没有结果行**的 `PROCESSING` 任务，所以它分不清两件事：
(a) 实现**按状态**判空（正确）；(b) 实现根本不看状态、只是"查不到行所以恰好是 None"。
对照同一份交付里的 `FAILED` 那一档（`tests/api/test_task_poll.py:656-662`）——作者**刻意留了一行结果**并注释「失败任务 MUST NOT 把它返回（"有结论"≠"任务成功"）」，同一手法没有用在 `PROCESSING` 上。
本组已抓出四条同类形态，报告 §5 也自称"每条新判据都配自证"，但"三态"里这一态的判据是**空转**的。

**建议**：把结果行补进 `PROCESSING` 场景（与 `_assert_failed_task_reports_error_code` 同构的一段 `_insert_result_row(...)`），断言 `result is None`；再把上表的闸门变异固化成常驻自证。

---

#### I-2 `api/tasks.py:258-261` + `service/task/query.py:220-261`：「先判归属、再读结果」这条不变量**没有任何判据**

**证据**：见 §5「对控制者主张 F 的复核结论」——完整实证（冻结态 `403/2002`；读取顺序反转后 `500/5000`；反转后 **全量默认段仍 `1472 passed`**）。

**为什么是问题**：`spec.md:32-35` 逐字要求跨账号「返回 `2002` **且不泄露该任务的任何结果内容**」。当前实现是对的（归属判定先抛，结果读取结构上不执行），但这条红线只由**一个函数体里两行的先后顺序**保证：

- 顺序一旦反转（`load_task_result` 先跑），它内部的 `_assert_shard_month_matches_task_id`（`query.py:287-315`）/ `_ocr_result_to_contract`（`query.py:318-357`）会**在归属判定之前**对**别人的**结果行抛 `5000`；
- 攻击者于是拿到了一个**状态码预言机**：`403` = 该 taskId 不是你的，`500` = 该 taskId **真实存在且其内部数据异常**——这正是 `spec.md:35` 要禁止的"泄露该任务的任何结果内容"（此处泄露的是"存在 + 数据状态"）；
- 而现有判据集**零覆盖**这个组合：两条跨账号用例的目标分别是"`FAILED` 且无结果行"与"结果行合法"，两种都不会走到违约校验。反转顺序后全量 1472 全绿 ⇒ 回归不会被拦下。
- 报告 §10.3 自己登记了这个残余风险，但把它描述成「越权仍会 403……只是"先读了别人的结果"这件事没有可观测后果」——**该自述在"结果行违约"这一支上是错的**（§5 有反证）。

**建议（任选其一，都是结构性收口）**：
1. 让 `load_task_result` 自己无法被误用：形参加 `requester_account_id`，函数内先断言 `snapshot.account_id == requester_account_id`（越权仍抛 `2002`，且**在**任何结果校验之前）；
2. 或让 `load_owned_task` 返回一个"已判归属"的凭据类型（`TaskSnapshot` 只可能由它构造），`load_task_result` 只接受该类型；
3. **并**补一条常驻用例：跨账号 + 目标任务结果行**违约**（缺 `confidence`）⇒ 仍 `403/2002` 且响应不含任何结果内容。这条用例同时把 I-2 与既有 `_assert_denial_leaks_nothing` 接上。

---

### Minor

#### M-1 `tests/api/test_task_poll.py:611`：`SUCCEEDED` 的 `errorCode is None` 断言在夹具上是恒真的

**证据**：库里把 `errorCode` 写成脏值后，响应照抄该列（我自己的探针）：

```
PROBE succeeded_stale_error_code errorCode='4003' result_is_none=True
```

即 `assert data["errorCode"] is None, "SUCCEEDED 不得带 errorCode"` 之所以成立，只是因为夹具那一行的 `error_code` 恰好是 NULL（任务经 `_submit` 受理，列本来就是空）；实现**没有**任何"非 `FAILED` 不得带 `errorCode`"的收口。
本条判据是**既有**的（base `:257`，工单也把它列为既有判据），Task 7 改写了这三态用例却未补强。**我按工单裁定的口径处理**：不把「`"errorCode": null` 是既定约定」当缺陷报（那是 `response_model_exclude_none` 的反面，已由测试钉死），只报"这条断言没有判别力、且实现不保证语义"。
**建议**：明确一种处置并钉住 —— 要么在 `_to_result` 里按状态收口（非终态/非 `FAILED` 回 `None`），要么把断言改写为对"脏列会被透出"的登记（并说明这是 relay 语义）。

#### M-2 `tests/api/test_task_poll.py:1388-1422` 与其 docstring：报告 §3.4 的"同时证明真的经过了 pydantic"不成立

**证据**（三种违约行的层归属，我的探针）：

```
PROBE layer_missing_confidence status=500 body={"code":5000,"message":"ocr_result.fields_json 的元素缺契约必填键 ['confidence']：OcrField.required 是 ['confidence', 'fieldName', 'value']（openapi.yaml）","data":null,...}
PROBE layer_confidence_out_of_range raised=ValidationError: 1 validation error for OcrResult
PROBE layer_validity_enum raised=LookupError: 'NOT_A_VALIDITY' is not among the defined enum values. Enum name: ocr_result_validity. Possible values: VALID, EXPIRING, EXPIRED, UNKNOWN
```

缺 `confidence` 那一档是 **service** 的 `_ocr_field_to_contract` 先拒（文案就是它写的），所以该用例证明的是 **service 的映射校验**，不是 api 侧的 pydantic 收口；真正只能由 pydantic 拒的两种形态（键齐但值越界/枚举非法）**没有任何用例**。生产形态下三者都是 `500 + code=5000`（我用 `raise_server_exceptions=False` 取过原始响应，见下），行为正确：

```
PROBE layer_missing_confidence raw_status=500 raw_body={"code":5000,"message":"ocr_result.fields_json 的元素缺契约必填键 ['confidence']...}
PROBE layer_confidence_out_of_range raw_status=500 raw_body={"code":5000,"message":"服务内部错误","data":null,...}
PROBE layer_validity_enum raw_status=500 raw_body={"code":5000,"message":"服务内部错误","data":null,...}
```

**建议**：docstring 改成"这一条钉住 service 的映射校验"，并补一条 pydantic-only 的档（`confidence=5.0` 或非法 `validity`）。

#### M-3 本次新写的注释里 `openapi.yaml` 行号全部过期

新增/改写的 docstring 引用了 `openapi.yaml:806`（`api/tasks.py:39,41,173,188,274`；`query.py:230`；`tests/api/test_task_poll.py:487,591,675,693`）、`:813`（`test_task_poll.py:671,686`）、`:824`（`:437`、`api/tasks.py:267`）、`:789`（`test_task_poll.py:626`）、`L787-825`/`L107-155`（`api/tasks.py:3-4`）、`L750-753`（`:591`）、`L769-773`（`state.py:14`）。**现读** `docs/openapi.yaml` 的实际行号：

```
$ python -c "...print(openapi.yaml[829:849])..."
830  description: 任务结果，按 type 区分；PROCESSING 时为空，FAILED 时为空
836  errorCode:
845  finishedAt:
810  required: [taskId, type, status, createdAt]
808  TaskResult:
767  OcrResult: required: [fields, matchResult]
785  TaskStatus:
```
（`OcrField.required` 在 726、`MatchResult` 在 743-764。）

判据本身是**运行期现读**契约（`_openapi_schema()`），故行号过期不影响判别力，属文档准确性问题；但它们是**本次新写**的引用，会让下一位读者按错行去核契约。
**建议**：去掉行号只写组件名（本仓既有取向），或按实际行号更新。

#### M-4 台账：报告 §7 只给 per-commit `--numstat`，未给交付级变更集；两者之和 ≠ 交付口径

```
$ git diff --numstat 56ca576..015fd03
135  35  services/aicore/src/aicore/api/tasks.py
253   3  services/aicore/src/aicore/service/task/query.py
6     1  services/aicore/tests/api/test_confidence_grading.py
923  45  services/aicore/tests/api/test_task_poll.py

$ git show --numstat --format="" 6b3ebc8 015fd03   # 取 A/D 两列求和
A: 1321   D: 88
$ git diff --shortstat 56ca576..015fd03
 4 files changed, 1317 insertions(+), 84 deletions(-)
```

两处**各自都对**（第二个提交改写了第一个提交新增的若干行，per-commit 会计自然多算），但报告只列 per-commit 数字、没有交付级 `--shortstat`，读者容易把 `+1321/−88` 当成交付口径。
**建议**：报告 §7 补一行 `git diff --shortstat 56ca576..015fd03`（与工单口径一致）。

#### M-5 `tests/api/test_task_poll.py:1330-1332`：docstring「直接改库造不出这个场景」不成立

该 docstring 说脏数据场景只能靠 monkeypatch `task_month_of` 造。我用**裸 SQL** 在沙盒里造出来了（`ai_task_202608` 里一行，`task_id` 内嵌 `202608`、`created_at` 在 7 月），响应与期望一致：

```
PROBE created_at_vs_task_id_month_mismatch status=500 body={"code":5000,"message":"任务行的 created_at 与 task_id 内嵌的创建月不一致：结果表按月分片，两者的月份必须相同（er.md §5.4 v1.3），否则结果查询会静默落空","data":null,...}
PROBE created_at_vs_task_id_month_mismatch raw_status=500 raw_body={...同上...}
```

这条同时也**正面证实**了工单要求的那条口径：结果查询的分片月来自 `created_at`，月份与 `task_id` 不一致时**显式 5000，而不是静默回一个空 `result`**。
**建议**：把这条库级构造收编为该用例（比 monkeypatch 更接近真实脏数据），docstring 相应改写。

---

### Nit

- **N-1** `tests/api/test_task_poll.py:1288`：`_MUTANT_QUERY_MODULE_TASK7 = "dsh_task7_mutant_query"` **定义了但从未使用**（三处自证分别传字面量 `"dsh_task7_shard"` / `"dsh_task7_ownership"` / `"dsh_task7_bool"`）。报告 §5.1 第 2 条讲的"名字唯一"机制是对的（我全仓比对过模块名，无相撞），但那个常量成了死代码。建议用它或删掉。
- **N-2** `api/tasks.py:190`：`result: SerializeAsAny[OcrResult] | None`。注解本身就是**具体**模型，`SerializeAsAny` 是给"注解基类、运行期子类"用的；实测 JSON schema 与普通 `OcrResult | None` **逐字相同**（`same schema: True`），注释里"不降级成基类形状"的理由不适用。无害，但属不必要的复杂度。
- **N-3** `service/task/query.py:328-329`：`_ocr_result_to_contract` 的 docstring 仍写「`bool(...)` 而不是 `bool(int(...))`」的口径，而代码是 `_require_bool` **抛错**（报告 §7.2 自述第一版是 `cast`）。docstring 未与代码同步。
- **N-4** 报告 §3.4 标题写"新增的三条边界用例"，表里是 **4** 行。

---

## 3. 逐条回答工单要求的独立问题

### 3.1 三态语义（`tasks.md:74` + `openapi.yaml:808-849`）

| 状态 | `result` | `errorCode` | `finishedAt` | 判据 | 我的结论 |
|---|---|---|---|---|---|
| `PROCESSING` | `null` ✅（`query.py:252-253`；即使库里有行也不回） | `null` ✅（既定约定，`TaskResponse` 默认 `None`） | `null` ✅（`_to_result:293-297` 只在终态渲染） | `test_task_poll.py:482` | 值正确，**判据空转**（I-1） |
| `SUCCEEDED` | 完整 `OcrResult` ✅ | `null`（仅因列本身为空） | `= "2026-07-15T10:31:00Z"` ✅ | `test_task_poll.py:585` | 值正确，判据**有**判别力（我把 `result` 钉成 `None` ⇒ 该判据红：`PROBE succeeded_criterion_red_when_result_is_none=True (AssertionError)`）；`errorCode` 那条恒真（M-1） |
| `FAILED` | `null` ✅（**刻意留了结果行**也不回） | `"4003"` / `"5002"`，`isinstance(str)` ✅ | 终态渲染 ✅ | `test_task_poll.py:678` | 正确且判据有判别力 |

`MANUAL_REVIEW`（第四态）按用户 2026-09-20 裁定 M1 **无触发者**（`tests/structural/test_no_manual_review_writes.py` 机械守着"没有写回路径"），代码对它走"尝试读取"的同一路径，`is_terminal` 含它 ⇒ `finishedAt` 会渲染。报告 §9.1 不单独造用例的理由成立。
`errorCode: null`（而非键缺席）我**按工单裁定不当缺陷报**。

### 3.2 判别力（第 5 次恒真假绿）

- 第 5 次 = **I-1**（`PROCESSING` 态判据在"没有结果行"的夹具上恒真）。
- 三条"内存变异自证"的**三段齐全性**我逐条核过（读源码 + 实测）：
  - ① 变异真的生效：三条各自都有一条**独立断言**（`mutant_result != production_result` / 形态 A 的 `status_code == 200 and result is not None` 与形态 B 的 `summary in message` / `mutant_result["needsManualReview"] is False`）——成立；
  - ② 阳性对照：三条都先把**未变异**的真对象喂给同一份判据且**不期望抛**（`:1486` / `:1561` / `:1646`）——成立；
  - ③ 红在该红的那一条：`match="不符"` 只能命中 `_assert_result_matches_persisted_row` 的第一条断言（其余五条文案都不含"不符"）；形态 A/B 分别命中 `跨账号应回 403` 与 `出现了该任务的业务取值`——成立。
- **我亲手复现的自证**：① 把判据换成 no-op 后，自证 1 **会红**（证明它不是自证自己）：`PROBE selfproof1_red_when_judgement_is_noop=True (Failed: DID NOT RAISE AssertionError)`；
- **锚点唯一性**（我数真源码）：`PROBE anchor_counts={'snapshot_whitelist_anchor': 1, 'shard_anchor': 1, 'ownership_anchor': 1, 'bool_anchor': 1}` —— 四条锚点各出现 **恰好 1 次**，`_mutated_query_module` 的 `count == 1` 自检是真的；
- **模块名相撞**：全仓 `types.ModuleType(...)` 的取名我列了一遍（`dsh_mutant_task_query`、`dsh_task7_shard`、`dsh_task7_ownership`、`dsh_task7_bool`、`dsh_mutant_submit`、`dsh_mutant_confidence*`、`dsh_mutant_ocr_contract`、`dsh_mutant_runner*`、`dsh_mutant_main`、`dsh_mutant_ocr_service`…）——**彼此互不相同**，报告 §5.1 第 2 条成立（唯一残留是 N-1 的死常量）。
- 另有两条**有判别力**的正向证据：成功态核心判据会因 `result=None` 变红（§3.1）；分片一致性判据会因"用查询时刻算月"变红（既有自证 1，我复跑）。

### 3.3 越权与分片

- **越权不泄露**：冻结态实证 `PROBE cross_account_broken_row status=403 body={"code":2002,"message":"无权限访问该资源","data":null,...}`、`PROBE cross_account_good_row status=403 ...`；响应体只有信封五键、`data=null`、不含 taskId/账号/结果取值；`fields` 键名也不出现（既有 `test_cross_account_poll_does_not_leak_the_ocr_result:793` 专钉这一条，我复跑通过）。**当前行为正确**；但该红线无判据（I-2）。
- **分片月来自任务自己的 `created_at`**：`query.py:256` 用 `snapshot.created_at`（`now` 未参与结果分片）；正面判据 `test_result_is_read_from_the_same_month_shard_as_the_task`（7 月任务 + 7/8 月两张表各有同 `task_id` 的行、取值逐字不同 ⇒ 只看见 7 月那行）我复跑通过（`25 passed` 全列）。
- **MUST NOT 用错月静默返回 `None`**：`_assert_shard_month_matches_task_id`（`query.py:287-315`）显式 `5000`；我用**真实库形态**的脏行独立复现（见 M-5 的 `PROBE created_at_vs_task_id_month_mismatch`）⇒ 成立。

### 3.4 偏离项：`TaskSnapshot` 第 8 列 `account_id` 是否到不了响应

**到不了，我自己的证据（不引用报告）**：

```
PROBE response_keys=['createdAt', 'errorCode', 'finishedAt', 'progress', 'result', 'status', 'taskId', 'type']
PROBE openapi_properties=['createdAt', 'errorCode', 'finishedAt', 'progress', 'result', 'status', 'taskId', 'type']
PROBE keys_equal=True
PROBE account_id_in_response_text=False
```

即：真实响应的键集合**恰好等于**现读 `openapi.yaml` 的 `TaskResult.properties`（多一个键即 `keys_equal=False`），且整份响应文本里没有 `account_id` 这个字符串。结构性原因也核过：`api/tasks.py::_to_result`（`:281-298`）**逐字列字段**、不 `dict(snapshot)`；`TaskResult.model_fields` 与 openapi properties 都没有 `account_id`。
`SNAPSHOT_WHITELIST`（`:946-955`）已同步为 8 项，且其自证（`:1107`）与既有 `input_json` 反假绿断言（`:1017-1033`）我复跑通过。**这一处偏离可接受**，但需控制者确认"快照允许装非回执字段（只为分片键）"这一设计取舍（报告 §7.1 已如实登记代价与可逆替代方案）。

### 3.5 报告 §5.1 / §9 / §10 自述的准确性

| 自述 | 我的复核 |
|---|---|
| §5.1① 锚点必须逐字含缩进/换行、`count==1` 自检 | **准确**（`anchor_counts` 四条全 1；`_mutated_query_module:1077` 会显式失败） |
| §5.1② 变异模块名必须互不相同 | **准确**（全仓无相撞；但见 N-1 死常量） |
| §5.1③ 形态 A 的必红落点是判据第一条断言 | **准确**（实测变异后回 200，判据第一条就是 `status_code == 403`） |
| §9.1 `MANUAL_REVIEW` 无专属用例（同路径） | **成立**（且 M1 裁定下它无触发者，另有结构性判据守着） |
| §9.2 预留三类型回 `null`、只钉了一条用例 | **成立**（`query.py:254-255` 类型闸门 + `test_task_poll.py:1352` 用 `VISION_REVIEW` + 同号结果行钉住） |
| §9.3 没动 `repository/`、`sharding.py` | **成立**（交付 4 文件，无这两个路径） |
| §9.4 `now` 形参仍未使用 | **成立**（`load_owned_task` 函数体不用 `now`；`api/tasks.py:216` 亦自述） |
| §10.1 Step 2 红灯无原始输出 | **成立**（我补了等价判别力的常驻证据，见 §3.1；当时那份原始输出仍不存在） |
| §10.2 `account_id` 取舍需裁定 | **成立**（§3.4） |
| §10.3 「两行调换后越权仍 403、无可观测后果」 | **不成立/低估**：读取顺序反转后，跨账号 + **违约结果行** ⇒ `500/5000`（状态码预言机），且全量判据仍绿 ⇒ 见 §5 |
| §3.4 「该用例同时证明真的经过了 pydantic」 | **不成立**（M-2） |

### 3.6 分层契约

`lint-imports` 四条 **全 KEPT**（§1）；我另核了新增代码的 import 面：`api/tasks.py:52-72` 只 import `fastapi/pydantic/starlette` + `aicore.api.deps` / `aicore.core.envelope` / `aicore.service.task.{query,state}`（**无** `repository`、**无** `provider`）；`service/task/query.py:77-91` 只 import `core` / `repository` / `service.task.state`（**未** import 任何具体通道实现）。契约成立。

---

## 4. 交付 == 评审对象

```
$ git diff --name-only 56ca576..015fd03
services/aicore/src/aicore/api/tasks.py
services/aicore/src/aicore/service/task/query.py
services/aicore/tests/api/test_confidence_grading.py
services/aicore/tests/api/test_task_poll.py

$ git show --numstat --format="%h" 6b3ebc8
135  35  services/aicore/src/aicore/api/tasks.py
253   3  services/aicore/src/aicore/service/task/query.py
6     1  services/aicore/tests/api/test_confidence_grading.py
892  38  services/aicore/tests/api/test_task_poll.py
$ git show --numstat --format="%h" 015fd03
35  11  services/aicore/tests/api/test_task_poll.py

$ git log --name-only --format="" 56ca576..015fd03 | Select-String "docs/superpowers|superpowers"
（无输出）
```

⇒ 报告 §开头所引的 per-commit numstat 与实测**逐字一致**；交付提交里**没有任何 `docs/superpowers/**`**（台账文件只在工作树未跟踪区）。交付变更集 = 评审对象 = `56ca576..015fd03`（4 文件）。

### 4.1 台账对账（含对控制者补充事实的核对）

冻结件：`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-7-report.md`，
`SHA256 = 5F1D4B5485BACB3CAB617F8F4F274E099B965784D4E27AE834056A69969DB100`，25571 字节，`LastWriteTime = 2026-09-21 18:12:51`。

控制者补充事实 §1 的两条，**与冻结件不符**（我按冻结件对账，并附哈希以免日后漂移）：

- 「报告开头与 §6/§7 只描述 `6b3ebc8`、**完全未覆盖** `015fd03`」→ **不成立**。冻结件第 10-11 行同时列出两个提交；§6 的 numstat 段（第 17-25 行）分别引了 `6b3ebc8` 与 `015fd03`；§7.3（第 328-333 行）专门解释了 `015fd03` 的动机与"为什么值得单独一个 commit"。
- 「§6 引的是 `1471 passed`（+9）」→ **不成立**。冻结件第 252 行是 `1472 passed, 13 skipped, 64 deselected, 2 warnings in 79.56s (0:01:19)`，第 254 行写 `基线 1462 … ⇒ +10 passed`。我的实测也是 **1472**（§1），且文件级证据（15 → 25 收集项）支持 **+10**。
- ⇒ **台账真正缺的是**：报告没有交付级 `--shortstat`（M-4）；Step 2 的红灯原始输出确实缺（§10.1，我已补等价证据）；§3.4 与 §10.3 有两处**主张不成立/低估**（M-2、§5）。若控制者手上另有一份"1471 版"的报告早期修订，它不在本冻结件里（以该哈希为准）。

---

## 5. 对控制者主张 F 的复核结论

**结论：成立**（实质成立；两处措辞需要修正，见末尾）。

主张 = 「`load_task_result` 在函数内部抛 `AiCoreError(5000)`；`api/tasks.py::_load_in_session` 是『先 `load_owned_task` 再 `load_task_result`』；若把这两行调换，"跨账号请求 + 目标任务的结果行违约"会返回 **5000 而不是 403/2002**，攻击者凭状态码即可区分『该 taskId 真实存在且内部数据异常』，违反 `spec.md:32-35`；且现有判据抓不到这个组合。」

### ① 造出"跨账号 + 违约结果行"，确认冻结态返回 403/2002

我在仓库外写探针（不改仓库任何文件）：本人任务 → 改 `SUCCEEDED` → 裸 SQL 写一行缺 `confidence` 的结果行 → 分别以本人/他人身份请求：

```
PROBE owner_broken_row status=500 body={"code":5000,"message":"ocr_result.fields_json 的元素缺契约必填键 ['confidence']：OcrField.required 是 ['confidence', 'fieldName', 'value']（openapi.yaml）","data":null,...}
PROBE cross_account_broken_row status=403 body={"code":2002,"message":"无权限访问该资源","data":null,"traceId":"07a2868ea0f613f8",...}
PROBE cross_account_good_row status=403 body={"code":2002,"message":"无权限访问该资源","data":null,...}
PROBE owner_good_row status=200 body={"code":0,"message":"成功",...,"data":{"taskId":"task_2026076ba6...","type":"OCR","status":"SUCCEEDED",...,"result":{...}}}
```

⇒ 第 1 行的 5000 证明"这行**确实**违约"（否则下面的对照说明不了问题）；第 2 行是主张的场景：**冻结态 = 403/2002，不泄露**。**① 成立。**

### ② 读取顺序反转（**字面两行调换不可执行**，故按忠实形态实现）

先按字面调换 `api/tasks.py:259-260` 两行：

```
$ git diff --stat
 services/aicore/src/aicore/api/tasks.py | 2 +-
$ ... pytest ...（探针第一个请求即失败）
UnboundLocalError: cannot access local variable 'snapshot' where it is not associated with a value
src\aicore\api\tasks.py:259: UnboundLocalError
```

原因：`load_task_result(session, snapshot)` 需要 `snapshot`，而 `snapshot` 只能由 `load_owned_task` 产出 ⇒ 「把这两行调换」不是合法 Python（它无法表达主张想说的那个实现）。
故我按**忠实语义**做变异：在 `service/task/query.py` 加一个"除归属判定外与 `load_owned_task` 相同的读取"函数，`_load_in_session` 改成「先探针式取快照 → 读结果 → 再判归属」：

```
$ git diff --stat
 services/aicore/src/aicore/api/tasks.py          | 12 +++++++++--
 services/aicore/src/aicore/service/task/query.py | 26 ++++++++++++++++++++++++
$ ... pytest ...（同一个探针）
PROBE cross_account_broken_row status=500 body={"code":5000,"message":"ocr_result.fields_json 的元素缺契约必填键 ['confidence']：OcrField.required 是 ['confidence', 'fieldName', 'value']（openapi.yaml）","data":null,"traceId":"97adf7ed2e84a38d",...}
PROBE cross_account_good_row status=403 body={"code":2002,...}      # 合法结果行仍是 403
PROBE owner_broken_row status=500 body={"code":5000,...}
PROBE owner_good_row status=200 body={"code":0,...}
```

⇒ **跨账号 + 违约结果行：`403/2002` → `500/5000`**，且 500 的文案把"结果行缺 `confidence`"这件事告诉了**非持有人**。**② 成立。**

### ③ 既有判据抓不到（"仍全绿"的证明）

变异体在位时跑：

```
$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -q tests/api/test_task_poll.py
25 passed, 2 warnings in 3.07s

$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration" -q
1472 passed, 13 skipped, 64 deselected, 2 warnings in 71.07s (0:01:11)
```

（含 `test_cross_account_poll_is_403_and_leaks_nothing`、`test_cross_account_poll_does_not_leak_the_ocr_result`、`test_cross_account_leak_guard_discriminates`、`test_ownership_guard_discriminates_against_the_result_leak`、`test_account_id_really_participates_in_the_filter` —— 全部 PASSED。）
我在源码层面核对原因：跨账号用例的目标要么是**无结果行**的 `FAILED` 任务（`:717-753`），要么是**结果行合法**的任务（`:756-796`）；违约结果行那条（`:1388`）是**本人**身份。⇒ 该组合零覆盖。**③ 成立。**

### ④ 判定与残留

**主张 F 成立**。同时修正/补充三点：

1. 「把这两行调换」应表述为「把**结果读取放到归属判定之前**」——字面调换不可执行（`UnboundLocalError`），这本身也说明该不变量目前只由书写顺序保证。
2. 冻结态**当前行为正确**（`403/2002`、不泄露），故这不是交付里的可使用漏洞，而是**一条无判据的红线 + 一次两行级重构即可重新引入的信息泄露通道**（攻击者可拿到"该 taskId 存在且内部数据异常"）。我按 Important 记（I-2），不按 Critical。
3. 报告 §10.3 对此的自述**低估**了后果（它说"无可观测后果"）：在有违约结果行的目标上，状态码本身就是可观测的差异。

---

## 6. 工作树还原证明（F 实证的收尾）

变异用 `git cat-file blob HEAD:<path>` 按字节写回（不用 `git checkout`：本仓 `core.autocrlf=true`，checkout 会把这两个 LF 文件变成 CRLF，`git status` 虽干净但字节已不是冻结态）：

```
$ git status --porcelain
?? docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-7-report.md
$ git diff --stat
（无输出）
$ git hash-object services/aicore/src/aicore/api/tasks.py
21f2b2991ade3735c5fbe22ca8c71d7d7d727e75
$ git rev-parse HEAD:services/aicore/src/aicore/api/tasks.py
21f2b2991ade3735c5fbe22ca8c71d7d7d727e75
$ git hash-object services/aicore/src/aicore/service/task/query.py
50663466c9e64d61373a4e37acb4a6074276287e
$ git rev-parse HEAD:services/aicore/src/aicore/service/task/query.py
50663466c9e64d61373a4e37acb4a6074276287e
$ # 行尾仍是 LF（与冻结态一致，未被 checkout 成 CRLF）
tasks.py  CRLF 0  LF 317
query.py  CRLF 0  LF 398
```

⇒ 两文件与 `HEAD` blob **逐字节相同**，工作树回到冻结态。全程未 `commit`、未 `git add`。

---

## 7. 未能验证的项（如实列出，不用推测填空）

1. **工单 Step 2 那次"确认红"的原始输出仍不存在**。我补的是**等价判别力**的常驻证据（§3.1：把 `result` 钉成 `None` ⇒ 成功态判据红；§3.2：判据换 no-op ⇒ 自证 1 红），不是当时那次运行的留档。
2. **仓库级基线 `1462` 我没有重跑**（回滚 `56ca576` 需改动工作树且要多跑一次默认段，违反本轮"门禁一次只跑一个/工作树冻结"）。我验的是：该文件 base 15 收集项、现在 25 收集项、终态 `1472 passed` 与 `1462+10` 自洽。
3. **集成段的"真实 MySQL/Redis 往返"我只到"64 passed"这一层**：沙盒/连通性探测由用例自己完成，我没有独立连库核对 DDL、分片表或凭据配置（那超出本任务评审面）。`mypy --strict` 只覆盖 `src`，不覆盖 `tests`（与既有口径一致）。
4. **`raise_server_exceptions=False` 的"生产形态响应"是 TestClient 层推断**，不是真实 uvicorn 进程下抓的包；M-2 里三条 `raw_body` 由此得到（我已排除 lifespan 污染：不进 `with` 上下文，日志里 `1045 Access denied` 计数为 0）。
5. **F 的形态验证在变异体上进行**（冻结态本身正确）；我**没有**构造真实攻击，也没有验证"生产环境是否会把 500 与 403 暴露给同一调用方"（网关/网关日志的影响未验）。
6. **报告 §6.1 的提交等价复核表我未逐项复现**：`git diff --check`（通过）、冲突标记（0 处）、暂存清单（4 路径、无 `.env`/锁文件）我核过；凭据扫描器等**外部工具**在本沙箱不可用/未运行，故"无私钥/凭据"这一条我未独立证明。
7. **`MANUAL_REVIEW` 态的响应结构未实测**（该状态在 M1 无写回路径，无法经真接口造出，只能直接改库；我按裁定未造）。同理三个预留类型的 `oneOf` 分支形状未验（M1 无结果模型）。
8. **未验证"跨月 + 违约结果行"等组合**：我的矩阵覆盖 (本人/他人) × (违约/合法/无结果行) × (PROCESSING/SUCCEEDED/FAILED)，未穷举 MONTH × 状态 × 归属的全部组合。
