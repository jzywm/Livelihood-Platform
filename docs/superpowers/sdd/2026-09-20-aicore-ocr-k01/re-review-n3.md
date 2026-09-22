# N-3 交付独立复审（第三轮 · 改了判据的那一轮）—— `re-review-n3.md`

| 项 | 值 |
|---|---|
| 工作树 | `D:\progrom\.worktrees\aicore-architecture` |
| 分支 / HEAD | `feature/aicore-ocr-k01` / `55dc868`（`git rev-parse HEAD` 逐字 `55dc868bfee2e52e18c84a1b1859d2d97f76fd58`） |
| 复审对象 | `git diff 542ce22..55dc868`（5 提交 / 16 文件：`3521c13`、`2667622`、`0870883`、`55dc868`） |
| 解释器 | `services\aicore\.venv\Scripts\python.exe`（**Python 3.14.6 · pytest 9.1.1**，`python -V` / `pytest --version` 自跑） |
| 环境 | Windows + PowerShell 5.1、`$env:PYTHONUTF8='1'`、MySQL/Redis 在运行、门禁一次只跑一个 |
| 复审者 | 独立评审（只读；唯一写入 = 本文件 + 一次性探针，探针已删） |

## 结论

**`Approved with Minor`**（0 Critical / 1 Important / 4 Minor / 3 Nit）

- 本轮**四条实质主张全部独立复现成立**：① `tests/` 符号化 **36/36 语义目标正确**、机械断言 `tests/` 里已无指向本服务 openapi 的行号引用；② 三条 N-3 判据**有真实判别力**（我自造 5 个变异/退化，全部在该红的那一维红、且是 `AssertionError`），期望状态码确实现读契约、键缺显式失败；③ `api/ocr.py` 的 docstring 更正**与实测一致**，去 docstring + 归一行号后字节码**逐字相同**；④ R45 的逐字归档**真实**（只有 2 行带行尾空白，`git diff --check` 的 location 行 100% 落在 `evidence/` 下）。六项门禁**逐字复现**。
- 唯一 Important **不是代码/判据**，而是**文档引用卫生**：本轮往 `api/ocr.py`（净 +5 行）与 `test_ocr_degrade.py`（净 +3 行）里插入行，把 `docs/superpowers/**`（含**活台账** `progress.md`）与 `openspec/.../tasks.md` 里**原本正确**的行号引用打过期——而那正是上一轮明文登记的落点（"与 `tests/` 的下一次改动同批"）。本轮既没做、也没重新登记。

---

## 分级结论

### Critical（0）

无。冻结代码与判据无缺陷；`src/` 的唯一改动是 docstring（已用 AST + 字节码证明零可执行语句改动，见 §C.9）。

### Important（1）

#### I-1 本轮新插入的行把 `docs/superpowers/**`（含台账）与 `openspec/` 里原本正确的行号引用打过期；登记的落点在本轮，既未做也未重新登记

**位置（点名）**：

| # | 引用处 | 被引用处 | 542ce22 时是否正确 | 现在 |
|---|---|---|---|---|
| 1 | `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/progress.md:1039` | `tests/api/test_ocr_degrade.py:574` | **正确**（574 逐字 = 它引的那句） | 该句在 **577**，574 是空行 |
| 2 | `.../task-9-report.md:298`、`.../task-9-report.md:745` | 同上 `:574` | 正确 | 同上 |
| 3 | `.../whole-branch-review.md:223` | `api/ocr.py:35-38` | **正确**（35-38 逐字 = 它引的"如实登记的边界"段） | 该段在 **40-43**，且 0870883 已改写该段 |
| 4 | `.../whole-branch-review.md:322`（`:30`、`:116`） | `api/ocr.py:30` / `:116` | 正确（`:116` = `class DocType(StrEnum):`） | 位移 **+5** |
| 5 | `.../re-review-task-5.md:96/:97/:242` | `api/ocr.py:141` / `:160` | 正确（`:141` = `class OcrRequest(BaseModel):`） | 位移 **+5** |
| 6 | `.../task-6-report.md:221/:226`、`.../review-task-6.md:36/:37/:226` | `test_ocr_degrade.py:299-302`、`:507-514`、`:595-602` | 正确（`:299` = `def _error_code(...)`、`:507` = 该段标题） | 位移 **+3** |
| 7 | `openspec/changes/implement-aicore-service/tasks.md:102` | `openapi.yaml:836-839` | 过期（指向 `TaskResult.errorCode`） | 现在 **872-875** |
| 8 | 同上 `:111` | `openapi.yaml:158-159` | 过期（该档 description 现在 **195**） | 现在 **195** |
| 9 | 同上 `:186` / `:203` | `openapi.yaml:353-356` / `:356` | 过期（verdict path 现在 **399** 起） | 现在 **399** |
| 10 | 同上 `:41` | `openapi.yaml:208` | 句意是 `_common` 的码表（`- 5002`），裸写歧义 | 未消歧 |

**命令与原始输出**（位移量，`difflib.SequenceMatcher`，542ce22 → HEAD）：

```
========== services/aicore/src/aicore/api/ocr.py old 325 new 330
  replace: old[30:39] -> new[30:44]  (delta lines +5)
========== services/aicore/tests/api/test_ocr_degrade.py old 901 new 904
  replace: old[345:345] -> new[345:348]  (delta lines +3)
```

**"原本正确、现在错位"的逐字证据**（旧行 / 新行内容比对）：

```
api old 325 new 330
   30 DIFF old| 本接口在 `openapi.yaml` 的 `/aicore/ocr` 响应段声明的是 `'400'`（`BadRequest`），
            new| 本接口在 `openapi.yaml` 的 `/aicore/ocr` 响应段声明**两档**：`'400'`（`BadRequest`——本接口自己声
  116 DIFF old| class DocType(StrEnum):
            new| #: `Literal` 参数），故字符串在注解里被迫重抄一遍。这一行把抄件与 `state.py` 的常量接起来：
  141 DIFF old| class OcrRequest(BaseModel):
            new| MERCHANT_ONBOARDING = "MERCHANT_ONBOARDING"
deg old 901 new 904
  574 DIFF old| 2. 同一账号紧接着提交新任务 ⇒ `202` + 新 `taskId` + 库里确实多一行 `PROCESSING`。
            new| （空行）
```
```
=== test_ocr_degrade.py current 574-577 ===
  574|
  575|    1. 通道 `error` 故障 + `max_retries=0` ⇒ 任务真的 `FAILED(4003)`
  576|       （处理器抛出带 `4003` 的异常 = 该行已被执行器 `mark_failed`）；
  577|    2. 同一账号紧接着提交新任务 ⇒ `202` + 新 `taskId` + 库里确实多一行 `PROCESSING`。
=== search: 库里确实多一行 === [577]
```

**为什么是问题**：这正是本组反复踩的"部分去行号化 / 插入行使引用失效"同类。
上一轮 `progress.md:1647-1649` 明文登记过：「`src/` 之外仍存同类行号引用——`tests/` 约 40+ 处、`openspec/.../tasks.md` **4 处**、`docs/superpowers/**` 历史报告；且 M-2 又插 7 行使它们再位移 +7 ⇒ 下次同步这些引用时**一并符号化**（落点：**与 `tests/` 的下一次改动同批**）」。
本轮**就是**"`tests/` 的下一次改动"（+142 行判据、+5/+3 行 docstring），却只处理了 `tests/`；同时上一轮自己写下的规则是「另有 1 处 `tests/` docstring 因 I-2 新增 17 行而失效，被**同步符号化**（**不修就是自造过期引用**）」（`progress.md:1655`）——按同一把尺子，本轮在 `docs/superpowers/**` 与 `openspec/` 里**自造了一批过期引用**。
另有台账层的事实：`openspec/.../tasks.md` 是 **5** 处（不是上一轮登记的 4 处），且全部仍指向**本服务** openapi。

**建议**：二选一，**MUST NOT 静默**——① 把 `openspec/.../tasks.md` 的 5 处与本轮位移的 `docs/superpowers/**`/台账引用一并符号化（与本轮 ① 同一手法）；② 在 `n3-contract-codes-report.md` §5 里**重新登记**并写清新的落点与位移量（+5 / +3）。推荐 ①，成本很低（纯文档、零行为）。

### Minor（4）

#### M-1 反向对照里两条**恒真**断言，报告却把"挡住一律 4xx 退化"的能力记在它们头上

**位置**：`services/aicore/tests/api/test_ocr_contract.py:993`、`:1004`
**命令与原始输出**（探针，我自跑）：

```
ECHO CHECK: _declared_response_code returns int(key) only -> 400 / 422
```

代码事实：`_declared_response_code`（`:888-904`）的返回是 `return int(key)` ⇒ `declared_400 = 400`、`declared_422 = 422`。
- `:993` `assert declared_400 != declared_422` ⇒ 等价于 `400 != 422`，**不可能失败**；
- `:1004` `assert response.status_code != declared_422` ⇒ 上一条 `:1003` 的 `_assert_response_code(..., declared_400, ...)` 已把 `status_code == 400` 钉死，故本行**也不可能失败**。

**为什么是问题**：报告 §2.1 与 `progress.md:1682` 把"先断言两档**不是同一个键**"写成反向对照的守护力之一（"没有它，'一律 4xx 就算过'的退化也能让前两条绿"）。实测反向对照的守护力**全部**来自逐档 `_assert_response_code`：我自造的三种退化都红在 `:916`/`:921`，**没有一次**红在 `:993`/`:1004`（见 §B.5 原始输出）。本组 R39 已把同类（恒真分支）定为"**必须真修**，不能按普通 Minor 缓期"。
**建议**：把 `:993` 改成对**契约对象**的比对（如 `responses["400"] is not responses["422"]`，或断言两档的 `description`/`$ref` 确有差异）；`:1004` 直接删（`:1003` 已覆盖）。若保留，则报告里 MUST 撤回"它挡住了退化"的说法。

#### M-2 报告 §1.2 唯一的"交叉验证"算式是错的（`:805-811` 位移是 **+62**，不是 +36）

**位置**：`n3-contract-codes-report.md:83-84`
**原文**：「可交叉验证的一例：`:805-811` 与 `openapi.yaml` 现文件 `TaskResult.result.oneOf` 的位置正好相差 +36 = 29+7，属同一轮登记的引用。」
**原始输出**（现文件符号定位）：

```
"symbol                    542ce22   now"
 TaskResult.result.oneOf       867     867   (oneOf: 键所在行)
```
`867 - 805 = 62 ≠ 36`（`811 + 36 = 847` 落在 `TaskResult.required`/`properties`，不是 `oneOf`）。
该引用登记于 `9523943` 时代（1640 行）：那时 `result:` = 805、`oneOf:` 紧随其后 ⇒ 位移恰为 **+62**（`1640 → 1702`）。
**为什么是问题**：这是报告里唯一的算术旁证，也是"位移量各不相同 ⇒ 必须逐条按句意判定"这一方法论的支撑之一；数字错不影响 36/36 的判定结果，但报告的证据链不成立（R41/R32 同类：报告文字也是判据）。
**建议**：把 `+36` 改为 `+62`，或删掉该例（保留"按句意逐条判定、不做算术外推"的方法论即可）。

#### M-3 报告 §1.5 的"机械断言原始输出"在 HEAD 上不可复现，其第③步的判定对象已不存在

**位置**：`n3-contract-codes-report.md:145-177`（§1.5）与 `:119-130`（§1.4 第 4 行）
**我复跑同一断言（HEAD）的原始输出**：

```
=== A3: tests/ 里 openapi.yaml:<num> 命中 ===
  services/aicore/tests/api/test_ocr_degrade.py:347 -> :204  | 同行含_common=False
  services/aicore/tests/unit/test_provider_errors.py:45 -> :208  | 同行含_common=True
  services/aicore/tests/unit/test_provider_guard.py:185 -> :208  | 同行含_common=True
  services/aicore/tests/unit/test_provider_real.py:634 -> :208  | 同行含_common=True
  总命中: 4
```
两处偏差：
1. 行号是 **:347**（报告写 `:345`）——因为 `0870883` 在**同一交付内**后插了 3 行；
2. 该处的 `openapi.yaml:204`/`:208` 现在是 `0870883` **引用的"原文"**（`:347` 逐字「…此处原文是裸的 `openapi.yaml:204`/`:208`，而仓库里有两个 `openapi.yaml`，裸写有歧义。」），**不再是活引用** ⇒ §1.5 第③步"对剩下 1 处现读 `_common` 与本地文件同号行做内容比对"、以及 §1.4 第 4 行的定性（"未写全路径"）都已与 HEAD 不符。

**为什么是问题**：报告与被它描述的文件在**同一个区间**内提交，读者按报告复跑会得到不同的行号与不同的语义（计数仍是 4，这点没变）。同类问题本组记过多次（"报告的证据链也是判据"）。
**建议**：报告随 `0870883` 一并更新：`:345 → :347`；第 4 处定性改为"**已写明确**为 `_common`；此处出现的是被引用的**旧文本**"；断言第③步改成"命中项全部处于 `_common` 语境（同行或紧邻上文）"。

#### M-4 变异自证是一次性探针、未固化 ⇒ 这两条判据今后不在门禁里被反复验证

**位置**：`n3-contract-codes-report.md:336-339`（§5.3，**已如实登记**）
**为什么仍是问题**：按本组口径（R39：判据的判别力必须常驻、自证不能只活一次），这两条 N-3 判据目前只有"真用例"，门禁每次跑的是它们、不是"它们有没有判别力"。**但这不算隐瞒**：工单只要"`N failed` 小结行"证据，报告也把代价与落点写清了。
**建议**：按该文件第 5/6 节既有形态（内存变异 + 阳性对照）固化；若本轮不做，MUST NOT 读成已闭环。

### Nit（3）

#### N-1 `test_ocr_degrade.py:347` 引号内的旧引用会被朴素 grep 当成活引用
`tests/api/test_ocr_degrade.py:347` 逐字含 `openapi.yaml:204`/`:208`，故任何"数一数 `tests/` 里还剩几处"的机械扫描都会把它算进去（我复跑：总命中仍 4）。建议改写成不带 `openapi.yaml:` 字面的写法（如「此处原文是裸写 `:204`/`:208`」），或给扫描器约定"引号内不算引用"。

#### N-2 `test_ocr_pipeline_mysql.py:25` 的新措辞"该 path 响应段"与原目标不符
`tests/integration/test_ocr_pipeline_mysql.py:25` 现写「（`openapi.yaml` 的该 path 响应段；…）」。原 `:363-366` 在登记时代（`d5a5a02`）落在 **verdict path 的声明**（path 键 + `post:` + `tags:` + `summary:`），**不是**它的 `responses:`；而本轮其它地方（`test_ocr_submit.py`、`test_task_poll.py`）把"响应段"严格用于 `responses:`。建议改为「`openapi.yaml` 的该 path（声明）」。

#### N-3 `test_provider_errors.py:46-47` 的裸 `:134`/`:135` 未按同一口径写明确
同一轮里 `test_ocr_degrade.py` 的同类裸写被 `0870883` 写明确为 `_common`；而 `tests/unit/test_provider_errors.py:46-47` 的 `:134`/`:135` 仍靠"上一行写了全路径"消歧。**判定本身成立**（我核过 `_common:134` = 「依赖超时 / 熔断（code=5002）」、`:135` = 「没等到响应 / 等到失败」两档二分；同口径的 `test_provider_guard.py:186`、`test_provider_real.py:635` 亦然）。建议顺手写明确（低优先）。

---

## ① 符号化抽查结论（含"顺带修对"的 4 处判断）

### 方法（不是抽查 8 处，是**全量 36 处**逐条回读）

把 `tests/` 里 40 处 `openapi.yaml:<数字>` 的**每一个原行号**，回读到 `openapi.yaml` 的 **9 个历史版本**，按"该行号在**哪一个版本**上真的指向句意所要的东西"定位登记时代。版本与行数（`git log -- <path>` + 逐版本行数）：

```
2476667 1145 / 7291e82 1147 / b4f8a4a 1383 / 9523943 1640 / 5bc0f0f 1656 /
d5a5a02 1666 / fe85aa1 1695 / e2c3918 1702 / 542ce22 1702
```

符号在各版本的行号（节选，用来算位移）：

```
symbol                    2476667  7291e82  b4f8a4a  9523943  5bc0f0f  d5a5a02  fe85aa1  e2c3918  542ce22   now
DocType.enum                  532      532      538      689      695      705      734      741      741   741
OcrScene.enum                 537      537      543      694      700      710      739      746      746   746
OcrRequest key                539      539      545      696      702      712      741      748      748   748
OcrField key                  551      551      557      708      714      724      753      760      760   760
OcrField.required             553      553      559      710      716      726      755      762      762   762
OcrField.confidence.max       567      567      573      724      730      740      769      776      776   776
OcrResult.required            594      594      600      751      757      767      796      803      803   803
TaskResult key                630      630      636      787      798      808      837      844      844   844
TaskResult.required           632      632      638      789      800      810      839      846      846   846
TaskResult.result.desc        649      649      655      806      820      830      859      866      866   866
TaskResult.errorCode          655      655      661      812      826      836      865      872      872   872
TaskResult.finishedAt         664      664      670      821      835      845      874      881      881   881
VisionMarker key              788      788      794      945      961      971     1000     1007     1007  1007
ConfidenceLevel key           696      696      702      853      867      877      906      913      913   913
verdict path                  273      273      279      347      353      363      392      399      399   399
tasks '404'                   124      124      130      140      146      156      185      192      192   192
ocr '400'                      67       67       73       73       73       83       83       83       83    83
ocr 502 msg                    87       87       93      101      101      111      126      130      130   130
modelMeta                       -        -     1372     1603     1619     1629     1658     1665     1665  1665
```

### 逐条判定（全量 36 处的代表行；36/36 语义目标正确）

| 原引用（542ce22 行号） | 句意要指的东西 | 原行号**真的**指向它的版本 | 位移 | 新符号（现文件行） | 判定 |
|---|---|---|---|---|---|
| `:695` / `:700` | `DocType.enum` / `OcrScene.enum` | `5bc0f0f`（逐字就是两条 enum） | +46 | `openapi.yaml` 的 `DocType`/`OcrScene` 的 `enum`（741/746） | ✅ |
| `:702-713` | `OcrRequest` | `5bc0f0f`（702 = `OcrRequest:`） | +46 | `components.schemas.OcrRequest`（748） | ✅ |
| `:708-726` | `OcrField` | `9523943`（708 = `OcrField:`） | +52 | `OcrField`（760） | ✅ |
| `:723-724` | `OcrField.confidence` 的 min/max | `9523943`（723 `minimum: 0`、724 `maximum: 1`） | +52 | `OcrField.confidence` min/max（775/776） | ✅ |
| `:726-727` | `OcrField.required` | `d5a5a02`（726 = `required: [fieldName, value, confidence]`） | +36 | `OcrField.required`（762） | ✅ |
| `:736-742` | `OcrField.confidence` 的 `maximum: 1` | `d5a5a02`（736 = `confidence:`、740 = `maximum: 1`） | +36 | `OcrField.confidence`（772-778） | ✅ |
| `:767`（`L767`） | `OcrResult.required` | `d5a5a02`（767 = `required: [fields, matchResult]`） | +36 | `OcrResult.required: [fields, matchResult]`（803） | ✅ |
| `:805-811` | `TaskResult.result.oneOf` | `9523943`（805 = `result:`、807 = `oneOf:`） | **+62**（报告写 +36，见 M-2） | `TaskResult.result.oneOf`（867） | ✅ |
| `:830` | `TaskResult.result` 的「PROCESSING 时为空」 | `d5a5a02`（830 = 该 description） | +36 | `TaskResult.result`（866） | ✅ |
| `:836-839` / `:836` | `TaskResult.errorCode` | `d5a5a02`（836 = `errorCode:`） | +36 | `TaskResult.errorCode`（872-875） | ✅ |
| `:845-848` / `:845` | `TaskResult.finishedAt` | `d5a5a02`（845 = `finishedAt:`） | +36 | `TaskResult.finishedAt`（881-885） | ✅ |
| `:808-849` | `components.schemas.TaskResult` | `d5a5a02`（808 = `TaskResult:`） | +36 | `components.schemas.TaskResult`（844-885） | ✅ |
| `:156-157` | `GET /aicore/tasks/{taskId}` 的 `'404'` 档 | `d5a5a02`（156 = `'404':`） | +36 | 该 path 的 `'404'` 档（192-193） | ✅ |
| `:73-74` | `/aicore/ocr` 响应段的 `'400'` | `9523943`/`5bc0f0f`（73 = `'400':`） | +10 | `/aicore/ocr` 响应段 `'400'` 档（83-84） | ✅ |
| `:101` | `/aicore/ocr` `'502'` 档示例的 4003 文案 | `9523943`/`5bc0f0f`（101 逐字 `message: OCR 通道失败，已转人工核验`） | +29 | `'502'` 档示例（130） | ✅ |
| `:363-366` | verdict path（**声明**） | `d5a5a02`（363 = path 键） | +36 | 「该 path 响应段」（措辞偏，见 N-2） | ⚠️ 目标对 / 措辞偏 |
| `:853-857` | `ConfidenceLevel` | `9523943`（853 = `ConfidenceLevel:`） | +60 | `ConfidenceLevel`（913-917） | ✅ |
| `:945-992` | `VisionMarker` | `9523943`（945 = `VisionMarker:`） | +62 | `VisionMarker`（1007 起） | ✅ |
| `:1629-1632` | `modelMeta` | `d5a5a02`（1629 = `modelMeta:`） | +36 | `openapi.yaml` 的 `modelMeta`（1665-1668） | ✅ |

**结论**：**36/36 的新符号与句意相符**；位移量在 **+10 / +29 / +36 / +46 / +52 / +60 / +62** 之间浮动（不是单一常数）——这**印证**了报告"不能按位移反推、必须逐条按句意判定"的方法论（唯一算术旁证见 M-2）。唯一措辞不精确的是 verdict 那处（N-2）。

### `_common` 判定复核（4 处，独立再证一次）

**命令与原始输出**（现读两个 `openapi.yaml` 的同号行）：

```
services/_common/openapi.yaml:204 -> '        - 4003 # 大模型 / 视觉 API 失败'
services/_common/openapi.yaml:208 -> '        - 5002 # 依赖超时 / 熔断'
services/_common/openapi.yaml:134 -> '        依赖超时 / 熔断（code=5002）。'
services/_common/openapi.yaml:135 -> '        与第三方业务失败（4001/4002/4003/4004）严格区分：前者是「没等到响应」，后者是「等到了失败」，'
services/aicore/docs/openapi.yaml:204 -> '                traceId: 3f2a1b9c8d7e6f50'   (tasks path 的 '500' 示例)
services/aicore/docs/openapi.yaml:208 -> '  /aicore/vision/reviews:'                (paths 键)
```

**判定：`_common` 成立，四处全对** ✓
- 3 处**同行写全** `services/_common/openapi.yaml:208`（`test_provider_errors.py:45`、`test_provider_guard.py:185`、`test_provider_real.py:634`），且引文与 `_common:208` 逐字一致；紧随的裸 `:134`/`:135`（`test_provider_errors.py:46-47`）是同一文件的续引，内容也逐字对得上。
- 第 4 处 `test_ocr_degrade.py`（原 `:345`）的 `:204/:208`：`_common` 同号行是两个错误码枚举项，本服务同号行是 `traceId` 与 `/aicore/vision/reviews:` —— 与本句无关 ⇒ 判为 `_common` **成立**；`0870883` 已把它**写明确**（并保留旧文本），这一处因此**比判定前更清晰** ✓

### 机械断言复跑（`tests/` 里是否真的不再有指向本服务 openapi 的行号引用）

三条断言，全部通过：

```
=== A3: tests/ 里 openapi.yaml:<num> 命中 ===  总命中: 4（3 处同行含 _common；第 4 处是 §N-1 的引号内旧文本）
=== A3b: 含 L<num> 行数: 36 ；唯一文档 token == openapi.yaml 的行数: 0
=== L767 出现次数: 0
```

判据口径与报告一致：`openapi.yaml:<数字>` 只剩 4 处、且全部处于 `_common` 语境；`L<数字>` 36 行/39 次命中里，"上下文里**唯一**文档 token 是 `openapi.yaml`"的行数 = **0**（我用严格版判据复跑：`toks == {"openapi.yaml"}`）；`L767` 全仓 `tests/` 命中 **0**。

### 有没有新造的过期引用（A4）

- **`src/`：未发现**。命令：扫 `services/aicore/src/**/*.py` 的 `api[/\\]ocr\.py:\d+` ⇒ 0 命中（`src/` 里其它 `ocr.py:NNN` 都是 `cloud_ocr.py`，与本轮无关）。
- **`tests/`：未发现**。`tests/` 里没有指向 `api/ocr.py:<行号>` 或 `test_ocr_degrade.py:<行号>` 的引用（0 命中）。
- **`openspec/` + `docs/superpowers/**`：有，且是本轮新造的** ⇒ 见 **I-1**（点名 10 类、含台账 `progress.md:1039`）。

---

## ② 三条 N-3 判据的判别力

### 判据本体（`tests/api/test_ocr_contract.py:888-1006`）

- `_declared_response_code(path, method, key)`（`:888`）：`responses = _document()["paths"][path][method.lower()]["responses"]`，`assert key in responses`（**键缺即显式失败**，附实际声明列表），`return int(key)`。
- `_assert_response_code(response, declared_status, expected_code)`（`:907`）：先断 `status_code == declared_status`（`:916`），再断 `body["code"] == expected_code`（`:921`）；**只断这两个稳定量**，不碰 `message`。
- 三条判据：`:936`（非法 `taskId` ⇒ `'400'` + 1003）、`:955`（类型层失败 ⇒ `'422'` + 1002）、`:976`（反向对照：`body={}` ⇒ 400+1001、`docType=NOPE` ⇒ 400+1003）。

### 期望状态码真的现读契约 + 键缺显式失败 ✅

探针原始输出（我自跑）：

```
MISSING-KEY EXPLICIT FAILURE OK: 契约 GET /aicore/tasks/{taskId} **没有声明** '422' 这一档响应：实际声明 ['200', '400', '401', '403', '404']
```

`'400'`/`'422'` 两个键确实是从 `openapi.yaml` 现读的（代码里只出现键名）；对未声明 `'422'` 的 `GET /aicore/tasks/{taskId}` 调用 ⇒ 立刻 `AssertionError`，**没有**退化成"观测到 4xx 就算过" ✓

### 恒真断言 ❌ 两条 ⇒ M-1

### 反向对照能挡住"一律 4xx 就算过" ✅（我自造三种退化，全部在该红的那一维红）

| 退化 | 形态 | 变异生效（独立断言） | 红落点 |
|---|---|---|---|
| C | 业务档一律 4xx：`HTTP_STATUS_BY_ERROR_CODE[1001/1003] = 422` | `HTTP 422 code=1003` | `:916`（状态码）`assert 422 == 400` |
| D | 必填/枚举**交回 pydantic**（最小 app：`docType: DocType` 注解） | `HTTP 422 code=1001` | `:916`（状态码）`assert 422 == 400` |
| E | 1003 档并进 1001（同 400 档内串码） | `HTTP 400 code=1001` | `:921`（业务码）`assert 1001 == 1003` |

（D 用最小 `FastAPI` app + 真 `register_exception_handlers` 复现"交回 pydantic"这一形态：`docType` 注解成枚举后，`body={}` 与 `docType=NOPE` 都被框架渲染成 422 ⇒ 反向对照立刻红。E 在真 app 上用 monkeypatch 复现"两档参数码合并"。）

### 我自己的变异自证（R38 三件套：`N failed` 小结行 + 断言失败 + 明确解释器）

**解释器**：`services\aicore\.venv\Scripts\python.exe`（Python 3.14.6 · pytest 9.1.1）× `$env:PYTHONUTF8='1'`。
**探针**：临时文件 `services/aicore/tests/api/test_zz_reviewer_n3_probe.py`（**从仓库文件系统删除**，`git status --porcelain` 复原为空）；手法与交付者一致——**直接调用**真判据函数（不重抄断言），运行时 monkeypatch，**从不写 `src/`**。

**命令**：`& .\.venv\Scripts\python.exe -m pytest tests/api/test_zz_reviewer_n3_probe.py -v -s -p no:cacheprovider --tb=long`

**原始输出（节选）**：

```
POSITIVE CONTROL OK: 三条判据未变异时均绿
.MUTATION A EFFECTIVE: HTTP 400 code= 1002
FMUTATION B EFFECTIVE: HTTP 400 code= 1002
FDEGRADATION C EFFECTIVE (业务档一律 4xx→422): HTTP 422 code= 1003
FDEGRADATION D EFFECTIVE (必填/枚举交回 pydantic): HTTP 422 code= 1001
FDEGRADATION E EFFECTIVE (1003 档并进 1001): HTTP 400 code= 1001
FMISSING-KEY EXPLICIT FAILURE OK: 契约 GET /aicore/tasks/{taskId} **没有声明** '422' 这一档响应：实际声明 ['200', '400', '401', '403', '404']
.ECHO CHECK: _declared_response_code returns int(key) only -> 400 / 422
tests\api\test_ocr_contract.py:952:                      <- 变异 A：用例已收集、进入真判据
>       assert actual == expected_code, (
E       AssertionError: 业务码应为 1003，实际 1002：{"code":1002,"message":"变异：1003→1002", ...}
E       assert 1002 == 1003
tests\api\test_ocr_contract.py:921: AssertionError        <- 红在**业务码**那一维
tests\api\test_ocr_contract.py:973:                      <- 变异 B
>       assert response.status_code == declared_status, (
E       AssertionError: HTTP 状态码与契约声明不符：契约 422、实际 400——{"code":1002,"message":"参数格式错误", ...}
E       assert 400 == 422
tests\api\test_ocr_contract.py:916: AssertionError        <- 红在**状态码**那一维
tests\api\test_ocr_contract.py:1003:                     <- 退化 C/D
E       AssertionError: HTTP 状态码与契约声明不符：契约 400、实际 422——...
tests\api\test_ocr_contract.py:916: AssertionError
tests\api\test_ocr_contract.py:1003:                     <- 退化 E
E       AssertionError: 业务码应为 1003，实际 1001：...
tests\api\test_ocr_contract.py:921: AssertionError
FAILED tests/api/test_zz_reviewer_n3_probe.py::test_r1_mutation_A_business_code_1003_to_1002
FAILED tests/api/test_zz_reviewer_n3_probe.py::test_r2_mutation_B_status_code_422_to_400
FAILED tests/api/test_zz_reviewer_n3_probe.py::test_r3_degradation_business_rules_land_on_422
FAILED tests/api/test_zz_reviewer_n3_probe.py::test_r4_degradation_rules_handed_back_to_pydantic
FAILED tests/api/test_zz_reviewer_n3_probe.py::test_r5_degradation_enum_code_collapsed_to_1001
========================= 5 failed, 3 passed in 2.32s =========================
```

**三段逐条对照（与交付者的主张一致）**：
- **阳性对照**：`test_r0` **passed**，三条判据未变异时均绿 ⇒ 不是恒红；
- **变异真的生效**：A 由 `assert probe.status_code == 400 and probe.json()["code"] == 1002` 独立钉住（变异前 400/1003）；B 由同一独立断言钉住（变异前 422/1002）；
- **红落点在各自守的那一维**：A 红在 `:921`（业务码，`:916` 状态码那一半没红——400 仍是 400）；B 红在 `:916`（状态码，`:921` 业务码那一半没红——1002 仍是 1002）；两者都是 **`AssertionError`**（`collected` 正常、无 import/collection error）。

⇒ **交付者的变异自证可复现，且其"红落点彼此不同"的主张成立**；我另外补了 3 个退化（C/D/E）证明反向对照**不是**恒真。

### 有没有削弱既有判据 ✅ 没有

- `2667622` 对 `test_ocr_contract.py` 是 **+142 / −2**，且**仅有的 2 条删除行都是模块 docstring 的清单行**：
```
-本文件只验**契约四条**，且每条的期望值都**现读 `docs/openapi.yaml`**：
-   （修复轮 1 / R31 新增）。
```
  ⇒ **没有任何既有断言行被改/删**（既有 20 条一字未动）。
- `test_ocr_degrade.py` 本轮**只改了一段 docstring**（+3 行），判据零改动。
- 收集计数与全绿（自跑）：`test_ocr_contract.py` **23**（20 既有 + 3 新增）、`test_ocr_degrade.py` **7**、两者合跑 **`30 passed in 8.07s`**。
  （附注：题面说 `test_ocr_degrade.py` "原有 10 条"，实测**收集数是 7**——我按 `--collect-only -q` 复核，30 = 23 + 7；"全绿"这一点不受影响。）

---

## ③ 控制者的 docstring 更正

### C.8 更正后的表述是否准确 ✅ 准确

`src/aicore/api/ocr.py`（`0870883`）更正后的表述：**契约与实现两档一致：`400` = 本模块业务路径、`422` = 框架解析/类型层**；并声明"本接口声明的必填与枚举**不出现 422**"这条边界依然成立。
**我自跑的两个观测值**（探针 §B.6 原始输出）：
- 非法 `taskId`（`GET /aicore/tasks/not-a-task-id`）⇒ **HTTP 400 + code=1003**（`MUTATION A` 的变异前基线由阳性对照覆盖；反向对照亦实测 `400 + 1001`/`1003`）✓
- 类型层失败（`POST /aicore/ocr` 带 `"imageKey": 123`）⇒ **HTTP 422 + code=1002**（`MUTATION B` 的变异前基线；变异后才是 400）✓
- 反面：把必填/枚举交回 pydantic（退化 D）⇒ 立刻变成 **422 + 1001**，正是新 docstring 说"不走这一档"的那一类 ✓
⇒ 观测值与新表述**逐条一致**；契约侧 `/aicore/ocr` 的 `'422'` 档 `description`（`openapi.yaml:90-93`）逐字写着同一分工（"**本接口自己声明的必填与枚举不走这一档**"），而 `'400'` 是 `$ref` 到 `_common` 的 `BadRequest` ⇒ "两档一致"成立。

### C.9 独立复现 R53 证据（去 docstring + 归一行号后比字节码）✅ 逐字相同

**方法**：`ast.parse` → 去 Module/Class/Function 的 docstring 节点 → （③）把全部节点的 `lineno/end_lineno/col_offset/end_col_offset` 归一 → `compile(..., "ocr.py", "exec")` → `marshal.dumps` 比字节串。

**原始输出**：

```
================== services/aicore/src/aicore/api/ocr.py
  (a) 原始源码字节码 identical: False
  (b) 去 docstring、行号保留 identical: False
  (c) 去 docstring + 归一行号 identical: True
  (d) 去 docstring 后 AST(无属性) identical: True
  (e) 函数/类名集合 identical: True
================== services/aicore/tests/api/test_ocr_degrade.py
  (a) 原始源码字节码 identical: False
  (b) 去 docstring、行号保留 identical: False
  (c) 去 docstring + 归一行号 identical: True
  (d) 去 docstring 后 AST(无属性) identical: True
  (e) 函数/类名集合 identical: True
```

⇒ **`(c) identical: True`**：`api/ocr.py` 与 `test_ocr_degrade.py` 在 HEAD 与 `542ce22` 之间**零可执行语句改动** ✓
⇒ 控制者"**两次'不等'都是方法错，不是改动错**"的说法**成立**：`(a)` 必然不等（docstring 是常量），`(b)` 必然不等（文件 +5/+3 行使 `co_linetable` 变化）——与我实测的两条 `False` 完全对应；只有 `(c)` 是正确的比较口径。

---

## ④ R45 的实战应用

### `evidence/n3-mutation-probe-output.txt` 是否逐字（含 pytest 原始行尾空白）

```
=== evidence: 行尾空白行 ===
  L20: 'tests\\api\\test_zz_n3_mutation_probe_TEMP2.py:42: '
  L27: 'tests\\api\\test_zz_n3_mutation_probe_TEMP2.py:61: '
```

⇒ 该文件**恰好 2 行**带行尾空白，正是 pytest 的**位置行**（`…:42: ` / `…:61: `），与文件头的"保真说明（未剥除任何行尾空白）"一致 ✓
**报告节选与原件的一致性**：

```
evidence code blocks: 1 report code blocks: 5
report 里以 'collected 3 items' 开头的块数: 1
行数 evidence/report: 21 21
除行尾空白外逐字相同: True
```

⇒ `n3-contract-codes-report.md` 的节选与 `evidence/` 原件**除行尾空白外逐字相同（21 行对 21 行，零 DIFF）** ✓

### `git diff --check 542ce22..55dc868` 的 location 行是否 100% 落在 `evidence/` 下

```
location 行总数: 2
非 location 非空行: 2
--- 按文件分组 ---
2  docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/evidence/n3-mutation-probe-output.txt
--- evidence 之外的 location 行 ---
（无输出）
--- 非 location 行样本 ---
+tests\api\test_zz_n3_mutation_probe_TEMP2.py:42:
+tests\api\test_zz_n3_mutation_probe_TEMP2.py:61:
```

⇒ **2/2 = 100% 落在 `evidence/` 下，evidence 之外为 0** ✓
并且这两条"非 location 行"正是控制者登记的**同一个陷阱**（带 `+` 前缀的**内容行**，形如 `+tests\…py:42:`，容易被误当成文件名/location）——本轮**没有**踩它：报告正文 `n3-contract-codes-report.md` 的 `git diff --check` 命中为 **0**（location 行分组里只有 evidence 那一份文件）。

---

## ⑤ 门禁复现（自己跑；一次只跑一个）

| # | 命令（工作目录 `services/aicore`） | 我跑出的原始末行 | 交付者基线 | 一致 |
|---|---|---|---|---|
| 1 | `& .\.venv\Scripts\python.exe -m pytest` | `1523 passed, 13 skipped, 68 deselected, 8 warnings in 88.46s (0:01:28)` | 1523 / 13 / 68 | ✅ |
| 2 | `… -m pytest -m integration` | `68 passed, 1536 deselected in 36.85s` | 68 passed | ✅ |
| 3 | `… -m pytest tests/api/test_ocr_contract.py tests/api/test_ocr_degrade.py` | `30 passed in 8.07s` | 30 passed | ✅ |
| 3b | `… -m pytest tests/api/test_ocr_contract.py` | `23 passed in 7.13s`（20 既有 + 3 新增） | 23 | ✅ |
| 4 | `… -m ruff check .` | `All checks passed!` | 全过 | ✅ |
| 5 | `… -m mypy --strict src` | `Success: no issues found in 62 source files` | 62 文件 | ✅ |
| 6 | `& .\.venv\Scripts\lint-imports.exe` | `Contracts: 4 kept, 0 broken.` | 4 kept / 0 broken | ✅ |

（3/3b 是两次独立运行；1 与 2 串行执行，未并发。）

---

## 未能验证的项（MUST NOT 读成已验）

1. **`evidence/` 的"逐字性"本身不可复核**：探针文件 `tests/api/test_zz_n3_mutation_probe_TEMP2.py` 已删除，无法重跑**同一命令**做逐字比对。我能证的只有：该文件恰有 2 行 pytest 位置行带行尾空白、报告节选与它**去行尾空白后逐字相同**、`git diff --check` 的 location 行 100% 落在 `evidence/` 下。**我另做了一份等价的自证**（§B.6，`5 failed, 3 passed`）。
2. **`er.md` 的行号引用是否失效**：报告 §5.5 自认未逐条复核；我本轮**未**复核（不在本区间，且是一条独立任务）。
3. **`docs/openapi.apifox.json` 的 drift**：只读确认其存在与报告所述一致（R31 禁手改），未联网/未重生成校验。
4. **`docs/superpowers/**` 里"全部"历史引用的失效状态**：数量大、多为历史快照；I-1 只点名了"**在 542ce22 时正确、被本轮插入行打过期**"的那些（含台账）。更早的位移（如 `re-review-task-5.md` 的 `L114-123`）在 542ce22 时**就已经**偏了，不属本轮自造。
5. **`_common` 其它行号引用**（除 `:134/:135/:204/:208` 之外）未复核。
6. **三条 N-3 判据的"覆盖率"贡献**未单独度量（本区间未改 `pyproject.toml` 阈值，覆盖率门禁不在工单里）。

---

## 只读纪律确认

- 唯一写入的**仓库内**文件 = 本文件（`.superpowers/sdd/2026-09-20-aicore-ocr-k01/re-review-n3.md`，该目录已被 git 忽略）。
- 一次性探针 `services/aicore/tests/api/test_zz_reviewer_n3_probe.py` 已删除；**未** `git add`、**未** commit。
- 复原确认（原始输出）：

```
--- final git status ---
(empty)
git diff --quiet exit: 0
HEAD = 55dc868bfee2e52e18c84a1b1859d2d97f76fd58
```
