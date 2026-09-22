# 全支终审 · `feature/aicore-ocr-k01`（第 5 组 K-01 证照 OCR，`tasks.md` 5.1~5.8）

**结论：Changes requested**（0 Critical / 2 Important / 13 Minor / 6 Nit）。
**修改面有界**：`src/` **零改动**；需要动的是 1 条判据（测试）、1 份证据的编码、5 行分诊表/台账文字。
所有门禁在本修订上全绿，验收句合起来成立（组合场景已实测），**没有任何产品功能缺陷**。

- 评审者：独立评审 subagent（只读；临时变异一律 `git checkout --` 还原，`git status --porcelain` 每步核为空）
- 修订：`b6a8d96`（指定交付头）；分支 `HEAD` = `edac150`（其后的 `edac150` 只改 `docs/`，代码与 `b6a8d96` 逐字相同）
- 门禁环境：Windows PowerShell 5.1（无 `pwsh`）、`$env:PYTHONUTF8=1`、解释器一律 `services\aicore\.venv\Scripts\python.exe`、`lint-imports.exe`

---

## 0. 先说一件影响终审本身的事：**指定的评审区间不是第 5 组的区间**

题面写「`56ca576` 是第 5 组起点」。实测**不成立**：

```
$ git -C <worktree> log --oneline -1 56ca576
56ca576 docs(aicore): Task 6 完成（评审 Approved/8 Minor）；R34 自述也须被独立复核（R32 第二次现形）
$ (git log 580e340..b6a8d96 --oneline | Measure-Object).Count      # 580e340 = f732fea(Task 1) 的父提交
58
$ git diff --name-only 56ca576..b6a8d96 | Measure-Object -Line
35          # 其中 src/tests 13 个（src 5 个）
$ git diff --stat 580e340..b6a8d96 -- services/aicore/src services/aicore/tests services/aicore/deploy |
    Select-Object -Last 1
 37 files changed, 14053 insertions(+), 241 deletions(-)
```

⇒ `56ca576` 是 **Task 7 的基点**（Task 6 收口提交），指定区间只覆盖 **Task 7/8/9**。**24 个 `src/tests/deploy` 文件**落在指定区间之外，
其中正是 5.1/5.2/5.3/5.4 的交付物：`service/desensitize.py`、`service/ocr_match.py`、`api/ocr.py`、`main.py`、
`core/config.py`、`core/errors.py`、`provider/errors.py`、`service/task/submit.py`、`service/task/registry.py`、
`repository/models.py`、`deploy/sql/**`（含 `10_ai_task.template.sql` 与新 Alembic 修订）、
`tests/unit/test_desensitize.py`、`tests/unit/test_ocr_match.py`、`tests/api/test_ocr_contract.py`、
`tests/api/test_ocr_degrade.py`、`tests/conftest.py`、`tests/structural` 之外的 5 个测试文件等。

**处置**：本次终审按 **`580e340..b6a8d96`** 展开（含指定区间），并把 5.1~5.8 的交付物全部纳入静态审读与实验；
凡结论落在指定区间之外的，文中均注明。**建议控制者更正 `tasks.md`/台账/下次评审题面里的区间口径**
（否则照字面执行的评审永远看不到 5.1/5.2/5.3/5.4 的代码）。

---

## 1. Critical

**无。**

---

## 2. Important

### I-1 `services/aicore/tests/api/test_task_poll.py:2095-2157` — HTTP 层「越界 `confidence` 由 pydantic 拒」判据**因无关的基础设施失败而恒绿**（零判别力）

引入提交：`6fd77d0`（Task 7 修复轮；`git log -S` 命中 `6fd77d0` 与 `8c2b865`），在指定区间内。

**它的声称**（`:2101`、`:2114-2121`）：service 原样透出的 `confidence: 5.0` 走**真路由** ⇒ `500` + `code=5000`，
且拒它的是 `api/tasks.py::OcrField.confidence` 的 `Field(ge=0, le=1)`。

**实测（三组命令，全部用 venv 解释器）**

① 删掉它声称要守的那个上界（真源码变异），该判据**照样绿**：

```
$ # 变异：api/tasks.py  '    confidence: float = Field(ge=0, le=1)' → '    confidence: float = Field()'
$ git diff --numstat -- services/aicore/src/aicore/api/tasks.py
1	1	services/aicore/src/aicore/api/tasks.py
$ <venv>\python.exe -m pytest "tests/api/test_task_poll.py::test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http" -o addopts="" -m "not integration" -q
1 passed, 1 warning in 0.24s          # ← 变异在位，判据仍绿
```

② 同一变异下**直连 pydantic** 证明变异确实生效（不是"变异没生效"）：

```
metadata = []                                   # OcrField.model_fields["confidence"].metadata 已无 ge/le
direct  = fieldName='x' value='y' confidence=5.0 # 直接构造被接受
OcrResult ACCEPTED confidence = 5.0
```

③ **不改任何被测代码**，只把该用例的 `assert response.status_code == 500` 临时改成 `999` 以打印真实响应：

```
E  AssertionError: 越界取值应炸成内部错误，实际 500：{"code":5000,"message":"服务内部错误","data":null,...}
... {"module": "aicore.core.errors", "message": "未预期异常 code=5000 method=GET path=/aicore/tasks/..." ,
     "exception": "Traceback ... pymysql/err.py ... raise errorclass(errno, errval, sqlstate=sqlstate)
                   pymysql.err.OperationalError: (1045, \"Access denied for user 'test_user'@'localhost' (using password: YES)\")"}
E  ... File "src/aicore/api/tasks.py", line 278, in _load_in_session
       snapshot = load_owned_task(session, task_id=task_id, account_id=account_id, now=now)
```

⇒ 那条 `500` **不是 pydantic 拒的**，而是 `get_task` 在 `load_owned_task` 里连不上 MySQL（1045 认证失败）后的兜底 `5000`。
该判据从未走到响应模型校验。

**根因**（仓库自己的注释就写着这个坑）：

- `tests/conftest.py:400-402`：**"先 `with TestClient(app)` 触发 lifespan，再覆盖 `app.state.engine_factory` 为沙盒替身。
  反过来（先注入）会在 lifespan 里被真装配覆盖掉，而真装配指向 MySQL。"**
- `src/aicore/main.py:126-127`：lifespan 里 `engine_factory = EngineFactory(settings); app.state.engine_factory = engine_factory`。
- 本用例 `:2146` 又**开了一个新的 `with TestClient(api_client.app, ...) as client:`** ⇒ **lifespan 再跑一次**
  ⇒ 夹具装好的 sqlite 沙盒工厂被真 MySQL 工厂覆盖 ⇒ HTTP 那一腿查的是真库。

**为什么算 Important（而不是 Nit）**：本组把「恒真假绿」当红线（Task 1 I-1 / Task 3 F4 / Task 7 I-1 都进了修复轮），
而这一条属于同族、且形态更隐蔽（**绿灯来自一个与判据主题无关的失败**——正是 R38「退出码不是证据」的推广）。
另外它在**凭证有效的环境里会反过来假红**：那时 `ai_task_202607` 里没有沙盒插的那一行 ⇒ `404` ⇒ `assert == 500` 失败。
即：这条判据的结论**只反映环境凭证状态**，与 `ge/le` 无关。

**判据本身的性质**：与其配对的组件级判据 `test_pydantic_is_the_layer_that_rejects_the_out_of_range_confidence`（`:2042`）
**有牙齿**——同一变异下它红在 `Failed: DID NOT RAISE ValidationError`（`tests/api/test_task_poll.py:2084`）：

```
$ <venv>\python.exe -m pytest "...::test_pydantic_is_the_layer_that_rejects_the_out_of_range_confidence" -o addopts="" -m "not integration" -q
>       with pytest.raises(ValidationError) as excinfo:
E       Failed: DID NOT RAISE ValidationError
tests\api\test_task_poll.py:2084: Failed
```

⇒ **上界属性有守护**，故不是 Critical；但 I-1 这条必须修，否则 5.2 的"契约 0~1 边界经 HTTP 生效"在本支**没有任何真判据**。

**建议修法（三选一，第一条最小）**
1. 去掉 `with`：`client = TestClient(api_client.app, raise_server_exceptions=False)`（不进上下文即**不触发 lifespan**，
   沙盒工厂不被覆盖——`tests/api/test_deps.py:128` 已有同款先例并注明"刻意不进 `with`"）；
2. 或进 `with` 之后**重新注入** `client.app.state.engine_factory = <sandbox factory>`（与 `api_client` 夹具同序）；
3. **补一条阳性对照**：同一路由、`confidence` 在界内 ⇒ 必须 `200`（今天这条在沙盒里会直接暴露问题）。

> 说明：本组台账 `re-review-task-7.md` 记录过"前两版在 `_to_result`/`Envelope` 处绕都被下一层响应模型拦成 500 ⇒
> 正面说明 `ge=0/le=1` 在整条响应路径上生效"。那句结论对应的是**组件级**那条判据（它确实成立），
> 不适用于本 HTTP 层判据。

### I-2 终审区间口径错误（评审工件缺陷，见 §0）

**问题**：题面/控制者文档把 `56ca576` 当"第 5 组起点"，实际是 Task 7 的基点。
**为什么是 Important**：终审的**覆盖面**由它决定；照字面执行会漏掉 5.1/5.2/5.3/5.4 的全部实现与它们的评审证据
（`task-1..6-report.md` 亦在区间外）。
**建议**：更正 `tasks.md` 第 5 组登记与台账中的区间表述为 `580e340..b6a8d96`（或显式写"本条区间只覆盖 Task 7~9"）。

---

## 3. Minor

### M-1 R43 的证据编码规则**未修完**：交付树里仍有 **7 份 UTF-16LE（git 视作 `Bin`）** 证据

`56ca576..b6a8d96` 的 `git diff --stat` 里出现 `Bin`，逐项如下：

```
$ git diff --numstat 580e340..b6a8d96 -- docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/evidence | Where-Object { $_ -match '^-\s+-' }
-	-	.../evidence/task3-mutb-M2c.txt
-	-	.../evidence/task3-t3-default-INTERMEDIATE-1420-NOT-final.txt
-	-	.../evidence/task3-t3-integration.txt
-	-	.../evidence/task3-t3-lintimports.txt
-	-	.../evidence/task3-t3-mypy.txt
-	-	.../evidence/task3-t3-ruff3.txt
-	-	.../evidence/task9-ruff.txt
```

逐字节核编码（BOM + NUL 计数）：

```
task3-*.txt (6 份)      UTF16LE
task9-ruff.txt          UTF16LE      ← 42 字节 = "All checks passed!\r\n" 的 UTF-16 形态（FF FE 41 00 6C 00 …）
其余 11 份 task9-*.txt   UTF8-noBOM   NUL=0
```

**R43 的规则原文**是「归档证据 MUST 以 UTF-8（无 BOM）写入，且 `git diff` 必须能逐行显示它」
（`progress.md:1288-1290`）。修复提交 `b6a8d96` 的消息写「**11 份 evidence 重编码**」，但实际只动了 **10 份二进制 + 1 份文本**：

```
$ git show --stat --oneline b6a8d96 | Select-Object -First 14
 .../evidence/task9-coverage.txt                    | Bin 15398 -> 7596 bytes
 .../evidence/task9-default.txt                     | Bin 6052 -> 2989 bytes
 .../evidence/task9-four-segment-ac-m1-11.txt       | Bin 5668 -> 3013 bytes
 .../evidence/task9-integration.txt                 | Bin 240 -> 117 bytes
 .../evidence/task9-lintimports.txt                 | Bin 1200 -> 1061 bytes
 .../evidence/task9-mixed-run-diagnosis.txt         |  20 +-
 .../evidence/task9-mixed.txt                       | Bin 149006 -> 88527 bytes
 .../evidence/task9-mypy.txt                        | Bin 92 -> 44 bytes
 .../evidence/task9-new-integration-file.txt        | Bin 202 -> 98 bytes
 .../task9-red-A-sandbox-lineage-keyset.txt         | Bin 15036 -> 9368 bytes
 .../task9-red-B-integration-four-segment.txt       | Bin 17176 -> 9996 bytes
```

⇒ **`evidence/task9-ruff.txt` 被漏掉**（它是同一批 Task 9 证据、同一提交 `46d36df` 加入的），
6 份 `task3-*` 证据则从未按 R43 处理。
**为什么是问题**：R45 刚把"证据保真"抬成高于硬闸的规则；而"证据可逐行 diff"正是 R43 自己定的前提——
现在这份 `ruff` 门禁证据在 `git diff` 里仍是 `Bin`，评审者/后来者无法逐行核对。
**建议**：`task9-ruff.txt` 立刻按同法重编码（内容 42 字节，无争议）；6 份 `task3-*` 一并处理，
或把 R43 的适用范围显式收窄为"Task 9 起"并登记旧件豁免。

### M-2 分诊表 #2 / #5 的落点指向一个**已完成**的组 ⇒ 不可执行

`task-9-report.md:261`「**归后续组**（第 3 组）：改列序要真库迁移 + 需新判据」、
`:264`「**归后续组**（第 3 组）：补离线判据需造迁移夹具，属该组范围」。实测：

```
$ Select-String -Path openspec\changes\implement-aicore-service\tasks.md -Pattern "^- \[.\] 3\.[0-9]"
27: - [x] 3.1 编写库表 DDL（…）
28: - [x] 3.2 实现 SQLAlchemy 2.x 声明式模型（…）
…
34: - [x] 3.8 实现分布式 ID 与主键策略（…）        # 3.1~3.8 全 [x]
```

⇒「落点 = 第 3 组」无法执行（第 3 组已收口、全仓无"重开第 3 组"的任务）。
**建议**：改指未开工组（或 `14.4`）并写明动作，或直接登记为"本组不修 + 理由"。

### M-3 分诊表**漏报两条**已缓期的真实 Minor（来源明确、至今未修、表内无处置）

| 漏项 | 来源 | 现状证据 |
|---|---|---|
| **T3 F6** | `review-task-3.md:220-224`（两句已过期的注释：Task 3 之后"`handlers={}`、`ocr_service` 还是空壳"不再为真） | `tests/integration/test_failure_codes_mysql.py:369` «M1 的受理路径**不调通道**（`handlers={}`，没有 OCR 执行）…» 逐字仍在；`tests/api/test_ocr_submit.py:604` «（`main.py` 注的是 `handlers={}`、`service/ocr_service.py` 还是空壳）⇒ 字面判据没有落点» 逐字仍在 |
| **T5 E-1** | `review-task-5.md:132` / `:156`（`TaskAccepted.taskId` 的 `maxLength: 32` 未纳入比对） | `Select-String test_ocr_contract.py -Pattern maxLength` → **0 命中**；`task-5-report.md:356/:394`、`re-review-task-5.md:257` 三处均记"缓期、未做"，但表内 T5 只到 F7 |

**建议**：补两行（T3 F6 ⇒ 修注释或登记；T5 E-1 ⇒ 补 `maxLength` 比对，或按"契约静默 ⇒ 不擅自收紧"登记不改）。

### M-4 分诊表「归后续组」里有 6 行落点**不具体**（其中 1 行自相矛盾）

抽查（详见 §7）：`#26`（"不在本工单 Files 内；纯文案"——无组号/任务号）、`#23`（"报告侧，历史探针已删"）、
`#7`（"控制者决定是否补更正块"）、`#35`（有理据、无落点）、`#4`/`#27`（都指向 `14.4`，但 `tasks.md:245` 的 `14.4`
正文只含"PDD §6.4.13 / AICORE README §3.2/§4.2 / SSOT §2.12"，**不覆盖 `er.md` 头部版本行与 `api/ocr.py` 行号**）。

**#39 内部自相矛盾**：`:298` 要求「与 **#40**（同文件 F8 的 FAILED/`error_code` 落库）**并成一件事**做」，
而 `:299` 的 #40 处置正是「**明确不改**」⇒"要合并的对象被判为不做"。
**另**：`:300` 的 #41 行尾「其中 N-1 类（恒真）由 **#47** 承接」是**错交叉引用**——#47 是"`model_meta` 键集合"，
真正承接恒真项的是 **#48**（`isinstance(..., str)` 恒真）。

### M-5 契约/文档与实现的**一致面**里，三处"文档比实现宽/窄"（都只值文字，不影响行为）

1. `services/aicore/docs/openapi.yaml:83-116`（`/aicore/ocr`）**未声明 422**，而 `api/ocr.py:35-38` 逐字登记
   "解析/类型层失败仍由框架渲染（`422` + `1002`/`1001`）"，`core/errors.py:194` `VALIDATION_HTTP_STATUS = 422`。
2. `docs/openapi.yaml:152-171`（`GET /aicore/tasks/{taskId}`）**未声明 400**，而 `service/task/query.py:198-204`
   对非法 `taskId` 抛 `ParamError(1003)`→`errors.py:182 PARAM_VALUE_CODE: 400`（本组终审的组合探针正是走这条路径时才可能触发）。
3. `api/tasks.py:151/:165` 的 `suggestions: list[str] | None`、`needsManualReview: bool | None`
   **比契约宽**（`openapi.yaml:760-764/:776-779` 非 nullable）；当前**不可达**（`ocr_match.py:210` 恒追加类目文案、
   `query.py::_require_bool` 拒绝非 bool），故只登记。
   ⇒ **建议**：前两处在 `openapi.yaml` 补响应码（契约是唯一可手改源，补声明不属"收紧"）；第三处收窄注解或写明口径。

### M-6 既有文档债（F14）在本组**新增的两处口径旁边**仍是反的；本组已登记为组外债

`repository/sharding.py:31-33`「`task_id` 是「`task_` 前缀 + UUID」，**不含任何内嵌时间戳**（`er.md` §5.4 L248）…
本模块 MUST NOT 尝试从 `task_id` 里解析月份」、`repository/ocr_repo.py:7` 同型、
`deploy/sql/ddl/10_ai_task.template.sql:22` 注释「任务号 task_ 前缀 + UUID」；
而 `er.md:239` 与**本组新写的** `api/tasks.py:50-52`/`query.py:55-56` 说 `task_id` **自描述创建月**。
`sharding.py`/`ocr_repo.py` 不在本组 diff 内（**组前提交**），DDL 那两行注释也不是本次新增行
（本组在该文件只加了 `input_json` 一行：见 `git diff 580e340..b6a8d96 -- .../10_ai_task.template.sql` 的单 hunk `@@ -22,6 +22,7 @@`）。
⇒ 维持"组外债"定性，但**建议**在本组收口时把两句理由改写（本组已用它做设计前提，留反话会误导下一个读代码的人）。

### M-7 `er.md:240` 的"月份直接从 `task_id` 得出"与实现不同源

`er.md:240`：`ocr_result.task_id` …「同月分片路由凭据（**月份直接从 `task_id` 得出**，无需另查）」；
实现是 `query.py:329` 取 `snapshot.created_at`（R5），再由 `:330 _assert_shard_month_matches_task_id()`（`:381-388`）
与 `task_id` 内嵌月**交叉断言**。口径等价但描述不同源（实现更严：脏数据会炸 `5000`，文档读起来像"不必校验"）。

### M-8 `README.md` 的 M1 里程碑断言比本支实际交付宽（§5 本身一致，问题在 §3.2.1/§4.2）

- `README.md:38-40`「【M1 起】人工核验的字段纠错回流（`ocr_correction`）+ 固定评估集（`ai_task.is_eval_sample`）…」：
  `tasks.md:172` 的 `6.1` **未勾选**，`correction_repo.py` 无生产调用方，`submit.py:220 is_eval_sample=False` 恒假。
- `README.md:77`「图像脱敏前置（去人脸/车牌）」：M1 是进程内替身（`main.py:169-171/182-186` 已登记，真实源/检测器未接入）。
- `README.md:74`「全部异步任务化（MQ + 进度回调）」：M1 是 Redis 租约 + `SqlTaskLeaseStore`，`src/aicore` 对 MQ 客户端库 **0 命中**。
- `README.md:80` 业务指标：`api/health.py` 只有 `/health`，`tasks.md:222` 的 `11.3` 未勾选。
- **`README.md` §5 本身核对通过**（v1.1.0 / OpenAPI 3.0.3 / 服务端间 3 个 / er.md v1.4 / 9 表 / apifox"禁止手改"）。
  唯一 Nit：`:87`「前端接口 10 个」按 **operation** 才对（path 9 个 / operation 10 个）。
⇒ Phase 归属：这些是**里程碑级**表述（写在 2026-09-16，M1 全量含第 6/11 组），**不是本组新引入的错误**；
但终审建议给它们加"未交付/替身"注记，否则终审读者会把里程碑当既成事实。

### M-9 判据的判别力盲区（1 条）：`query.py` 侧多写字段键，判据看不到

`test_task_poll.py:594-596` 声称"形状恰好相等：**多一个字段说明实现把库里的列名（或别的内部字段）漏了出去**"。
实测把它反着打一次（真源码变异：`service/task/query.py::_ocr_field_to_contract` 的元素多一个 `"extraKey": 1`）：

```
$ git diff --numstat -- services/aicore/src/aicore/service/task/query.py
1	1	services/aicore/src/aicore/service/task/query.py
$ <venv>\python.exe -m pytest "tests/api/test_task_poll.py::test_succeeded_ocr_task_returns_the_full_ocr_result_shape" -o addopts="" -m "not integration" -q
1 passed in 0.93s                       # ← 判据仍绿
```

直接验证"变异生效 + 谁把它吃掉了"（同一变异在位）：

```
SERVICE MAPPING fields[0] = {'fieldName': 'x', 'value': 'y', 'confidence': 0.5, 'extraKey': 1}
AFTER pydantic          = {'fieldName': 'x', 'value': 'y', 'confidence': 0.5}
```

⇒ 变异**确实生效**（service 映射带着 `extraKey`），但 `api/tasks.py::OcrResult.model_validate` 是**收口点**、
pydantic 默认丢弃契约外键 ⇒ **响应干净、判据无感**。
**定性**：不是契约违规（`src` 的收口设计是对的），因此 Minor；但该用例的措辞**过宽**（它守的是"响应"，
不是"service 映射"），且本组"多写一个键即红"的方法论在这条路径上**不成立**。
**建议**：把 docstring 收紧为"响应层的键集合"，或对 `_ocr_field_to_contract` 补一条服务层键集合判据。

### M-10 三处"同一规则两处实现"（都不致错，但可机械消除）——详见 §5 清单第 3~5 条

### M-11 台账 R42 的计数结论需更正 ——**详见 §8.2**（30 → 32，本组新增 2 条受害者）

### M-12 `MatchResult.validity` 的四值枚举在 `src` 内有两份**独立声明**

`service/ocr_match.py:100` `type Validity = Literal["VALID","EXPIRING","EXPIRED","UNKNOWN"]`
与 `api/tasks.py:148` `validity: Literal["VALID","EXPIRING","EXPIRED","UNKNOWN"]`（逐个重抄）。
`api → service` 是允许方向 ⇒ 可直接 `from aicore.service.ocr_match import Validity`。
漂移方向都是**响亮失败**（pydantic 报 `ValidationError`→`5000`），故 Minor。

### M-13 提交卫生：**指定区间内干净**，更宽区间内有 4 个提交把报告混进代码提交

```
$ # 逐个提交比对"代码路径 × docs/superpowers 路径"同时命中
MIXED 9d020911 :: feat(aicore): 落地图像脱敏前置阶段（fail-closed，失败与超时同归 4003）
   code: src/…/config.py, core/errors.py, provider/errors.py, service/desensitize.py, tests/unit/…
   docs: docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-2-report.md
MIXED d5a5a029 / be56a1b8 / 1f12d8cb :: Task 5 修复轮 2 的三个提交
   docs: docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-5-report.md
```
**指定区间 `56ca576..b6a8d96` 的 7 个代码提交**（`6b3ebc8`/`015fd03`/`6fd77d0`/`8c2b865`/`5d13c1b`/`89ad47d`/`55f08da`）
**均只含 `services/aicore/**`**，与 `tasks.md:108` 的登记一致；
`.env` **未被跟踪**（`git ls-files --error-unmatch services/aicore/.env` → 不匹配；工作树里有该文件但被忽略）、
无凭据/私钥/大二进制（`git diff --name-only … | Select-String '\.env|secret|credential|\.pem|\.key|apifox|id_rsa'`
只命中 `services/aicore/.env.example`）。
**为什么仍是 Minor**：台账自己接受"报告是过程证据"（`progress.md` 的 Task 2 记录），
但 Task 7/8/9 做到的事（报告单独提交）前两轮没做到——口径不一致，且 3 个 Task 5 提交把同一份报告反复带进代码 diff。

---

## 4. Nit

1. `openspec/.../tasks.md:116-117`「`TaskResult`（**七字段** + `result` 的四个结构）」
   —— `openapi.yaml:808-849` 实为 **8 个属性**（4 必填 + 4 可选）。终审题面沿用了同一笔误。
2. `tasks.md:4`（及 `:27`）「库表唯一可手改源：`services/aicore/docs/er.md` **v1.2**」——`er.md:9` 已是 **v1.4**。
3. `er.md:560`「- **接口映射**：POST `/aicore/qa`」——`openapi.yaml:449` 是 `/aicore/vision/qa`（全仓 `/aicore/qa` 仅此 1 处命中）。
4. `api/ocr.py:3-5` 自述"行号**不写死**"，同文件却写死并已过期：`:30`（实际 `:83-84`）、`:116`（`:702-706`）、
   `:128`（`:707-711`）、`:141`（`:712-723`）、`:160`（`:790-807`）；`api/tasks.py:78`、`ocr_match.py:33`、`tasks.md:82` 同型。
5. `er.md:51` 与 `er.md:359` 对 `corrected_at` 的路由说明不一致（一处"同月分表路由键"、一处"以 `task_id` 所在月为准"）。
6. `er.md:330` / DDL `error_code` 注释只举 `4003/5002`，而该列还能落 `1002/3006/5000`
   （如 `ocr_service.py:376-379` `3006`、`:387-391` `1002`）——`openapi.yaml:838` 用了"如/等"，两处列注释没有。

---

## 5. 跨任务重复实现 / 不一致清单（本节回答 A.1）

**先给检索命令与结论**：

```powershell
# ① 契约形状映射的两个候选实现
git -C <wt> diff 580e340..b6a8d96 -- services/aicore/src/aicore/service/task/query.py services/aicore/src/aicore/service/ocr_service.py
Select-String -Path src\aicore\**\*.py -Pattern '_to_contract_fields|_ocr_result_to_contract|_ocr_field_to_contract'
# ② 时间归一
Select-String -Path src\aicore\**\*.py -Pattern 'replace\(tzinfo=UTC\)|astimezone\(UTC\)'
# ③ 阈值快照键名
Select-String -Path services\aicore\src -Pattern 'MODEL_META_THRESHOLDS_KEY|"thresholds"'
# ④ 分片月四处取值
Select-String -Path services\aicore\src -Pattern 'ShardKey\(|task_month_of|shard_month_of'
# ⑤ needs_manual_review 判定
Select-String -Path services\aicore -Pattern 'grade\(|classify_confidence\(|_needs_manual_review|_payload_is_unreadable'
```

1. **契约形状映射：`query.py::_ocr_result_to_contract` vs `ocr_service.py::_to_contract_fields` → 未发现重复实现** ✅
   分工是"写入侧拥有键名（`_to_contract_fields` 按契约 camelCase 落库）、读取侧只校验 + 原样透出"
   （`query.py:391-432` 复核 `_OCR_FIELD_REQUIRED`，缺键即 `5000`）。
   两处**没有**各自翻译一遍（读侧不 import 写侧、也不重命名），docstring 明写「MUST NOT 再翻译一次（两处翻译必然漂移）」。
   已核实键名三处口径一致：写侧 `ocr_service.py:611-613`、读侧常量 `query.py:101-116`、契约 `openapi.yaml:728-741`。
   **但**：见 M-9（读侧多写键无判据）与 M-12（键名常量在两处定义）。

2. **时间归一口径：`query.py::_as_utc` vs `api/tasks.py::_utc_iso` → 同一规则**三处**实现，属已知/已登记的重复** ⚠️
   ```
   src/aicore/service/task/query.py:357      return value if value.tzinfo is not None else value.replace(tzinfo=UTC)
   src/aicore/api/tasks.py:343               normalized = value if value.tzinfo is not None else value.replace(tzinfo=UTC)
   src/aicore/repository/task_lease_store.py:429-430   if created_at.tzinfo is None: created_at = created_at.replace(tzinfo=UTC)
   ```
   规则 = "库里的 naive `DATETIME` 语义是 UTC"。`query.py:350-355` **显式登记**了与 `_utc_iso` 的重复及其后果
   （"响应里的时间与分片月按不同时区解释"），`task_lease_store.py:415-426` 是**组前**实现。
   ⇒ 定性：**已被承认的重复**（不是隐性漂移），Minor；若要收敛，唯一自然落点是 `core/`（`datetime` 归一是 core 层语义）。

3. **阈值快照键名：`MODEL_META_THRESHOLDS_KEY` → service 层无手写字面量** ✅
   service/repository 侧全部经常量：`submit.py:82/219`、`ocr_service.py:121/586`、`confidence.py:109/230`；
   `api/ocr.py` 走 `confidence_thresholds()`（`:285`），不写键名。
   唯一字面量在 **provider 层**：`provider/results.py:131` `"thresholds": dict(self.thresholds)`。
   ⇒ 这是**分层契约的必然**（契约 2 只放行 `provider.base`，service 不能 import `provider/results`），
   且被 `_merge_model_meta` 的 `pop`（`ocr_service.py:586`）+ 端到端判据（§6 场景）钉住 ⇒ **不算缺陷**，登记为结构性重复。

4. **分片月来源四处 → 口径一致** ✅（这是我重点核过的一处，因为组内曾出现"naive 分片键必 400"的实测坑）
   | 位置 | 取法 | 说明 |
   |---|---|---|
   | `submit.py:306` | `ShardKey(account_id, created_at=now)` | 受理时刻 = `created_at` 列的值，同源 |
   | `query.py:197-211` / `:268-281` | `ShardKey(account_id, datetime(y,m,1,UTC))`，月来自 `idgen.task_month_of(task_id)` | 只用于**定位 `ai_task` 月表**（`task_id` 自描述创建月） |
   | `query.py:329` | `ShardKey(account_id, created_at=_as_utc(snapshot.created_at))` | 结果表按 R5 取任务自己的 `created_at` |
   | `ocr_service.py:264` | `ShardKey(account_id=task.account_id, created_at=task.created_at)` | 执行期，值来自 `ClaimedTask` |
   | `task_lease_store.py:305/375` | `ShardKey(account_id, created_at=created_at)`（调用方给） | 写回 |
   **关键接缝已核实**：`claimed.created_at` 是 **aware**（`task_lease_store.py:427-435 _to_claimable` 出口补 UTC），
   故 `ocr_service.py:264` 不会踩 `ShardKey` 的 naive 守卫（`repository/base.py:180-182` 转发 `sharding.shard_month_of`）。
   两条不同来源（`task_id` 内嵌月 vs `created_at`）之间**有显式交叉断言**：`query.py:330/360-388`
   `_assert_shard_month_matches_task_id()`，不一致 ⇒ `5000`（MUST NOT 静默当成"没有结果"）。
   ⇒ **未发现不一致**；仅 M-6/M-7 是文字债。

5. **`needs_manual_review` 判定：只有一处决定 DB 列** ✅，但同一谓词写了 **3 份** ⚠️
   - 落库列的唯一决定点：`ocr_service.py:334 _needs_manual_review(...)` → `OcrResult(needs_manual_review=…)`（`:509`）；
   - `query.py`/`api/tasks.py` 只做**类型收口**（`_require_bool` `:461-472`、`OcrResult.model_validate`），不重判 ✅；
   - 但"`level is None or level is LOW` ⇒ 要人工"这条谓词出现在 **3 处**：
     `service/task/confidence.py:208`（`grade()` 内）、`ocr_service.py:685`（`_payload_is_unreadable`）、
     `ocr_service.py:785`（`_needs_manual_review`）。
     且 `ConfidenceVerdict`/`grade()` 在本支**只有测试调用**（`grade(` 在 `src` 内 0 命中，仅 `tests/unit/test_confidence.py`）。
     ⇒ 若 `grade()` 的口径变化，`ocr_service` 那份不会跟随。Minor（M-10），建议把该谓词抽成 `confidence` 层的唯一函数并被两处共用。

6. **六层 / 4 条 import 契约 / 组合根** ✅ —— 见 §6.2。

---

## 6. 契约一致性、组合根与脱敏覆盖（B + A.2 + A.3）

### 6.1 `openapi.yaml` ↔ 路由/模型（逐项）

| 项 | 契约 | 实现 | 判定 |
|---|---|---|---|
| `POST /aicore/ocr` 成功码 | `'202'`（`openapi.yaml:72`，含 R31 裁定注释 `:62-72`） | `api/ocr.py` `status_code=202`，`response_model=Envelope[TaskAccepted]` | ✅ |
| `GET /aicore/tasks/{taskId}` 成功码 | 仅 `'200'`（`:141`） | 路由未写 `status_code`（默认 200） | ✅ |
| `TaskResult` 属性/required | 8 属性（`:812/818/820/822/829/836/840/845`）、`required: [taskId,type,status,createdAt]`（`:810`） | `api/tasks.py:186-208` 逐名相同、4 必填 | ✅ |
| `OcrField` | `required: [fieldName,value,confidence]`（`:726`）、`number 0~1`（`:736-742`） | `api/tasks.py:140-142`（`Field(ge=0,le=1)`）、`query.py:114-116` 必填集合 | ✅（但上界的 **HTTP 层**判据是 I-1） |
| `MatchResult` | `required: [validity,categoryMatch,summary]`、`validity` 四值（`:745-750`）、`suggestions` 可选（`:760-764`） | `api/tasks.py:145-151`、`query.py:421-431`（`suggestions` 为 `None` 时不落键） | ✅ |
| `OcrResult` | `required: [fields,matchResult]`、`needsManualReview` 可选 boolean（`:767-779`） | `api/tasks.py:154-165`、`query.py:426-428`（`_require_bool`） | ✅ |
| `OcrRequest`/`DocType`/`OcrScene` | `:702-723` | `api/ocr.py` + `submit.py:326` 载荷三键 | ✅ |
| `/aicore/vision/reviews` 声明 `'200'` | `:190-191` | **M1 未实现**（`main.py` 只挂 `health`/`ocr`/`tasks`；`api/` 无 vision 模块） | ✅ **只登记、未改**（符合本轮要求） |

⇒ **除 M-5 的"未声明 422/400"外，逐项一致**；`TaskResult` 是 8 属性而非题面的"七字段"（Nit 1）。

### 6.2 六层与 4 条 import 契约 / 唯一组合根 ✅

```
$ services\aicore\.venv\Scripts\lint-imports.exe
Analyzed 62 files, 124 dependencies.
api 层不得直接依赖 repository / provider                          KEPT
service 层只可与 provider.base 交互，不得依赖具体通道实现            KEPT (1 ignored import)
repository / provider / port 不得反向依赖 service                   KEPT
core 不得依赖任何业务层                                            KEPT
Contracts: 4 kept, 0 broken.                                      (exit 0)
```
- **service 层未 import 任何具体通道实现**：`Select-String src -Pattern 'from aicore.provider'` 在 service 树只命中
  `service/ocr_service.py:108 from aicore.provider.base import OcrProvider`（契约 2 唯一放行边）；
  `select_providers`/具体通道只出现在 `main.py:31/167` 与 `provider/**`。
- **`main.py` 仍是唯一组合根**：`grep -n 'ClaimedTask\(' src` → 全树只 1 处（`task_lease_store.py:431`，工厂函数）；
  `OcrTaskHandler(...)` 的唯一装配点在 `main.py`（`handlers={...}`），测试经 `app.state` 约定的可替换装配点注入。

### 6.3 脱敏是否覆盖所有外发路径 ✅（含检索命令）

```powershell
Select-String -Path src\aicore\**\*.py -Pattern 'recognize\(|\.model_meta\(|_provider\b'
Select-String -Path src\aicore\**\*.py -Pattern 'import.*provider|from aicore\.provider'
Select-String -Path src\aicore\provider\base.py -Pattern 'def recognize' -Context 0,6
```
**结论：只有一条外发路径，且它只吃"脱敏后对象的键"。**
- `service/ocr_service.py:281` 是全服务**唯一**的 `recognize(` 调用点；入参是 `desensitized_key`
  （由 `:270 → :408 _desensitize` 返回），**不是** `raw`，也不是原 `image_key`；
  顺序是 `:269 raw = self._source.fetch(...)` → `:270 desensitize` → `:281 provider.recognize`。
- `provider/base.py::recognize(*, image_key, doc_type, timeout_s)` 只收**键**（不收字节），
  且基类逐字要求"MUST 只接收已完成脱敏的对象" ⇒ **结构上无法把原图送出去**（不是"靠人记得别送"）。
- 另外 3 个通道（`cloud_ocr`/`cloud_vision`/`deepseek`）在 M1 **无任何调用方**：`select_providers` 出来的
  `text`/`vision` 槽位没有被 `main.py` 交给任何处理器（`registry.py` 三个预留位 `implemented=False`），
  故不存在"绕过 OCR 处理器直接外发"的第二条路。
- 取图/脱敏失败的 fail-closed 已由本组判据钉住（`test_ocr_pipeline.py:679`、`:614`、`:760`），
  我的组合探针又独立复现了一次"零外发"（§7）。

---

## 7. 验收组合场景的实测结论（C.6）

**做法**：新建一次性探针 `tests/api/test_zz_whole_branch_probe.py`（真 `OcrTaskHandler` + 真 `TaskRunner`，
`max_retries=0` 使首败即终态；`InMemoryImageSource` 登记一张**无脱敏声明**的图 ⇒ 走生产 fail-closed 分支），
跑完 **删除**，并核 `git status --porcelain` 为空。

**结果：组合成立（2 passed in 0.24s）**，原始输出（`pytest -s` 打印的响应体）：

```
PROBE before = {'taskId': 'task_202607af8ec38ecfa44d998199d', 'type': 'OCR', 'status': 'PROCESSING', 'progress': 0,
                'result': None, 'errorCode': None, 'createdAt': '2026-07-15T10:30:00Z', 'finishedAt': None}
PROBE after  = {'taskId': 'task_202607af8ec38ecfa44d998199d', 'type': 'OCR', 'status': 'FAILED', 'progress': 1,
                'result': None, 'errorCode': '4003', 'createdAt': '2026-07-15T10:30:00Z',
                'finishedAt': '2026-09-21T12:46:27.870040Z'}
PROBE provider.calls = []
PROBE success = {'status': 'SUCCEEDED', 'progress': 100, 'result': {'fields': […
                {'fieldName': '有效期至', 'value': '2027-11-20', 'confidence': 0.9438}, …],
                'matchResult': {'validity': 'VALID', 'categoryMatch': False, 'summary': '证照在有效期内',
                'suggestions': ['缺少申报类目，类目比对已转人工']}, 'needsManualReview': True},
                'errorCode': None, 'finishedAt': '2026-09-21T12:46:27.952802Z'}
```

同一次任务里逐项断言（全部通过）：

| 验收句 | 断言 | 结果 |
|---|---|---|
| 5.1 脱敏失败 ⇒ **拒绝外发** | `provider.calls == []` | ✅ |
| 5.1 失败被看见 ⇒ 终码 `4003` | 处理器抛 `ChannelFailureError(code=4003)`；库行 `(status, error_code) == ('FAILED','4003')` | ✅ 终态真的由**真执行器**写进 `ai_task_202607` |
| 5.1 不得放行原图 | `ocr_result` **无行**（`_result_row(...) is None`） | ✅ |
| 5.6 三态回执 | 执行前 `PROCESSING`/`result=null`/`errorCode=null`/`finishedAt=null`；执行后 `FAILED`/`errorCode='4003'`/`result=null`/`finishedAt` 有值；另一条成功任务 `SUCCEEDED`/`result` 完整/`errorCode=null` | ✅ |
| 5.5 与 5.1 不同档 | `FAILED` **不带** `result`，`needsManualReview` 只出现在 `SUCCEEDED` 那一档（`matchResult.categoryMatch=false` ⇒ `needsManualReview=true`） | ✅ 两档互不混同 |

**唯一值得记的观察**：`FAILED` 行的 `progress=1`（不是 0）。契约对 `progress` 只约束 `0..100`、不按状态约束，
且 `begin_attempt` 写 `progress=1`、`mark_failed` 刻意保留旧值（`task_lease_store.py:292-303`）⇒ **合规**，非缺陷。

**组合场景的边界（如实登记）**：本探针跑在 sqlite 沙盒；真 MySQL 的四段串联另有 `tests/integration/test_ocr_pipeline_mysql.py`
（集成段实跑 68 passed）覆盖，但"**MySQL 上的脱敏失败 ⇒ FAILED+4003 ⇒ 回执**"这一格**没有现成判据**，
本次也**未**在真库上补（见 §9）。

---

## 8. 遗留、红线与卫生

### 8.1 累计 Minor 分诊表（D.8）：抽查 **20/51 行**（四类齐）

表体 `task-9-report.md:260-310`，`#` 列 1..51 连续；机械计数 **已修 14 / 明确不改 15 / 归后续组 18 / 已闭 4 = 51**，
与 `:313-316` 声称**逐项相符**（行数 ≠ finding 数：#41 一行捆 7 条、#10 一行捆 2 条 ⇒ 实覆盖 ≈57 条）。

- **已修 11 行**（#12/13/20/22/33/38/42/44/46/47/51）：逐条 `grep` 声称位置**都在**（例：#12 `ocr_service.py:72-73` 改为"**模块** docstring"；
  #22 `test_ocr_match.py:82` `_FORBIDDEN_CLOCK_MODULES={"time"}` + `:139 find_forbidden_clock_imports`；#47 `test_ocr_pipeline_mysql.py:524` 键集合恰好相等）⇒ **stands**。
- **明确不改 6 行**（#1/8/11/14/40/48）：理由**实质、可核**——
  #1/#8 引"本仓无 `[tool.ruff.format]`、`ruff format` 不进 CI"（`pyproject.toml` 只有 `:51 [tool.ruff]`/`:55 [tool.ruff.lint]`）**stands**；
  #11 引裁定 **R28** 原文（`progress.md:823-836`）**stands**；
  #14 给的是**具名未开工组**（第 6/11 组，`tasks.md:170`/`:218` 全 `[ ]`）+ 具体符号（`conftest.py:474-483`）**stands**；
  #40 引评审逐字"仅登记不算缺陷"（`review-task-6.md:228`）**stands**；#48 的理由落在代码注释里（`test_task_poll.py:734-740`）**stands**。
- **归后续组抽查 9 行**：**6 行判为弱/不可执行**（#2/#5 指已完成的第 3 组；#4/#27 指 `14.4` 但该任务正文不覆盖；
  #26/#23/#7 无组号/任务号）、**#39 与 #40 自相矛盾**、**#41 交叉引用写错**（详见 M-2/M-3/M-4）。
- **已闭 4 行**（#3/6/25/41）：#3/#6/#25 的"已闭"都有出处（`task-1-report.md:250-252/:441`；（#6 行号漂移但内容确已更正到 `:1439-1452`）；`progress.md:667`）
  **stands**；#41 处置成立但行尾引用错（M-4）。
- **该报未报 2 条**（M-3）：**T3 F6**、**T5 E-1** —— 两条都有明确来源、至今未修、表内 0 处置。

### 8.2 未过滤混跑（R42）：**独立复核 ⇒ 结论要修正**（这一条改变了台账的措辞）

`git -C <wt> log 56ca576..b6a8d96 -- deploy/sql/migration/env.py core/logging.py` → **空**（本组从未触碰）✅ 根因非本组引入。

我做的是**组基点**的 A/B（比台账里 `a16b0ab` 更强：那是 Task 8 头，已经含有 Tasks 1~8 的新 caplog 用例）：

```powershell
# 当前树
$ <venv>\python.exe -m pytest -o addopts="" -q
32 failed, 1551 passed, 13 skipped, 8 warnings in 118.54s

# 组基点：git archive --format=tar --output=<tmp> 580e340 → tar -xf → 复制 .env → 用同一 venv 解释器
$ <venv>\python.exe -m pytest -o addopts="" -q -p no:cacheprovider
30 failed, 1353 passed, 13 skipped, 1 warning in 96.87s
```

FAILED 清单逐项比对（`Compare-Object`）：

```
=== in CURRENT but not in BASE (new failures) ===
FAILED tests/unit/test_desensitize.py::test_criteria_accept_the_unmutated_source
FAILED tests/unit/test_desensitize.py::test_failure_reasons_are_distinguishable
=== in BASE but not in CURRENT (disappeared) ===
（空）
```

⇒ **准确的结论是**：
1. **根因预先存在** ✅（`deploy/sql/migration/env.py:60` 的 `fileConfig(..., disable_existing_loggers=True)`
   把 `aicore.*` 置 `disabled`，`core/logging.py::configure_logging` 只 `setLevel` + 换 root 处理器、**不清 `disabled` 标志**）；
2. **计数不是"预先存在"**：基线 **30** → 现在 **32**；本组**新增了 2 条该预先缺陷的受害者**，
   且两条都在**本组新建**的 `tests/unit/test_desensitize.py` 里：
   `:784 test_criteria_accept_the_unmutated_source(caplog=…)` 与 `_assert_failure_reasons_are_distinguishable`
   （`:396 caplog.clear()` → `:397 caplog.at_level(ERROR, logger=MODULE_LOGGER_NAME)` → `:412 读 caplog.records`）
   —— 日志器被 `disabled` 后 `caplog` 收不到记录 ⇒ 必红。**机制与 R42 的诊断完全一致**。
3. **不应阻断本支交付** ✅：受影响的是**测试隔离/会话顺序**，`env.py` 只在 Alembic 迁移进程里跑（生产无此问题）；
   默认段/集成段各自独立进程，全绿（§10）。但**台账与 `tasks.md` 里"32 failed 预先存在，非本组引入"的措辞应更正为**
   「根因预先存在（基线 30 条）；本组新增 2 条受害者（`test_desensitize.py` 的 caplog 用例），计数 30→32；
   修复落点仍是一行 `disable_existing_loggers=False`（`env.py` 不在本组工单 Files 内，待裁定）」。
   顺带登记：**本组新增的 caplog 类用例（`test_desensitize.py`）在混跑下不成立**，第 14 组修 `env.py` 时必须一并复跑。

### 8.3 `deploy/Dockerfile` 归属（D.10）：**恰当** ✅

```
$ Get-ChildItem services -Filter Dockerfile* -Recurse -File
\services\acc\deploy\Dockerfile
\services\gateway\deploy\Dockerfile       # aicore 无
$ tasks.md:11 的登记行（逐字）
**缺口登记（2026-09-20 盘点发现，未交付）**：`deploy/Dockerfile` 是 `design.md:116`（"多阶段构建、非 root、HEALTHCHECK"）
与 `:321`、`proposal.md:9`/`:45` 明确列出的交付物，但本文件 **86 条任务无任何一条覆盖它** ⇒ 至今未交付，
且没有任何一次任务评审会检查它。落点：**第 14 组收口前必须补**（容器化载体是 13.x 端到端联调与部署的前置）。
**MUST NOT** 读成本任务已完成 —— 本行只登记缺口；若要让它进任务清单，应作为**新任务**加入（86 → 87），不属本次登记范围。
```
⇒ 归属"第 14 组前补"**恰当且理由充分**（容器化是 13.x 联调/部署前置），且明确写了"只登记缺口、不得读成已完成"。

### 8.4 提交卫生（D.11）

- **`.env` / 凭据 / 大二进制**：无。`services/aicore/.env` **未被 git 跟踪**（工作树存在但被忽略）；
  `.env.example` 是模板（本组 +5 行，数值型配置）；`git diff --name-only … | Select-String 'secret|credential|\.pem|\.key|id_rsa'` → 0 命中。
- **`Bin`**：有，7 份 UTF-16 证据（M-1）——`evidence/` 下文本，**允许**，但违反本组 R43 的 UTF-8 规则。
- **`docs/superpowers/**` 混进代码提交**：指定区间内 **0 个**；更宽区间内 4 个（M-13）。

---

## 9. 未能验证的项

1. **`test_user` 凭证有效的环境**下 I-1 那条判据的真实行为（我判断会变 `404` ⇒ 假红）——**未在有效凭证环境实测**，
   因为改凭证＝改受控配置；结论由"500 的 traceback 指向 1045 + 沙盒行只在 sqlite"推出，**属推断而非实测**。
2. **真 MySQL 上的"脱敏失败 ⇒ FAILED + error_code='4003' ⇒ 回执三态"**（我的组合探针跑在 sqlite 沙盒；
   集成段已有的 `test_ocr_pipeline_mysql.py` 覆盖的是成功路径四段串联）。
3. **R42 混跑两条命令在同一会话中的解释器/时区完全同参**：基线树用 `-p no:cacheprovider`（避免写只读目录），
   其余参数逐字相同；`.env` 已复制。⇒ 计数可比，但"逐字节同参"严格说差一项。
4. **apifox 产物**（`docs/openapi.apifox.json` 仍写 `'200'`）：仓库无生成器、文件禁止手改 ⇒ 只能确认"已登记、未手改"（`git diff` 该文件在本组 0 命中）。
5. **M1 之外的验收**：`spec.md:58`「分级结果 MUST 随 AI 输出返回」在契约 `OcrResult`/`MatchResult` **无任何分档字段**
   （`confidence_level` 属 M2 `vision_review`）⇒ 只能记**部分满足**（`tasks.md:64-69`、R44 已登记，终审同意该定性）；
   `spec.md:128`「血缘 MUST 随任务查询返回」同理（`tasks.md:115-121` Q3-A 已登记，我复核 `openapi.yaml:808-849` 确无血缘字段）。
6. **`er.md` §5.7 的 ★ 标定项**（准确率 ≥95%、评估集 300~500 份、抽样 1%~5%）：第 6 组未开工，无代码可对照。
7. **上游文档章节号**（`README.md:84-86` 引的 PRD v2.3 §5.13 / PDD v1.19 §6.4.13 / SSOT §2.12 等）：本轮未打开核。
8. **`services/_common/openapi.yaml`**（信封/错误码跨文件一致性）：未展开核（不在本组交付面）。

---

## 10. 门禁原始输出（E；全部本人在本修订上单跑、不并发、带超时）

```
$ cd services\aicore ; <venv>\python.exe -m pytest
1515 passed, 13 skipped, 68 deselected, 8 warnings in 76.21s (0:01:16)     [exit 0]
（基线：1515 / 13 / 68 ✅ 逐字一致）

$ <venv>\python.exe -m pytest -m integration -o addopts="" -q
68 passed, 1528 deselected in 35.87s                                        [exit 0]
（基线：68 ✅；真 MySQL/Redis）

$ <venv>\python.exe -m pytest --cov
TOTAL                                        3100    101    97%
Required test coverage of 80.0% reached. Total coverage: 96.74%
1515 passed, 13 skipped, 68 deselected, 8 warnings in 79.65s (0:01:19)      [exit 0]
（基线：96.74% ✅）

$ <venv>\python.exe -m ruff check .
All checks passed!                                                          [RUFF_EXIT=0]

$ <venv>\python.exe -m mypy --strict src
Success: no issues found in 62 source files                                 [MYPY_EXIT=0]

$ <venv>\Scripts\lint-imports.exe
Analyzed 62 files, 124 dependencies.
api 层不得直接依赖 repository / provider                          KEPT
service 层只可与 provider.base 交互，不得依赖具体通道实现            KEPT (1 ignored import)
repository / provider / port 不得反向依赖 service                   KEPT
core 不得依赖任何业务层                                            KEPT
Contracts: 4 kept, 0 broken.                                                [LINT_EXIT=0]

$ <venv>\python.exe -m pytest -o addopts="" -q          # 未过滤混跑（诊断，非门禁，见 §8.2）
32 failed, 1551 passed, 13 skipped, 8 warnings in 118.54s
```

**判据判别力自证（C.7，跨文件 ≥4 条 + 真源码变异，全部为我本人实跑）**

| # | 判据 | 变异 | 结果 |
|---|---|---|---|
| 1 | `test_ocr_pipeline.py::test_pipeline_writes_the_channel_identity_back_into_the_task_row`（期望值**现读 `er.md` §6.1**） | 真源码 `ocr_service.py::_merge_model_meta` 多写 `model_version` | **红**：`键集合是 [... 'model_version' ...]，而 er.md §6.1 记的是 [...]` |
| 2 | 同上 | **改文档** `er.md:331` 的键清单加 `extraKey`（证明期望值来自文档而非实现反推） | **红**：`Extra items in the right set: 'extraKey'` |
| 3 | `test_task_poll.py::test_response_fields_match_openapi_required_list`（现读 `openapi.yaml`） | `api/tasks.py::TaskResult` 多一个 `modelMeta` 字段 | **红**：`响应体出现契约外字段：['modelMeta']`（`1 failed in 0.47s`） |
| 4 | `test_task_poll.py::test_pydantic_is_the_layer_that_rejects_the_out_of_range_confidence` | 去掉 `OcrField.confidence` 的 `ge=0, le=1` | **红**：`Failed: DID NOT RAISE ValidationError`（`test_task_poll.py:2084`） |
| 5 | `test_task_poll.py::test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http` | 同一变异 | **绿**（`1 passed`）⇒ **零判别力，I-1** |
| 6 | `test_task_poll.py::_assert_result_matches_persisted_row`（`OcrField` 键集合） | `query.py::_ocr_field_to_contract` 多写 `extraKey` | **绿**（pydantic 收口丢弃）⇒ M-9 |

**R38 三件套**在每条"红"上都齐：① `N failed` 汇总行 + 用例被真正收集；② 失败是 `AssertionError` / `DID NOT RAISE`（非收集/导入错误）；
③ 解释器一律 `services\aicore\.venv\Scripts\python.exe`。
**每次变异后**均 `git checkout -- <file>` 还原并核 `git status --porcelain` 为空（本轮 6 次变异 + 1 次探针文件，均如此）。

---

## 11. 与"已定口径"的复核（同意/不同意）

| 已定裁量 | 我的复核 |
|---|---|
| 5.1 的"任务转 `MANUAL_REVIEW`"改为 `FAILED` + `error_code='4003'`（`tasks.md:77`） | **同意**：`er.md:26/:329` 把 `error_code` 定义为 FAILED 业务码，`MANUAL_REVIEW` M1 无触发者（`tests/structural/test_no_manual_review_writes.py` 守着）；且这正是 §7 组合场景实测的行为 |
| 5.4 `categoryMatch` 恒 `false` + 恒追加类目文案（Q2-A） | **同意**：契约 `OcrRequest` 确无申报类目；实测 `suggestions == ['缺少申报类目，类目比对已转人工']` |
| R3 无置信度字段剔除 / 全缺 ⇒ `4003`；R22 空字段集 ⇒ `SUCCEEDED`+转人工 | **同意**：两条分支在 `ocr_service.py:288-314` 与 `:766-768` 显式互斥，各有判据与变异 |
| R25 分级只跟"当次快照" | **同意**（并复核 `_load_payload:381` 读回行内快照、`_snapshot_thresholds` 缺失不回落）；R28 已登记"M1 下该 WARNING 不可达" |
| R26 `ocr_task_timeout_s=90` 且预算从 `provider/guard.py` 现算 | **同意**（判据现算而非抄数字，`:1699-1747`） |
| R31 成功码 `202`（改契约、以实现为准） | **同意**，且路由与契约实测一致（§6.1） |
| R42"32 failed 预先存在，不阻断" | **部分同意**：根因与不阻断成立；**计数措辞须更正**（§8.2） |
| R43 证据须 UTF-8 | **规则同意、执行未完成**（M-1） |
| R44 收口须区分"已交付/部分交付" | **同意**（口径正确，见 §9.5） |

---

## 12. 合并前建议的最小修改集（全部不含 `src/`）

1. **[I-1]** 修 `tests/api/test_task_poll.py:2146` 的第二客户端（去 `with` 或重注入沙盒工厂），并补一条**界内 `confidence` ⇒ `200`** 的阳性对照；
2. **[M-1]** 重编码 `docs/.../evidence/task9-ruff.txt`（+ 决定 6 份 `task3-*` 的去留/豁免登记）；
3. **[M-2/M-3/M-4]** 分诊表：补 T3 F6 与 T5 E-1 两行；#2/#5 改落点；#4/#27 的 `14.4` 落点要么扩范围要么改指；
   #39 解掉与 #40 的矛盾；#41 行尾 `#47`→`#48`；
4. **[M-11]** `progress.md`/`tasks.md` 的 R42 措辞更正为"根因预先存在（基线 30 条）+ 本组新增 2 条受害者（计数 30→32）"；
5. **[I-2]** 更正"第 5 组区间"的口径（`580e340..b6a8d96`，或显式声明只覆盖 Task 7~9）。
