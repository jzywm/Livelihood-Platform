# N-3 契约响应码判据 + `tests/` 行号引用符号化 —— 实现者报告

| 项 | 值 |
|---|---|
| 工作树 | `D:\progrom\.worktrees\aicore-architecture` |
| 分支 | `feature/aicore-ocr-k01` |
| 工单 HEAD（开工自查） | `542ce222cef441a299623ae76aa3f8685e4aee8f`（符合） |
| 提交 ① | `3521c133386b5ec422d720dade24c12f793d0094` |
| 提交 ② | `2667622c53a4c5f0ed4cb120752732005f4a241f` |
| 解释器 | `services\aicore\.venv\Scripts\python.exe`（Python 3.14.6，pytest 9.1.1） |
| 环境 | Windows + PowerShell 5.1（无 `pwsh` 可用）；`$env:PYTHONUTF8=1`；MySQL/Redis 在运行 |
| 改动范围 | **只有** `services/aicore/tests/**`（**11 个文件**；`git diff --name-only 542ce22..HEAD` = 11 条，`services/aicore/src`、`services/aicore/docs`、`tasks.md`、`progress.md` 零改动） |

---

## ① `tests/` 里指向本服务 `openapi.yaml` 的行号引用 → 符号引用

### 1.1 起点量化与终态

| 写法 | 起点（`542ce22`） | 终态 | 说明 |
|---|---|---|---|
| `openapi.yaml:<数字>` | **40 处** | **4 处** | 4 处**全部**指向 `services/_common/openapi.yaml`，按工单要求保留不动 |
| `L<数字>` / `L<数字>-<数字>` | **36 行 / 39 次命中** | 36 行 / 39 次 | 只有 1 处曾指向本服务 openapi（`test_task_poll.py` 的 `L767`），已符号化 |

> 与工单给的控制者粗分（`L` 共 34 处）差异说明：我按机械正则 `\bL\d+(-\d+)?\b` 数到 **36 行 39 次命中**，
> 差的 4 处是**缺陷编号 `L2`**（`conftest.py:331`、`test_ocr_contract.py:469`、`test_deps.py:11`、
> `test_ocr_submit.py:8`）——它们不是文档行号，控制者的 34 应是把这 4 处排除后的数。
> 另：`test_provider_guard.py:645` 一行内有 4 次命中（`L317/L260/L316/L316`），故"行数"与"命中次数"不同。

### 1.2 逐条判定表 A：40 处 `openapi.yaml:<数字>`

行号是**开工时（`542ce22`）**的行号（`git show HEAD~1:<路径>` 现读，非手抄）；"判定目标"由**逐条读上下文**得出。

| # | 位置（`services/aicore/` 下） | 原引用 | 判定目标 | 处置 |
|---|---|---|---|---|
| 1 | `tests/api/test_ocr_contract.py:356` | `openapi.yaml:695` / `:700` | 本服务：`DocType.enum` / `OcrScene.enum` | 符号化 |
| 2 | `tests/api/test_ocr_degrade.py:345` | `openapi.yaml:204` / `:208` | **`services/_common/openapi.yaml`** 的码表 | **保留**（见 §1.4） |
| 3 | `tests/api/test_ocr_submit.py:387` | `openapi.yaml:73-74` | 本服务：`/aicore/ocr` 响应段 `'400'` 档 | 符号化 |
| 4 | `tests/api/test_task_poll.py:456` | `openapi.yaml:845` | 本服务：`TaskResult.finishedAt` | 符号化 |
| 5 | `tests/api/test_task_poll.py:506` | `openapi.yaml:830` | 本服务：`TaskResult.result` | 符号化 |
| 6 | `tests/api/test_task_poll.py:627` | `openapi.yaml:830` | 本服务：`TaskResult.result` | 符号化（连带 `:628` 的 `L767`） |
| 7 | `tests/api/test_task_poll.py:659` | `openapi.yaml:836-839` | 本服务：`TaskResult.errorCode` | 符号化 |
| 8 | `tests/api/test_task_poll.py:675` | `openapi.yaml:810` | 本服务：`TaskResult.required` | 符号化 |
| 9 | `tests/api/test_task_poll.py:721` | `openapi.yaml:836` | 本服务：`TaskResult.errorCode` | 符号化 |
| 10 | `tests/api/test_task_poll.py:724` | `openapi.yaml:836-839` | 本服务：`TaskResult.errorCode` | 符号化 |
| 11 | `tests/api/test_task_poll.py:729` | `openapi.yaml:836-839` | 本服务：`TaskResult.errorCode` | 符号化 |
| 12 | `tests/api/test_task_poll.py:743` | `openapi.yaml:836-839` | 本服务：`TaskResult.errorCode` | 符号化 |
| 13 | `tests/api/test_task_poll.py:746` | `openapi.yaml:836` | 本服务：`TaskResult.errorCode` | 符号化 |
| 14 | `tests/api/test_task_poll.py:943` | `openapi.yaml:830` | 本服务：`TaskResult.result` | 符号化 |
| 15 | `tests/api/test_task_poll.py:954` | `openapi.yaml:836` | 本服务：`TaskResult.errorCode` | 符号化 |
| 16 | `tests/api/test_task_poll.py:961` | `openapi.yaml:830` | 本服务：`TaskResult.result` | 符号化 |
| 17 | `tests/api/test_task_poll.py:976` | `openapi.yaml:836-839` | 本服务：`TaskResult.errorCode` | 符号化（连带 `:977` 的裸 `:845-848`） |
| 18 | `tests/api/test_task_poll.py:989` | `openapi.yaml:836-839` | 本服务：`TaskResult.errorCode` | 符号化 |
| 19 | `tests/api/test_task_poll.py:990` | `openapi.yaml:845-848` | 本服务：`TaskResult.finishedAt` | 符号化 |
| 20 | `tests/api/test_task_poll.py:1012` | `openapi.yaml:845-848` | 本服务：`TaskResult.finishedAt` | 符号化 |
| 21 | `tests/api/test_task_poll.py:1023` | `openapi.yaml:156-157` | 本服务：`GET /aicore/tasks/{taskId}` 的 `'404'` 档 | 符号化 |
| 22 | `tests/api/test_task_poll.py:1950` | `openapi.yaml:726-727` | 本服务：`OcrField.required` | 符号化（与上一行合并） |
| 23 | `tests/api/test_task_poll.py:2037` | `openapi.yaml:736-742` | 本服务：`OcrField.confidence`（`maximum: 1`） | 符号化 |
| 24 | `tests/api/test_task_poll.py:2638` | `openapi.yaml:830` | 本服务：`TaskResult.result` | 符号化 |
| 25 | `tests/integration/test_ocr_pipeline_mysql.py:25` | `openapi.yaml:363-366` | 本服务：`/aicore/vision/reviews/{reviewId}/verdict` 响应段 | 符号化 |
| 26 | `tests/unit/test_habit_lineage.py:15` | `openapi.yaml:1629-1632` | 本服务：`/aicore/habit/summarize` 回执的 `modelMeta` | 符号化 |
| 27 | `tests/unit/test_ocr_match.py:374` | `openapi.yaml:702-713` | 本服务：`components.schemas.OcrRequest` | 符号化 |
| 28 | `tests/unit/test_provider_errors.py:45` | `:208`（同行写全 `_common`） | **`_common`** | **保留** |
| 29 | `tests/unit/test_provider_errors.py:98` | `services/aicore/docs/openapi.yaml:101` | 本服务：`/aicore/ocr` 的 `'502'` 档示例 | 符号化 |
| 30 | `tests/unit/test_provider_guard.py:185` | `:208`（同行写全 `_common`） | **`_common`** | **保留** |
| 31 | `tests/unit/test_provider_mock.py:252` | `openapi.yaml:945-992` | 本服务：`VisionMarker` | 符号化 |
| 32 | `tests/unit/test_provider_mock.py:266` | `openapi.yaml:708-726` | 本服务：`OcrField` | 符号化 |
| 33 | `tests/unit/test_provider_mock.py:698` | `openapi.yaml:723-724` | 本服务：`OcrField.confidence` 的 min/max | 符号化 |
| 34 | `tests/unit/test_provider_real.py:634` | `:208`（同行写全 `_common`） | **`_common`** | **保留** |
| 35 | `tests/unit/test_provider_results.py:14` | `openapi.yaml:708-726` | 本服务：`OcrField` | 符号化 |
| 36 | `tests/unit/test_provider_results.py:15` | `openapi.yaml:853-857` | 本服务：`ConfidenceLevel` | 符号化 |
| 37 | `tests/unit/test_provider_results.py:212` | `openapi.yaml:708-726` | 本服务：`OcrField` | 符号化 |
| 38 | `tests/unit/test_task_registry.py:121` | `openapi.yaml:805-811` | 本服务：`TaskResult.result.oneOf` | 符号化 |
| 39 | `tests/unit/test_task_registry.py:422` | `openapi.yaml:805-811` | 本服务：`TaskResult.result.oneOf` | 符号化 |
| 40 | `tests/unit/test_task_repo_lineage.py:584` | `openapi.yaml:808-849` | 本服务：`components.schemas.TaskResult` | 符号化 |

**小计：40 处 → 符号化 36 处，保留 4 处（全部为 `_common`）。**

**目标行号不是靠"旧号 + 位移"反推的**：工单说本轮插入了 29+7 行，但我按 `旧号+36` 试算时
多个引用对不上（例如 `:702-713` 号称 `OcrRequest`，`+36` 落在 `DocType`；`:708-726` 与
`:853-857` 的位移量分别是 +52 与 +60）。这说明这些引用的**登记年代各不相同**，反推不可靠。
故 40 处**一律按句意 + 现文件内容逐条判定**目标符号，不做算术外推。
（可交叉验证的一例：`:805-811` 与 `openapi.yaml` 现文件 `TaskResult.result.oneOf` 的位置
正好相差 +36 = 29+7，属同一轮登记的引用。）

### 1.3 逐条判定表 B：36 行 `L<数字>`

| 位置（`services/aicore/` 下） | 行 | L 引用 | 目标文档 | 处置 |
|---|---|---|---|---|
| `tests/integration/test_runner_redis.py` | 260 / 279 / 316 | `L298` / `L293` / `L346` | `er.md` §6.1（前两条）／**本文件行号**（`L346`，同行写"见 L346 起的断言"） | 保留 |
| `tests/repository/test_repos.py` | 769 | `L294` | `er.md` §6.1 | 保留 |
| `tests/repository/test_task_lease_store.py` | 20 | `L292` | `er.md` §6.1 | 保留 |
| `tests/support/db_sandbox.py` | 26 | `L297` | `er.md` §6.1 | 保留 |
| `tests/api/test_ocr_pipeline.py` | 2078 / 2111 | `L331` | `er.md` §6.1 | 保留 |
| `tests/api/test_ocr_submit.py` | 214 / 552 | `L290` / `L429` | `er.md` §6.1 / §7.1 | 保留 |
| `tests/api/test_task_poll.py` | 721 / 955 | `L294` | `er.md` §6.1 | 保留 |
| `tests/unit/test_habit_lineage.py` | 15 / 20 / 291 | `L331` / `L160` / `L160` | `er.md` §6.1 / §5.3 | 保留 |
| `tests/unit/test_idgen.py` | 190 / 419 | `L244` / `L247` | `er.md` §5.4 | 保留 |
| `tests/unit/test_provider_results.py` | 13 | `L295` | `er.md` §6.1 | 保留 |
| `tests/unit/test_task_registry.py` | 5 / 93 / 379 | `L291` / `L291` / `L291` | `er.md` §6.1 | 保留 |
| `tests/unit/test_cpu_pool.py` | 3 / 5 | `L200-206` / `L206` | `design.md` | 保留 |
| `tests/unit/test_logging.py` | 5 / 111 / 266 / 296 / 1092 | `L1747` ×3 / `L1748` ×2 | PDD §8.5.1 | 保留 |
| `tests/unit/test_provider_guard.py` | 44 / 476 / 626 / 645 | `L260` / `L316` / `L260` / `L317`+`L260`+`L316`×2 | 《高并发架构演进设计》 | 保留 |
| `tests/api/test_deps.py` | 11 | `L2` | **缺陷编号**（"第 2 条补的是 L2 这道断链"），非文档行号 | 保留 |
| `tests/api/test_ocr_contract.py` | 469 | `L2` | 缺陷编号 | 保留 |
| `tests/api/test_ocr_submit.py` | 8 | `L2` | 缺陷编号 | 保留 |
| `tests/conftest.py` | 331 | `L2` | 缺陷编号 | 保留 |
| `tests/api/test_task_poll.py` | （原 `:628`） | ~~`L767`~~ → `OcrResult.required: [fields, matchResult]` | **本服务 `openapi.yaml`** 的 `OcrResult.required` | **符号化**（删去行号，schema 名本身就是符号） |

**判定依据（`L767` 为什么是本服务 openapi）**：该句与同一段里的 `openapi.yaml:830`
同属一句契约论述（"`openapi.yaml` 逐字「PROCESSING 时为空，FAILED 时为空」——反过来说
`SUCCEEDED` 时必须有结果；`OcrResult.required: [fields, matchResult]`（L767）"），
`er.md` §6.1 是 `ai_task` 表结构、不含 `OcrResult` schema；且 `OcrResult.required` 现文件在
`components.schemas.OcrResult`，旧号 `767` 与现位置相差恰好 +36 = 29+7（同一轮登记的引用）。

**`er.md` 的行号引用一律未动**：本组对 `er.md` 的改动全是同行替换、行数未变（仍 586 行），
故其行号引用**未失效**。我未发现失效的 `er.md` 引用；如后续发现，应由控制者裁定，不由本轮猜改。

### 1.4 判为 `_common` 的依据（4 处）

| 处 | 依据 |
|---|---|
| `tests/unit/test_provider_errors.py:45` | **同行写全** `services/_common/openapi.yaml:208`，且引文逐字 `- 5002 # 依赖超时 / 熔断` |
| `tests/unit/test_provider_guard.py:185` | 同行写全 `services/_common/openapi.yaml:208`（"码表"） |
| `tests/unit/test_provider_real.py:634` | 同行写全 `services/_common/openapi.yaml:208`，引文逐字 |
| `tests/api/test_ocr_degrade.py:345` | **未写全路径**，用与上一轮 `guard.py:19` 同一手法判定：该句 `4003` = 「等到了失败」（`:204`）、`5002` = 「没等到响应 / 熔断」（`:208`）；而 `services/_common/openapi.yaml:204` 逐字 `- 4003 # 大模型 / 视觉 API 失败`、`:208` 逐字 `- 5002 # 依赖超时 / 熔断`、`:134/:135` 给出「等到了失败 / 没等到响应」的二分。反观本服务 `docs/openapi.yaml` 同号行是 `traceId: 3f2a1b9c8d7e6f50` 与 `/aicore/vision/reviews:` —— 与本句无关 |

`tests/unit/test_provider_errors.py` 第 46/47 行的裸 `:134` / `:135` 同理是 `_common`
（`_common/openapi.yaml:134` 逐字「依赖超时 / 熔断（code=5002）」、`:135` 逐字给出两档二分），
一并**保留不动**。

### 1.5 机械断言（原始输出）

命令（工作目录 `services/aicore`，解释器 `.\.venv\Scripts\python.exe`）：

```
& .\.venv\Scripts\python.exe <内联脚本：见下>
```

脚本要点：① 扫 `tests/**/*.py` 的 `openapi\.yaml:(\d+(?:-\d+)?)`；② 要求剩余恰为 4 处、
其中 3 处同行含 `_common`；③ 对剩下 1 处**现读** `_common` 与本地文件同号行做内容比对；
④ 扫 `\bL\d+(-\d+)?\b`，要求"上下文里唯一文档 token 是 `openapi.yaml`"的行数为 0，
且 `L767` 已消失。

原始输出：

```
== A. tests/ 里剩余的 openapi.yaml:<num> 引用（应只剩指向 _common 的）==
  tests/api/test_ocr_degrade.py:345  ->  :204
  tests/unit/test_provider_errors.py:45  ->  :208
  tests/unit/test_provider_guard.py:185  ->  :208
  tests/unit/test_provider_real.py:634  ->  :208
== B. 同行写全 _common 路径的 3 处（机械可判）==
  tests/unit/test_provider_errors.py:45  :208  OK（同行含 `_common`）
  tests/unit/test_provider_guard.py:185  :208  OK（同行含 `_common`）
  tests/unit/test_provider_real.py:634  :208  OK（同行含 `_common`）
== C. 未写全路径的 1 处 —— 逐条依内容判定 ==
  tests/api/test_ocr_degrade.py:345  :204
  `4003` = 「等到了失败」（`openapi.yaml:204`），`5002` = 「没等到响应 / 熔断」（`:208`）；
  services/_common/openapi.yaml:204 -> '- 4003 # 大模型 / 视觉 API 失败'
  services/aicore/docs/openapi.yaml:204 -> 'traceId: 3f2a1b9c8d7e6f50'
  services/_common/openapi.yaml:208 -> '- 5002 # 依赖超时 / 熔断'
  services/aicore/docs/openapi.yaml:208 -> '/aicore/vision/reviews:'
  => 该处 :204/:208 解析到 _common 码表（本地文件同号行是 timestamp / paths 键）
  => 判为 _common，保留不动

== D. tests/ 里 L<num> 引用的目标判定 ==
  含 L<num> 的行数 = 36；L<num> 命中次数 = 39
  上下文里唯一文档 token 是 openapi.yaml 的行数 = 0
  L767（原指向本服务 openapi 的 OcrResult.required）在 tests/ 内已消失：OK

ALL ASSERTIONS PASSED
```

**结论**：`tests/` 里**已无指向本服务 `services/aicore/docs/openapi.yaml` 的行号引用**；
剩余的 4 处 `openapi.yaml:<数字>` 全部指向 `services/_common/openapi.yaml`。
该临时探针脚本已删除（`git status --porcelain` 为空）。

---

## ② N-3：两档响应码判据

落在 `services/aicore/tests/api/test_ocr_contract.py` 第 7 节（新文件尾），沿用该文件既有风格
（判据本体抽成函数 + 期望值现读契约 + 不 import 被测对象）。

### 2.1 三条新判据

| 函数 | 行 | 钉的东西 |
|---|---|---|
| `test_declared_400_matches_a_malformed_task_id` | 936 | 非法 `taskId`（`not-a-task-id`）⇒ **契约 `'400'` 档** + `code == 1003` |
| `test_declared_422_matches_a_parse_or_type_level_failure` | 955 | `imageKey` 传数字（类型层失败）⇒ **契约 `'422'` 档** + `code == 1002` |
| `test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422` | 976 | **反向对照**：`body={}` ⇒ `400` + `1001`；`docType=NOPE` ⇒ `400` + `1003`；并把 `'400'`/`'422'` 两档都现读出来先证不是同一个键 |

辅助：`_declared_response_code(path, method, key)`（888，现读契约的档位键，**键不存在即显式失败**）、
`_assert_response_code(response, declared, expected_code)`（907，**判据本体**）、
`_get_task` / `_post_ocr`（两个最薄的发送口）。

> **〔2026-09-22 依复审 Minor（M-1）就地更正——上面表格里的原句保留不删〕**
> 表格第 3 行末的"并把 `'400'`/`'422'` 两档都现读出来**先证不是同一个键**"这句
> **把守护力记错了对象**：为它服务的那两条断言（`:993` `declared_400 != declared_422`、
> `:1004` `status_code != declared_422`）都是**恒真**的——`_declared_response_code()` 返回
> `int(key)`（`'400'`→400、`'422'`→422）故永不相等；后一条又被上一行判据蕴含。两条已删除
> （提交 ①，`test_ocr_contract.py` ±17 行，用例条数不变）。
> **反向对照真正起作用的判别力来自 `_assert_response_code(response, declared_400, …)`**：
> 它把观测到的**状态码**与**业务码同时钉在 `400` 档那一格**，两维各自可红
> （我的退化自证：状态码维红在 `:916`、业务码维红在 `:921`；复审的三种退化 C/D/E 红落点同此）。
> 原始输出见 `evidence/n3-m1-tautology-removal-probe.txt` 与本文第 ⑥ 节。
> 依据：`.superpowers/sdd/2026-09-20-aicore-ocr-k01/re-review-n3.md` §② M-1。

### 2.2 期望值从哪来（逐项）

| 期望量 | 来源 | 是否抄字面量 |
|---|---|---|
| `400` / `422` 两个**状态码** | `_declared_response_code()` **现读** `openapi.yaml` 的 `'400'` / `'422'` 键后返回 `int(key)`；键不存在 ⇒ 显式失败 | **否**（比较的期望值来自文档；代码里出现的只有键名 `'400'`/`'422'`） |
| `code == 1003`（非法 `taskId`） | `service/task/query.py::load_owned_task` 把 `idgen.task_month_of()` 的 `ValueError` 转成 `ParamError(1003)`（枚举或范围非法）；`core/errors.py` 的 `HTTP_STATUS_BY_ERROR_CODE` 把 `1003` 映射到 `400` | 常量（契约档位的语义由现读的 `'400'` 键承担） |
| `code == 1002`（解析/类型层） | `core/errors.py::_validation_error_code`：`string_type` 既不在 `_MISSING_ERROR_TYPES` 也不在 `_RANGE_ERROR_TYPES` ⇒ 落 `PARAM_FORMAT_CODE = 1002` | 常量 |
| `code == 1001` / `1003`（反向对照） | `api/ocr.py::require_image_key` → `PARAM_MISSING_CODE`；`require_doc_type` 的 `DocType(...)` 失败 → `PARAM_VALUE_CODE`（与 `test_ocr_submit.py` 的第 16 条同一实测口径） | 常量 |
| `message` 文案 | **不断言**（易漂，平台默认表一改就红） | — |

### 2.3 为什么样例能落到该档

- ① `GET /aicore/tasks/not-a-task-id`：`api/tasks.py` 的路径参数是**无约束的 `str`**，FastAPI
  不产生校验错误；`load_owned_task` 解不出创建月 ⇒ `ParamError(1003)` ⇒ `400` + `1003`。
- ② `POST /aicore/ocr` 带 `"imageKey": 123`：`OcrRequest.imageKey` 注解是 `str | None`，
  pydantic 发 `string_type` ⇒ **框架校验路径**（`RequestValidationError` → `VALIDATION_HTTP_STATUS`）
  ⇒ `422` + `1002`；它在 `require_image_key` **之前**被拦，故不会串到 400 档。
- 反向对照的两例都命中 `api/ocr.py` 的 `require_*` 业务路径（**在** pydantic 类型校验之后、
  落库之前），所以是 `400`。

### 2.4 未动既有判据

该文件**既有 20 条一条未改**（`git show 2667622 -- services/aicore/tests/api/test_ocr_contract.py`
的 diff 只有：模块 docstring 的两处清单更新、第 7 节新增）。门禁实测 23 passed（20 + 3）。

---

## ③ 变异自证（三段齐全，R38 三件套）

**手法**：临时探针文件 `tests/api/test_zz_n3_mutation_probe_TEMP2.py`（跑完即删），
**直接调用** `test_ocr_contract` 里那两个判据函数（与真用例**逐字同一份表达式**，
不重抄断言），只做两件事：先独立断言"变异真的生效"，再把判据喂进去让它红。

命令与解释器（明确）：

```
cd D:\progrom\.worktrees\aicore-architecture\services\aicore
& .\.venv\Scripts\python.exe -m pytest tests/api/test_zz_n3_mutation_probe_TEMP2.py -v -s -p no:cacheprovider
```

（`platform win32 -- Python 3.14.6, pytest-9.1.1`；`rc=1`）

原始输出：**逐字原件**见 `evidence/n3-mutation-probe-output.txt`（按本组 **R45**，逐字归档的命令输出
**保留 pytest 原始行尾空白**、且必须落在 `evidence/` 下才豁免空白硬闸）；下面是与之一致的**节选**，
**行尾空白已去除**（仅为让本报告通过 `git diff --check`）：

```
collected 3 items
tests\api\test_zz_n3_mutation_probe_TEMP2.py POSITIVE CONTROL OK: 两条判据未变异时均绿
.MUTATION A EFFECTIVE: HTTP 400, code=1002
FMUTATION B EFFECTIVE: HTTP 400, code=1002
_____________ test_probe_1_mutation_1003_to_1002_reds_criterion_1 _____________
tests\api\test_zz_n3_mutation_probe_TEMP2.py:42:
tests\api\test_ocr_contract.py:952: in test_declared_400_matches_a_malformed_task_id
    _assert_response_code(response, declared_400, 1003)
tests\api\test_ocr_contract.py:921: AssertionError
E       AssertionError: 业务码应为 1003，实际 1002：{"code":1002,"message":"变异：1003→1002","data":null,"traceId":"4810ddcfa0326c73","timestamp":"2026-09-22T06:41:30.605042Z"}
E       assert 1002 == 1003
______________ test_probe_2_mutation_422_to_400_reds_criterion_2 ______________
tests\api\test_zz_n3_mutation_probe_TEMP2.py:61:
tests\api\test_ocr_contract.py:973: in test_declared_422_matches_a_parse_or_type_level_failure
    _assert_response_code(response, declared_422, 1002)
tests\api\test_ocr_contract.py:916: AssertionError
E       AssertionError: HTTP 状态码与契约声明不符：契约 422、实际 400——{"code":1002,"message":"参数格式错误","data":null,"traceId":"cb6a298a38fc6b85","timestamp":"2026-09-22T06:41:30.890800Z"}
E       assert 400 == 422
FAILED tests/api/test_zz_n3_mutation_probe_TEMP2.py::test_probe_1_mutation_1003_to_1002_reds_criterion_1
FAILED tests/api/test_zz_n3_mutation_probe_TEMP2.py::test_probe_2_mutation_422_to_400_reds_criterion_2
========================= 2 failed, 1 passed in 0.87s =========================
```

**三段逐条对照**

| 段 | 证据 |
|---|---|
| ② 阳性对照 | `test_probe_0_positive_control` **passed**，打印 `POSITIVE CONTROL OK: 两条判据未变异时均绿` —— 证明两条判据**不是恒红** |
| ① 变异真的生效（独立断言，不经任何判据） | 变异 A：`MUTATION A EFFECTIVE: HTTP 400, code=1002`（变异前 400 / 1003）——探针里由 `assert probe.status_code == 400 and probe.json()["code"] == 1002` 独立钉住；变异 B：`MUTATION B EFFECTIVE: HTTP 400, code=1002`（变异前 422 / 1002）——由 `VALIDATION_HTTP_STATUS == 422` + `probe.status_code == 400` + `code == 1002` 三条独立断言钉住 |
| ③ 红在**该红的那一条**断言上 | 变异 A 红在 `test_ocr_contract.py:921` —— `_assert_response_code` 里的**业务码**断言（`assert 1002 == 1003`），**状态码那一半（:916）没红**（400 仍是 400）；变异 B 红在 `test_ocr_contract.py:916` —— **状态码**断言（`assert 400 == 422`），**业务码那一半（:921）没红**（1002 仍是 1002）。两条判据各自只在自己守的那一维红 |
| 用例**被真正收集** | `collected 3 items` + 小结行 `2 failed, 1 passed in 0.87s` |
| 是**断言失败**而非收集/导入错误 | 报错是 `tests\api\test_ocr_contract.py:921: AssertionError` / `:916: AssertionError`，均可回溯到 `_assert_response_code` 的函数体，无 import/collection error |

**变异形态**：A = 把 `api/tasks.py` 依赖的 `load_owned_task` 换成一个"把 `ParamError(1003)`
改写成 `1002`"的包装（工单建议的形态）；B = 把 `core/errors.py::VALIDATION_HTTP_STATUS`
从 `422` 改成 `400`（工单建议的"改 `status_code`"形态）。两者都是**运行时替换**，
**从未写 `src/` 任何文件**（遵守"MUST NOT 改 `src/`"）。

**清理**：探针文件 `test_zz_n3_mutation_probe_TEMP2.py` 与 `services/aicore/.tmp_proof.py`
（① 的机械断言脚本）**均已删除**；`git status --porcelain` 为空；`glob **/*zz_n3*` 无命中。

---

## ④ 六项门禁原始输出（各跑一次、不并发）

| # | 命令 | 原始输出（末行） | 基线 | 结论 |
|---|---|---|---|---|
| 1 | `.\.venv\Scripts\python.exe -m pytest` | `1523 passed, 13 skipped, 68 deselected, 8 warnings in 87.03s (0:01:27)` | 1520 / 13 / 68 | ✅（+3 = 新增 3 条判据） |
| 2 | `.\.venv\Scripts\python.exe -m pytest -m integration` | `68 passed, 1536 deselected in 39.65s` | 68 passed | ✅ |
| 3 | `.\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_contract.py` | `23 passed in 8.25s` | 20 passed | ✅（20 既有 + 3 新增） |
| 4 | `.\.venv\Scripts\python.exe -m ruff check .` | `All checks passed!` | 全过 | ✅ |
| 5 | `.\.venv\Scripts\python.exe -m mypy --strict src` | `Success: no issues found in 62 source files` | 62 文件 | ✅ |
| 6 | `.\.venv\Scripts\lint-imports.exe` | `Contracts: 4 kept, 0 broken.` | 4 kept / 0 broken | ✅ |

门禁 6 的完整尾部：

```
---------
Contracts
---------

Analyzed 62 files, 124 dependencies.
------------------------------------

api 层不得直接依赖 repository / provider KEPT
service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 ignored import)
repository / provider / port 不得反向依赖 service KEPT
core 不得依赖任何业务层 KEPT

Contracts: 4 kept, 0 broken.
```

**首跑是否见红**：`ruff` 首跑**红过 2 条 E501**，正如工单预警的"显示宽度"类：
`tests/api/test_task_poll.py:659`（106 > 100）与 `tests/unit/test_provider_mock.py:698`（102 > 100）。
我按显示宽度（CJK 记 2 列）重新排版/精简措辞（**未放宽任何判据、未加 noqa**）后再跑，
`All checks passed!` —— §4 表里的数字即修好后的**唯一一次门禁跑**结果。
其余五项首跑即绿。

---

## ⑤ 未做 / 登记项（如实留档，MUST NOT 读成已闭环）

1. **`src/aicore/api/ocr.py` 的模块 docstring 第 2 条已过时，本轮按纪律未改**（MUST NOT 改 `src/`）：
   它逐字写着"本接口在 `openapi.yaml` 的 `/aicore/ocr` 响应段声明的是 `'400'`（`BadRequest`），
   **没有**声明 `422`"。契约在本轮（`fe85aa1`）已**补声明**了 `'422'`，并把"本接口自己声明的
   必填与枚举不走这一档"写进了该档的 `description` —— 即 `src` 的这句话与被指文档已经分叉。
   **建议**：由控制者裁一轮 `src` 文档口径同步（改一行 docstring，零行为变更），
   并可顺手把该条转成"契约声明 `'400'` 与 `'422'` 两档，本接口自己声明的必填/枚举走 `'400'`"。
2. **`docs/openapi.apifox.json` 的 drift 仍在**（R31：MUST NOT 手改）：产物里
   `/aicore/ocr` 的成功码仍是 `200`、responses 仍缺 `202` 与 `422`；`GET /aicore/tasks/{taskId}`
   仍缺 `400`。契约内已在两处就地登记，本轮未动该文件。
3. **变异自证是"一次性探针"，未固化成常驻用例**：按工单要求（"出现 `N failed` 小结行"）
   我用临时探针取证后删除。若控制者希望按本文件第 6 节的既有形态**固化成常驻判别力用例**
   （内存变异 + 阳性对照，每次门禁都跑），那是一条独立的、范围更大的改动，本轮**未做**。
   代价如实说明：这两条判据目前只有"真用例"，没有被门禁反复执行的变异自证。
   - **〔2026-09-22 就地更新：本条已不再是现状——已固化为常驻判别力用例〕** 上面这段原句
     **保留不删**（它记录的是当时一次性探针的形态）。事实以本节为准：新增三条常驻
     `test_..._discriminates` 用例（业务码维 `:1113` / 状态码维 `:1138` / `'422'` 档缺键 `:1167`），
     三条都三段齐全（变异生效独立断言 + 阳性对照 + 红在该红的断言上），每次门禁都跑；
     R38 三件套与六项门禁原始输出见 **§7.2 / §7.3**。本轮**未**改 `src/`。
4. **`L` 引用的 4 处"歧义残留"未动**：`tests/unit/test_provider_guard.py` 的
   `L260` / `L316` / `L317` 指向《高并发架构演进设计》，**该行上下文里没有写文档名**
   （文档名只在该文件第 44 行出现一次）。它们不指向本服务 openapi，故按"指向其他文档的保留不动"
   处理；但严格说它们对读者不够自描述。**登记，不自行扩改。**
5. **`er.md` 的行号引用未逐条复核**：本轮依据"`er.md` 的改动全是同行替换、行数仍 586"
   判定其行号引用未失效，故一处未动（工单要求如此）。我**未**做"逐条打开 `er.md` 核对内容"
   的独立验证——若需要，那是一条独立的核对任务。
6. **报告本身未提交**：工单明确"**两个提交**"，故 `2667622` 之后我未再提交；
   本报告文件（`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/n3-contract-codes-report.md`）
   以**工作区未跟踪文件**形态交付，由控制者决定是否随 `progress.md`/`tasks.md` 一并入库。
   提交后 `git status --porcelain` 的输出即：`?? docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/n3-contract-codes-report.md`。

---

## ⑥ 复审 Minor 的处置（2026-09-22）

**范围**：只处置 `re-review-n3.md` 的 **M-1**（两条恒真断言 + 归因）；`src/`、`tasks.md`、`progress.md` 零改动。
两个提交：① `test(aicore): 去掉反向对照里两条恒真断言（判别力仍来自状态码+业务码同钉 400 档）`、
② `docs(aicore): 更正 N-3 报告的归因与用例计数口径`。

### 6.1 删掉的是哪两条（`:993` / `:1004`）

| 位置（修复前） | 原断言 | 为什么**恒真**（不可能失败） |
|---|---|---|
| `test_ocr_contract.py:993` | `assert declared_400 != declared_422` | `_declared_response_code()` 的返回是 `int(key)` ⇒ 恒为 `400 != 422` |
| `test_ocr_contract.py:1004` | `assert response.status_code != declared_422` | 同循环上一行 `_assert_response_code(..., declared_400, …)` 已把 `status_code == 400` 钉死，本条被蕴含 |

一并删去只为这两条服务的 `declared_422 = _declared_response_code(OCR_PATH, OCR_METHOD, "422")`
（删掉两条断言后它成了未使用局部变量 ⇒ `ruff` **F841**）。**没有替换、也没有新增任何断言**：
本对照的判别力本来就只由 `_assert_response_code` 提供（复审 §B.5 的三种退化 C/D/E 全部红在
`:916`/`:921`，一次都没红在这两条上）——这正是 M-1 要撤回的那种"把功劳记在恒真断言上"。
用例体剩余部分（与修复后真文件逐字一致）：

```python
    declared_400 = _declared_response_code(OCR_PATH, OCR_METHOD, "400")

    cases = (
        ({}, 1001),
        ({"imageKey": IMAGE_KEY, "docType": "NOPE"}, 1003),
    )
    for payload, expected_code in cases:
        _assert_response_code(_post_ocr(api_client, payload), declared_400, expected_code)
```

测试**条数不变**（该文件修复前后都是 23 条收集）；`'422'` 档本身仍由
`test_declared_422_matches_a_parse_or_type_level_failure` 现读契约 `'422'` 键守着。

### 6.2 我自己做的退化自证（复审已做 3 个，本组另做 2 个）

**解释器（明确）**：`services\aicore\.venv\Scripts\python.exe`（platform win32 · Python **3.14.6** · pytest **9.1.1**）；
`$env:PYTHONUTF8='1'`；`rc=1`。**探针**：一次性文件 `tests/api/test_zz_m1_probe_TEMP.py`（取证后**已删除**，
`glob **/*zz_m1*` 无命中、`__pycache__` 里的 `.pyc` 也已删）。**手法**：直接调用**真用例函数**
`test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422`（不重抄断言），只把它的 `api_client`
换成退化体；每个退化**先独立断言退化真的生效**（不经任何判据）。全程运行时构造/`monkeypatch`，**从不写 `src/`**。

| 退化 | 形态（"把本接口自声明的必填/枚举交回 pydantic 路径"及其同族） | 变异生效（独立断言） | **红落点（点名哪一维）** |
|---|---|---|---|
| ① 必填/枚举**交回 pydantic** | 最小 app：`imageKey: str`（必填）+ `docType: DocType`（枚举注解）+ **真的** `register_exception_handlers` ⇒ `{}` 被框架渲染成 `422` | `HTTP 422 code=1001` | `test_ocr_contract.py:**916**`（`_assert_response_code` 的**状态码维**）：`assert 422 == 400` |
| ② `400` 档内枚举码串档（对照维） | 真 app + `monkeypatch.setattr(aicore.api.ocr, "PARAM_VALUE_CODE", 1001)` ⇒ `docType=NOPE` 仍 `400`，但业务码串成 `1001` | `HTTP 400 code=1001` | `test_ocr_contract.py:**921**`（**业务码维**）：`assert 1001 == 1003` |

**原始输出（节选；逐字原件——含 pytest 行尾空白——在 `evidence/n3-m1-tautology-removal-probe.txt`，
R45 口径：`git diff --check` 的 location 行 100% 落在 `evidence/` 下）**：

```
collected 3 items
tests\api\test_zz_m1_probe_TEMP.py POSITIVE CONTROL OK: 反向对照在真 app 上仍绿
.DEGRADATION EFFECTIVE (必填/枚举交回 pydantic): HTTP 422 code=1001
FDEGRADATION EFFECTIVE (枚举码 1003→1001，仍在 400 档): HTTP 400 code=1001
_____ test_probe_1_degradation_required_and_enum_handed_back_to_pydantic ______
tests\api\test_ocr_contract.py:916: in _assert_response_code
    assert response.status_code == declared_status, (
E   AssertionError: HTTP 状态码与契约声明不符：契约 400、实际 422——{"code":1001,"message":"参数缺失",...}
E   assert 422 == 400
____________ test_probe_2_degradation_enum_code_collapsed_to_1001 _____________
tests\api\test_ocr_contract.py:921: in _assert_response_code
    assert actual == expected_code, (
E   AssertionError: 业务码应为 1003，实际 1001：{"code":1001,"message":"docType 取值非法...",...}
E   assert 1001 == 1003
FAILED tests/api/test_zz_m1_probe_TEMP.py::test_probe_1_degradation_required_and_enum_handed_back_to_pydantic
FAILED tests/api/test_zz_m1_probe_TEMP.py::test_probe_2_degradation_enum_code_collapsed_to_1001
========================= 2 failed, 1 passed in 0.68s =========================
```

**R38 三件套逐条**：

| 段 | 证据 |
|---|---|
| 用例**被真正收集** | `collected 3 items` + 小结行 `2 failed, 1 passed in 0.68s` |
| 是**断言失败**而非收集/导入错误 | 两处报错都是 `tests\api\test_ocr_contract.py:916: AssertionError` / `:921: AssertionError`（回溯进真判据函数体），无 import/collection error |
| 解释器明确 | `services\aicore\.venv\Scripts\python.exe`（Python 3.14.6 / pytest 9.1.1），`rc=1` |

⇒ **删掉两条恒真断言之后，反向对照照样能判红，且两维各自红在该红的那一条**：交回 pydantic 红在**状态码维**
（`400` vs `422`），档内串码红在**业务码维**（`1003` vs `1001`）；阳性对照在真 app 上仍绿（不是恒红）。

### 6.3 用例计数口径以实测为准更正

- **实测（本机、本轮七项门禁）**：`tests/api/test_ocr_contract.py` **23**、`tests/api/test_ocr_degrade.py` **7**；
  两者合跑 **`30 passed`**。本报告 §2.4 / §4 记的 contract **23 passed**（20 既有 + 3 新增）不变。
- 题面里"`test_ocr_degrade.py` **原有 10 条**"这一错口径出自**派单工单**（不是本报告：本报告此前逐行核过，
  **没有**写过 degrade 的条数），已由控制者提交 `36021cf` 在 `progress.md:1744-1745` 就地更正为"实测 7 条、
  23 + 7 = 30"。此处按实测**补记**，免得同类口径再被读错：**degrade = 7、contract + degrade = 30**。

### 6.4 本轮七项门禁原始输出（各跑一次、不并发）

| # | 命令（cwd `services/aicore`） | 原始输出（末行） | 会话基线 | 结论 |
|---|---|---|---|---|
| 1 | `.\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_contract.py` | `23 passed in 7.80s` | 23 | ✅ `rc=0` |
| 2 | `.\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_degrade.py` | `7 passed in 0.30s` | 7 | ✅ `rc=0` |
| 3 | `.\.venv\Scripts\python.exe -m pytest` | `1523 passed, 13 skipped, 68 deselected, 8 warnings in 80.94s (0:01:20)` | 1523 / 13 / 68 | ✅ `rc=0` |
| 4 | `.\.venv\Scripts\python.exe -m pytest -m integration` | `68 passed, 1536 deselected in 37.23s` | 68 passed | ✅ `rc=0` |
| 5 | `.\.venv\Scripts\python.exe -m ruff check .` | `All checks passed!` | 全过 | ✅ `rc=0` |
| 6 | `.\.venv\Scripts\python.exe -m mypy --strict src` | `Success: no issues found in 62 source files` | 62 文件 | ✅ `rc=0` |
| 7 | `.\.venv\Scripts\lint-imports.exe` | `Analyzed 62 files, 124 dependencies.` / `Contracts: 4 kept, 0 broken.` | 4 kept / 0 broken | ✅ `rc=0` |

### 6.5 顺带登记（不改原句）

- §5 第 6 条"**报告本身未提交**…以工作区未跟踪文件形态交付"**已过时**：本报告自 `55dc868` 起已入库，
  本轮 ② 号提交又在其上追加本节；原句保留，事实以本节为准。
- 本轮**未**处置 M-2（§1.2 的 `+36` 算术）与 M-3~M-5 等其它 Minor：不在本工单范围内，仍由控制者裁。

---

## ⑦ 第二轮收尾：M-1 残留判据 + 把变异自证固化成常驻用例（2026-09-22）

- **HEAD 自查**：开工 `git rev-parse HEAD` = `0b0db28ab082fdd0ba60debcceb28531ebb96fd1`（与工单一致）；
  提交 ① = `4c31fe7`（`test(aicore): 补契约两档对象级不同一判据 + 把 N-3 的变异自证固化为常驻判别力用例`）；
  提交 ② = 本报告所在的那一次 `docs(aicore)` 提交（**未** `--amend`、**未** push、**未**切分支）。
- **改动面**：`services/aicore/tests/api/test_ocr_contract.py`（提交 ①，`1 file changed, 188 insertions(+), 6 deletions(-)`）
  与本报告（提交 ②）。`src/`、`tasks.md`、`progress.md` **零改动**；临时探针已删除（§7.4）。
- **解释器**：`services\aicore\.venv\Scripts\python.exe`（platform win32 · Python **3.14.6** · pytest **9.1.1**）；
  `$env:PYTHONUTF8='1'`；门禁**一次只跑一个、不并发**。

### 7.1 补上的判据：契约两档**对象级不同一**（M-1 残留 m-1）

| 函数 | 行 | 守什么 | 红在哪一维 |
|---|---|---|---|
| `_assert_the_two_tiers_are_two_declarations(document)` | 1038 | **判据本体**：`'400'` 与 `'422'` 在解析后的文档里 MUST 是**不同对象**（`is not`）；两键存在性仍复用 `_declared_response_code` | `:1052` 的 `is not` 断言 |
| `test_the_two_declared_tiers_are_two_distinct_declarations` | 1075 | 真 `openapi.yaml` 上该判据绿（接上真文档） | —（真文档实测绿） |
| `test_the_two_tiers_comparison_discriminates` | 1086 | 自证：YAML 锚点/别名把 `'422'` 并进 `'400'` ⇒ 必红（**两个**变异体：真 YAML 文本 + 真契约的内存副本） | `:1052` 的对象不同一维 |

**为什么这值得守**：反向对照（"本接口自声明的必填/枚举走 `'400'` 档、MUST NOT 落到 `'422'` 档"）
默认两档是**两份独立的声明**。YAML 的锚点/别名（`&x` / `*x`）会让两个键解析成**同一个 Python 对象**
（PyYAML 对别名**不做深拷贝**），此时"两档"在文档里只剩一份，反向对照的语义塌成一句空话——
而**键存在性判据完全看不出来**（键还在、`int(key)` 仍是 400/422），被删掉的
`declared_400 != declared_422` 比的是 `int`，同样发现不了。故 `is not` 在这里是**可失败的**判据
（§7.2 的变异 1/2 实测），不是形式比较。

**为此做的一处最小重构（判据本体可注入文档）**：新增 `_declared_responses(document, path, method)`
（`:890`），并给 `_declared_response_code(...)` 加只读口子 `document: dict[str, Any] | None = None`
（`:904`，缺省即现读文件）——**三个真用例的调用一字未改**。

**行号漂移登记**（本报告前面的旧行号仍保留、不追改，事实以本节为准）：`§2.1` 表里的
`936 / 955 / 976` 现为 `953 / 972 / 993`；`§6.1`/§③ 引用的 `:916`（状态码维）现为 `:933`、
`:921`（业务码维）现为 `:938`、`_declared_response_code` 的缺键断言现为 `:917`。
（`test_ocr_contract.py` 的模块 docstring 同步为"自证在第 5、6、8 节"。）

### 7.2 把三条一次性变异自证固化成常驻用例（原 §⑤ 第 3 条）

新增三条常驻自证（形态照本文件既有的 `test_..._discriminates`：判据本体抽成唯一一份函数 +
变异打在运行期 + 阳性对照）：

| 常驻用例 | 行 | 变异形态（**未写 `src/`、未改 `.env`**） | 红落点（点名哪一维） |
|---|---|---|---|
| `test_reverse_control_discriminates_on_the_business_code_dimension` | 1113 | `monkeypatch.setattr(aicore.api.ocr, "PARAM_VALUE_CODE", 1001)`（`1003` → `1001`，**档位仍 400**） | `:938` **业务码维** `assert 1001 == 1003`（`:933` 状态码维**没红**） |
| `test_reverse_control_discriminates_on_the_status_code_dimension` | 1138 | `monkeypatch` 把 `HTTP_STATUS_BY_ERROR_CODE[1001]` 改成 `422`（必填仍走 `ParamError(1001)` 业务路径，档位串到 422） | `:933` **状态码维** `assert 422 == 400`（**未走到** `:938`） |
| `test_dropping_the_declared_422_tier_fails_explicitly` | 1167 | 内存文档里 `del responses["422"]`（真用例 `test_declared_422_...` 作阳性对照） | `:917` `_declared_response_code` 的**缺键显式失败**（`没有声明` 那半句） |

三条都**三段齐全**：① 独立断言"变异真的生效"（不经任何判据，直接看原始响应 / 原始文档）；
② 阳性对照（变异前真 app / 真文档上判据绿）；③ 红在该红的那一条断言上（`pytest.raises(..., match=...)`
把落点钉在那一句消息上）。三条用的都是**真用例函数本身**（`_reverse_control` = 反向对照那条真用例，
`:1072` 的别名），不重抄断言。

#### R38 三件套（原始输出）

**探针**：一次性文件 `tests/api/test_zz_k01_probe_TEMP.py`（取证后**已删除**，见 §7.4）。它把上面各条
**去掉 `pytest.raises` 外壳**重放一遍——常驻用例内部被 `pytest.raises` 捕获掉的红，在这里变成
**真正的用例失败**，从而给出 `N failed` 小结行与"红在哪一行断言上"的原始回溯。手法与 §6.2 一致。

命令（cwd `services/aicore`）：

```
.\.venv\Scripts\python.exe -m pytest tests/api/test_zz_k01_probe_TEMP.py -v -s -p no:cacheprovider --tb=short
```

（a）变异生效 + 阳性对照（探针的 `print` 行，**逐字**；JSON 日志行与 pytest 进度字符已剔除）：

```
POSITIVE CONTROL OK: 对象不同一判据绿、反向对照绿、'422' 档现读 = 422
MUTATION 1 EFFECTIVE: YAML 别名把 '422' 与 '400' 解析成同一个对象
MUTATION 2 EFFECTIVE: 真契约的内存副本里 '422' 已被并进 '400'
MUTATION 3 EFFECTIVE: HTTP 400 code=1001
MUTATION 4 EFFECTIVE: HTTP 422 code=1001
MUTATION 5 EFFECTIVE: 内存文档里 '422' 键已被删除
```

（b）FAILURES 与小结行（**逐字**；`Captured log` 块以显式 `（Captured log 已省略）` 代替）：

```
collected 6 items

================================== FAILURES ===================================
_______ test_probe_1_aliased_tiers_yaml_reds_the_object_identity_judge ________
tests\api\test_zz_k01_probe_TEMP.py:44: in test_probe_1_aliased_tiers_yaml_reds_the_object_identity_judge
    _assert_the_two_tiers_are_two_declarations(anchored)
tests\api\test_ocr_contract.py:1052: in _assert_the_two_tiers_are_two_declarations
    assert responses["400"] is not responses["422"], (
E   AssertionError: 契约 POST /aicore/ocr 的 '400' 与 '422' 是**同一份对象**：YAML 锚点/别名（`&x` / `*x`）会让两个键指向同一段声明，两档只剩一份，反向对照所依赖的「两档各自独立声明」这一前提已经不成立
E   assert {'description': "参数异常（本段被 '422' 用别名共用）"} is not {'description': "参数异常（本段被 '422' 用别名共用）"}
________ test_probe_2_aliased_tiers_in_the_real_document_red_the_judge ________
tests\api\test_zz_k01_probe_TEMP.py:54: in test_probe_2_aliased_tiers_in_the_real_document_red_the_judge
    _assert_the_two_tiers_are_two_declarations(spec)
tests\api\test_ocr_contract.py:1052: in _assert_the_two_tiers_are_two_declarations
    assert responses["400"] is not responses["422"], (
E   AssertionError: 契约 POST /aicore/ocr 的 '400' 与 '422' 是**同一份对象**：YAML 锚点/别名（`&x` / `*x`）会让两个键指向同一段声明，两档只剩一份，反向对照所依赖的「两档各自独立声明」这一前提已经不成立
E   assert {'$ref': '../../_common/openapi.yaml#/components/responses/BadRequest'} is not {'$ref': '../../_common/openapi.yaml#/components/responses/BadRequest'}
____ test_probe_3_business_code_mutation_reds_the_business_code_assertion _____
tests\api\test_zz_k01_probe_TEMP.py:64: in test_probe_3_business_code_mutation_reds_the_business_code_assertion
    reverse_control(api_client)
tests\api\test_ocr_contract.py:1025: in test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422
    _assert_response_code(_post_ocr(api_client, payload), declared_400, expected_code)
tests\api\test_ocr_contract.py:938: in _assert_response_code
    assert actual == expected_code, (
E   AssertionError: 业务码应为 1003，实际 1001：{"code":1001,"message":"docType 取值非法：只能是 ['BUSINESS_LICENSE', 'PERMIT', 'INSPECTION_REPORT'] 之一","data":null,"traceId":"117709f478ef3560","timestamp":"2026-09-22T09:32:23.499148Z"}
E   assert 1001 == 1003
（Captured log 已省略）
_____ test_probe_4_status_mapping_mutation_reds_the_status_code_assertion _____
tests\api\test_zz_k01_probe_TEMP.py:76: in test_probe_4_status_mapping_mutation_reds_the_status_code_assertion
    reverse_control(api_client)
tests\api\test_ocr_contract.py:1025: in test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422
    _assert_response_code(_post_ocr(api_client, payload), declared_400, expected_code)
tests\api\test_ocr_contract.py:933: in _assert_response_code
    assert response.status_code == declared_status, (
E   AssertionError: HTTP 状态码与契约声明不符：契约 400、实际 422——{"code":1001,"message":"缺少必填字段 imageKey（证照图像 OSS 对象键）","data":null,"traceId":"9739c4f0d5c870b7","timestamp":"2026-09-22T09:32:23.662412Z"}
E   assert 422 == 400
E    +  where 422 = <Response [422 Unprocessable Entity]>.status_code
（Captured log 已省略）
__________ test_probe_5_missing_422_key_reds_the_existence_assertion __________
tests\api\test_zz_k01_probe_TEMP.py:85: in test_probe_5_missing_422_key_reds_the_existence_assertion
    _declared_response_code(OCR_PATH, OCR_METHOD, "422", document=spec)
tests\api\test_ocr_contract.py:917: in _declared_response_code
    assert key in responses, (
E   AssertionError: 契约 POST /aicore/ocr **没有声明** '422' 这一档响应：实际声明 ['202', '400', '401', '403', '429', '500', '502', '504']——档位不存在时本判据 MUST 显式失败，MUST NOT 退化成「观测到 4xx 就算过」
=========================== short test summary info ===========================
FAILED tests/api/test_zz_k01_probe_TEMP.py::test_probe_1_aliased_tiers_yaml_reds_the_object_identity_judge
FAILED tests/api/test_zz_k01_probe_TEMP.py::test_probe_2_aliased_tiers_in_the_real_document_red_the_judge
FAILED tests/api/test_zz_k01_probe_TEMP.py::test_probe_3_business_code_mutation_reds_the_business_code_assertion
FAILED tests/api/test_zz_k01_probe_TEMP.py::test_probe_4_status_mapping_mutation_reds_the_status_code_assertion
FAILED tests/api/test_zz_k01_probe_TEMP.py::test_probe_5_missing_422_key_reds_the_existence_assertion
========================= 5 failed, 1 passed in 1.24s =========================
```

**R38 三件套逐条**：

| 段 | 证据 |
|---|---|
| 用例**被真正收集** | `collected 6 items` ＋ 小结行 `5 failed, 1 passed in 1.24s`（**阳性对照那一条是绿的**，证明各判据不是恒红） |
| 是**断言失败**而非收集/导入错误 | 五处回溯全部落在 `tests\api\test_ocr_contract.py` 的 `AssertionError`：`:1052` / `:1052` / `:938` / `:933` / `:917`；无 import / collection error（`collected 6 items` 本身即证 import 成功） |
| **明确解释器** | `services\aicore\.venv\Scripts\python.exe`（Python 3.14.6 / pytest 9.1.1），`rc=1` |

**各维度的"只红该红的那一条"**：变异 3 红在 `:938`（业务码），状态码那一半 `:933` 未红；
变异 4 红在 `:933`（状态码），业务码那一半 `:938` 未走到；变异 1/2 红在 `:1052`（对象不同一），
键存在性那一半（`:917`）未红；变异 5 红在 `:917`（缺键显式失败）。
**常驻形态下**同一份判据由 `pytest.raises(..., match=…)` 捕获 ⇒ 门禁里这三条是**绿的**
（`tests/api/test_ocr_contract.py`：`collected 28 items` / `28 passed`，= 原 23 + 新 5）。

### 7.3 六项门禁原始输出（各跑一次、不并发）

| # | 命令（cwd `services/aicore`） | 原始输出（末行） | 会话基线 | rc |
|---|---|---|---|---|
| 1 | `.\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_contract.py` | `28 passed in 12.20s` | 23 | ✅ `rc=0` |
| 2 | `.\.venv\Scripts\python.exe -m pytest`（默认段 `-q -m "not integration"`） | `1528 passed, 13 skipped, 68 deselected, 8 warnings in 101.24s (0:01:41)` | 1523 / 13 / 68 | ✅ `rc=0` |
| 3 | `.\.venv\Scripts\python.exe -m pytest -m integration` | `68 passed, 1541 deselected in 40.76s` | 68 passed | ✅ `rc=0` |
| 4 | `.\.venv\Scripts\python.exe -m ruff check .` | `All checks passed!` | 全过 | ✅ `rc=0` |
| 5 | `.\.venv\Scripts\python.exe -m mypy --strict src` | `Success: no issues found in 62 source files` | 62 文件 | ✅ `rc=0` |
| 6 | `.\.venv\Scripts\lint-imports.exe` | `Analyzed 62 files, 124 dependencies.` / `Contracts: 4 kept, 0 broken.` | 4 kept / 0 broken | ✅ `rc=0` |
| 附 | `.\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_degrade.py` | `7 passed in 0.31s` | 7 | ✅ `rc=0` |

- 计数口径：`28 = 23 + 5`（新增 5 条：1 条判据 + 4 条自证）；`1528 = 1523 + 5`；
  集成段 deselected 由 `1536` 变 `1541`（同为 +5，新增用例均非 integration）；`ruff` / `mypy` / `lint-imports`
  三项与基线逐字一致。
- **首跑是否见红**：本轮 `ruff` 首跑红 2 条 `E501`（我新写的注释行与一行断言，同工单预警的"显示宽度"类），
  按显示宽度重排后 `All checks passed!`；表里的数字即修好后的**唯一一次门禁跑**结果（**未**加任何 `noqa`、
  **未**放宽任何判据）。另：`RUF002`（全角斜杠等）本轮零命中。

### 7.4 复核纪律与未做 / 登记项

1. **探针残留**：`tests/api/test_zz_k01_probe_TEMP.py` 与其 `__pycache__` 里的 `.pyc` **均已删除**
   （`Get-ChildItem -Filter *zz_k01*` 在 `tests/` 下**无命中**）；提交前后 `git status --porcelain`
   只出现预期的那一个受控文件（`M services/aicore/tests/api/test_ocr_contract.py`，随后入库）。
2. **常驻自证的注入点限制（如实登记）**：`'422'` 档缺键那条变异**只能**喂给 `_declared_response_code`
   本身——真用例 `test_declared_422_...` 现读的是**文件**、没有文档形参，故"该真用例在缺键文档下也红"
   这一层**没有**机械取证（本轮为避免改既有用例签名而未做）。判据本体是同一个函数、同一处断言，
   注入的文档正是它读的那份文档。
3. **`$ref` 形态不在本判据覆盖内（登记）**：`yaml.safe_load` 不解析 `$ref`，两份逐字相同但各自写的
   `$ref` 仍是**不同对象** ⇒ 若有人把 `'422'` 写成与 `'400'` 逐字相同的 `$ref`（而非用锚点），
   本判据**不会红**。工单要守的是锚点/别名这一形态，未扩到"语义等价"（那需要解析 `$ref`，属另一件事）。
4. **仍未动的既有登记**：§⑤ 第 1 条（`src/aicore/api/ocr.py` docstring 第 2 条已过时）与第 2 条
   （`docs/openapi.apifox.json` 的 drift）本轮**仍未动**——前者 MUST NOT 改 `src/`、后者产物 MUST NOT 手改。
5. **控制者所有的文件零改动**：`tasks.md` / `progress.md` **本轮未写一字**（本轮用例清单与门禁数字
   只落在本报告 §7），由控制者决定是否落账。
6. **其它 Minor 未处置**：M-2（§1.2 的 `+36` 算术）与 M-3~M-5 不在本工单范围内，未重新判定。
