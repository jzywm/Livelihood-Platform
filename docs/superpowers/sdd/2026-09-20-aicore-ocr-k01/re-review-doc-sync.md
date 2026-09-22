# 独立复审 · AICORE 文档口径同步（`e42ad64..d3ee1f5`）

## 结论

**Changes requested** —— 零行为改动**成立**（AST/字节码双重机械证明）、补声明的 422/400 **真实且可达**（已实证）、`openapi.yaml` 结构**未被误改**（`components.schemas` 逐字相同）；但本次提交**自己引入**了两处文档缺陷：① `er.md` 版本行未随 v1.5 升版（§5 清单两条失败）；② 本次向 `openapi.yaml` 插入 29 行，使 `src/aicore` 里**仍未去行号化的 23 处 `openapi.yaml:NNN` 引用全部失效**（含本次同一 hunk 里保留下来的 `L808-849`），与本次「去行号化」目的直接相反。两处都是文档层、无运行期风险，但都必须就地修掉才算完成。

统计：**Critical 1 / Important 3 / Minor 4 / Nit 3**。

- 评审对象：`git diff e42ad64..d3ee1f5`（2 提交 / 11 文件 / +102 −31）
- 工作树：`D:\progrom\.worktrees\aicore-architecture`，分支 `feature/aicore-ocr-k01`，`HEAD = d3ee1f53b02a8aa718bc0adba5ab37bd01ce678f`
- 只读纪律：**未修改任何受控文件**（全部探针走 `python -` 内联 stdin，不落盘）；`git status --porcelain` 全程为空；未 `git add` / 未 commit。
- 解释器：`services\aicore\.venv\Scripts\python.exe`；`$env:PYTHONUTF8='1'`；门禁串行执行、未并发。

---

## Critical

### C-1 `er.md` 版本行未升版：头部仍写 `v1.4 · 2026-09-20`，同一行却追加 v1.5 文本

**位置**：`services/aicore/docs/er.md:9`

```
> 版本：v1.4 · 2026-09-20（v1.0…v1.3…；**v1.4 增 `ai_task.input_json`**…）；**v1.5 文档口径修正（2026-09-21，全支终审 §3 的 M-5/M-6/M-7 与 §4 Nit；无表结构/字段变更）**——① …
```

**命令与原始输出**

```
PS> git show d3ee1f5:services/aicore/docs/er.md | Select-String '^> 版本'
> 版本：v1.4 · 2026-09-20（v1.0「不落业务库」口径；…**v1.5 文档口径修正（2026-09-21…）**…）

PS> (对照基准范例) Select-String -Path services\acc\docs\er.md -Pattern '^> 版本'
acc :: > 版本：v1.1 · 2026-09-10（v1.0 ER 图定稿；v1.1 合并分库分表方案 / 数据字典 / 表设计说明书）。

PS> Select-String -Path "docs\design\产品设计文档.md" -Pattern '^\+?\| v1\.21'
| v1.21 | 2026-09-21 | … ① `services/aicore/docs/er.md` 升 **v1.5** …
```

**为什么是问题**：全仓 13 份 `er.md` 的版本行口径一致——行首 `vX.Y · 日期` = **最新版本与该版本日期**（ACC 为基准范例）。本次只往行尾追加了 v1.5 文本，没动行首，于是同一行自相矛盾：行首 v1.4 / 行内 v1.5；同时与三处引用冲突：`README.md:102`（er.md **v1.5**）、`tasks.md:4`（库表唯一可手改源 **v1.5**）、PDD v1.21 行（**升 v1.5**）。这直接命中 `db-design` §5 两条清单项：**「文档头/版本行完整」** 与 **「版本行日期与 PDD 版本历史新增行日期一致」**（PDD 新增行 = 2026-09-21，头部日期 = 2026-09-20）。

**建议**：行首改为 `> 版本：v1.5 · 2026-09-21（` 后接原有历史链（v1.0→v1.4 的历史文本一字不动，只需把 v1.5 段从「）**v1.5」的位置改成行首版本号并同步日期）。

---

## Important

### I-1 本次给 `openapi.yaml` 插了 29 行 ⇒ `src/aicore` 里 23 处 `openapi.yaml:NNN` 引用当场过期（与本次「去行号化」目的相反）

**位置**：`src/aicore/api/tasks.py:4`（本次**保留**的 `（L808-849）`，与同 hunk 里被删掉的 `L117-159` 并列）、`tasks.py:182/186/187/190/194/208/210/299/306/312`、`service/task/query.py:33/228/303`、`service/task/state.py:14`、`provider/mock.py:192/465/533/539/714/719`、`provider/results.py:56/148`

**命令与原始输出**（用 `difflib.SequenceMatcher` 把旧行号机械映射到新行号，不靠肉眼）

```
PS> python -            # 脚本见下（读 git show e42ad64:...openapi.yaml 与工作区文件）
openapi.yaml line count: 1666 -> 1695  delta 29
ref        old text                                       true new  stale?
54         幂等：同 imageKey 同 docType 重复提交返回原任务号（支持 Idempo   54        SAME
52         异步任务化：受理即返回 taskId，前端轮询 GET /aicore/tasks/{t   52        SAME
808        TaskResult:                                    837       STALE     # api/tasks.py:4 与 :182
822        progress:                                      851       STALE     # api/tasks.py:186
836        errorCode:                                     865       STALE     # api/tasks.py:187 / :210 / :306
829        result:                                        858       STALE     # api/tasks.py:190
810        required: [taskId, type, status, createdAt]    839       STALE     # api/tasks.py:194
830        description: 任务结果，按 type 区分；PROCESSING 时为空，F   859       STALE     # api/tasks.py:208/312、query.py:33/303
845        finishedAt:                                    874       STALE     # api/tasks.py:299
714        required: [imageKey, docType]                  743       STALE     # mock.py:192 / :714
719        example: cert/oss/2026/01/abc123.jpg           748       STALE     # mock.py:719
945        format: float                                  974       STALE     # mock.py:465、results.py:148
853        enum: [RAW_MATERIAL, CERTIFICATE, INSPECTION   882       STALE     # mock.py:533
855        VisionReviewSubmitRequest:                     884       STALE     # mock.py:539
708        type: string                                   737       STALE     # results.py:56
769        fields:                                        798       STALE     # state.py:14（TaskStatus 枚举）
refs checked: 25 stale: 23
```

插入点可解释全部位移：新增 `'422'` 块在 `openapi.yaml:85-99`（+15 行），新增 `'400'` 块在 `:167-178`（+14 行）= 行 168 之后一律 +29；`:54`（`api/ocr.py:97`）与 `:52`（`api/ocr.py:166`）在插入点之前，故**仍正确**——与实测 `SAME` 一致。

**为什么是问题**：本组 `d3ee1f5` 的立意就是「已过期的行号引用改符号引用」，而它同时把**剩余 23 处**引用一次性变成过期引用。最刺眼的是 `api/tasks.py:4`：同一 hunk 里删了 `（L117-159）`，却把紧跟其后的 `（L808-849）` 留下——**删除的动机（会过时）与被保留的那半句在本次提交内当场兑现**。这类过时引用正是本项目已登记过的形态（R31：契约一改，写死的行号立刻撒谎）。

**建议**：按本次方向**走完**，把 `src/aicore` 里所有 `openapi.yaml:NNN` / `LNNN-NNN` 改成符号引用（`openapi.yaml` 的 `DocType` / `TaskResult` 等名字都是唯一定义点，见 D12）；若本轮不做完，至少把上表 23 处 +29 修正，并补一条机械判据（例如用例断言 `src/aicore/**/*.py` 的 docstring 里不再出现 `openapi\.yaml:\d+` / `openapi\.yaml` + `L\d+`），否则下次改契约还会重演。

### I-2 `sharding.py` S5 新措辞「`created_at` 是唯一计算来源」与 `er.md` §5.4 v1.3 及实现不一致（本次新引入）

**位置**：`src/aicore/repository/sharding.py:20-21`（本次改写）；反证在 `src/aicore/service/task/query.py:197,205-211`、`er.md:239/248`

```
新 S5：- **S5** 分片月**只从业务时间列算**（`created_at` 是唯一计算来源）；
        `task_id` 内嵌月**仅用于交叉断言**
旧 S5：- **S5** 只认业务字段 `created_at` / `task_id` 所在月，不依赖内嵌时间戳   ← 旧句被整句替换，未保留
```

**命令与原始输出**

```
PS> Select-String -Path src\aicore\service\task\query.py -Pattern 'task_month_of|分片月从'
178: ## 分片月从 `task_id` 解析（`er.md` §5.4 v1.3，2026-09-19）
181:     `idgen.task_month_of(task_id)` 得出的月份去定位物理表，
197:         month = task_month_of(task_id)
206:     # 用该月 1 日 00:00 UTC 构造：月份来自 task_id，不是"当前时间"，故跨月轮询成立。
211:         shard=ShardKey(account_id=account_id, created_at=at),

PS> er.md:248 -> - 分表路由一律以业务字段 `created_at`/`task_id` 所在月为准，**不依赖毫秒级内嵌时间戳**（无时钟回拨风险面）。
PS> er.md:239 -> | `ai_task.task_id` | … | 前端轮询凭据，**自描述分片月**（见下「为什么 task_id 带月份」） |
PS> api/tasks.py:50-53 -> **查询窗口是「`task_id` 内嵌的创建月」**：…故单凭任务号即可定位月表——**跨月轮询成立**
```

**为什么是问题**：`ai_task` 的定位月**就是**从 `task_id` 内嵌月得出的（这正是 v1.3 的定档内容：`er.md:250` 起「为什么 `task_id` 带月份」整节、`§5.4 L248` 同时承认 `task_id` 为月份来源）。新 S5 作为设计规则（S1~S6 沿用工单编号）宣称 `created_at` 是**唯一**计算来源，与 `er.md:248`、`query.py:197` 直接冲突；只有把它读成「`sharding` 模块内部 `shard_month_of` 只收 datetime」才成立——但 S5 的措辞不是模块内口径。旧句「只认业务字段 `created_at` / `task_id` 所在月」反而覆盖了两种情况，本次**把一句不冲突的话改成了冲突的话**（这正是本次要消灭的那类问题）。

**建议**：把 S5 限定作用域，例如「**结果表**（`ocr_result`/`ocr_correction`）的分片月只从 `created_at` 算；`ai_task` 的定位月由 `task_id` 内嵌月给出（v1.3 跨月轮询口径，见 `query.py::load_owned_task`）」，并保留旧句（纪律要求原句不删）。

### I-3 PDD §11.1 图清单里同一份 `er.md` 占三行，违反「引用行唯一」

**位置**：`docs/design/产品设计文档.md:1854`（基础行）、`:1855`（v1.4 增量行）、`:1856`（本次新增 v1.5 行）

**命令与原始输出**

```
| AI 能力中心 AICORE 数据库设计（ER+分库分表+数据字典+表设计,§5.12,服务级） | [er.md](../../services/aicore/docs/er.md) |
| AI 能力中心 AICORE 数据库设计增量：`ai_task.input_json` 入参载荷（v1.4,§5.12,服务级） | [er.md](../../services/aicore/docs/er.md) |
| AI 能力中心 AICORE 数据库设计口径修正（v1.5：`error_code` 非穷举取值 / `corrected_at` 路由口径 / `/aicore/vision/qa` 笔误,§5.12,服务级） | [er.md](../../services/aicore/docs/er.md) |
（对照：ACC/ASSIST/CIVIC/SETTLE/… 每服务各 1 行；全表仅 AICORE 3 行）
```

**为什么是问题**：`db-design` §5 清单末条即「**引用行唯一**」。三行同指一个文件（`er.md` 是**单一来源**、无分册）既不唯一，也必然制造过期：`:1855` 现在还写着 v1.4，而文件已是 v1.5——本次新增第三行时**没有处理第二行**。`er.md` 的版本演进在文件自己的版本行里有完整记录，图清单不需要按版本切行（其它 13 个服务都不这么做）。

**建议**：合并为一行（建议保留带 `§5.12` 的基础行，行内注「当前 v1.5」），删除 `:1855`/`:1856` 两条增量行；或退一步把 `:1855` 与 `:1856` 合成一条「增量与口径修正（当前 v1.5）」。路径本身**可用、无断链**（`../../services/aicore/docs/er.md` 从 `docs/design/` 解析 → 文件存在，已用 `Test-Path` 复核）。

---

## Minor

### M-1 新增 422/400 的 **example message** 与平台固定文案不一致（同文件内已有正确样板）

**位置**：`services/aicore/docs/openapi.yaml:96`（新增 422 例 `code: 1002 / message: 参数校验失败`）、`:177`（新增 400 例 `code: 1003 / message: 参数取值非法`）

**命令与原始输出**

```
# 同文件既有的 422 样板（本次未动）
PS> openapi.yaml:449-463
      '422':
        description: |
          参数校验失败（code=1001 参数缺失 / 1002 参数格式错误 / 1003 枚举或范围非法）。
        …example:  code: 1002 / message: 参数格式错误      ← 与运行期一致

# 运行期实际文案（core/errors.py DEFAULT_MESSAGES）
PARAM_MISSING_CODE: "参数缺失" / PARAM_FORMAT_CODE: "参数格式错误" / PARAM_VALUE_CODE: "枚举或范围非法"
实测：POST 类型层失败 → HTTP 422 body {"code":1002,"message":"参数格式错误",…}
      实测：GET 非法 taskId → HTTP 400 body {"code":1003,"message":"任务号形态非法：…",…}
```

**为什么是问题**：示例里的 `参数校验失败` / `参数取值非法` 都不是 `DEFAULT_MESSAGES` 的文案，也不是实测响应；同一个 openapi.yaml 的 `:460` 已经给了正确的 `message: 参数格式错误`。契约示例是前端对码的抄写源，写错文案会把「message 也参与判断」的客户端带偏。

**建议**：422 例改为 `message: 参数格式错误`（与 `:460` 一致）；400 例改为 `message: 枚举或范围非法`（或直接照抄实测文案并注明「实现可带业务细节」）。**注意**：断言只应基于 `code`，示例若想表达这层意思可加一句说明。

### M-2 新增两处声明加深了 `openapi.apifox.json` 的 drift，但只有旧处（成功码）有登记

**位置**：`services/aicore/docs/openapi.apifox.json`（禁止手改的外部工具产物）；R31 既有登记在 `openapi.yaml:63-71`

**命令与原始输出**

```
PS> git diff e42ad64..d3ee1f5 -- services/aicore/docs/openapi.apifox.json
（空）                                        ← 未被人手改 ✅
PS> 实测该产物现状
apifox /aicore/ocr responses: ['200','400','401','403','429','502']        ← 连 R31 的 202 都还没同步
apifox /aicore/tasks/{taskId} responses: ['200','401','403','404']         ← 缺本次新增的 400
契约侧现状: /aicore/ocr = [202,400,401,403,422,429,500,502,504]; tasks = [200,400,401,403,404,429,500]
```

**为什么是问题**：drift 由 1 处（成功码 200≠202）变成 **3 处**（+422 +400）。文件本身**必须**保持不变（R31 禁手改，仓库内无生成器，已用 `git diff` 证明未动 ✅），但新加的两处声明块里**没有**像 `:63-71` 那样写「apifox 产物待重生成同步」。

**建议**：**不要**改那份 JSON；在新增两处 YAML 注释各加一行「apifox 产物（外部生成）待重生成时同步」并在 progress 台账登记本次 drift 增量（3 处 / 具体键）。

### M-3 `er.md` 内部路由口径仍未同源：`:240` 说「`created_at` + 交叉断言」，同页 `:241` / `:219` / `:359` 仍说「以 `task_id` 所在月为准」

**位置**：`er.md:240`（本次改）vs `:241`（本次未动）、`:219`、`:359`

```
:240 | `ocr_result.task_id` | … | 同月分片路由凭据：**路由键取该任务行的 `created_at`**（R5），并与 `task_id` 内嵌创建月**交叉断言**…
:241 | **`ocr_correction.correction_id`** | … | 随任务同月分片（`task_id` 路由）        ← 同一张表、隔一行
:219 | **`ocr_correction`** | 随任务**同月分表** | 随 `task_id` 所在月 | …
:359 | corrected_at | … | 纠正时间（分表路由以 `task_id` 所在月为准）   ← 本次统一到 §6.3 的那句
```

**为什么是问题**：`er.md` v1.5 的 ② 号目标是把 `corrected_at` 的路由口径与 §6.1 统一；统一后 `:359` 与 `:240` 变成两种表述（「以 `task_id` 所在月为准」vs「路由键取 `created_at`」）。虽然交叉断言保证两者**构造上等值**，但「以…为准」在文档里表示*来源*，与「唯一计算来源是 `created_at`」（`sharding.py`）字面互斥——同一页里两句话读者无法判断哪个是源。`ocr_correction` 在 M1 **无生产调用方**（`README.md:43` 的 M-1 注记），所以这条不会在运行期暴露，只会持续误导后来者。

**建议**：四处统一为同一句（建议用 `:240` 的新句），`:241` 的「（`task_id` 路由）」改为「（同 `ocr_result`：`created_at` 计算 + 内嵌月交叉断言）」。

### M-4 DDL 模板的旧注释被整句替换、未按「原句保留不删」留痕

**位置**：`services/aicore/deploy/sql/ddl/10_ai_task.template.sql:18,27`

```
- 旧 :18 `-- 约束（er.md §7.1）：task_id 为业务号（`task_` 前缀 + UUID），Python 侧不参与雪花域。`
+ 新 :18 `-- 约束（er.md §7.1）：task_id 为业务号（`task_` 前缀 + **创建月 YYYYMM** + UUID hex…`
- 旧 :27 `COMMENT 'FAILED 业务码：4003 通道失败已转人工 / 5002 依赖超时'`
+ 新 :27 `COMMENT 'FAILED 业务码（非穷举）：4003…/5002…/1002 枚举或范围非法/3006 资源不存在/5000 内部错误'`
```

**为什么是问题**：本组纪律是「原句保留不删、就地更正」（PDD v1.21 ⑤ 也自称照此执行）。`sharding.py` / `ocr_repo.py` 做到了（旧句以引用形式留在「口径更正」块内），DDL 模板与 `sharding.py` 的 S5 条目是仅有的两处**旧句完全消失**的地方。DDL 的旧句并不与 v1.3 相反，因此无正确性风险，只是纪律执行不一致。

**建议**：DDL 注释处补一句「此前写法：`task_` 前缀 + UUID（v1.2 口径）」；或明确 DDL 不在该纪律范围内并写进台账。

---

## Nit

- **N-1** `openapi.yaml:167-178` 把「`taskId` **形态**不合法」归到 `1003`（枚举或范围非法）。实现（`query.py:189` 自称「入参**格式**错误」、`core/errors.py:52` 把格式类映射为 `1002`）与契约声明**一致**（已实证 400 + 1003），所以本次补声明是**如实**的；这里仅登记「码的语义分类」与 `errors.py` 自己的表存在偏差，**不建议本轮改**（改码会动行为）。若将来收拾，应连同 `query.py:189` 的措辞一起裁。
- **N-2** 依据文档版本未随本次 PDD 升版：`er.md:4` 与 `README.md:98` 仍引《产品设计文档》**v1.19**，而本次新增了 PDD **v1.21** 行。`db-design` §1 要求引「当前版本」。建议一并升到 v1.21（或明确 PDD 头部「v1.0 基线 + 增量行」的引用规则）。
- **N-3** 新增的 400/422 声明没有配套机械判据：`tests/api/test_ocr_contract.py` 目前只钉「成功码 == 路由 `status_code`」与请求模型形状，本次新增的两档**无判据**（契约可以再次悄悄漂移）。建议补两条：非法 `taskId ⇒ 400/1003`、类型层失败 `⇒ 422/1002`（本报告已给出可复现探针，见 D 组证据 ⑦）。

---

## `db-design` §5 校验清单逐项结论

| # | 清单项 | 结论 | 依据 |
|---|---|---|---|
| 1 | 七章齐全且顺序一致；文档头/版本行完整 | **部分不通过** | 七章齐全且顺序正确（`er.md` 标题行 1→`## 1`.11 / `## 2`.144 / `## 3`.163 / `## 4`.181 / `## 5`.201 / `## 6`.315 / `## 7`.459）；文档头 7 行齐全；**版本行不完整 → C-1** |
| 2 | 数据字典枚举/字段口径与 `openapi.yaml` 一一对应、无臆造 | **通过** | 本次未改枚举/字段：解析 `components.schemas` 逐字比对 → `components.schemas identical: True`（旧 33 == 新 33）；`openapi.yaml` 仅两处 `responses` 变化（新增 422 / 新增 400），`parameters`/`requestBody`/成功响应均未动 |
| 3 | 全字段无遗漏；PK/FK/UK 正确；加密/脱敏/分表键/API 前缀说明 | **通过** | 本次对 `er.md` 只做 6 处**同行替换**（`git diff -U0`：`@@ -9 +9 @@`、`-26 +26`、`-51 +51`、`-240 +240`、`-330 +330`、`-560 +560`，无行数增减）；`:330` 改动仅第 6 列「说明」，前五列 `| error_code | varchar(16) | YES | — | NULL |` 逐字未变；`:240` 仅第 4 列「说明」；PK/FK/UK 标注与 ER 块结构未动 |
| 4 | 分库分表 / 分布式 ID / 时钟回拨三档 与《高并发》§2 一致 | **通过（本次未动）** | 6 个 hunk 均不落在 §5.1/§5.2/§5.3/§5.5/§5.6（`er.md:201-314` 仅 `:240` 一处被改，属 §5.4 关系说明）；《高并发》§2.3.1「L1 退避 ≤W(5s) / L2 号段兜底 / L3 拒绝发号」、§2.2 阈值「2000 万 / 20GB」、热表 12 个月在 `er.md:220-226/247-248/296-314` 原样继承 |
| 5 | README/PDD 引用 4 处同步，相对路径可用、无断链 | **部分不通过** | ① `README.md:102` 已升 v1.5（v1.4 行被就地替换，未留重复行）✅；② PDD §11.1 新增行存在但**同一文件已三行 → I-3**；③ §11.1 引言 `产品设计文档.md:1845` 保持「服务级数据库设计文档（ER/分库分表/数据字典/表设计）随各服务 `docs/` 存放（与服务 OpenAPI 同目录、单一来源）」✅；④ PDD 版本历史 `v1.21 / 2026-09-21 / 🟡 待评审` ✅。相对路径 `../../services/aicore/docs/er.md`（从 `docs/design/`）→ 目标文件存在，**无断链** ✅ |
| 6 | 版本行日期与 PDD 版本历史新增行日期一致 | **不通过** | 头部 `2026-09-20` vs PDD v1.21 `2026-09-21` → **C-1** |
| 7 | grep 校验章节标题齐全、引用行唯一 | **部分不通过** | 章节标题齐全 ✅；`README` §5 对 `er.md` 的引用行唯一 ✅；PDD §11.1 引用行**不唯一（3 行）** → **I-3** |

---

## 其余受审项结论（A/B/C/D 组）

### B. 契约补声明的合法性与真实性

- **⑥ `openapi.yaml` 是否仍是合法 OpenAPI 3.0.3**：**无校验器**（`openapi_spec_validator` = False、`openapi_core` = False、`jsonschema` = False；`scripts/`、`tools/`、`services/_common` 内**无**任何 openapi 校验脚本/用例，全仓 grep `openapi_spec_validator|swagger-cli|redocly|prance|validate_openapi` 零命中）。做了力所能及的结构校验：
  ```
  openapi: 3.0.3 | info.version: 1.1.0
  POST /aicore/ocr responses: ['202','400','401','403','422','429','500','502','504']
  GET /aicore/tasks/{taskId} responses: ['200','400','401','403','404','429','500']
  total refs: 43 | unresolved: []          # 含跨文件 ../../_common/openapi.yaml
  components.schemas: 33
  ```
  → YAML 可解析、版本字段正确、43 处 `$ref` 全部可解析（含跨文件）、responses 键合法。**语义级 3.0.3 合规未机器验证**（见「未能验证的项」）。
- **⑦ 422 / 400 与实现行为一致 —— 已实证**（`create_app()` + `TestClient`，走真组合根与真 lifespan；探针内联 stdin，不落盘）：
  ```
  --- GET /aicore/tasks/not-a-task-id          HTTP 400  {"code":1003,"message":"任务号形态非法：期望 `task_` + 6 位创建月（YYYYMM）+ 21 位小写 hex，总长 32（er.md §5.4）",…}
  --- GET /aicore/tasks/task_202601zz          HTTP 400  {"code":1003,"message":"任务号形态非法：…"}
  --- POST /aicore/ocr imageKey=12345 (int)    HTTP 422  {"code":1002,"message":"参数格式错误",…}
  --- POST /aicore/ocr body 非法 JSON          HTTP 422  {"code":1002,"message":"参数格式错误",…}
  --- POST /aicore/ocr body={}                 HTTP 400  {"code":1001,"message":"缺少必填字段 imageKey（证照图像 OSS 对象键）",…}
  --- POST /aicore/ocr docType=NOPE            HTTP 400  {"code":1003,"message":"docType 取值非法：只能是 ['BUSINESS_LICENSE','PERMIT','INSPECTION_REPORT'] 之一",…}
  ```
  **结论**：新增 `GET … 400`（`1003`）与 `POST … 422`（解析/类型层，`1002`）**与实现逐字相符**，且新增 422 描述里「本接口自己声明的必填/枚举不走这一档」也被第 5、6 条实测正面钉住（`400 + 1001/1003`）。属**补声明**（不是收紧），描述中的「实现早已返回」成立。
- **⑧ `openapi.apifox.json` 未被手改**：`git diff e42ad64..d3ee1f5 -- …openapi.apifox.json` **为空** ✅。新声明使该产物 drift 由 1 处增至 3 处 → **M-2**（只在台账登记）。
- **⑤ PDD §11.1 三行是否合规**：**不合规**，应合并/改写 → **I-3**（同一 `er.md` 是单一来源，版本演进记在文件自身的版本行；`:1855` 已因本次升版而过期）。

### C. 零行为改动 —— 已用机械方法证明（**成立**）

方法：对两个 revision 的同一文件 `git show <rev>:<path>` → `ast.parse` → **摘掉全部 docstring**（Module/ClassDef/FunctionDef/AsyncFunctionDef 的首个 `Expr(Constant(str))`）→ 把所有节点的 `lineno/col_offset/end_*` 归一并 `fix_missing_locations` → `compile()` → 比较 `marshal.dumps(code)`（整棵 code 树，含嵌套）与 `ast.dump(tree)`。

```
src/aicore/api/ocr.py:                    AST(no-docstring) equal=True   bytecode identical after docstring-strip + lineno-normalize = True
src/aicore/api/tasks.py:                  AST(no-docstring) equal=True   … = True
src/aicore/repository/ocr_repo.py:        AST(no-docstring) equal=True   … = True
src/aicore/repository/sharding.py:        AST(no-docstring) equal=True   … = True
src/aicore/service/ocr_match.py:          AST(no-docstring) equal=True   … = True
ALL FILES: True
```

未归一化时的 `co_code` 差异**只有**两类，逐条 dis 核对确认：① 模块/类/函数的 **docstring 常量本身**（`LOAD_CONST '证照类型（…DocType…L686-690…）'` → `'证照类型（…不写行号…）'`）；② Python 3.12 类体 `RESUME` 的 `LOAD_SMALL_INT <行号>` 参数与嵌套 code object 的 `firstlineno`（行号位移，无 opcode 增删）。**结论：5 个文件全部只有注释/docstring 文本变化，零可执行语句改动，无任何语句被点名。**

### D-10 `er.md` 五处改动逐处判断

| 位置 | 判断 | 证据 |
|---|---|---|
| `:26` `error_code` ER 注释（改「非穷举」+ 补 1002/3006/5000） | **文字/口径修正** | 可达性见下「写入点」 |
| `:51` `corrected_at` ER 注释（→「分表路由以 task_id 所在月为准」） | **文字口径统一**（与 `:359` 同句），但表述仍歧义 → M-3 | `ocr_correction` 在 M1 **无生产调用方**（`README.md:43`），无运行期证据可用，仅静默一致性判断 |
| `:240` 「月份直接从 `task_id` 得出，无需另查」→「路由键取 `created_at` + 与内嵌月交叉断言」 | **不是偷偷改设计，是把文档改成与实现同源**；旧句才是与代码相反的那句 | `query.py:329-330`：`shard = ShardKey(… created_at=_as_utc(snapshot.created_at))` + `_assert_shard_month_matches_task_id(snapshot)`；`query.py:360-388`：不一致即抛（`5000`），`MUST NOT` 静默回空结果；`sharding.py` S5 一直以 `created_at` 为源。**作用域**：仅对 `ocr_result`/结果表成立（`ai_task` 的定位月来自 `task_id`，见 I-2） |
| `:330` 数据字典补 `1002/3006/5000` | **真的可达** | 写入点：`core/task_runner.py:1196 error_code=str(error.code)`（经 `_handle_failure`→`mark_failed`）；`5000` ← `task_runner.py:299 HandlerNotResolvedError.code = INTERNAL_ERROR_CODE`（`task_runner.py:1067` 构造）；`3006` ← `service/ocr_service.py:376 raise NotFoundError(...)`；`1002` ← `service/ocr_service.py:387/395/401 ParamError(code=PARAM_FORMAT_CODE)` |
| `:560` 接口映射 `/aicore/qa` → `/aicore/vision/qa` | **笔误更正，正确** | `openapi.yaml` paths 实测：`has /aicore/qa: False`、`has /aicore/vision/qa: True`；paths 全集 9 条中确有 `/aicore/vision/qa` |

### D-11 注释更正：原句是否保留

- `sharding.py` 模块段：「——`task_id` 是「`task_` 前缀 + UUID」，**不含任何内嵌时间戳**（`er.md` §5.4 L248），故」**从正文删除**，但**以引用形式逐字保留**在新「口径更正（2026-09-21，全支终审 M-6）」块中（仅内层引号由 `「」` 改 `『』`），并给出「v1.2 时代旧口径、与现行设计相反」的定性与 `L248` 原引用 → **符合**「原句保留不删」的可追溯意图。
- `sharding.py` **S5 条目**：旧句「只认业务字段 `created_at` / `task_id` 所在月，不依赖内嵌时间戳」被整句替换，**任何地方都没有保留**（原文位置：`e42ad64` 的 `src/aicore/repository/sharding.py:20-21`）→ **不符合**字面纪律（该句本身不与 v1.3 相反，故无正确性损失）。
- `ocr_repo.py` 模块段：旧句同样以引用形式保留在「口径更正（…M-6）」块中 → **符合**。
- **与 `er.md` §5.4 v1.3 是否真的一致**：**部分一致** —— 「`created_at` 为结果表计算来源 + `task_id` 内嵌月交叉断言」与 `er.md:240`/实现一致；「`created_at` 是**唯一**计算来源」与 `er.md:248`/`query.py:197` 不一致 → **I-2**。

### D-12 行号 → 符号引用：信息损失与唯一性

- **信息损失**：有，且是本组自觉的取舍——原行号可「直达」，符号需一次 grep。被改的 6 处（`api/ocr.py` 的 `DocType`/`OcrScene`/`OcrRequest`/`TaskAccepted`、`api/tasks.py` 的 `TaskType`、`api/tasks.py:3` 的 path、`service/ocr_match.py` 的 `OcrRequest`、`tasks.md` 5.4/5.7 的 `OcrRequest`/`TaskResult`）原本的正确性**本来就靠不住**（`tasks.py:4` 同一 hunk 的 `L808-849` 在本次提交内即失效，见 I-1），故改符号是净收益。
- **符号唯一可解析 ✅**：
  ```
  DocType: def-lines=1  refs=1        OcrScene: def-lines=1  refs=1
  OcrRequest: def-lines=1 refs=1      TaskAccepted: def-lines=1 refs=3
  TaskType: def-lines=1 refs=1        TaskResult: def-lines=1 refs=1
  MatchResult: def-lines=1 refs=1     OcrResult: def-lines=1 refs=1
  TaskStatus: def-lines=1 refs=1      （`^    <Name>:` 在 services/aicore/docs/openapi.yaml 各命中 1 次）
  Envelope: def-lines=0 refs=38       → 唯一定义在 services/_common/openapi.yaml:149（无歧义；被去行号化的引用都不指向它）
  ```
- **「部分去行号化」是否造成新的不一致：是** → **I-1**（23/25 抽样引用已因本次 +29 行失效），其中 `api/tasks.py:4` 的 `L808-849` 是本次**保留**下来的。

### E. 门禁（自跑原始数字，串行、未并发）

```
PS> & .venv\Scripts\python.exe -m pytest                      # 默认段（addopts: -q -m "not integration"）
1520 passed, 13 skipped, 68 deselected, 8 warnings in 77.02s (0:01:17)      [exit 0]
PS> & .venv\Scripts\python.exe -m pytest -m integration        # 集成段（Task 9 四段取证会现读 er.md §6.1 与 openapi.yaml）
68 passed, 1533 deselected in 34.68s                                        [exit 0]
PS> & .venv\Scripts\ruff.exe check .
All checks passed!                                                          [exit 0]
PS> & .venv\Scripts\python.exe -m mypy --strict src            # 额外
Success: no issues found in 62 source files                                 [exit 0]
PS> & .venv\Scripts\lint-imports.exe                           # 额外
Contracts: 4 kept, 0 broken.                                                [exit 0]
```

与控制器独立复跑的数字**逐字一致**。集成段通过即证明「现读 `er.md` §6.1 与 `openapi.yaml` 的 `OcrResult` 键集合」的用例在本次文档改动后仍成立。

---

## 未能验证的项

1. **OpenAPI 3.0.3 语义合规未机器验证**：venv 内无 `openapi_spec_validator` / `openapi_core` / `jsonschema`，仓库内也无校验脚本或用例（已 grep 全仓）。只完成了「YAML 解析 + `openapi: 3.0.3` 字段 + 43 处 `$ref` 全解析（含跨文件）+ responses 键合法」。未尝试安装依赖（越权/联网）。→ 无法回答「除 422/400 外是否引入了其它 3.0.3 违规」。
2. **`ocr_correction` 的路由口径无运行期证据**：`correction_repo.py` 无生产调用方（`README.md:43` M-1 注记），`er.md:359` / `§5.2:219` / `§5.4:241` 的「以 `task_id` 所在月为准」只能作静态一致性判断（M-3），无法用一条用例证明其真实语义。
3. **apifox 产物的「下次重生成」不可验证**：仓库无生成器、无联网工具；只能确认「本次未手改（git 空 diff）」与「drift 现为 3 处」。
4. **未复核控制者的「混跑 1588」与 R51 变异测试结论**（不属本次 E13 范围）；也**未**做默认段+集成段同跑（门禁要求分开跑）。
5. **PDD 头部「当前版本」的判定口径本身有歧义**：PDD 头部固定写 `v1.0（基线）`，增量只进版本历史表，故「依据文档应引哪个版本」按 `db-design` §1 无法机械判定；N-2 按「最新增量行」解读提出。

---

## 复现命令清单（全部只读，未落盘）

```powershell
cd D:\progrom\.worktrees\aicore-architecture
$env:PYTHONUTF8='1'
git status --porcelain                                  # 空
git diff e42ad64..d3ee1f5 -- services/aicore/docs/openapi.apifox.json          # 空
git diff -U0 e42ad64..d3ee1f5 -- services/aicore/docs/er.md | Select-String '^@@'
# 零行为改动：ast 去 docstring + 行号归一 → marshal.dumps(co) 逐字比对（5 文件全 True）
# C-9/I-1：difflib.SequenceMatcher 旧→新行号映射 + 25 处引用分类（23 STALE）
# B-6：yaml.safe_load + 43 处 $ref 解析（unresolved: []）
# B-7：create_app() + TestClient 六条探针（400/1003、422/1002、400/1001、400/1003）
# E：pytest / pytest -m integration / ruff check . / mypy --strict src / lint-imports
```

> 本报告只读执行；受控文件零改动（`git status --porcelain` 全程为空，未 `git add`、未 commit）。
