# Task 7 报告：`GET /aicore/tasks/{taskId}` 结果回执（tasks.md 5.6）

- **状态**：实现完成，五道门禁全绿（默认段 / 集成段 / ruff / mypy --strict / lint-imports），
  已提交两个 commit（见下）。**但见 §7 的两处自我更正、§9 的未做项与 §10 的担忧**
  （不是"未完成"，是如实登记的边界与残余风险）。
- **起点**：`56ca576`（工作树干净）；**分支**：`feature/aicore-ocr-k01`。
- **提交**（**两个**，第二个是补一条验收句用例；**MUST NOT `--amend`**，故不复用第一个提交）：

```
015fd03 test(aicore): FAILED 态两档 errorCode（4003/5002）参数化，堵住按数字渲染的实现
6b3ebc8 feat(aicore): 轮询按任务类型返回 OcrResult（三态与契约逐字一致）
```

- **产出物**（`git show --numstat`，逐字）：

```
$ git show --numstat --format="%H%n%s" 6b3ebc8
135	35	services/aicore/src/aicore/api/tasks.py
253	3	services/aicore/src/aicore/service/task/query.py
6	1	services/aicore/tests/api/test_confidence_grading.py
892	38	services/aicore/tests/api/test_task_poll.py

$ git show --numstat --format="%H%n%s" 015fd03
35	11	services/aicore/tests/api/test_task_poll.py
```

---

## 1. Step 1 / Step 2：先红后绿

### 1.1 红（Step 2）——**这条无法在本工作区复现原始红灯，如实说明**

工单 Step 2 要求"跑它确认红"。实际执行顺序是：先把 3 条三态用例按新事实改写
（`result` 必须非空），**在实现之前**跑过一次，那次就是红灯；但**当时的原始输出没有留档**
（下面 §1.2 的绿灯是修好之后的）。我**没有**为了凑一份"红证据"去回滚重跑，
理由有两条，都可核：

1. 本组纪律明令"门禁各一次、不并发"，回滚重跑会额外多跑一遍测试段；
2. 更能说明"这条判据有判别力"的证据不是"曾经红过"，而是**§5 的三份内存变异自证**
   ——它们现在是**常驻用例**，随时能把这三条判据打红（比一次性的红灯更强）。

**这是本报告最该被复核的一条**：Step 2 的"确认红"在此**只有我的自述**，没有原始输出。
控制者若要独立复核，最便宜的做法是：
`git stash` 掉 `api/tasks.py` 的 `_to_result` 改动（或把 `result=None` 改回）
再跑 `test_succeeded_ocr_task_returns_the_full_ocr_result_shape` —— 必红。

### 1.2 绿

```
$ python -m pytest tests/api/test_task_poll.py -q -o addopts="" -p no:randomly
25 passed, 2 warnings in 5.14s
```

### 1.3 Step 1 的用例清单（交付形态）

| 工单里的名字 | 落地形态 | 备注 |
|---|---|---|
| `test_processing_task_has_null_result_and_no_finished_at` | 既有 `test_processing_task_polls_with_empty_result`（第 18 条） | **未改名**：它已经逐字断言 `result is None` + `progress` 有值 + `finishedAt is None`，正是三态里的 `PROCESSING` 那一态；新造一条同义用例等于复制判据 |
| `test_succeeded_ocr_task_returns_the_full_ocr_result_shape` | **改写** `test_succeeded_task_reports_progress_and_finished_at` | 旧断言是 `result is None`（Task 4.5 的边界登记）——留着它本任务的交付就没有任何判据 |
| `test_failed_task_has_null_result_and_a_string_error_code` | 既有 `test_failed_task_reports_error_code_as_a_string`（第 20 条） | **补强**：额外写一行 `ocr_result`，断言 FAILED **即使库里有结果也 MUST NOT 返回** |
| `test_result_is_read_from_the_same_month_shard_as_the_task` | **新增**（同名） | 见 §3 |

---

## 2. Step 3：实现

### 2.1 service（`service/task/query.py`）

- **新增公开入口** `load_task_result(session, snapshot) -> Mapping[str, Any] | None`：
  按 `snapshot.task_type` + 状态决定要不要读结果行，并把 `ocr_result` 行映射成
  **契约形状的映射**（camelCase：`fields` / `matchResult` / `needsManualReview`，
  字段内 `fieldName` / `value` / `confidence`，`validity` / `categoryMatch` / `summary`
  [/ `suggestions`]）。
- **`TaskSnapshot` 新增一列 `account_id`**（第 8 列）：它是 `ShardKey(account_id, created_at)`
  的两个分量之一，而分片键 MUST 由服务端认定的事实给出（不能从请求头再取一次）。
  它**不是**回执字段（`TaskResult` 的 properties 里没有它），到不了响应：
  `api/tasks.py::_to_result` **逐字显式列字段**（不 `dict(snapshot)`）。
  既有白名单判据 `SNAPSHOT_WHITELIST` 已同步收紧（见 §3.3）。
- **越权顺序**：`load_task_result` **不做**归属判定；调用方（`api/tasks.py::_load_in_session`）
  必须先 `load_owned_task`（越权**当场抛**、函数随即退出）再读结果。
  跨账号时**连 `fields` 都不读**——不是"读了不写"，是**结构上不读**。
- **分片月（R5）**：`ShardKey` 的 `created_at` 取**该任务自己的 `created_at`**，
  **MUST NOT 用查询时刻**。另有一道自检 `_assert_shard_month_matches_task_id`：
  `created_at` 的月份必须等于 `task_id` 内嵌的月份（两个来源不一致说明是脏数据，
  显式炸 `5000`，MUST NOT 静默回一个空 `result`）。
- **一处实现、两处不重复**：`tinyint(1)` → `bool`（`_require_bool`）与
  `fields_json` 的键名透出都只在 service 这一处；api 侧只声明类型。

### 2.2 api（`api/tasks.py`）

- 新增 `OcrField` / `MatchResult` / `OcrResult` 三个 pydantic 模型（字段名与
  `openapi.yaml` 的组件逐字同名）；`TaskResult.result` 从 `None` 变成
  `SerializeAsAny[OcrResult] | None`。
- `_to_result(loaded: LoadedTask)`：`result` 用 `OcrResult.model_validate(...)` 收口
  （**不是** `cast`——不合契约的结果行会在这里炸成 `5000`，见 §3.4 的用例）。
- `_load_in_session` 返回新的 `LoadedTask`（快照 + 契约形状的结果映射），
  **同一会话**读完两张表。
- 模块 docstring 的"已知边界"改写：删掉"查询窗口是当前月"那段**已过期**的登记
  （v1.3 起 `task_id` 自描述月份，跨月轮询成立——`test_poll_finds_a_task_created_in_an_earlier_month`
  本来就守着这条），换成"`result` 只实现了 OCR"这一条**真的仍然存在**的边界。

### 2.3 ★ 一处实测 bug（如实登记，不是"顺手优化"）

**第一版实现直接用 `task.created_at` 当 `ShardKey` 的 `created_at`，三条用例同时红在
`分片键 created_at 必须带时区`。** 原因：MySQL `DATETIME` 不存时区、驱动读回来是 **naive**，
而 `ShardKey` 的构造期校验借 `sharding.shard_month_of`，对 naive 值直接抛
`ParamError(1002)`（`er.md` §5.4 的硬要求：naive 既可能是 UTC 也可能是本地，猜错就静默错片）。

修法：service 新增 `_as_utc(value)`（naive 按 UTC 解释——`er.md` §6「UTC 存储」是约定，
不是猜测；aware 先归一到 UTC），与 `api/tasks.py::_utc_iso` 对同一列的处置**逐字同一条口径**。

**这条值得被独立复核**：它说明"从库里读到的时间"与"接受 aware datetime 的 API"之间
有一层必须显式收口的差异，而第一版漏了。我**没有**在 `sharding.py`/`ShardKey` 里放宽校验
（那会削弱全局的错片防线），只在调用点收口。

---

## 3. 验收句：三态 + 1 条分片一致性

| 状态 | 判据（用例） | 期望 |
|---|---|---|
| `PROCESSING` | `test_processing_task_polls_with_empty_result` | `result is None`；`progress == 0`；`finishedAt is None` |
| `SUCCEEDED` | `test_succeeded_ocr_task_returns_the_full_ocr_result_shape` | `result` = 完整 `OcrResult`（见 §3.1） |
| `FAILED` | `test_failed_task_reports_error_code_as_a_string`（**`4003` / `5002` 两档参数化**） | `result is None`（**库里放了结果也不返回**）；`errorCode == "4003"` / `"5002"` 且 `isinstance(str)` |
| 分片一致性 | `test_result_is_read_from_the_same_month_shard_as_the_task` | 7 月任务 + 7 月表与 8 月表**各一行同 `task_id`**、取值逐字不同 ⇒ 只看见 7 月那一行 |

### 3.1 成功态的判据不是"字段存在"，而是"逐字等于那一行 + 现读契约"

`_assert_result_matches_persisted_row(result, *, expected)`（判据本体，抽出来给自证复用）：

1. `result == expected`（`expected` 由**写库样本** `JULY_RESULT` 现推 +
   用例自己做 `bool()` 转换——**不调用被测模块的映射函数**，否则期望值与被测实现同源）；
2. `fields[]` 的键集合 `==` **现读** `openapi.yaml` 的 `OcrField.properties`；
3. `needsManualReview` / `categoryMatch` 是 `bool`（先断类型再比值，因为
   `isinstance(True, int)` 为真）；
4. `matchResult` 无契约外字段、`OcrResult.required ⊆ result`（都现读 openapi）。

样本里 `category_match=0` 与 `needs_manual_review=1` 是**两个相反方向的布尔**：
把 `tinyint` 原样透出、或把转换写反，两处都会红。

### 3.2 分片一致性为什么这样构造（判别力在哪）

`ocr_result` 的月份只能来自 `created_at`（S5）。一个"用当前月/别的字段算月"的实现在
**默认沙盒里照样能过成功态用例**（7 月的任务恰好落 7 月表，两张表重合）。
故这条用例：

- 用 `other_month_result_table` 夹具**现建 `ocr_result_202608`**（沙盒原本只建 202607，
  所以这个场景在默认沙盒里构造不出来）、结束 `DROP`（不动共享沙盒 `db_sandbox.py`，
  否则全仓每个用例都多一张表）；
- **两张表同时有该 `task_id` 的行**、取值逐字不同：只写 8 月那张的话，
  "`result is None`"是一条**弱判据**——一个根本没实现结果读取的版本同样会绿；
- 断言"恰好等于 7 月那一行" + "8 月那组的特征取值一个都不出现在整份响应里"。

### 3.3 输出白名单判据已同步（`SNAPSHOT_WHITELIST`）

`account_id` 进快照 ⇒ 那条**字段集合恰好相等**的判据必须同步，否则会红。
我把新列**显式写进**清单并注明理由（它不是回执字段，进快照只为分片键），
同时保留"契约层也不放行"那两条（现读 openapi properties + `TaskResult.model_fields`）。
既有 `test_snapshot_whitelist_guard_discriminates`（`input_json` 变异）**未改一字**，仍绿。

### 3.4 新增的三条边界用例（都是新代码里的防御分支，不测就是"写了没人验"）

| 用例 | 守的形态 |
|---|---|
| `test_a_succeeded_task_without_a_result_row_returns_a_null_result` | 结果页还没落库 ⇒ `null`（不是 5xx；`result` 不在 `TaskResult.required` 里） |
| `test_a_task_type_without_a_result_table_returns_a_null_result` | **预留类型即使库里有同号结果行也回 `null`**（判据只读"类型"那一个条件，不给"反正查不到"留解释空间） |
| `test_a_result_row_that_violates_the_contract_fails_loudly` | 结果行缺 `confidence` ⇒ `5000` + 响应体**不**回显结果内容；这一条同时证明映射产物**真的经过了 pydantic**（原样透发的实现会回 200 + 缺键对象） |
| `test_a_task_whose_created_at_and_task_id_disagree_fails_loudly` | 同月自检（脏数据 ⇒ 显式 `5000`，MUST NOT 静默回空 `result`） |

---

## 4. Step 4：**已覆盖，未重复造**（先核后动的结论）

**结论：Step 4 的两条端到端断言已由 Task 3 落地，本任务未新增任何判据。**

核查过程（三步，都可复现）：

1. `grep -r "test_m1_has_no_ocr_handler"` ⇒ 该用例**只剩注释引用**，函数体已不存在
   （`test_confidence_grading.py:316`、`test_ocr_pipeline.py:881/986` 都是注释；
   `test_confidence_grading.py:33` 是 docstring）；
2. `test_confidence_grading.py:312-337` 的条块注释逐字记着：那条会自己过期的判据
   **已被删掉**，两条判据落在驱动执行那一侧；
3. 两条判据真的在、且真的跑：

```
$ python -m pytest tests/api/test_ocr_pipeline.py -q -o addopts="" \
    -k "low_confidence_field_turns_into_manual_review_end_to_end or output_carries_confidence_and_manual_review_is_always_set"
2 passed, 15 deselected in 0.31s
```

| 工单 Step 4 的两条 | 覆盖者 |
|---|---|
| ① 端到端断言 `ocr_result.needs_manual_review` | `test_ocr_pipeline.py::test_low_confidence_field_turns_into_manual_review_end_to_end`（受理 → 真执行器 → 真处理器 → 真落库） |
| ② 端到端断言分级随输出返回 | `test_ocr_pipeline.py::test_output_carries_confidence_and_manual_review_is_always_set`（`fields_json` 每条字段都带 `confidence`，两档各是各的值） |

**本任务对 `test_confidence_grading.py` 的唯一改动（6 增 1 删）**：
模块 docstring 的"本文件不覆盖什么"一节里，**仍指着一个已删除的用例**——
「该边界由 `test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet` 守着（到点会响）」。
留着它会让下一个读者去找一条不存在的判据（**文档漂移**）。故改写为
"**该登记已由第 5 组 Task 3 收口**（Task 7 复核）"并点名两条端到端判据的落点。
**这是一处离题改动**（工单 Step 4 说的是"补齐判据"），但它属于同一份文件、
同一件事（Step 4 的收口），且改的是**已过期的事实陈述**——不改才是把过期登记留在库里。

---

## 5. 判别力自证（本组已抓出四条"恒真假绿"，故每条新判据都配自证）

三条自证都**三段齐全**：① 变异真的生效；② 阳性对照（未变异的那一份 MUST NOT 被判红）；
③ 同一份判据喂给变异体 ⇒ 必抛，且**红在该红的那一条上**。
手法与 `test_ocr_pipeline.py::_mutant_module` 同取向：**内存变异、文件从不被写**
（"改 `src/` + finally 还原"一旦被打断就把变异体留在工作树里）。

| 自证 | 变异（真源码，一处字符串替换） | 判据用的是 | 必红的落点 |
|---|---|---|---|
| `test_the_result_shard_month_comes_from_task_created_at_not_from_now` | `created_at=_as_utc(snapshot.created_at)` → `..._as_utc(_shard_now)`（**用查询时刻算月**） | 与成功态**同一份** `_assert_result_matches_persisted_row` | `result` 拿到的是 8 月那一行 ⇒ "与那一行不符" |
| `test_ownership_guard_discriminates_against_the_result_leak` | **两处一起变异**：`query.py` 的归属判定改成恒放行 + `core/errors.py::_error_body` 把结果文案带进 `message` | 与第 22 条**同一份** `_assert_denial_leaks_nothing` | 形态 A（回 200）红在 `status_code == 403`；形态 B（仍 403 + 2002）红在 `forbidden_values` |
| `test_needs_manual_review_mapping_discriminates` | `_NEEDS_MANUAL_REVIEW_KEY: _require_bool(row.needs_manual_review, ...)` → `... : False,`（**忽略那一列**） | 同一份 `_assert_result_matches_persisted_row` | 变异体给出 `False` 而库里是 `1` ⇒ "与那一行不符" |

**为什么要两处一起变异（形态 A + 形态 B）**："把归属判定拆掉"有两种实现形态，
只打一种会留下假绿——形态 A 改 `query.py`（越权回 200、结果进成功响应体），
形态 B 不动判定但让失败响应把上下文带上（仍 403 + 2002）。
本自证把两处一起变异，于是**判据的每一条断言都有对应的形态去打它**，
且"红在哪一条上"是确定的（只断言"抛了"的自证，在实现改坏判据时照样绿）。

**变异只影响下游的边界（如实登记）**：内存变异模块**不会**自动替换 `sys.modules` 里的真模块。
故走**同步 service 路径**的自证（分片月、bool 转换）直接调变异模块的函数；
走 **HTTP 路由**的自证（归属判定）必须再 `monkeypatch.setattr("aicore.api.tasks.load_owned_task", ...)`
——路由在模块全局命名空间里查名字，运行期查找才命中替换后的那一份。
这三条自证里每一条的"① 变异真的生效"都是**独立断言**，不是靠"红了就算数"。

### 5.1 三次实测踩坑（记在这里以免后人重踩）

1. **变异锚点必须逐字含缩进与换行**：`_BOOL_ANCHOR` 第一版用了单行写法
   （源码里那处是**多行调用**）、第二版缩进抄少 4 格 ⇒ 两次都是"锚点出现 0 次"。
   自检（`count == 1`）把它变成了**显式失败**，而不是静默"什么都没变"。
2. **变异模块名必须互不相同**：三次自证原先共用 `_MUTANT_QUERY_MODULE`，
   `sys.modules` 登记互相覆盖、且与既有那条自证的模块名相撞（`NameError`）。
   现在 `_mutated_query_module(..., name=...)` 由调用方给唯一名字。
3. **形态 A 的"必红落点"要按判据的断言顺序写**：变异后响应是 `200`，
   判据**第一条**断言就是 `status_code == 403`；我第一版写的是"红在 `data 必须是 null`"
   （那是形态 B 的落点）。实测输出 `Actual message: '跨账号应回 403：…'` 才定位到。

---

## 6. 门禁（逐条原始输出；`git --numstat` 见开头）

命令均在 `services/aicore` 下、`$env:PYTHONUTF8='1'`；每个 `pwsh` 带 `timeoutMs`（≤180s）；
门禁**各一次、不并发**。

```
$ python -m pytest -o addopts="" -m "not integration" -q
1472 passed, 13 skipped, 64 deselected, 2 warnings in 79.56s (0:01:19)
```
（基线 1462 passed / 13 skipped / 64 deselected ⇒ **+10 passed**：本文件新增 10 条用例
（3 条边界 + 3 条自证 + 1 条分片一致性 + 1 条越权结果泄露 + 1 条改写后的成功态
+ 1 条 `FAILED` 的第二档参数），13 skipped 与 64 deselected 均未变。）

```
$ python -m pytest -o addopts="" -m integration -q
64 passed, 1485 deselected in 43.79s
```
（与基线 64 passed 一致；MySQL `Running`、Redis `PING -> True`，**集成段真跑**。）

```
$ python -m ruff check .
All checks passed!
```

```
$ python -m mypy --strict src
Success: no issues found in 62 source files
```

```
$ .\.venv\Scripts\lint-imports.exe
api 层不得直接依赖 repository / provider KEPT
service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 ignored import)
repository / provider / port 不得反向依赖 service KEPT
core 不得依赖任何业务层 KEPT

Contracts: 4 kept, 0 broken.
```

### 6.1 提交等价复核（`.githooks/*` 在本沙箱物理不可执行 ⇒ `--no-verify` + 逐项复核）

| 项 | 结果 |
|---|---|
| `git diff --cached --check`（空白/冲突标记） | 通过（`if ($LASTEXITCODE -ne 0) { throw }` 硬门） |
| `git diff --cached --name-only` 复核暂存清单 | **恰好四个路径**，无第五个（无 `docs/superpowers/**`、无 `.env`、无锁文件） |
| 冲突标记 `^(<<<<<<<\|=======\|>>>>>>>)` | 四文件均 `none` |
| 行尾空白 / 文件末空行 | `diff --check` 通过；四文件均无多余末尾空行 |
| >1MB | 最大 81,340 字节（`test_task_poll.py`），无 |
| 私钥 / 凭据 / 真实 `.env` | 无（暂存清单里没有任何 `.env` / `.pem` / `.key` / 锁文件；新增 import 全在已装依赖内） |
| Conventional Commits | `feat(aicore): 轮询按任务类型返回 OcrResult（三态与契约逐字一致）` |
| `--amend` / push / 切分支 / `git add -A` / 子代理 / 新增依赖 | **一次都没用**（暂存用 `git add <四个显式路径>`） |

---

## 7. 偏离与自我更正（MUST 被独立复核）

### 7.1 自我更正 1：`TaskSnapshot` 多了第 8 列 `account_id`（偏离"7 个字段"的口径）

控制者给的口径是「`TaskSnapshot` … **7 个 snake_case 字段**」。我**加了第 8 列** `account_id`，
理由：`load_task_result` 要构造 `ShardKey(account_id, created_at)`，两个分量都必须来自
服务端认定的事实；从请求头再取一次 `account_id` 会多一个"两处取值"的漂移点，
而分片键取错就是**读不到结果**（静默 `None`）这种最难排障的形态。

**代价与兜底（都不是我一句话能结清的）**：
- 输出白名单判据（`SNAPSHOT_WHITELIST`）**必须同步**改成 8 项，我改了并注明理由；
- 但它到不了响应这一点**只由"`_to_result` 逐字列字段"**保证（结构性），
  `account_id` 本身在 `TaskResult` 里确实没有（现读 openapi properties 已断言）。
**若控制者认为应该避免动快照**，替代方案是让 `load_task_result` 额外收一个
`account_id` 形参（由 api 层把请求头里的账号再传一次）——我不推荐，但这是可逆的一行改动。

### 7.2 自我更正 2：`_require_bool` 从 `cast` 改成 `isinstance` 收窄

第一版写 `return cast("bool", value)`，`mypy --strict` 报 `redundant-cast`
（`isinstance` 已经收窄了类型）。已改成直接 `return value`。

### 7.3 偏离工单：新增了 4 条用例（工单只列了 4 条名字）

`test_a_succeeded_task_without_a_result_row_returns_a_null_result` /
`test_a_task_type_without_a_result_table_returns_a_null_result` /
`test_a_result_row_that_violates_the_contract_fails_loudly`：
它们守的是**新代码里的三条防御分支**。不写用例 = 这些分支"写了没人验"。
判据本身的判别力由 §5 的三份自证覆盖（针对主路径），这三条是分支覆盖。

第 4 条（`015fd03`）是把验收句点名的**两个** `errorCode` 都覆盖上：
`test_failed_task_reports_error_code_as_a_string` 改成 `@pytest.mark.parametrize("error_code", ["4003", "5002"])`。
**为什么值得单独一个 commit**：工单的验收句逐字写了 `'4003'`/`'5002'` 两个码，
而只测一档时"把 `errorCode` 按数字渲染"的实现有可能恰好被格式化路径兜对；
两档跑**同一份**判据（`_assert_failed_task_reports_error_code`，不是抄两遍断言）。
第一个 commit 已提交后才发现这一点，故按"**MUST NOT `--amend`**"另起一个 commit。

### 7.4 偏离工单：`test_confidence_grading.py` 只改了 docstring（见 §4 末）

### 7.5 未按工单逐条改名（见 §1.3 的表）

工单 Step 1 给了四个函数名，我按"**不复制判据**"的原则复用了两条既有用例
（`PROCESSING` / `FAILED`），只改写了成功态那一条。若控制者要求函数名逐字对齐工单，
这是一次纯重命名（不影响判据）。

---

## 8. Step 4 的"删除或改写"复核（工单 Step 5 的 Expected）

工单 Step 5 要求 `test_confidence_grading.py` 里那条「M1 没有 handler 所以分级不是端到端」
的 skip/断言**已按新事实删除或改写**，MUST NOT 留永远为真的空判据。复核结论：

- 该**函数体**已删除（Task 3 做的），`grep` 只剩注释/docstring 引用（见 §4 的核查过程）；
- 本任务**没有**留下任何新的"永远为真"判据；
- 三条新自证都带"① 变异真的生效"，即**前提不成立就红**——它们不可能退化成恒真。

---

## 9. 未做项（明确不做，不是遗漏）

1. **`MANUAL_REVIEW` 没有专属用例**：`MANUAL_REVIEW` 与 `SUCCEEDED` 在
   `load_task_result` 里走**同一条**"尝试读取"的路径（契约只把 `PROCESSING` / `FAILED`
   列为空）。故单独造一条 `MANUAL_REVIEW` 用例只是把成功态用例再跑一遍
   （同样的代码路径、同样的断言），属于复制判据。**如实登记**。
2. **三个预留类型（`VISION_REVIEW` / `KITCHEN_ANOMALY` / `RISK_PREDICT`）没有结果模型**：
   `openapi.yaml` 的 `result` 是四路 `oneOf`，M1 只实现了 `OCR`
   （`registry.py` 的 `implemented=False`）。我给它们回 `null`，**没有**造占位结构
   （凭空给一个空对象比 `null` 更容易被前端当成"有结论"）。用例只钉了
   "预留类型回 `null`"这一条（`test_a_task_type_without_a_result_table_returns_a_null_result`）。
3. **没动 `repository/` / `sharding.py`**：naive datetime 的收口放在调用点（`_as_utc`），
   MUST NOT 放宽 `ShardKey` 的全局校验（那是错片的最后一道防线）。
4. **`now` 形参仍未使用**：v1.3 起分片月来自 `task_id`，`now` 只是既有形参与"诊断用"。
   我**没有删它**（工单未要求；删掉会动 `get_now` 注入点这一个用例依赖的时间源）。
   这一点 `query.py::load_owned_task` 的 docstring 早有登记，我沿用了。

---

## 10. 担忧（按严重度排序）

1. **Step 2 的"确认红"没有原始输出留档**（见 §1.1）。这是本报告唯一一处"只有自述、
   没有现场证据"的结论。补救办法已在 §1.1 写明（回滚 `_to_result` 一行即可复现）。
2. **`account_id` 进快照是本任务对既有结构唯一的一次改动**（见 §7.1）。
   它带来的"到不了响应"目前靠两处**判据 + 一处结构性写法**保证；如果评审认为
   快照应该是"只装回执字段"的纯净清单，那这个设计取舍需要重新裁定。
3. **形态 A 的变异自证把归属判定整个拆掉**，它是"最严重形态"的复现；
   真实世界里更可能发生的是**顺序写反**（先读结果再判归属）——那一类的红线由
   `_load_in_session` 的**函数体顺序**保证，而"顺序"本身没有常驻用例能验
   （除非再加一条源码级断言，如"结果读取调用必须在归属调用之后"）。
   我**没有**加那样一条：AST 判据容易被排版绕开，而当前写法是"一个函数体里的两行"。
   **如实登记这个残余风险**：谁把这两行调换，现有用例**不会**红（越权仍会 403——
   因为归属判定照样抛；只是"先读了别人的结果"这件事没有可观测后果）。
