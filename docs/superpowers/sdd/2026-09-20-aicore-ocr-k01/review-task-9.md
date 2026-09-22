# Task 9 独立评审 · `tasks.md` 5.8（AC-M1.11「OCR 结果可追溯」+ 本组收口）

> **结论：`Approved with Minor`**
> 无 Critical。**2 Important 都落在「报告/台账文字」**（AC 的 §2.2 证据块被标成"逐字"但不是该文件的内容；
> `R40-5①` 把「分级端到端」写成"已由 Task 7 交付"，而 M1 契约下它**没有**交付）。
> 另有 6 Minor + 4 Nit。
>
> **判据本体经独立复核通过**：AC-M1.11 的四段是**一条真链条**（我用四处自造变异逐条验过）；
> 混跑 32 failed 经**基线 A/B** 证到**预先存在**；覆盖率未被动过口径；
> `tasks.md:51` 的"真通道计数判据"**真实、可判红、落点明确**。
>
> 若控制者要求「报告里的每条主张逐字可复现」，则 `I-1` 应升级为 `Changes requested`——
> 请按此口径二选一（与 `review-task-8.md` 的同一口径）。

| 项 | 值 |
|---|---|
| 评审对象 | `git diff a16b0ab..89ad47d`（**9 文件 +1602/−29**，全在 `services/aicore/**`；**无 `docs/superpowers/**`**） |
| 工作树 | `D:\progrom\.worktrees\aicore-architecture`，分支 `feature/aicore-ocr-k01`，HEAD = `46d36df` |
| 文档提交 | `46d36df`（14 文件：报告 + 12 份 `evidence/` + `task-8-report.md` 就地更正） |
| 解释器 / linter | `services\aicore\.venv\Scripts\python.exe` / `...\lint-imports.exe`（`$env:PYTHONUTF8='1'`） |
| 评审方式 | 只读；变异**全部临时**，每次 `git checkout --` 还原并确认 `git status --porcelain` 空 |
| 未做 | 未 commit、未 `git add`、未 push、未改分支、未动受控文件（最终状态逐字见下） |

**还原确认**（评审终止状态，逐字）：

```
$ git rev-parse HEAD          -> 46d36dfa9401a398583bef8d9c73417501c536bc
$ git status --porcelain      -> （空）
$ git diff --stat 46d36df     -> （无输出）
$ git check-ignore -v .superpowers/sdd/2026-09-20-aicore-ocr-k01/review-task-9.md
.superpowers/sdd/.gitignore:1:*   .superpowers/sdd/2026-09-20-aicore-ocr-k01/review-task-9.md
```
本次共做 4 次临时变异（`M1`~`M4`），每次都紧跟 `git checkout --` 且 `git status --porcelain` 为空后才进入下一步。

---

## 0. 门禁原始输出（**我自己跑的**；各一条、顺序单跑、无并发）

```text
$ & .\.venv\Scripts\python.exe -m ruff check .
All checks passed!                                                            ruff exit=0

$ & .\.venv\Scripts\python.exe -m mypy --strict src
Success: no issues found in 62 source files                                   mypy exit=0

$ & .\.venv\Scripts\lint-imports.exe
Analyzed 62 files, 124 dependencies.
api 层不得直接依赖 repository / provider KEPT
service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 ignored import)
repository / provider / port 不得反向依赖 service KEPT
core 不得依赖任何业务层 KEPT
Contracts: 4 kept, 0 broken.                                                  lint exit=0

$ & .\.venv\Scripts\python.exe -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider
1515 passed, 13 skipped, 68 deselected, 8 warnings in 77.81s (0:01:17)        exit=0

$ & .\.venv\Scripts\python.exe -m pytest -q -o addopts="" -m integration -p no:cacheprovider
68 passed, 1528 deselected in 33.45s                                          exit=0

$ & .\.venv\Scripts\python.exe -m pytest --cov --cov-report=term-missing -p no:cacheprovider
Required test coverage of 80.0% reached. Total coverage: 96.74%
1515 passed, 13 skipped, 68 deselected, 8 warnings in 83.50s (0:01:23)        exit=0

$ & .\.venv\Scripts\python.exe -m pytest -q -o addopts="" -p no:cacheprovider        # 混跑
32 failed, 1551 passed, 13 skipped, 8 warnings in 120.26s (0:02:00)          exit=1
```

**七项门禁逐字复现报告的 §5**（数字全等；只有墙钟时间不同）。集成段环境可用 ⇒ 按工单口径**算已验**。
混跑的定级见 §3。报告的门禁表与我的实测**没有任何一处数字出入**。

---

## 1. 发现分级

### Critical

**无。**

### Important

#### I-1（报告 §2.2）核心证据块被标为"逐字来自 `evidence/task9-four-segment-ac-m1-11.txt`"，但它**不是**该文件的内容；且 :85 的"输出内容逐字相同"**为假**（该输出按构造逐次不同）

- 位置：`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-9-report.md:73`（标题行）、`:77-80`（块）、`:85`（括号）。
- 复现（我自己跑的三次，取值集合两两不同）：

```text
$ # ① 报告 §2.2 的块里：task_id=task_202609701d2f6620db4ca687d0d, value=44030592******9983, validity=EXPIRED, cor_3ce0ced4...
$ # ② 全证据目录搜这两个特征串：
$ Get-ChildItem docs\...\evidence\task9-*.txt | ForEach-Object { if((Get-Content $_ -Encoding Unicode -Raw) -match '701d2f6620db4ca687d0d'){"HIT $_"} }
（无输出）
$ ... -match '44030592'      -> （无输出）
$ ... -match '1b3ad87cd99b46efac9f7'   -> HIT task9-four-segment-ac-m1-11.txt
$ # ③ 我自己在 HEAD 上重跑同一条用例（-s）：
段① 任务: {'task_id': 'task_20260968fcb80b1b0a49b3be477', ...}
段② 结果: {... 'value': '31011560******2684', ... '有效期至', '2027-09-17', '食品销售；餐饮服务...' ...}
段④ 纠错记录: [{'correction_id': 'cor_2bad1d85676246f19c6d91ab8b4b', ...}]
1 passed in 0.25s
```

- **为什么是问题**：`段②/段④` 的字段值来自 Mock 通道，而 Mock 的产出是"**规范化入参** 的 `sha256`"
  （`provider/mock.py:95-108`），入参里的 `image_key` 是**脱敏后的键** `desensitized/<task_id>`
  （`service/desensitize.py:79-80, 261-262`），`task_id` 每次随机 ⇒ **打印出来的值逐次不同**。
  故"逐字相同"这句话在原理上就立不住；再加上报告块里的特征串**不存在于任何一份证据文件**，
  `§2.2` 那一段是**一次更早的运行的形状**被贴成了"committed 文件的逐字内容"。
- **不改变 AC 判定**：判据本身比的不是这些字面值（见 §2），所以这是**报告准确性**缺陷，不是判据缺陷。
- **建议**：① 把 `§2.2` 的块改标为"一次代表性运行的**形状**"；② 逐字引用
  `evidence/task9-four-segment-ac-m1-11.txt` 里真实的那一份（`task_2026091b3ad87c…`）；
  ③ 在 :85 写明"字段取值由 Mock 依 `desensitized/<task_id>` 派生 ⇒ 逐次不同，可比的是形状与段③"。

#### I-2（报告 §3.5① / `R40-5`）"它缓期的『分级端到端』**已由 Task 7 交付**"是**过度声称**——② 那一半在 M1 契约下**没有**交付

- 位置：`task-9-report.md:178`。
- 被核的原始登记（`tasks.md:53` 逐字）：「『分级结果 MUST 随 AI 输出一并返回』（`spec.md:58`）的**端到端**
  （真通道 → 真落库 → **轮询返回分级**）缓期至第 5 组」。
- 复现：

```text
$ (Select-String -Path services\aicore\docs\openapi.yaml -Pattern 'OcrResult:' ...)  # 765
openapi.yaml:765  OcrResult:            required: [fields, matchResult]
openapi.yaml:769-779  properties: fields / matchResult / needsManualReview      ← 没有分级字段
openapi.yaml:743-764  MatchResult:      required: [validity, categoryMatch, summary] / suggestions  ← 也没有
openapi.yaml:251  - name: confidenceLevel   in: query   ← 这是 M2 复核列表的筛选参数
openapi.yaml:889/941/979/1149/1190  confidenceLevel ← 全在 M2/M3 的 schema（VisionReviewResult 等）
services\aicore\docs\er.md:63   enum confidence_level   ← 在 **vision_review**（M2 的表）上
```

- 报告**自己的落点 2**（`:173-175`）写得很准：「② **分级所依据的 `confidence` 随输出返回**」，
  且被引用例的 docstring（`tests/api/test_ocr_pipeline.py:1205-1207`）逐字写着"M1 不为它加列"。
  ⇒ **摘要句（:178）与它自己引的证据互相矛盾**。
- **为什么是问题**：控制者明说"会据你的结论改 `tasks.md:53`"。若照 :178 写成"已交付"，
  一个**真实存在**的契约缺口会被关闭；而这个缺口在 `tasks.md` 里**别处没有登记**
  （全仓只有测试 docstring 与评审包提到）。
- **建议**：`:178` 改为「① `ocr_result.needs_manual_review` 端到端**已交付**；
  ② 『分级结果随输出返回』在 M1 契约下**未交付**（`OcrResult` 无分级字段）」，
  并照 `tasks.md:100-106`（Q3=A 的"血缘不随任务返回"）的**同一体例**给它一个落点：
  `14.4` 文档口径同步 / M2 契约演进。**MUST NOT 读成已闭**。

### Minor

#### M-1（报告 :5）12 份"原始文本"证据里 11 份是 **UTF-16LE**，进 git 后是 `Bin`

```text
$ git show 46d36df --stat
 evidence/task9-coverage.txt | Bin 0 -> 15398 bytes      ← Bin（UTF-16LE，首 8 字节 FF FE 70 00 79 00 74 00）
 ... 共 11 份为 Bin；只有 task9-mixed-run-diagnosis.txt 是文本
```
**为什么是问题**：`git diff` 看不见、评审工具/`read` 读不出（我第一次读就被判为 binary），
"原始文本"的可审计性打折。**建议**：用 `-Encoding utf8` 落盘重出，或在 `:5` 注明编码。

#### M-2（`task9-mixed-run-diagnosis.txt` 与报告 :286 / :288）诊断文件里的通过了数**是陈的**（off by 2）

```text
诊断文件 ① 全量混跑 -> 32 failed, 1549 passed, 13 skipped
诊断文件 ② --ignore  -> 32 failed, 1545 passed, 13 skipped
我实测   ①          -> 32 failed, 1551 passed, 13 skipped   （= task9-mixed.txt 逐字同）
我实测   ②          -> 32 failed, 1547 passed, 13 skipped   （1596 − 4 = 1592；新文件 collect 恰 4 条）
```
**为什么是问题**：**实质主张（"仍是 32 failed"）成立**，但两个数都对不上，
"同一次运行"的几份证据之间自相矛盾，读者无法判断以谁为准。**建议**：刷新这两个数字。

#### M-3（报告 §4）17 条"归后续组"里有 **5 条没有可执行落点**（没有组号/工件名）

| 行 | 原文落点 | 问题 |
|---|---|---|
| #15 T3 F8 | 「属报告/结构统计口径，不是判据缺口」 | 没有归属组/工件 |
| #29 T5 F4 | 「报告侧；R32 已定…由控制者决定是否再更正」 | 只有"报告侧"，无具体文件+动作 |
| #31 T5 F6 | 「报告侧」 | 同上 |
| #36 T6 F4 | 「报告侧」 | 同上 |
| #37 T6 F5 | 「报告侧；已在 Task 6 交回时如实收口」 | 同上 |

对照：#2/#5 写了"（第 3 组）"、#4 写了"`14.4`"、#26/#27/#28/#30/#32 写了具体文件 —— 这五条是唯一没有落点的。
**建议**：逐条补"文件 + 组号"。控制者本轮正是要清台账，无落点的条目一定会丢。

#### M-4（报告 §4 第 39 行）T6 F7 被归为"**明确不改**"，但给的理由是排期（"本轮来不及做，如实登记"）

- 位置：`task-9-report.md:239`。
- 「明确不改」是**决策**（评估后决定保持现状），「来不及」是**排期**。两者在台账上的后续动作不同
  （前者结案、后者要排期）。**建议**：改归"归后续组"并给落点（它缺的是给 `test_ocr_degrade.py`
  加一个裸 SQL 读行助手）。

#### M-5（`tests/integration/test_ocr_pipeline_mysql.py:112-116`）同一个文件里"契约值从文档现读"的原则**只对血缘键执行了**

```python
113: _VALIDITY_VALUES = frozenset({"VALID", "EXPIRING", "EXPIRED", "UNKNOWN"})   # 注释说来自 er.md §6.2
116: _OCR_FIELD_KEYS  = frozenset({"fieldName", "value", "confidence"})          # 注释说"逐字取自 openapi 的 OcrField"
```
同文件的**血缘键**却是现读的（`:557` `model_meta_keys_from_er_md(ER_MD)`）。
**为什么是问题**：不是错误（契约另有 `test_ocr_contract.py` 守），但"抄常量"与"现读"两种口径
并列出现在一份以"不抄常量"为论据的文件里，读者会以为这里也现读了。**建议**：在 :112-116 注明
"这两组是契约常量、其权威性由 `test_ocr_contract.py` 守，故此处不重复现读"。

#### M-6（报告 §2.3 段④行 + `:489`）把"四段串联"的证明力**过多**记在那条 `task_id` 全等断言上；真正把它钉死的是**物理外键**

- 我的 M3（把段④的 `task_id` 换成另一枚合法 id）实测：

```text
E  pymysql.err.IntegrityError: (1452, 'Cannot add or update a child row: a foreign key constraint fails
   (`aicore_test`.`ocr_correction_202609`, CONSTRAINT `fk_ocr_correction_task_202609`
    FOREIGN KEY (`task_id`) REFERENCES `ocr_result_202609` (`task_id`) ON DELETE RESTRICT ...)')
1 failed in 0.82s
```
- 即：`task_id` 不一致**根本插不进去**（同月物理外键挡住了），`:489` 那条断言在"不存在的 id"方向上
  是**多余**的；在"另一个**已存在**的同月任务 id"方向上才有独立价值。
- **为什么是问题**：结论（串联成立）**更强**于报告的说法，但报告把它记成了断言之功。
  这一条实际上**加固**了 §2.4 的诚实登记（"插得进就证明同分片"是真的）。
  **建议**：在 §2.3 段④行补一句"同分片绑定由物理外键 `fk_ocr_correction_task_<YYYYMM>` 强制"。

### Nit

- **N-1**（报告 `:104`）裁定引用的 `openapi.yaml:353-356` **不是**那个接口的位置：`M2` 的
  `POST /aicore/vision/reviews/{reviewId}/verdict` 声明在 **`:363-366`**（`summary: 提交人工复核结论【M2 · K-03】` 在 `:366`）；
  `:353-356` 是上一个响应的 `schema/example`。**结论不受影响**（我实测 `ocr_correction` 在 `openapi.yaml` 里命中 **0** 次）。
- **N-2**（报告 `:309`）"改后重跑混跑应 `1583 passed / 0 failed`"漏了 skipped，逐字应为
  `1583 passed, 13 skipped`（我的基线算术：默认段 1515 + 集成段 68 = 1583 ✓），照原话跑会看到"对不上"。
- **N-3**（`test_ocr_pipeline_mysql.py:12`）段①的读法写成"`TaskRepo`/真路由受理 + 读回那一行"，
  而实际读法是裸表（`:311-320` 自己的 docstring 写着"**裸表**，不经仓储的收窄"）。**写**是真路由、
  **读**是裸表；建议把这半句改成"真路由写入 + 裸表读回（`TaskRepo` 不参与）"。
- **N-4**（`test_ocr_pipeline_mysql.py:109-110` vs `:208-218`）分片月有**两个来源**：夹具用
  import 期算的 `DRILL_MONTH = f"{_RUN_NOW:%Y%m}"` 建表/清行，而任务月取 `_month_of(task_id)`。
  若一次运行跨过月末零点（import 在旧月、提交在新月），新月表可能尚未建 ⇒ 极低概率的假红。
  文件其他地方对"月份只能来自任务自己"论证得很细，这一处漏了。**建议**：`mysql_tables` 也按
  实际 task 月 ensure/purge，或注释登记这个已知窗口。

---

## 2.【单列】AC-M1.11 四段取证的判定：**真链条**；第四段**诚实登记**，不构成过度声称

### 2.1 四段来自**同一次真实任务**（不是拼装）

| 项 | 我的核对 | 结果 |
|---|---|---|
| 四段 `task_id` 全等 | 证据文件逐字 | 段①/②/④ 全是 `task_2026091b3ad87cd99b46efac9f7` |
| 表名**同月分片** | 证据文件逐字 | `ai_task_202609` / `ocr_result_202609` / `ocr_correction_202609` |
| 我自己的重跑 | `-s` 单跑该用例 | 结构逐字相同（段③ 与 `documented_keys` 完全一致），只有 Mock 派生值不同（见 I-1） |
| 是否"一次完整任务" | 用例尾巴 `assert provider.call_count == 1`（`:580`） | 成立 |
| 是否有**手工拼行**绕过生产读路径 | 逐段读源码 | **没有**（明细见下） |

**读路径明细**（`tests/integration/test_ocr_pipeline_mysql.py`）：

- **段①**：写入是真路由（`POST /aicore/ocr` → `:256-270`），读回是**裸表** `:311-320`（自陈"不经仓储的收窄"）。
  不是"手工拼行"——读的是 MySQL 里真实那一行；只是读法未走仓储。
- **段②**：**生产读路径** `OcrRepo().get_by_id(session, task_id, shard=ShardKey(...))`（`:339-343`），
  `shard` 由**库行的 `created_at`** 算出（`:323-336`，并按 `er.md` §6 补 UTC）。
- **段③**：读的就是段①那一行的 `model_meta` 列（`:448`），不是另造的对象。
- **段④**：**唯一**测试侧写入，`CorrectionRepo.insert` + `list_by_task` 读回（`:477-484`）。
  这是**不可避免**的（M1 无写入口），且已在三处如实登记：模块 docstring `:17-29`、报告 `:99-112`、§9 R2。

### 2.2 血缘键集合是**现读** `er.md` §6.1，不是抄常量

```text
$ & .\.venv\Scripts\python.exe -c "…from tests.support.er_doc import model_meta_keys_from_er_md, _MODEL_META_KEYS_PATTERN…"
regex match count in er.md = 1
  matched at line 331 -> channel, provider, modelVersion, promptVersion, thresholds（high/medium）
parsed keys = ['channel', 'provider', 'modelVersion', 'promptVersion', 'thresholds']
```
- 调用点是 `:557 documented_keys = set(model_meta_keys_from_er_md(ER_MD))`，`ER_MD` 由
  `Path(__file__).resolve().parents[2] / "docs" / "er.md"` 现算（`:106`，无绝对路径）。
- 正则在全 `er.md` 里**恰好命中 1 次**，就在 §6.1 的 `model_meta` 行（`:331`）⇒ "现读 §6.1"**无歧义**。
- 解析失败时**显式 `assert` 抛错**（`tests/support/er_doc.py:41-45`），不会静默退化成空集合（那会让判据恒真）。

### 2.3 判据**有判别力**（我自己做的 4 次变异，全部只改 1 处、用完即还原）

| # | 变异对象 | 变异内容 | 结果（原始） |
|---|---|---|---|
| **M1** | 期望值来源 `tests/support/er_doc.py` | 解析后剔掉 `provider`（"血缘少一个键"） | `1 failed in 0.34s`；`AssertionError: 段③ … 而 er.md §6.1 记的是 ['channel','modelVersion','promptVersion','thresholds']——键集合必须**恰好**相等` @ `test_ocr_pipeline_mysql.py:449` |
| **M2** | **生产源码** `service/ocr_service.py:587` | `_merge_model_meta` 多写 `model_version` 别名 | 真库四段：`1 failed in 0.37s`，同一行 `:449` 红；沙盒：`2 failed, 21 deselected in 0.42s`（`test_the_lineage_key_set_criterion_discriminates` 的**阳性对照**红 + `test_the_lineage_merge_semantics_self_proof`） |
| **M3** | 用例的段④输入 | `task_id` 换成另一枚合法同月 id | `1 failed in 0.82s`；`IntegrityError 1452` 外键拒绝（**同分片由 DB 强制**，见 M-6） |
| **M4** | **生产源码** `service/ocr_service.py:281` | `handle` 内部**再外发一次**（= `tasks.md:51` 点名的"handler 内部重复调用"回归） | `1 failed in 0.40s`；`AssertionError: 真通道被调用了 2 次（期望 1）…` @ `test_ocr_pipeline_mysql.py:646` |

**R38 三件套逐项对齐**：① 用例**被真正收集**（每次都打出 `N failed` 小结行）；
② 是**断言失败**（M1/M2/M4 为 `AssertionError`，M3 为 DB 外键 `IntegrityError`——**不是**收集/导入错误）；
③ 解释器是 `services\aicore\.venv\Scripts\python.exe`（命令见上，裸 `python` 一律未用）。
每次变异后 `git checkout --` + `git status --porcelain` 为空才继续。

### 2.4 第四段是否**诚实**：**诚实**

报告 `:99-112`（§2.4）与模块 docstring `:17-29` 的措辞逐字是：
「故第四段在本任务里是**测试数据驱动**的」「它证明『四段可串联』…**不**证明『人工核验回流已可用』」
「**MUST NOT** 读成已闭环」。全文检索没有"已端到端验过 / 已闭环"一类说法。
缺口登记与事实一致（我自己核过）：

- `Select-String openapi.yaml -Pattern 'ocr_correction|correction'` ⇒ **0 命中**（M1 无该表任何接口）；
- 唯一写"人工复核结论"的是 **M2** 的 `POST /aicore/vision/reviews/{reviewId}/verdict`
  （声明在 `openapi.yaml:363-366`，`【M2 · K-03】`）⇒ M1 确无写入口。

**判定：四段是"真链条"（真路由 → 真执行器 → 真处理器 → 真 MySQL + 生产读路径），不是拼装；
第四段如实地把缺口登记为"M1 只证可串联、未闭环"——这条**正确**。**

---

## 3.【单列】混跑 32 failed 的定级与是否阻断

### 3.1 我自己复跑（原始输出）

```text
$ & .\.venv\Scripts\python.exe -m pytest -q -o addopts="" -p no:cacheprovider
32 failed, 1551 passed, 13 skipped, 8 warnings in 120.26s (0:02:00)      exit=1
```
- 与 `evidence/task9-mixed.txt` 的 `32 failed, 1551 passed, 13 skipped` **逐字同**；
- 32 条 `FAILED` 的**用例名清单**我用 `Compare-Object` 比对 ⇒ **完全一致（32 vs 32，无差异行）**。

### 3.2 ② 本组未触碰 `env.py` / logging 配置（原始输出）

```text
$ git log --oneline 56ca576..HEAD -- services/aicore/deploy/sql/migration/env.py services/aicore/src/aicore/core/logging.py
（空）
$ git log --oneline -- services/aicore/deploy/sql/migration/env.py
d597768 feat(aicore): 加 Alembic 基线迁移，两条落地路径结构一致
$ git diff --name-only a16b0ab..89ad47d | Select-String 'env.py|logging.py'
（空）
```
⇒ 两文件在 `56ca576` 之后**一次都没被改**，评审对象也只动 `src/` 的**文档字符串**与 `tests/`。

### 3.3 ③ 根因成立（我逐字复现探针 + 读源码）

```text
$ python -c "import logging; from logging.config import fileConfig; from alembic.config import Config; cfg=Config('alembic.ini'); …"
before: False False
after fileConfig: True True
after setLevel: True isEnabledFor(WARNING)= False
```
源码侧：`deploy/sql/migration/env.py:60` 调 `fileConfig(config.config_file_name)`（默认 `disable_existing_loggers=True`）；
`alembic.ini` 的 `[loggers] keys = root,sqlalchemy,alembic` **不含 `aicore`** ⇒ `aicore.*` 被置 `disabled=True`；
`core/logging.py::_apply_json_logging` 只做 `logging.getLogger(SERVICE_NAME).setLevel(level)` + 换 root 处理器，
**没有任何一处清 `logger.disabled`**。⇒ **主张 ③ 成立**。
另：32 条的失败**形态**全为"日志/流捕获为空或缺少那条日志"（我按 `E` 行分类：`== ''` / `assert []` / `assert 0 ==` /
`CaptureResult(...err='')` / `assert '<x>' in ''` / `assert False`），**没有一条**是产品逻辑断言 ⇒ 与报告 §5.1 ① 一致。

### 3.4 【决定性】基线 A/B：**预先存在，非本组引入**（控制者主张**成立**）

在**仓库外**的临时目录里用 `git archive a16b0ab services/aicore services/_common` 解出基线树
（**不动工作树、不动索引、不建 worktree**），拷入被 gitignore 的 `.env` 后跑同一条混跑命令：

```text
$ git archive -o D:\progrom\.review-tmp\a16b0ab.tar a16b0ab services/aicore services/_common   # 3450880 bytes
$ tar -xf … -C D:\progrom\.review-tmp\a16b0ab
$ # 先确认解出的树确实是基线（两处 R40 缺陷都还在）：
tests\unit\test_habit_lineage.py:321   if node in docstrings:            ← 修复前的写法
tests\unit\test_task_repo_lineage.py:284  assert compiled.count("task_id") >= 2
$ & …python.exe -m pytest -q -o addopts="" -p no:cacheprovider        # cwd = 临时树的 services/aicore
32 failed, 1542 passed, 13 skipped, 8 warnings in 122.23s (0:02:02)      exit=1
```
- 基线也是 **32 failed**，且 `FAILED` 清单与 HEAD **同一批**（我逐条比对：`test_session` ×1、
  `test_config_startup` ×6、`test_desensitize` ×2、`test_errors` ×2、`test_logging` ×8、
  `test_provider_real` ×2、`test_provider_selector` ×2、`test_task_runner` ×9）；
- 算术闭合：`1542 + 9 = 1551`（本组净增 9 条通过的判据），**失败数不变**；
- 补充：`--ignore=tests/integration/test_ocr_pipeline_mysql.py` 复跑 ⇒ `32 failed, 1547 passed, 13 skipped`
  （1596 − 4 = 1592 ✓），与"新文件无关"一致。

### 3.5 ④ 定级与是否阻断

**定级：测试隔离 / CI 编排缺陷为主，附带一处范围极窄的生产可观测性小缺陷。**

- **主要面（测试隔离/CI）**：32 条红全部来自"**同一个 pytest 进程**里先跑了
  `tests/repository/test_migration.py`（它会真的执行 alembic → `env.py` → `fileConfig`），
  之后的 `caplog` / `capsys` 判据就再也收不到 `aicore.*`"。这是进程内全局状态污染，
  不是产品行为错误。默认段与集成段**分开跑**全绿（我实测 exit 0），任何"把两段放进同一进程"的编排才会看到假红。
- **附带面（生产可观测性，范围 = 迁移进程内部）**：`env.py` **只在 Alembic 迁移进程里**执行，
  生产上迁移是**独立步骤**，不会有"先迁移、后在同一进程服务请求"的进程 ⇒ 服务进程不受影响。
  残留影响是：在 `alembic upgrade` 那一个进程里，`aicore.*` 的 INFO/WARNING
  （如 `repository/session` 的自检行、分片告警）会被静默丢弃。
  这是**真实的**（不是纯测试问题），但影响面小、且不在本组工单 Files 内。
- **是否阻断本次交付：不阻断。** 三条理由：
  1. 本组的**两条实际门禁**（默认段 `1515/13/68`、集成段 `68 passed`）**分开跑全绿**，且我逐条复现；
  2. 该红**在评审基线 `a16b0ab` 上完全等价存在**（A/B 已证），且承载它的两个文件
     （`deploy/sql/migration/env.py`、`core/logging.py`）**不在本工单 Files 内**（属第 3 组的迁移载体）；
  3. 它**不可能掩盖本任务的假绿**：四条 AC 判据在分开跑与混跑里都通过（混跑的 32 条里**没有一条**
     落在本组新增/修改的文件上）。
- **落点**：报告 §8.1 的建议（控制者开一个"1 行修改 + 1 条『混跑不红』验收"的小任务，
  或并入第 11 组可观测性）**恰当**。我补一条：修法 `fileConfig(config.config_file_name, disable_existing_loggers=False)`
  必须**配一条常驻判据**（否则会静默回归）；并且应当在 `configure_logging` 里显式清
  `logging.getLogger(SERVICE_NAME).disabled`，使"引导配置一定能把命名空间恢复可用"成为不变量——
  只改 `env.py` 是"躲开触发者"，清标志才是"修好状态"。

---

## 4. 覆盖率有没有被"做出来"：**没有**

### 4.1 配置审计

```text
$ git diff --stat a16b0ab..89ad47d -- services/aicore/pyproject.toml services/aicore/.coveragerc services/aicore/setup.cfg
（空 ⇒ 评审对象没动任何 coverage 配置；且仓库里根本没有 .coveragerc / setup.cfg）
$ git log --oneline -S'omit' -- services/aicore/pyproject.toml
37aa77b chore: 搭建 AICORE 工程骨架与工具链          ← 只有骨架提交这一次
$ git log --oneline -S'fail_under' -- services/aicore/pyproject.toml
37aa77b chore: 搭建 AICORE 工程骨架与工具链
$ git log --oneline -S'exclude_lines' -- services/aicore/pyproject.toml
（空 ⇒ exclude_lines 从未存在过）
```
现配置：`source=["src/aicore"]`、`omit=[main.py, provider/deepseek.py, provider/cloud_vision.py, provider/cloud_ocr.py]`、
`fail_under=80`。四天前（2026-09-17 骨架）定档，**本组一行未动**。

- `omit` 到底排掉了什么：`main.py` 353 行 + `deepseek.py` 315 + `cloud_vision.py` 291 + `cloud_ocr.py` 335
  = **1294 行**。这四者是"组合根 + 三个真实通道"，且它们**有**对应的重测试
  （`tests/unit/test_provider_real.py` 1075 行）⇒ 排除的是**被测过**的代码，不是"难测文件"。
  **结论：不是把难测文件藏起来。**
- 无 `exclude_lines`、无 `# pragma: no cover` 批量豁免（`--cov-report=term-missing` 里
  `src\aicore\service\task\submit.py:96` 那类 `# pragma: no cover` 是导入期自检，属既有写法）。

### 4.2 我自己复跑（原始输出）

```text
Required test coverage of 80.0% reached. Total coverage: 96.74%
1515 passed, 13 skipped, 68 deselected, 8 warnings in 83.50s (0:01:23)     exit=0
TOTAL   3100   101   97%
```
与 `evidence/task9-coverage.txt` 的 `96.74%` **逐字同**。

### 4.3 `verdict.py 0 0 100%` 是否掩盖空实现

```text
$ 读 src/aicore/service/verdict.py  （共 9 行，**全部是 docstring**）
"""C8 权威回写前置条件。 … 第 8 组实现具体校验；本任务仅建文件以保证结构检查从第一天起生效。"""
```
- 它是**声明过的 M1 占位**（第 8 组实现），不是"交付了却没实现"；
- **0 statements 对总分母贡献 0/0** ⇒ 既**不注水也不稀释**，`96.74%` 不受它影响；
- 但把 0 语句文件印成 `100%` 会让人误读成"已被测"。同类占位还有
  `api/habit.py`、`core/budget.py`、`core/ratelimit.py`、`core/security.py`、`port/{cred,dash,events}.py`、
  `service/accuracy.py`、`service/habit/*.py`（全 0 语句）。
- **建议（Nit 级）**：报告 §Q4 处注明"0 语句占位文件的 `100%` 不代表被测"，避免下一轮读者据此判断。

**判定：覆盖率**没有水分**，口径未被动过、数字逐字复现。**

---

## 5. `R40` 清单逐条结清核验

| # | 项 | 我的核验（命令/输出） | 判定 |
|---|---|---|---|
| **R40-1** | `_docstring_nodes` 排除恒不生效 | diff 逐字：`if node in docstrings:` → **`if id(node) in docstrings:`**，并把扫描抽成判据本体 `_task_table_literal_offenders`；`_docstring_nodes` 返回 `set[int]`（`test_habit_lineage.py:494-512`）。新判据 `test_docstring_mentions_of_the_task_table_are_not_violations` **三段齐全**：① 变异体（修复前写法）在 docstring-only 合成源码上报出的行号**恰好 `{1,5}`**；② 阳性对照 A（代码里真有字面量仍报 `<code-literal>:5`）+ 对照 B（docstring-only ⇒ `[]`）；③ `mutant_lines == docstring_lines`。且基线树里那行**确实**是旧写法（我 A/B 时打印过：`test_habit_lineage.py:321 if node in docstrings:`） | **已修 + 判据到位** ✅ |
| **R40-2** | `:1958` 悬空用例名 | `def test_values_that_only_pydantic_can_reject_return_500_5000_over_http` 全仓 `def` 命中 = **0**；新名 `def test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http` 命中 **1**，位于 `tests/api/test_task_poll.py:2095`（报告引 `:2087` 是改前/改后行号漂移，**非**问题）；docstring 已就地注明 | **已修** ✅ |
| **R40-3** | 端到端血缘判据未校验 `model_meta` 键集合 | `_assert_lineage_has_both_segments`（沙盒）与 `_assert_four_segments_are_chained`（真库，`:449`）**都补了** `set(...) == documented_keys`，期望值现读 `er.md`；来源单点化在 `tests/support/er_doc.py`。**我的 M2 变异把两处都打红** | **已修 + 自证** ✅ |
| **R40-4** | `task-8-report.md` 四处在更正 | `git show 46d36df -- …/task-8-report.md` 逐字核过：<br>① **「13 failed」真撤回**——加了 4 条理由的 🔴 块，写明"本文档配方下**不可复现**"（§2.2 配方 `18 failed, 24 passed, 2 deselected`；§2.3 配方 `18 failed, 12 passed, 2 deselected`；两条命令文件集合不同却称同一清单），并**明示 MUST NOT 再当证据**、代码不回退；<br>② §2.3「可复现配方」**作废**（原句保留）；<br>③ §3.1 更正为"既有 Task 5 判据**仍绿**⇒ 必须自带端到端判据"；<br>④ §R5 更正为真盲区（`"ai_" + "task"` 拆前缀 ⇒ 12 条全绿 + driver 只 import 两个模块名）；<br>⑤ 收集数更正为 `def 34→35`、收集数 `35→36`、参数化前后**各一条未变**；§7.6 另列 N-1/N-3/N-4。**原内容全部保留不删** | **已就地更正** ✅ |
| **R40-5①** | `tasks.md:53` 的"过期登记"结论 | **"登记过期"属实**：`def test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet` 全仓命中 **0**；`test_confidence_grading.py` 今天的 4 个用例里没有它；`git log -S` 显示它由 `c924c6d` 加入、由 **`cc6eb74`** 删除，而 `cc6eb74` 经 `p-phase-checkpoint.md:15` / `review-task-3.md:3` 确认 = **Task 3** ⇒ 报告"已在 Task 3 按设计删除"**准确**。它列的 3 个替代落点**全部存在**（`test_ocr_pipeline.py:556` / `:1175` / `test_task_poll.py:622`）。<br>**但**摘要句"分级端到端已由 Task 7 交付"**不成立**（见 I-2） | **结论半对**：过期属实 ✅ / "已交付" ❌ |
| **R40-5②** | `tasks.md:51` 的"真通道计数判据已补" | **属实，且判据真实可判红**：<br>· 开工前**确实没有**该判据——`test_ocr_submit.py::test_duplicate_submit_yields_one_claimable_task_and_one_handler_call`（`:596-614`）自己写明数的"**可领取任务只有一条** ⇒ 处理器只被调用一次"，**不数 Provider**；全仓 `call_count` 清单里没有任何"同键重提 ⇒ 真通道计数不增加"；<br>· **落点**：`tests/integration/test_ocr_pipeline_mysql.py::test_duplicate_submit_does_not_create_a_second_task_or_result`（**用例定义在 :589**），计数断言在 **`:626`（受理后 `call_count == 0 and calls == []`）**、**`:646`（一轮执行后 `== 1`）**、**`:661`（换新键提交后仍 `== 1`）**；<br>· **期望值来源**：字面量 `0` / `1`，即"受理不调通道"+"一次完整任务恰好一次通道调用"——**规格级常量**，不是从被测实现读回来的；<br>· **能否判红**：**能**。我的 **M4**（生产 `handle` 内部再外发一次 = `tasks.md:51` 点名的那个回归）⇒ `1 failed in 0.40s`，`AssertionError: 真通道被调用了 2 次（期望 1）…（tasks.md:49-51）` @ **`:646`**；<br>· 另配**阳性对照**（换幂等键确实新建一行 / 受理不触发通道），使"只有一行"不是"根本没写库"的平凡真 | **已补 + 可判红** ✅ |

---

## 6. `Minor` 分诊表抽查（51 行）

**先核算术**：「已修 14（#12/13/20/22/33/38/42/43/44/45/46/47/49/51）」+「明确不改 16（#1/8/9/10/11/14/16/18/19/21/24/34/39/40/48/50）」
+「归后续组 17（#2/4/5/7/15/17/23/26/27/28/29/30/31/32/35/36/37）」+「已闭 4（#3/6/25/41）」= **51**，
且表中行号恰为 1..51 ⇒ **分诊表自身对得上**。**抽查 8 条**（要求 ≥6）：

| 行 | 声称 | 我的核验 | 判定 |
|---|---|---|---|
| #12 T3 M-2 | 已修 | `git diff` 逐字：`ocr_service.py` 两处 + `task_runner.py:1308` 由"类 docstring"改为"**模块** docstring"（纯文档，功能零变化） | 真修 ✅ |
| #13 T3 M-3 | 已修 | `_assert_snapshot_drives_the_verdict` 的消息由"高阈值快照（0.4/0.3）"改为"**低**阈值快照（0.4/0.3）"，**断言本体未动** | 真修 ✅ |
| #20 T3 F13 | 已修（红线） | 新增 `test_provider_is_never_called_when_the_image_cannot_be_fetched`（真 `InMemoryImageSource` + 未登记键 ⇒ 生产 fail-closed `4003` + `reason=image-source-missing` + `calls == []`）与 `test_fetch_failure_criterion_discriminates`（真源码内存变异：顺序反转成"先发原图键"） | 真修 ✅ |
| #22 T4 M1 | 已修 | `test_ocr_match.py` 加 `_FORBIDDEN_CLOCK_MODULES={"time"}` + `find_forbidden_clock_imports`（import 判据）+ 2 个变异样本 + 1 条正向对照（`from datetime import time` 不误红，直接挡掉"属性名判据会假红"的反驳） | 真修 ✅ |
| #33 T6 F1 | 已修 | `test_needs_manual_review_judgment_has_discriminating_power` 加第 4 格（`category_match=True` + **空字段集**）+ 第 3 个变异体"去掉空字段集判据"，四格期望值同步更新；**原三格期望值逐字保留**（见 §8） | 真修 ✅ |
| #38 T6 F6 | 已修 | 新增 `test_payload_unreadable_covers_the_missing_snapshot_branch`（判据本体 `_assert_no_retry_advice_without_a_snapshot` + 真源码变异 `return False`→`True` ⇒ 必抛），三段齐全 | 真修 ✅ |
| #51 T8 N-4 | 已修 | `count("task_id") >= 2` 换成"切出 `WHERE` 子句 + 等值条件**恰好 1 个** + 不含 `status`/`account_id`"——**严格更强**（基线树里旧写法我打印过：`test_task_repo_lineage.py:284`） | 真修 ✅ |
| #11 T3 M-1 | 明确不改 | 理由引裁定 **R28**（M1 内 `category_match` 恒假 ⇒ 该 WARNING 分支不可达），并说"M2 落地后自然可达" | 理由站得住 ✅ |
| #48 T8 N-1 | 明确不改 | 理由可复核：把它提到相等断言之前会**改既有自证的判红条款**（`test_task_poll.py:901`）。报告 §7.4 如实登记"我试过，然后回退"——这是**先证伪再不改**，不是搪塞 | 理由站得住 ✅ |
| #1 T1 M-1 | 明确不改 | "本仓的排版门是 `ruff check`（无 `format --check` 门）"——我核过：`pyproject.toml` 只配了 `[tool.ruff.lint]`，无格式化门禁 | 理由站得住 ✅ |
| #39 T6 F7 | **明确不改** | 理由写的是"**本轮来不及做**，如实登记" ⇒ 这是**排期**不是决策 | **分类不当**（见 M-4）⚠ |
| #15/#29/#31/#36/#37 | 归后续组 | 落点只写"报告侧"/"属报告口径" | **落点不明确**（见 M-3）⚠ |

**另核"额外修了"清单**（报告 §4 分布之外的自愿项）：`Task 3 F13`（=#20）✅、
`Task 4 M1`（=#22）✅、`Task 6 F1`（=#33）✅、`Task 6 F6`（=#38）✅、
`Task 3 M-2`（=#12）✅、`Task 3 M-3`（=#13）✅、`Task 8 N-4`（=#51）✅ —— **七项全部在 `git diff` 里有对应改动，属实**。

---

## 7. 第 8 次"恒真假绿"抽查（≥3 条新判据）

### 7.1 期望值**不是**从被测实现反推

| 判据 | 期望值来源（我读源码确认） | 判定 |
|---|---|---|
| `test_the_lineage_key_set_criterion_discriminates`（沙盒） | 键集合 = `set(model_meta_keys_from_er_md(ER_MD))`（**文档现读**）；`expected_values = {**identity, **frozen}`，其中 `identity = spy_provider.model_meta()`（**真 Mock 通道**自述）、`frozen = confidence_thresholds(settings.confidence_high/medium)`（**配置现算**）。变异体的期望 `documented | {"model_version"}` 来自**变异本身** | 不是反推 ✅ |
| 真库四段（`test_ocr_task_is_traceable_across_four_segments`） | 同上一行的三源（文档 / 真通道 / 配置），且**在用例里现算后传参进判据本体**（`:548-557`）；段② 的 `fields_json` 键集合另有契约常量、`validity` 落在四值枚举 | 不是反推 ✅ |
| `test_docstring_mentions_of_the_task_table_are_not_violations` | 期望行号由**独立助手** `_literal_mention_lines()`（自己再解析一遍 AST）算出并先断言 `== {1,5}` / `== {5}`；**不是**用被测的 `_task_table_literal_offenders` 反推 | 不是反推 ✅ |
| `test_duplicate_submit_does_not_create_a_second_task_or_result` | 期望值 `0` / `1` 是**规格级常量**（受理不调通道 / 一次任务一次调用），不从被测读回 | 不是反推 ✅ |
| `test_payload_unreadable_covers_the_missing_snapshot_branch` | 期望布尔取自该函数 docstring 的契约（缺失 ⇒ `False`；空字段集 ⇒ `True`，优先级也来自 docstring） | 不是反推 ✅ |

### 7.2 变异自证**三段齐全**

| 判据 | ① 变异真生效 | ② 阳性对照 | ③ 红在该红的那一条 |
|---|---|---|---|
| 四段真库 `test_the_four_segment_criterion_discriminates` | `set(mutated_meta) == {thresholds}`（独立断言，非"红了所以生效"） | 真实现跑完整链路 ⇒ 判据本体**不抛** | `pytest.raises(AssertionError, match="段③")` **+ ④ 反向对照**（变异体那行 `SUCCEEDED` 且有结果行 ⇒ 红因不可能是"没跑通"） ✅ |
| 键集合 `test_the_lineage_key_set_criterion_discriminates` | `set(mutated_meta) == documented | {"model_version"}` 且五键**值全对** | 真实现库行键集合**恰好**五键且判据不抛 | `pytest.raises(AssertionError, match="键集合必须")` **+** 把变异体**真写进库的那一行**喂判据 ✅ |
| docstring 排除 `test_docstring_mentions_...` | 变异体在 docstring-only 源码上报出违规（先独立断言非空） | A：代码字面量仍报 `<code-literal>:5`；B：真实现给 `[]` | 行号**恰好** `{1,5}` + 反向对照（变异体对代码字面量报同一形态） ✅ |
| F13 取图失败 `test_fetch_failure_criterion_discriminates` | 登记键上外发 **2** 次且**第一次是原图键** | 真实现**1** 次且键以 `SINK_KEY_PREFIX` 开头 | `pytest.raises(match="取图失败却发生了外发")` ✅ |
| F6 快照缺失 | 变异体在"有字段、快照缺失"上返回 `True` | 真实现 `False`，且空字段集那档仍 `True` | `pytest.raises(match="快照缺失")` ✅ |

**补充**：这些"自证"判据在**干净树**上是绿的（含在 `1515 passed` 里），而它们的绿**前提**是内部的
`pytest.raises(...)` 真的触发了——也就是说**常驻自证每跑一次就自证一次**，不是"曾经红过一次"的叙事。

---

## 8. 有没有削弱既有判据：**没有**

穷举法：把评审对象在 `services/aicore/tests` 里的**所有被删行**列出来逐条看（`git diff -U0 … | Select-String '^-[^-]'`），
共 25 行，逐条归类：

| 被删内容 | 性质 |
|---|---|
| `expected = (True, False, True)` → `(True, True, False, True)` | **前置一格**；原三格的期望值逐字保留（`rest` 仍为 `(True, False, True)`） |
| `"去掉类目降级判据": (True, False, False)` → `(True, True, False, False)` | 同上，原三格不变 |
| `"去掉低置信度判据": (False, False, True)` → `(True, False, False, True)` | 同上，原三格不变 |
| `assert compiled.count("task_id") >= 2, (` | **替换为三条更严的断言**（`= ` 恰好 1 个 + 不含 `status`/`account_id`）⇒ 严格更强 |
| `flagged = find_forbidden_service_imports(mutant) or find_clock_reads(mutant)` | 变成三项 `or`（新增 `find_forbidden_clock_imports`）⇒ 严格更强 |
| `if node in docstrings:` | **bug 修复**（恒 False）⇒ 该排除按用例 docstring 的原意**生效**；被排除的语义另配新判据 |
| `test_no_habit_module_mentions...` 里的内联 AST 循环（7 行） | 抽成判据本体的等价搬迁（`assert offenders == []` 未动） |
| 其余 8 行 | 纯 docstring / 断言消息文案（如"高阈值快照"→"低阈值快照"、"三格"→"四格"） |

**结论：无一处把既有断言改宽或删掉**；三处是"加一格/加一条/加一项"，一处是 bug 修复，
其余是文案。`test_ocr_pipeline.py:1852` 的 M-3 更正只改**消息**（"（断言本身是对的）"），我核过断言未动。

---

## 9. 报告与台账对账（Q10）

| 项 | 报告值 | 我实测 | 判定 |
|---|---|---|---|
| `git diff --numstat a16b0ab..89ad47d` | §1.2 的 9 行 | 逐行 `1/1, 3/2, 431/12, 9/1, 855/0, 46/0, 171/9, 68/2, 18/2` | **一字不差** ✅ |
| 交付级 `--shortstat` | `9 files changed, 1602 insertions(+), 29 deletions(-)` | 逐字同 | ✅ |
| `--name-only` | §1.3 列了 9 个文件 | 逐字同（且**无** `docs/superpowers/**`） | ✅ |
| 提交 1 / 2 的 `--shortstat` | `9 files, +1416/−29` / `1 file, +186/−0` | `1416+186=1602` ✓、`186/0` ✓ | ✅ |
| 文档提交 14 文件 | 报告 + 12 evidence + task-8-report | `git show 46d36df --stat` = 14 files, +555/−2 | ✅ |
| evidence 份数 | 12 | 12 | ✅ |
| 门禁 7 项 | §5 表 | §0 全部逐字复现 | ✅ |
| `tasks.md` / `progress.md` 未动 | §7.3 声明 | 评审对象 name-only 里无 `openspec/**` | ✅ |

**该报未报的偏离**：

1. **：`§2.2` 的"逐字"是错的**（I-1）——这是本次对账里**唯一实质性不符**。
2. **12 份证据是 UTF-16LE**（M-1）——报告称"原始文本"，未提编码。
3. **混跑诊断文件的两个数字是陈的**（M-2）。
4. **问到的两处"是否登记"**：① "四段取证用的是**测试侧装配的处理器**"——**登记了**，
   而且登得很足（模块 docstring `:31-41` 的"为什么是手推一轮"、§9 **R3**、§2.1 的链路说明）；
   ② "**组合根的图像源在 M1 必 `4003`**"这一边界——**登记了**（§9 **R3** 逐字：
   "组合根的图像源在 M1 是**空替身** ⇒ 真实提交必然 `4003`（`main.py` 的 WARNING + R27 判据守着）"）。
   ⇒ 这两条**不构成"该报未报"**。
5. **未报的第四条**：I-2 的"分级端到端其实没交付"——报告把它写成了已交付（反向偏离：**不该报成已完成**）。

---

## 10.【单列】未能验证的项（如实列，不推测填空）

1. **`evidence/task9-red-A-*.txt` / `task9-red-B-*.txt` 的**探针配方**无法复核**：两份文件是裸 pytest 输出，
   没有命令行、也没有"探针怎么把 `extraKey` 塞进键清单"的记录（报告 §3.3 只说"一次性外部探针…用完即删"）。
   我**读了**它们的关键行（`task9-red-A`：`AssertionError: … er.md §6.1 记的是 [...,'extraKey',...]` @
   `test_ocr_pipeline.py:2136`，`1 failed in 0.31s`；`task9-red-B`：同一 `AssertionError` @
   `test_ocr_pipeline_mysql.py:449`，`1 failed in 0.37s`），**但无法按报告复现这两次红灯**。
   我用**自己的 M1/M2**（变异期望值来源 / 变异生产源码）取得了等价红灯 ⇒ 实质结论**已被独立证到**，
   仅这两份文件本身**不可复核**。这是与 `R40-4` 同族的问题，建议补配方或改用常驻自证。
2. **未逐一运行**报告 §6 表里剩下的常驻自证用例（`test_fetch_failure_criterion_discriminates`、
   `test_payload_unreadable_covers_the_missing_snapshot_branch`、`test_purity_guards_discriminate_on_mutants`
   的新样本等）。它们**作为 `1515 passed` 的一部分通过**，且我**读了源码确认三段齐全**（§7.2），
   但没有各自单独跑一次。我自造了 4 个变异（M1~M4）覆盖四段主判据与 `tasks.md:51` 的计数判据。
3. **`git archive` 基线 A/B 只跑了混跑这一条命令**：我没有在基线树上跑默认段/集成段/覆盖率
   （那需要再 ~4 分钟且与结论无关——失败清单已逐条相同）。
4. **未跑**（也**不在**本任务门禁清单内，与报告 §8.7 一致）：`-W error`、`ruff format --check`、
   压测 `13.4`。
5. **未复核**报告关于提交卫生的说法（`.githooks/*` 在沙箱内不可运行、`--no-verify`、
   `git diff --cached --check` 拦下 `test_ocr_pipeline.py:2270` 的空行）——这需要重演提交过程，
   与只读纪律冲突，**未验**。
6. **未独立复核** `tasks.md` / `progress.md` 的历史勾选状态（不在评审对象内，且控制者明说台账由其自己落笔）。

---

## 11. 给控制者的可执行清单（按优先级）

1. **改 `task-9-report.md:73-85`**：`§2.2` 的块改标/换文；删掉或改写"输出内容逐字相同"（I-1）。
2. **改 `tasks.md:53` 的落笔口径**：① 已交付；② **未交付**，落点 `14.4` / M2 契约演进（I-2）。
   **不要**照报告 `:178` 写成"已交付"。
3. 顺手改 `task-9-report.md:178` 的同一句（I-2）。
4. 补 `§4` 里 #15/#29/#31/#36/#37 的落点；把 #39 归到"归后续组"（M-3/M-4）。
5. 刷新 `evidence/task9-mixed-run-diagnosis.txt` 的两个数（1549→1551、1545→1547）（M-2）。
6. evidence 改 UTF-8 重出（M-1）；`Nit` 四条可随报告修订一并处理。
