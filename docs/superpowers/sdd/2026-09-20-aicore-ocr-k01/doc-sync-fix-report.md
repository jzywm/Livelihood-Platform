# AICORE 文档同步复审 · **修复轮**报告（`d3ee1f5` → `095af65`）

## 0. 起点自查与环境（R52）

```
PS> git rev-parse HEAD
d3ee1f53b02a8aa718bc0adba5ab37bd01ce678f          ← 与工单 HEAD `d3ee1f5` 一致 ✅
PS> git rev-parse --abbrev-ref HEAD
feature/aicore-ocr-k01
PS> git status --porcelain
（空）
```

- 工作树：`D:\progrom\.worktrees\aicore-architecture`；复审报告逐条读完（`D:\progrom\.superpowers\sdd\2026-09-20-aicore-ocr-k01\re-review-doc-sync.md`，345 行）。
- 解释器：`services\aicore\.venv\Scripts\python.exe`；`lint-imports` 用 `.venv\Scripts\lint-imports.exe`；`$env:PYTHONUTF8='1'`；**门禁一次只跑一个、未并发**。
- MySQL/Redis 在运行（集成段 68 条全绿）。
- 未 `--amend`、未 push、未切分支、未 `git add -A`、未用子代理、未加依赖。
- 提交全部走**显式路径** + `git diff --cached --check` 硬闸（非 0 即 `throw`）+ `git diff --cached --name-only` 核对。
- 未改 `tasks.md` / `progress.md`；未手改 `openapi.apifox.json`；未改动任何可执行语句（§3 有机械证明）。
- 临时探针全部走 `python -` 内联 stdin（唯一落盘物 `$env:TEMP\old_openapi.yaml` 用完即删）；修复轮结束时 `git status --porcelain --untracked-files=all` 除本报告外为空。

## 1. 交付与结论摘要

| 提交 | SHA | 内容 |
|---|---|---|
| ① | `e2c39183ab26323c0ef38365f6bf6a64a9e4d397` | `docs(aicore):` C-1 / I-3 / M-1 / M-2 / M-3 / M-4 / N-2（`er.md` / `openapi.yaml` / DDL / PDD / README） |
| ② | `643148000fdb7d670a8dc45435024553674b2caf` | `docs(aicore):` I-1 / I-2（`src/aicore` 行号→符号；`sharding.py` S5） |
| ③ | `095af652ce68fe5c8542654489904480f25a64c8` | `docs(aicore):` 收尾——门禁 4 的 ruff E501 收口（6 处超宽行，**见 §7 偏差登记 D-1**） |
| ④ | `017fe3c05f2148fb8eb7ae8cf6503b2f289e8275` | `docs(aicore):` 本报告（新增 `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/doc-sync-fix-report.md`） |
| ⑤ | `254aa4826917a06b85d7b3678ed961b9cb410266` | `docs(aicore):` 报告勘误（§2.2 内部交叉引用编号、§6.3 的 openapi 新增行数 +8→+7） |
| ⑥ | （= 本表所在提交，`git log -1`） | `docs(aicore):` 报告提交清单补记——只把 ④ / ⑤ / ⑥ 登记进本表，不改任何修复内容与判据 |

> 工单要求「**两个提交**」（① = 文档层、② = `src/aicore` 层），已按此切分；③（门禁 ④ 的直接修复）、④（本报告）、⑤ / ⑥（报告自身勘误与清单补记）是**追加的收尾/交付物提交**，逐条在 §7 与上表登记。**未使用 `--amend` / `reset` / `rebase`**（工单明令禁止）。

| 编号 | 复审定级 | 处置 | 结论 |
|---|---|---|---|
| C-1 | Critical | 已修 | 行首 = `v1.5 · 2026-09-21`（= PDD v1.21 行日期），er.md 仍 586 行 |
| I-1 | Important | 已修（**符号化，不逐处改数字**） | `src/aicore` 指向本服务 openapi 的行号引用 **27 → 0** |
| I-2 | Important | 已修 | S5 **原句恢复** + 三条作用域澄清 + 撤回措辞留痕 |
| I-3 | Important | 已修 | PDD §11.1 里 aicore `er.md` **3 行 → 1 行** |
| M-1 | Minor | 已修 | 422/400 的 `example.message` 改平台固定文案（逐字核过 `:467` 样板与 `DEFAULT_MESSAGES`） |
| M-2 | Minor | 已修 | 两处新增响应**就地**补 apifox drift 注记；产物 diff 仍为空 |
| M-3 | Minor | 已修 | `:51` / `:219` / `:241` / `:359` 与 `:240` 同源；**原句逐字保留** |
| M-4 | Minor | 已修 | DDL 两条被替换的旧注释以「旧（…口径）：…」留痕（文件头注释块） |
| N-2 | Nit | 已修 + 登记 | 依据/参考文档行 PDD `v1.19 → v1.21`（4 处）；**另 2 处 §级 provenance 引用按「登记」处理**，理由见 §2.9 |
| N-1 | Nit | **只登记，不改**（按复审要求） | 见 §5 |
| N-3 | Nit | **本轮不改**，给落点 | 见 §5 |

---

## 2. 逐条处置与证据

### 2.1 C-1（Critical）`er.md:9` 版本行行首未升版 —— 已修

**改法**：行首由 `> 版本：v1.4 · 2026-09-20（` 改为 `> 版本：v1.5 · 2026-09-21（`，**历史链一字未动**，v1.5 段仍留在括号内作为 v1.5 条目（与 v1.0→v1.4 各条目同构）。

```
PS> Select-String -Path services\aicore\docs\er.md -Pattern '^> 版本：' | % { $_.Line.Substring(0,44) }
> 版本：v1.5 · 2026-09-21（v1.0「不落业务库」口径；v1.1 按用

PS> (Get-Content services\aicore\docs\er.md -Encoding UTF8).Count
586                                   ← 与修复前一致（本次 er.md 全是同行替换）

PS> git diff -U0 d3ee1f5..095af65 -- services/aicore/docs/er.md | Select-String '^@@'
@@ -4 +4 @@
@@ -9 +9 @@
@@ -51 +51 @@ erDiagram
@@ -219 +219 @@ erDiagram
@@ -241 +241 @@ erDiagram
@@ -359 +359 @@ erDiagram
```

**一致性**：行首日期 `2026-09-21` = PDD 版本历史新增行 `| v1.21 | 2026-09-21 |` 的日期；`README.md:102` 写 er.md **v1.5** 亦对齐 —— 直接命中 `db-design` §5 的第 1 与第 6 条清单项。

### 2.2 I-1（Important）行号引用失效 23 处 —— 已按「符号化」修完（27/27）

**改法（按复审建议选符号化，不逐处改数字）**：把 `src/aicore` 里**指向本服务 `services/aicore/docs/openapi.yaml`** 的行号引用全部改为**符号引用**——`openapi.yaml:NNN` 与裸 `LNNN` 两种形态共 **27 处**（复审抽样到的 23 处 STALE + 复审映射表里的 2 处正确项 `:54` / `:52` + 复审未抽到的 `submit.py:16`）。符号在 aicore openapi 里各**只有一个定义点**（`TaskResult` / `TaskStatus` / `OcrField` / `VisionMarker` / `ConfidenceLevel` / `DocType` / `OcrScene` / `TaskAccepted`）。

**不在本次面的引用一律未动**：指向 `services/_common/openapi.yaml` / `er.md` / `design.md` / `spec.md` / PDD / 《高并发》的行号引用全部保留（§2.2.2 的机械分类可见）。

#### 2.2.1 符号化前后对照表（27 处，逐条）

| # | 文件:行 | 旧引用 | 新引用（符号） |
|---|---|---|---|
| 1 | `api/ocr.py:97` | `` `openapi.yaml:54` `` | `` `openapi.yaml` 的 `/aicore/ocr` `` |
| 2 | `api/ocr.py:166` | `` `openapi.yaml:52` `` | `` `openapi.yaml` 的 `/aicore/ocr` `` |
| 3 | `api/tasks.py:4` | `（L808-849）` | **整句删除**（同句已有 `TaskResult`） |
| 4 | `api/tasks.py:45` | `` `openapi.yaml:830` `` | `` `TaskResult.result` ``（的 description） |
| 5 | `api/tasks.py:182` | `` `openapi.yaml:808-849` `` | `` `openapi.yaml` 的 `TaskResult` `` |
| 6 | `api/tasks.py:186` | `（L822-828）` | `` `TaskResult.progress` `` |
| 7 | `api/tasks.py:187` | `（L836-839）` | `` `TaskResult.errorCode` ``（`er.md` §6.1 `L294` **保留**） |
| 8 | `api/tasks.py:190` | `（L829-835）` | `` `TaskResult.result` `` |
| 9 | `api/tasks.py:194` | `L810 的` | `` `TaskResult` 的 ``（`required: [taskId, type, status, createdAt]` 逐字保留） |
| 10 | `api/tasks.py:208` | `` `openapi.yaml:830` `` | `` `TaskResult.result` `` |
| 11 | `api/tasks.py:210` | `` `openapi.yaml:836-839` `` | `` `TaskResult.errorCode` `` |
| 12 | `api/tasks.py:299` | `` `openapi.yaml:845` `` | `` `TaskResult.finishedAt` `` |
| 13 | `api/tasks.py:306` | `` `openapi.yaml:836-839` `` | `` `TaskResult.errorCode` `` |
| 14 | `api/tasks.py:312` | `` `openapi.yaml:830` `` | `` `TaskResult.result` `` |
| 15 | `service/task/query.py:33` | `` `openapi.yaml:830` `` | `` `TaskResult.result` `` |
| 16 | `service/task/query.py:228` | `` `openapi.yaml:808-849` `` | `` `openapi.yaml` 的同名 schema `` |
| 17 | `service/task/query.py:303` | `` `openapi.yaml:830` `` | `` `TaskResult.result` `` |
| 18 | `service/task/state.py:14` | `（L769-773）` | `枚举`（后接 `TaskStatus`） |
| 19 | `service/task/submit.py:16` | `` `openapi.yaml:54` `` | `` `openapi.yaml` 逐字 `` |
| 20 | `provider/mock.py:38` | `` `openapi.yaml:719` `` | `` `openapi.yaml` 的 `OcrField.value` `` |
| 21 | `provider/mock.py:192` | `` `openapi.yaml:714` `` | `` `openapi.yaml` 的 `OcrField.fieldName` `` |
| 22 | `provider/mock.py:259` | `` `openapi.yaml:719` `` | `` `openapi.yaml` 的 `OcrField.value` `` |
| 23 | `provider/mock.py:465` | `` `openapi.yaml:945-992` `` | `` `openapi.yaml` 的 ``（后接 `VisionMarker`） |
| 24 | `provider/mock.py:533` | `` `openapi.yaml:853-857` `` | `` `openapi.yaml` 的 `ConfidenceLevel` `` |
| 25 | `provider/mock.py:539` | `` `openapi.yaml:855` `` | `` `openapi.yaml` 的 `ConfidenceLevel` `` |
| 26 | `provider/results.py:56` | `` `openapi.yaml:708-726` `` | `` `openapi.yaml` 的 `OcrField` `` |
| 27 | `provider/results.py:148` | `openapi.yaml:945-992` | `` `openapi.yaml` 的 `VisionMarker` `` |

**顺带修掉的既有错指（复审未列，符号化时暴露）**：`mock.py:192` 的 `:714` 实为 `OcrRequest.required`，而正文引的是 `OcrField.fieldName` 的说明（旧文件里该说明在 `L730`）；`mock.py:38/259` 的 `:719` 实为 `OcrRequest.imageKey` 的示例，而正文引的 `911301********1234` 是 `OcrField.value` 的示例；`state.py:14` 的 `L769-773` 实为 `OcrResult.fields`，而正文引的是 `TaskStatus`；`mock.py:533/539` 的 `853-857` / `855` 实为 `VisionBizType` / `VisionReviewSubmitRequest`，而正文引的是 `ConfidenceLevel`。**这四处在本轮之前就指错了目标**（不只是行号漂移），换成符号后同时纠正。

#### 2.2.2 机械断言的**原始输出**

```
PS> Select-String -Path (Get-ChildItem services\aicore\src\aicore -Recurse -Filter *.py).FullName `
     -Pattern 'openapi\.yaml:\d|L\d{3}'      # ← 复审建议的原样命令
TOTAL HITS = 83
```

逐条判定目标文件（上下文窗口 = 命中行 + 前 3 行，用于给「续行」继承上文的目标文件）：

```
命中项 → 目标文件 分类计数：
   18  design.md（架构设计）
   42  er.md（本服务数据库设计）
    5  产品设计文档（PDD）
    7  《高并发架构演进设计》
    7  _common/openapi.yaml（跨文件公共契约，可保留）
    1  services/aicore/docs/openapi.yaml（本服务契约）→ provider/guard.py:19
    3  spec.md（工单规格）
    0  未分类
```

**对唯一命中的逐条判定（`guard.py:19`）**：

```
PS> guard.py:19
本模块是 `core/errors.py` 那两档语义**在通道侧的落点**（`openapi.yaml:132-146`：
「没等到响应」`5002` 与「等到了失败」`4003` 计数与告警口径不同）：

PS> core/errors.py:3（同区间，带 `_common/` 前缀）
三个子类各对应一档，语义**逐字承接** `services/_common/openapi.yaml:132-146` 的区分：
```

⇒ 该裸 `openapi.yaml:132-146` 的目标是 **`services/_common/openapi.yaml`**（区间内容 = 平台 `5002`/`4003` 两档，定义在 `_common`；`errors.py:3` 用**同一区间号**且写明 `_common/`）⇒ 按复审「指向 `_common` 的可保留」**保留原样**，未做任何改动。

**因此：指向本服务 `services/aicore/docs/openapi.yaml` 的行号引用 = 0**（`openapi.yaml:<digits>` 形态全库只余 8 处，7 处字面写 `_common/openapi.yaml:NNN`、1 处即上述 `guard.py:19`）：

```
PS> openapi.yaml:<digits> 命中 8 处；其中指向本服务 openapi 的 = 0 处
  errors.py:3    (目标: _common)
  errors.py:23   (目标: _common)      errors.py:24  (目标: _common)
  errors.py:25   (目标: _common)      errors.py:27  (目标: _common)
  errors.py:35   (目标: _common)      errors.py:142 (目标: _common)
  guard.py:19    (目标: _common —— 由 errors.py:3 的同区间引用判定，见上)
```

> **信息损失（如实登记）**：行号可「直达」，符号要多一次 grep。但原行号在本次提交内**当场失效**（复审已证 23/25 STALE），符号不再随 openapi 位移腐坏——净收益。

### 2.3 I-2（Important）`sharding.py` S5 新句制造冲突 —— 已修（原句恢复 + 三条作用域）

**原文恢复**（逐字取自 `git show e42ad64:services/aicore/src/aicore/repository/sharding.py` 的 :20-21）：

```
20: - **S5** 只认业务字段 `created_at` / `task_id` 所在月，不依赖内嵌时间戳
21:   → `shard_month_of`（只收 datetime）
```

**其后新增「S5 的作用域」段**（三条，逐条与实现同源）：

1. **`ai_task` 月表定位**：由 `task_id` **内嵌的创建月**给出（`core/idgen.py::task_month_of`）；`api/tasks.py` 的「单凭任务号即可定位月表」指的就是这一条（v1.3 跨月轮询口径）。
2. **`ocr_result` / `ocr_correction` 月表路由**：由**该任务行的 `created_at`** 算，并与 `task_id` 内嵌创建月**交叉断言**（不一致 ⇒ 脏数据 ⇒ 显式失败 `5000`，`service/task/query.py`）。
3. **本模块**：`shard_month_of` **只收 datetime**、MUST NOT 从 `task_id` 解析月份。

**被撤回的措辞留痕**：v1.5 的「分片月**只从业务时间列算**（`created_at` 是唯一计算来源）；`task_id` 内嵌月**仅用于交叉断言**」整句以引用形式保留在「被撤回的措辞」段内，并注明撤回理由。

**同源旧措辞一并就地更正（复审 D-11 的「`created_at` 是**唯一**计算来源」在文件里有两处）**：

- `sharding.py` 的 M-6 更正块：`本节结论**不变**：`created_at` 仍是**唯一计算来源**` → `**本模块**结论**不变**：结果表路由仍只从 `created_at` 算（`ai_task` 的定位月来自 `task_id` 内嵌月，见上方「S5 的作用域」1）`；
- `shard_month_of` 的 docstring：旧句「`task_id` 是 `task_` + UUID，不含时间戳」是 v1.2 口径（与 v1.3 相反），改为「`task_id` 自 v1.3 起自描述创建月，但那属 `service` 层的定位 / 交叉断言口径；本函数只收 `created_at`」，并**逐字保留旧句** + 定性。

```
PS> Select-String -Path src\aicore\repository\sharding.py -Pattern 'S5'
20:  - **S5** 只认业务字段 `created_at` / `task_id` 所在月，不依赖内嵌时间戳
25:  **S5 的作用域（2026-09-21 复审 I-2 澄清）**：S5 说的「业务字段」在三处落点**不同**，
35:  **被撤回的措辞（留痕，原句不删）**：v1.5 提交曾把 S5 条目改写成
45:  **月份只从业务字段算（S5）**：`ocr_result` / `ocr_correction` 的月份由 `task_id` 对应任务的
53:  定位月来自 `task_id` 内嵌月，见上方「S5 的作用域」1）；`task_id` 的内嵌月归 `service` 层做
305: **`task_id` 不参与算月（S5）**：`task_id` 自 v1.3 起**自描述创建月**，但那属 `service` 层的
306: 定位 / 交叉断言口径（见模块 docstring「S5 的作用域」1 / 2）；本函数**只收 `created_at`**，
```

**`er.md:248` 未被改动且不再冲突**：恢复的 S5 原句（「只认业务字段 `created_at` / `task_id` 所在月」）与 `er.md:248`「分表路由一律以业务字段 `created_at`/`task_id` 所在月为准」重新**同源** —— 这正是 I-2 的判据（冲突是**本次新句**引入的，不是旧句）。

**连带（必须登记）**：本段新增 17 行使 `sharding.py` 的 302 行**位移**，于是 `tests/integration/test_ocr_pipeline_mysql.py:395` 的 `（sharding.py:302：…）` 当场失效。已**同步符号化**为 `（sharding.py::shard_month_of` naive 分支：…）`（只改 docstring）。这是本组**自引入**的失效引用，一并关掉而非遗留。

### 2.4 I-3（Important）PDD §11.1 同一 `er.md` 占三行 —— 已合并为一行

`docs/design/产品设计文档.md:1854-1856` 三行 → **一行**（保留基础行的位置与写法风格，版本口径升 v1.5，括号内简述两次增量）：

```
| AI 能力中心 AICORE 数据库设计（ER+分库分表+数据字典+表设计,§5.12,服务级；当前 **v1.5**——v1.4 增
`ai_task.input_json` 入参载荷；v1.5 纯口径修正：`error_code` 非穷举 / `corrected_at` 路由口径 /
`/aicore/vision/qa` 笔误。引用行唯一，版本演进以该文件版本行为准） | [er.md](../../services/aicore/docs/er.md) |
（上面为便于阅读折行；文件里是**一行**）

PS> git diff -U0 -- "docs/design/产品设计文档.md" | Select-String '^@@'
@@ -1854,3 +1854 @@         ← 3 删 1 增

PS> (Select-String -Path docs\design\产品设计文档.md -Pattern '\[er\.md\]\(\.\./\.\./services/aicore/docs/er\.md\)').Count
1
```

> **对复审验证命令的一处校正（如实登记）**：复审给的 `Select-String -Pattern 'aicore/docs/er\.md'` 在**全文件**命中 **6** 处，不是 1 —— 另外 5 处是 PDD **版本历史行**（`v1.8`/`v1.9`/`v1.19`/`v1.20`/`v1.21` 各引一次 `services/aicore/docs/er.md` 作为历史台账），它们**本来就该在**，与「§11.1 图清单引用行唯一」不是同一条判据。故本项用**图清单链接行**作判据：命中 **1**。若复审要求该命令字面为 1，需要把判据写窄（只扫 §11.1 表格区），或改口径允许版本历史行引用——**属判据表述问题，不是未修**（另见 §7 偏差登记 D-3）。

### 2.5 M-1（Minor）新增 422/400 的 `example.message` 与平台固定文案不符 —— 已修

先逐字回读两处 SSOT 再改（`code` 与 `description` **未动**）：

```
PS> Select-String -Path services\aicore\docs\openapi.yaml -Pattern 'message: 参数格式错误|message: 枚举或范围非法'
100: message: 参数格式错误        ← 新增 422 例（改前为「参数校验失败」）
184: message: 枚举或范围非法      ← 新增 400 例（改前为「参数取值非法」）
467: message: 参数格式错误        ← 同文件既有 422 样板（本次未动）

PS> python -c "from aicore.core.errors import DEFAULT_MESSAGES, PARAM_FORMAT_CODE, PARAM_VALUE_CODE; ..."
DEFAULT_MESSAGES[1002] = 参数格式错误
DEFAULT_MESSAGES[1003] = 枚举或范围非法
```

⇒ 现在**三处逐字一致**（既有样板 / 新增两例 / 运行期 `DEFAULT_MESSAGES`），并与复审实测响应（`422 → {"code":1002,"message":"参数格式错误"}`、`400 → {"code":1003,…}`）同文案。

### 2.6 M-2（Minor）apifox drift 增至 3 处未就地登记 —— 已修（只加注记，未动产物）

在**两处新增响应**的 YAML 块内**就地**补注释（放在 `description` **之前**，避免把注记混进 description 正文）：

- `POST /aicore/ocr` 的 `'422'` 块前 4 行：写明产物实为 `[200,400,401,403,429,502]`（既缺本档 `422`、也缺 R31 的 `202`）、**待下次重生成时同步**、**MUST NOT 手改该产物**（与上方 R31 注记同一口径）。
- `GET /aicore/tasks/{taskId}` 的 `'400'` 块前 3 行：写明产物实为 `[200,401,403,404]`（缺本档 `400`）、同上纪律。

```
PS> git diff d3ee1f5..095af65 -- services/aicore/docs/openapi.apifox.json
（空）            ← 产物本次仍未被手改 ✅
```

> 复审建议的「在 progress 台账登记本次 drift 增量」**未做**——`progress.md` 是控制者所有（工单 MUST NOT 改），故 drift 增量（3 处 / 具体键）登记在**本报告**（见 §5.3）。

### 2.7 M-3（Minor）`er.md` 内部路由口径未同源 —— 已修（四处统一，**原句逐字保留**）

统一为与 `:240` + 实现同源的表述（= I-2 的三条作用域），涉及 `:51`（§1 ER 块）、`:219`（§5.2）、`:241`（§5.4）、`:359`（§6.3），另把版本行的 v1.5 ② 一并改成统一后的措辞（否则版本行会继续宣称旧目标）：

```
:51  旧 datetime corrected_at "纠正时间(分表路由以task_id所在月为准)"
     新 datetime corrected_at "纠正时间(分表路由取该任务行created_at,并与task_id内嵌创建月交叉断言,
                              2026-09-21复审M-3更正,原句:以task_id所在月为准)"

:219 新 分片键列 = 由 `task_id` 指向的任务行 `created_at` 算，与内嵌月**交叉断言**
                （2026-09-21 复审 M-3 更正；原句「随 `task_id` 所在月」保留）

:241 新 随任务同月分片（同 `ocr_result`：路由键取该任务行 `created_at`，与 `task_id` 内嵌创建月
                **交叉断言**；2026-09-21 复审 M-3 更正，原句「`task_id` 路由」保留）

:359 新 纠正时间（分表路由取该任务行 `created_at`，与 `task_id` 内嵌创建月**交叉断言**；
                2026-09-21 复审 M-3 更正，原句「分表路由以 `task_id` 所在月为准」保留）
```

四处均在**同一行内**完成（er.md 行数不变，§2.1 的 `@@ -N +N @@` 六个 hunk 即证据），原句以引用形式逐字留痕。`er.md:248` 未动且与 §2.3 恢复的 S5 重新同源。

### 2.8 M-4（Minor）DDL 模板旧注释被整句替换、未留痕 —— 已修

`10_ai_task.template.sql` 的两条旧注释以「旧（…口径）：…」形式**逐字**留在文件头注释块（就地，与其上被更正的注释相邻）；`CREATE TABLE` 正文**一字未动**（避免 `COMMENT` 计数类判据受影响）：

```
-- 口径留痕（2026-09-21 复审 M-4，原句保留不删）：上面这条注释与 `error_code` 列的 COMMENT 都是**就地更正**，
--   被替换的原句逐字留在这里，便于回溯（两处均为文字口径，无结构/行为变更）——
--   旧（v1.2 口径，约束注释）：`-- 约束（er.md §7.1）：task_id 为业务号（`task_` 前缀 + UUID），Python 侧不参与雪花域。`
--   旧（v1.0 口径，`error_code` 列 COMMENT）：`COMMENT 'FAILED 业务码：4003 通道失败已转人工 / 5002 依赖超时'`
```

（旧句取自 `git show e42ad64:services/aicore/deploy/sql/ddl/10_ai_task.template.sql` 的 :18 / :27，与本组 `sharding.py` / `ocr_repo.py` 的留痕方式一致。）

### 2.9 N-2（Nit）依据文档仍引 PDD v1.19 —— 已修 + 两处按「登记」处理

**已升 v1.21（4 处）**：

```
PS> Select-String -Path services\aicore\docs\er.md,services\aicore\docs\README.md -Pattern 'v1\.19|v1\.21'
er.md:4      > 依据文档：`docs/design/产品设计文档.md` v1.21   ← 复审点名处
README.md:3  > … 依据《产品设计文档》（PDD v1.21）编写          ← 复审点名处（“README”）
README.md:99 - 《产品设计文档》PDD v1.21 §2.4 …                ← 同文件第二处「参考文档」行
```

（`README.md` 的 PDD 版本号有 **2** 处，都是「依据 / 参考文档」性质，一并升版。）

**按「登记」处理、未改（2 处）——理由**：

```
er.md:7       … （PDD v1.19 §4.4）            ← 引用「不引入 PostgreSQL / 短期记忆 Redis 30min」口径**定档于哪一版**
openapi.yaml:8  口径对齐：PDD v1.19 §5.12 / §6.4.13（接口草案扩展为异步任务 + 人工复核闭环）
openapi.yaml:18 …（PDD v1.19 §4.4、SSOT v2.0 §2.12/§4.16-C16）   ← 同上，§级 provenance
```

这三处是**§级 provenance 引用**（写明「该 § 的内容出自哪一版 PDD」），不是整份文档的「当前版本」引用；改为 v1.21 会把「该口径在 v1.19 定档」这一事实写错。`db-design` §1 要求「依据文档」行引**当前版本**，指的正是 §2.9 已升的那几行。**若控制者口径是「所有 PDD 引用一律引最新版」，落点很小（3 行、纯文本）**，见 §6.2。

---

## 3. 零可执行语句改动 —— 机械证明（修复轮全量）

**方法**（与复审同法，独立复跑）：`git show d3ee1f5:<path>` vs 工作区 → `ast.parse` → 摘掉全部 Module/ClassDef/FunctionDef/AsyncFunctionDef 的 docstring（空 body 补 `Pass`）→ 把 `lineno/col_offset/end_lineno/end_col_offset` 全部归一为 1 → `fix_missing_locations` → `compile()` → 比较 **`marshal.dumps(code)` 逐字节** 与 `ast.dump(tree)`。

```
services/aicore/src/aicore/api/ocr.py: AST=True BYTECODE=True
services/aicore/src/aicore/api/tasks.py: AST=True BYTECODE=True
services/aicore/src/aicore/provider/mock.py: AST=True BYTECODE=True
services/aicore/src/aicore/provider/results.py: AST=True BYTECODE=True
services/aicore/src/aicore/repository/sharding.py: AST=True BYTECODE=True
services/aicore/src/aicore/service/task/query.py: AST=True BYTECODE=True
services/aicore/src/aicore/service/task/state.py: AST=True BYTECODE=True
services/aicore/src/aicore/service/task/submit.py: AST=True BYTECODE=True
ALL 8 ZERO EXECUTABLE CHANGE (final tree): True
```

⇒ 8 个文件**只有注释 / docstring 文本变化**（含 `sharding.py` 的 S5 整段新增），**零可执行语句改动**；`tests/integration/test_ocr_pipeline_mysql.py` 只改 docstring（无 AST 影响）。

---

## 4. 六项门禁原始输出（串行、各跑一次、最终树 `095af65`）

```
PS> git rev-parse HEAD
095af652ce68fe5c8542654489904480f25a64c8

PS> & .venv\Scripts\python.exe -m pytest                    # ① 默认段
1520 passed, 13 skipped, 68 deselected, 8 warnings in 75.55s (0:01:15)      [EXIT=0]

PS> & .venv\Scripts\python.exe -m pytest -m integration     # ② 集成段（Task 9 四段取证现读 er.md / openapi.yaml）
68 passed, 1533 deselected in 30.72s                                        [EXIT=0]

PS> & .venv\Scripts\python.exe -m pytest tests/api/test_ocr_contract.py      # ③
20 passed in 5.54s                                                          [EXIT=0]

PS> & .venv\Scripts\ruff.exe check .                        # ④
All checks passed!                                                          [EXIT=0]

PS> & .venv\Scripts\python.exe -m mypy --strict src         # ⑤
Success: no issues found in 62 source files                                 [EXIT=0]

PS> & .venv\Scripts\lint-imports.exe                        # ⑥
Analyzed 62 files, 124 dependencies.
api 层不得直接依赖 repository / provider KEPT
service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 ignored import)
repository / provider / port 不得反向依赖 service KEPT
core 不得依赖任何业务层 KEPT
Contracts: 4 kept, 0 broken.                                                [EXIT=0]
```

- ① 与基线 `1520 passed / 13 skipped / 68 deselected` **逐字一致**；② 与基线 `68 passed` 一致；③ 与基线 `20 passed` 一致。
- **④ 首跑为红**（6 处 E501），已收尾（提交 ③），上表是最终树的绿。首跑原文见 §7 D-1。

---

## 5. 未做 / 登记项

### 5.1 N-1（只登记，不改）—— 400 声明用 `1003` 描述「形态不合法」

契约与实现**一致**（复审已实证 `GET /aicore/tasks/not-a-task-id` → `HTTP 400 + code=1003`），故本次**未改**：`openapi.yaml` 的 `'400'` 块仍是 `code: 1003`，`description` 仍写「`taskId` 形态不合法 ⇒ `ParamError(1003)`」。保留复审的定性：码的**语义分类**与 `core/errors.py` 自己的表（格式类通常 `1002`）存在偏差，`query.py:189` 亦自称「入参**格式**错误」；将来若收拾，应连同那句措辞一起裁（**改码会动行为，不属本轮**）。

### 5.2 N-3（本轮不改，给落点）—— 新增 400/422 无机械判据

`tests/api/test_ocr_contract.py` 目前只钉「成功码 == 路由 `status_code`」与请求模型形状，新增的两档**无判据**。**落点**（供下一轮）：

- `tests/api/test_ocr_contract.py` 新增两条：① 非法 `taskId` ⇒ `400` + `code=1003`；② 类型层失败（如 `imageKey` 传 int）⇒ `422` + `code=1002`；期望值**现读** `openapi.yaml` 的 `'400'`/`'422'` 键（不抄常量），文案断言**只基于 `code`**（`message` 归 `DEFAULT_MESSAGES`，见 M-1 的结论）。
- 契约侧新增分片的可复现探针：复审报告 §B-⑦ 的六条（`create_app()` + `TestClient`）即可直接转成用例。

### 5.3 apifox drift 增量（M-2 的台账登记，`progress.md` 禁改故记于此）

| 键 | 契约现状 | 产物现状 | drift |
|---|---|---|---|
| `POST /aicore/ocr` | `[202,400,401,403,422,429,500,502,504]` | `[200,400,401,403,429,502]` | **3 处**：`200≠202`（R31 既有）+ 缺 `422`（本次新增）+ 缺 `500`/`504` |
| `GET /aicore/tasks/{taskId}` | `[200,400,401,403,404,429,500]` | `[200,401,403,404]` | **2 处**：缺 `400`（本次新增）+ 缺 `429`/`500` |

（复审口径为「drift 由 1 处增至 3 处」= 成功码 1 + 本次两处新增；上表按键列全量。产物已 `git diff` 证明未手改，且**仓库内无生成器**⇒ 只能待下次重生成同步。）

---

## 6. 残余风险与落点

### 6.1 本组未覆盖、仍指向本服务 openapi 行号的**其它**文件（`src/aicore` 之外）

`src/aicore` 已清零，但同样形态的引用还存在于（**均在工单范围外**，本轮未动）：

| 位置 | 形态 | 说明 |
|---|---|---|
| `tests/`（多个文件，约 40+ 处） | `openapi.yaml:830` / `:836-839` / `:810` / `:845-848` / `:708-726` / `:156-157` / `:726-727` / `:736-742` / `:363-366` / `:353-356` / `:101` / `:702-713` … | 多为**用例 docstring / 断言消息**。已核：期望值本身是**现读**（正则/结构解析），不是按行号取值 ⇒ 行号只影响可点验性，不影响判据 |
| `openspec/changes/implement-aicore-service/tasks.md` | `openapi.yaml:836-839` / `:158-159` / `:353-356` / `:356` | **控制者所有，MUST NOT 改**（工单明令） |
| `docs/superpowers/**`、`.superpowers/**` 历史报告 | 大量 `openapi.yaml:NNN` | 历史留档，按惯例不改写 |

**建议落点**：与 N-3 的落点合并处理——补一条机械判据（例如断言 `src/**/*.py` 的 docstring 里不再出现指向本服务 openapi 的行号引用）比逐处改数字更能止住复发；`tests/` 侧可随下次契约变更一并符号化。

### 6.2 N-2 的 `er.md:7` / `openapi.yaml:8,18`（§级 provenance 引用，本轮登记未改）

若控制者裁定「PDD 引用一律引最新版」，落点是这 3 行（纯文本，3 字符级改动），无判据影响。

### 6.3 本组自引入的位移（已闭合 / 未闭合）

- **已闭合**：`tests/integration/test_ocr_pipeline_mysql.py:395` 的 `sharding.py:302`（因 I-2 新增 17 行而失效）→ 已符号化。
- **未闭合（登记）**：本次向 `openapi.yaml` 插入 7 行注释（M-2：422 块 +4、400 块 +3；文件 1695 → 1702 行），使 §6.1 表里 `tests/` 与 `tasks.md` 的行号引用再位移 +7；因其本就已在「本轮范围外」名单中，未另行处理。

### 6.4 仍未机器验证的项（沿用复审结论）

OpenAPI 3.0.3 的**语义级**合规仍无校验器（venv 内无 `openapi_spec_validator` / `openapi_core` / `jsonschema`，仓库内无校验脚本）；本轮对 `openapi.yaml` 的改动仅限 **2 处 `example.message` 文本 + 7 行 YAML 注释 + 0 处结构**，故结构风险面未扩大（结构证据见门禁 ③ 与集成段现读用例）。

---

## 7. 偏差登记（如实，逐条）

- **D-1 门禁 ④ 首跑为红 ⇒ 产生第三个提交（③）**。首跑原文：

  ```
  E501 Line too long (102 > 100)  --> src\aicore\provider\mock.py:192
  E501 Line too long (101 > 100)  --> src\aicore\provider\mock.py:259
  E501 Line too long (104 > 100)  --> src\aicore\repository\sharding.py:31
  E501 Line too long (104 > 100)  --> src\aicore\repository\sharding.py:37
  E501 Line too long (109 > 100)  --> src\aicore\service\task\submit.py:16
  E501 Line too long (101 > 100)  --> tests\integration\test_ocr_pipeline_mysql.py:395
  Found 6 errors.        [EXIT=1]
  ```

  **根因（我的自测口径错）**：我按 `len(line)`（每字符 1 列）预检，得 max=100；而 **ruff 的 E501 按显示宽度**算，CJK 记 **2 列** ⇒ 实际最宽 109。修法是重排这 6 行（只动注释/docstring 文本，语义零变化）。因工单**明令 MUST NOT `--amend`**，只能以**第三个提交**收尾（未用 `--amend`、未 `reset`、未 rebase）。**若控制者要求严格两个提交**，需要授权一次历史改写——本轮未做。
- **D-2 提交 ② 改了一个 `tests/` 文件的 docstring**（`test_ocr_pipeline_mysql.py:395`）。理由：那是**本组新增行**造成的失效引用，不修就是「自己制造过期引用」（I-1 要消灭的正是这类）。仅 docstring，已在提交信息里写明。
- **D-3 I-3 的验证命令**：复审给的 `Select-String -Pattern 'aicore/docs/er\.md'` 全文件命中 6（含 5 条 PDD 版本历史行），无法字面为 1；本项改用「图清单链接行」判据（= 1）并给出两者原始输出（§2.4）。这是**判据表述**问题，不是未修。
- **D-4 `guard.py:19` 判定为 `_common` 而非本服务 openapi**：它写的是裸 `openapi.yaml:132-146`（无 `_common/` 前缀），我按复审「逐条判定、指向 `_common` 的可保留」**保留原样**（依据：`errors.py:3` 用**同一区间号**且写明 `services/_common/openapi.yaml:132-146`，区间内容为平台 `5002`/`4003` 两档）。若希望「机械断言无需人工判定即恒为 0」，**最小落点 = 给该处补 `_common/` 前缀（1 行 docstring，9 字符）**；本轮按「不要扩」未做。
- **D-5 commit-check（强制门禁）语义检查**：已逐条对照 A–F —— A：`docs(aicore): <中文 subject>` 合规、一提交一事（③ 的 6 行是 ④ 门禁的直接修复，单独成提交而非混入 ①②）；B：无密钥/无 `.env`/无大文件；C：无行尾空白（`git diff --cached --check` 三次全 0）、中文注释；D：无 SQL 拼接/XSS/敏感日志；E：本轮**零业务逻辑**（纯文档/注释），无新增测试需求；F：无冲突标记。**A 的可选 `Co-authored-by` trailer 未加**——本分支既有提交（`d3ee1f5` / `fe85aa1` / `e42ad64`）均无该 trailer，且工单只指定 `docs(aicore): …` 前缀；如需要请给 Agent 名称/邮箱格式。
- **D-6 提交 ③ 之外无其它偏差**：未加依赖、未用子代理、未 push、未切分支、未改 `tasks.md` / `progress.md`、未手改 `openapi.apifox.json`；`git status --porcelain --untracked-files=all` 在提交本报告前为空（本报告为最后一个新增物）。

## 8. 复现命令清单（全部可复跑）

```powershell
cd D:\progrom\.worktrees\aicore-architecture ; $env:PYTHONUTF8='1'
git log --oneline -3                        # 095af65 / 6431480 / e2c3918
git diff d3ee1f5..095af65 --stat
Select-String -Path services\aicore\docs\er.md -Pattern '^> 版本：'                     # C-1
Select-String -Path docs\design\产品设计文档.md -Pattern '\[er\.md\]\(\.\./\.\./services/aicore/docs/er\.md\)'   # I-3 → 1
Select-String -Path (Get-ChildItem services\aicore\src\aicore -Recurse -Filter *.py).FullName -Pattern 'openapi\.yaml:\d|L\d{3}'   # I-1 → 83 命中，指向本服务=0
git diff d3ee1f5..095af65 -- services/aicore/docs/openapi.apifox.json                  # M-2 → 空
# §3 零行为改动：ast 去 docstring + 行号归一 → marshal.dumps 逐字节（8 文件全 True）
# §4 六门禁：pytest / pytest -m integration / pytest tests/api/test_ocr_contract.py / ruff check . / mypy --strict src / lint-imports
```

> 本修复轮只改文档、注释、docstring 与 SQL/YAML 注释；受控的 `tasks.md` / `progress.md` 与外部产物 `openapi.apifox.json` 零改动。
