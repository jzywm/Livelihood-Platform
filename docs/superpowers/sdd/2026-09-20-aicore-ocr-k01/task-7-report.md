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

> **修复轮更正（M-4）**：上面两个 per-commit `--numstat` 各自都对，但**两提交之和
> （+1321/−88）不等于交付口径**（第二个提交改写了第一个提交新增的若干行，per-commit 会计自然多算）。
> 交付级数字见 §11.2 的 `git diff --shortstat 56ca576..015fd03`
> = ` 4 files changed, 1317 insertions(+), 84 deletions(-)`（评审者复核过的口径）。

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

### 3.4 新增的四条边界用例（都是新代码里的防御分支，不测就是"写了没人验"）

> **修复轮就地更正（M-2 + Nit 4）**：标题原文写"**三条**"而表里是 **4** 行——已改为"四条"。
> 表里第 3 行的"这一条同时证明映射产物**真的经过了 pydantic**"**不成立**：
> 缺 `confidence` 是 **service** 先拒（`query.py::_ocr_field_to_contract`，文案就是它写的），
> 与 api 侧 pydantic 无关。措辞已就地更正，另加了一条**只有 pydantic 能拒**的用例
> （见 §11.4）。原句保留在下面的引用块里以免丢失原文。

| 用例 | 守的形态 |
|---|---|
| `test_a_succeeded_task_without_a_result_row_returns_a_null_result` | 结果页还没落库 ⇒ `null`（不是 5xx；`result` 不在 `TaskResult.required` 里） |
| `test_a_task_type_without_a_result_table_returns_a_null_result` | **预留类型即使库里有同号结果行也回 `null`**（判据只读"类型"那一个条件，不给"反正查不到"留解释空间） |
| `test_a_result_row_that_violates_the_contract_fails_loudly` | 结果行缺 `confidence` ⇒ `5000` + 响应体**不**回显结果内容；**这一条钉住的是 service 的映射校验**（原文误记为"同时证明真的经过了 pydantic"，见上） |
| `test_a_task_whose_created_at_and_task_id_disagree_fails_loudly` | 同月自检（脏数据 ⇒ 显式 `5000`，MUST NOT 静默回空 `result`） |

原文（**已被更正，保留待查**）："…这一条同时证明映射产物**真的经过了 pydantic**
（原样透发的实现会回 200 + 缺键对象）"。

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

> **修复轮就地更正（I-2 / 评审 §5）**：上面这段的**最后一句不成立**（评审者实测证伪，
> 修复轮用忠实反转的实现复现了它）。在"目标任务的**结果行违约**"这一支上，
> 顺序反转是**可观测**的：冻结态 `403/2002` → 反转后 `500/5000`，
> 且 500 的文案把"结果行缺 `confidence`"告诉了**非持有人**——攻击者据此区分
> "不是你的任务"与"该 taskId 真实存在且内部数据异常"（违反 `spec.md:32-35`）。
> 当时那句"没有可观测后果"只对**合法结果行**那一支成立。
> 修复轮已补常驻判据 + 忠实反转自证（见 §11.3）；上面原文保留以免丢失。

---

# 11. 修复轮（评审 `Changes requested` 的处置）

- **起点**：`6cf4516`（台账记 Task 7 交付与独立评审；本轮开始前工作树干净）。
- **修复提交**：`6fd77d0` = `fix(aicore): 修复轮收口 Task 7 评审发现（I-1/I-2/M-1 + 文档行号与措辞）`
  （代码 + 用例；第二个提交是本报告，见 §11.9）。
- **处置**：评审的 **2 Important 全改**、**M-1（控制者升 Important）全改**、
  **5 Minor 中 4 条就地更正 + 1 条（M-4）补口径**、**4 Nit 全改**。
  唯一功能代码改动是 M-1（`api/tasks.py::_to_result` 的 `errorCode` 状态闸门）。
- **控制者裁定照办**：I-2 **没有**在 `load_task_result` 里再判一次归属
  （那会把归属规则复制出第二份），只补行为判据把**顺序**钉住。

## 11.1 逐条处置表（发现 → 改了什么 → 判据/自证落点）

| 发现 | 严重度 | 改了什么 | 判据落点 | 自证落点（常驻） |
|---|---|---|---|---|
| **I-1** `PROCESSING` 判据恒真假绿（第 5 次） | Important | `test_processing_task_polls_with_empty_result` 补一行**合法**结果行；判据本体抽成 `_assert_processing_result_is_empty` | 同上（`openapi.yaml:830`） | `test_the_processing_state_gate_discriminates`（变异：拆状态闸门） |
| **I-1 补**（Task 8 轮更正） | Minor | 自证的**阳性对照未喂判据本体**（上一版只断言"真实现返回 `None`"，那句断言与被测判据无关）⇒ 补喂 `_assert_processing_result_is_empty({"result": production_result})` | `test_the_processing_state_gate_discriminates` 第 ② 段 | 同上 |
| **I-2** 先判归属、再读结果**零判据** | Important | **只补判据**（不动 service）；新增跨账号 + 违约结果行的常驻判据 | `test_cross_account_with_a_broken_result_row_is_still_403`（`403`/`2002`，MUST NOT `5000`；走同一份 `_assert_denial_leaks_nothing`） | `test_read_order_discriminates_before_ownership`（变异：忠实反转读取顺序；新判据必红 + 既有跨账号判据仍绿） |
| **M-1（已升）** `SUCCEEDED` 透出陈旧 `errorCode` | **Important** | `_to_result`：`errorCode` **只在 `status == FAILED`** 时给出（功能代码） | `test_error_code_is_only_for_failed_tasks`（service 层）＋ `test_error_code_is_null_for_a_succeeded_task_with_a_stale_column_via_http`（真路由）；判据本体 `_assert_error_code_is_only_for_failed_tasks` | `test_error_code_is_only_for_failed_tasks_discriminates`（变异：去掉状态闸门） |
| **M-1 补**（Task 8 轮更正，**恒真假绿**） | Minor | 判据本体 `_assert_error_code_is_only_for_failed_tasks` 的 `FAILED` 分支**恒真**（`expected = data["errorCode"] if status == "FAILED" else None`，期望值从被测数据现取；实测 `{'errorCode': 'THIS_IS_WRONG'}, status='FAILED'` 也过），且四个调用点全是 `SUCCEEDED`。⇒ 判据本体改为 `_assert_error_code_follows_the_contract(data, *, expected_ok=None)`（期望值由**形参**给出）；`_assert_failed_task_reports_error_code` 改走同一份判据本体；自证第 ④ 段**真的**用 `FAILED`（经真路由）调一次该判据本体 | 同上 + `test_failed_task_reports_error_code_as_a_string` | `test_error_code_is_only_for_failed_tasks_discriminates` 第 ④ 段（真 FAILED 数据 + 同一份判据本体 + 形参期望值） |
| **M-2** §3.4「同时证明真的经过了 pydantic」不成立 | Minor | docstring 就地更正为"钉住 service 的映射校验"；**另加**只有 pydantic 能拒的一档 | `test_pydantic_is_the_layer_that_rejects_the_out_of_range_confidence`（`ValidationError`，报错字段 `confidence`）＋ `test_an_out_of_range_confidence_from_the_service_mapping_reaches_pydantic`（真路由 `500`/`5000`，前提由 `service_mapping_passes_those_values_through` 夹具现证） | §11.5 的"判据会红"探针 |
| **M-2 补**（Task 8 轮更正） | Minor | 上格那两条 HTTP 判据**剥掉 docstring 后 18 条语句逐字相同** ⇒ **合并为一条** `test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http`（并说明是"**两层**而非两档"）；`validity` 枚举档的机制说法三处措辞更正（见下方"没有做的"第 2 条） | `test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http` | — |
| **M-3** 新注释里 `openapi.yaml` 行号过期 | Minor | 全部改为**实际行号**（逐项见 §11.4） | 判据是运行期现读契约，行号只影响可读性 | — |
| **M-4** 报告只给 per-commit `--numstat` | Minor | §开头加交付级 `--shortstat` 更正块；本报告 §11.2 给交付级与修复级两组数字 | — | — |
| **M-5** `:1330` docstring「直接改库造不出该场景」不成立 | Minor | docstring 更正（**并**保留原变异用例作"固定单一变量"的补充）；**另加**裸 SQL 库级判据 | `test_a_dirty_row_whose_task_id_and_created_at_disagree_fails_loudly`（`500`/`5000`，MUST NOT 静默回空 `result`） | 既有 `test_a_task_whose_created_at_and_task_id_disagree_fails_loudly` 的三段（阳性对照 + 必抛） |
| **Nit 1** 死常量 `_MUTANT_QUERY_MODULE_TASK7` | Nit | **删除** | — | — |
| **Nit 2** 多余 `SerializeAsAny` | Nit | `result: OcrResult \| None`（去掉 `SerializeAsAny` 与 import），注释说明理由 | 既有形状判据（`openapi` properties 现读比对）不变 | — |
| **Nit 3** `query.py:328` docstring 未与 `_require_bool` 同步 | Nit | 改为"**不做任何转换**，不是 `bool` 就抛 `5000`"，并记下第一版 `cast` 的教训 | 既有 `needsManualReview`/`categoryMatch` 类型判据 | 既有 `test_needs_manual_review_mapping_discriminates` |
| **Nit 4** 报告说"三条"实列 4 行 | Nit | §3.4 标题改为"四条"并就地更正表内第 3 行措辞 | — | — |

**没有做的（如实登记）**：

1. **不在 `load_task_result` 内再判一次归属**——控制者裁定，且会把归属规则复制出第二份；
   本轮用行为判据 + 顺序自证钉住顺序（§11.3）。
2. **`validity` 枚举那一档 pydantic-only 用例造不出来**（**⚠ 机制说法已更正，Task 8 轮**）：
   `ocr_result.validity` 是**数据库枚举列**。原说法是"粘一个枚举外的值在
   **SQLAlchemy 绑定参数阶段**就抛 `LookupError: 'NOT_A_VALIDITY' is not among the defined
   enum values…`"——**这半句是错的**。修复轮 2 的裸 SQL 实测（sqlite 沙盒，2026-09-21，探针已删）：

   ```
   ① 裸 SQL 插入 'NOT_A_VALIDITY'  → 成功（脏行**插得进去**）
   ② 裸 SQL 读回那一行           → 'NOT_A_VALIDITY'
   ③ OcrRepo.get_by_id 读回该行  → LookupError: 'NOT_A_VALIDITY' is not among the defined
                                    enum values. Enum name: ocr_result_validity.
   ④ Core UPDATE 写枚举外的值    → StatementError(builtins.LookupError)（**绑定期**）
   ```

   正确口径：**绑定期**的 `LookupError` 只在 **ORM/Core** 路径（④），裸 SQL 绕得过（①）；
   真正拦住"枚举非法由 pydantic 拒"这条的是**读回时的 SQLAlchemy Enum 结果处理器**（③）
   ——`load_task_result` 在 `OcrRepo().get_by_id` 那一步就炸成 `5000`，**走不到 pydantic**。
   **结论「造不出来」仍成立**，但成立的理由换了：不是"插不进去"，是"读回来时就炸在
   SQLAlchemy 那一层"。故把 `_PYDANTIC_ONLY_BROKEN` 收成"数值越界"一档，
   并在注释里写明"**不是没写，是造不出**"（该注释已按新口径改写）。
3. **没有改共享夹具 `api_client` 的 `raise_server_exceptions`**：那会影响全仓用例语义；
   M-2 的那条 HTTP 判据自建 `TestClient(app, raise_server_exceptions=False)`
   （同仓库先例：`tests/unit/test_errors.py::error_client`、`tests/unit/test_trace.py`）。

## 11.2 交付级数字（M-4 的落点）

```
$ git diff --shortstat 56ca576..015fd03          # 评审当时核过的交付口径
 4 files changed, 1317 insertions(+), 84 deletions(-)

$ git diff --shortstat 6cf4516..6fd77d0          # 本修复轮（评审对象之后）
 3 files changed, 915 insertions(+), 59 deletions(-)

$ git diff --numstat 6cf4516..6fd77d0
45	18	services/aicore/src/aicore/api/tasks.py
8	6	services/aicore/src/aicore/service/task/query.py
862	35	services/aicore/tests/api/test_task_poll.py

$ git diff --shortstat 56ca576..6fd77d0          # Task 7 全量（含台账提交）
 8 files changed, 3145 insertions(+), 97 deletions(-)
```

**修复轮的 915 增行里绝大部分是用例 docstring**（新判据要写清"守哪一种实现"与"为什么这样构造"，
本组口径）；**功能代码只有 45+8 行的新增**（其中还含 M-3 的行号与措辞更正）。

`git diff 6cf4516..6fd77d0 --name-only`（= 提交 1 的暂存清单，逐字）：

```
services/aicore/src/aicore/api/tasks.py
services/aicore/src/aicore/service/task/query.py
services/aicore/tests/api/test_task_poll.py
```

## 11.3 I-2 的证据链（新增判别力，不是把既有判据重跑一遍）

**判据**（`test_cross_account_with_a_broken_result_row_is_still_403`）：裸 SQL 造一个 7 月
`SUCCEEDED` 任务 + 该 `task_id` 的**违约**结果行（`BROKEN_RESULT`，缺 `confidence`），
然后 ① 本人请求必须先 `500`/`5000`（证明这一行**真的违约**，否则下面的对照无意义）；
② 他人请求必须 `403`/`2002`（`_assert_denial_leaks_nothing`），且响应体里没有
`fields` / `matchResult` / `confidence`。

**自证**（`test_read_order_discriminates_before_ownership`）三段的**原始断言**：

| 段 | 断言（独立，不是"红了就算数"） |
|---|---|
| ① 变异真的生效 | 变异体下跨账号 + 违约行 ⇒ `broken.status_code == 500 and code == 5000`，且 `"confidence" in broken.text`（服务端文案把"缺 confidence"告诉了非持有人） |
| ② 阳性对照 | 真实现下同一个请求 `_assert_denial_leaks_nothing` **不抛**（`403`/`2002`） |
| ③ 同一份判据判红 | 变异体在位时 `pytest.raises(AssertionError, match="跨账号应回 403")` 命中 |
| ④ **新增判别力** | **同一个变异体**下，跨账号请求一个**结果行合法**的任务**仍然绿**（`403`/`2002`）⇒ 既有跨账号判据对这个变异**无感**，本轮这条是真正的增量 |

**变异形态**（内存变异，文件从不被写）：`api/tasks.py::_load_in_session` 的 `with` 块被替换成
"先按 `task_id` 造一个 `TaskSnapshot` → 交给**真** `load_task_result`（含违约校验）→
再 `load_owned_task` 判归属 → 再按正常顺序读一次"。字面调换两行**不可执行**
（`snapshot` 只能由 `load_owned_task` 产出 ⇒ `UnboundLocalError`），故按忠实语义实现。
**实测踩坑两条（记下以免后人重踩）**：变异体只能用**它自己命名空间里已有的名字**——
第一版写 `task_month_of(...)`、第二版写 `TaskRepo()`（都在 `query.py` / repository 层，
`api/tasks.py` **没有**导入）⇒ 两次都是 `NameError`；最终用本模块已导入的 `TaskSnapshot`
现拼快照。

## 11.4 M-3 的行号更正明细（实测行号，`services/aicore/docs/openapi.yaml`）

| 原文引用 | 实际行号 | 语义 |
|---|---|---|
| `806` | **830** | `result.description`「PROCESSING 时为空，FAILED 时为空」 |
| `813` | **836** | `errorCode:`（下一行 `type: string`；`839` 是 `example: '4003'`） |
| `824` | **845** | `finishedAt:`（`848` 是「完成时间（SUCCEEDED/FAILED/MANUAL_REVIEW 时）」） |
| `789` | **810** | `TaskResult.required: [taskId, type, status, createdAt]` |
| `L787-825` | **L808-849** | `TaskResult` 组件全文 |
| `L750-753` | **L767** | `OcrResult.required: [fields, matchResult]` |
| `L812-815` | **L836-839** | `errorCode` 的 `type`/`description`/`example` |
| `L806-810` | **L829-835** | `result` 的 `description` + 四路 `oneOf` |
| `L798-804` | **L822-828** | `progress` |
| `140-141` | **156-157** | `'404'` 响应（`/aicore/tasks/{taskId}` 的 `responses`） |

**方法**：`read` 工具逐段读实际行号（不用 `Get-Content` 计数——R36 已判定行数一律以
`read` / `git --numstat` 为准），改完再回读一遍核对；判据本身是**运行期现读**契约
（`_openapi_schema()`），行号只影响可读性，不影响判别力。

## 11.5 判据/自证是"真的会红"（不只"红了就算数"）

**（a）常驻自证的"变异真的生效"断言**（每一条都是独立断言，不是靠红了反推）：

| 自证 | ① 变异真的生效（独立断言） | 变异体模块名 |
|---|---|---|
| I-1 `test_the_processing_state_gate_discriminates` | 变异体对 `PROCESSING` 返回**非 None**（真实现是 `None`，两者在同一会话里先后取） | `dsh_task7_stategate` |
| I-2 `test_read_order_discriminates_before_ownership` | 变异体下跨账号请求回 `500`/`5000`（真实现 `403`/`2002`），且响应体里有 `confidence` | `dsh_task7_readorder` |
| M-1 `test_error_code_is_only_for_failed_tasks_discriminates` | 变异体在 `SUCCEEDED` 上给出 `'4003'`（库里那一列就是陈旧的 `'4003'`）；**另有反向对照**：`FAILED` 档在变异体下仍拿到 `'4003'`（证明判据不是"一律要 None"） | `dsh_task7_errorcode` |
| （既有）`test_the_result_shard_month_comes_from_task_created_at_not_from_now` | 变异体读到的是 8 月那行（`!= production_result`） | `dsh_task7_shard` |
| （既有）`test_ownership_guard_discriminates_against_the_result_leak` | 形态 A 回 `200` 且 `result` 非空；形态 B `message` 里确有结果文案 | `dsh_task7_ownership` |
| （既有）`test_needs_manual_review_mapping_discriminates` | 变异体给出 `False`（库里是 `1`） | `dsh_task7_bool` |

变异模块名的**互不相同**与**锚点恰好出现 1 次**都由 `_mutated_query_module` /
`_mutated_tasks_module` 自检守着（锚点漂了 = 显式失败，不是静默"什么都没变"）。

**（b）本轮的"判据会红"外部探针（临时，已删；跑法与原始输出如下）**

```
$ cd services/aicore ; $env:PYTHONUTF8='1'
$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -q -s -p no:randomly tests/api/test_zz_probe_red*.py

# 探针 1（I-1 的复现）：拆掉 query.py 的状态闸门，喂 PROCESSING + 合法结果行
PROBE gate status=PROCESSING result_is_none=False
PROBE gate criterion_is_red=True          # _assert_processing_result_is_empty 抛了 AssertionError

# 探针 2（M-2 的反面）：把结果**不经任何结果模型**发出（model_construct + 原样 dict）
PROBE skipmodel status=200 code=0
PROBE skipmodel confidence=5.0
PROBE skipmodel criterion_is_red=True     # "必须 500"那句抛了 AssertionError
```

探针 2 之前试过的两版"绕开 pydantic"（改 `_to_result` 的 `model_validate`、改 `Envelope`）
**都被下一层的响应模型拦住并 500**（`ValidationError for Envelope[TaskResult]` /
`ResponseValidationError … 'confidence'`）——这本身是一条正面证据：
`ge=0/le=1` 这条约束在"路由 → 响应模型"的**整条路径**上都生效，M-2 判据钉的正是它。
**临时探针用完即删**，`git status --porcelain` 在本报告提交前只有本报告一个改动（见 §11.9）。

## 11.6 门禁（原始输出；各跑一次、不并发）

命令均在 `services/aicore` 下、`$env:PYTHONUTF8='1'`；先跑 ruff/mypy/lint-imports（静态，互不干扰），
再依次跑默认段与集成段。

```
$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration" -q
1482 passed, 13 skipped, 64 deselected, 9 warnings in 69.81s (0:01:09)
```

（**1482 = 1472 + 10**：本文件由 25 → **35** 个收集项，逐项见 §11.7；
13 skipped / 64 deselected 与基线一致。）

```
$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -m integration -q
64 passed, 1495 deselected in 28.69s
```

（与基线一致；MySQL/Redis 在跑，集成段真跑；1495 = 1485 + 10。）

```
$ .\.venv\Scripts\python.exe -m ruff check .
All checks passed!
```

```
$ .\.venv\Scripts\python.exe -m mypy --strict src
Success: no issues found in 62 source files
```

```
$ .\.venv\Scripts\lint-imports.exe
Analyzed 62 files, 123 dependencies.
api 层不得直接依赖 repository / provider KEPT
service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 ignored import)
repository / provider / port 不得反向依赖 service KEPT
core 不得依赖任何业务层 KEPT

Contracts: 4 kept, 0 broken.
```

**提交卫生**（`.githooks/*` 在本沙箱物理不可运行 ⇒ `--no-verify` + 逐项人工复核）：

```
$ git diff --cached --check ; if ($LASTEXITCODE -ne 0) { throw }
（无输出 ⇒ 通过；无行尾空白、无冲突标记）
$ git diff --cached --name-only
services/aicore/src/aicore/api/tasks.py
services/aicore/src/aicore/service/task/query.py
services/aicore/tests/api/test_task_poll.py
（恰好三个路径；无第五个、无 `.env`/锁文件/探针文件）
```

| 项 | 结果 |
|---|---|
| `--amend` / push / 切分支 / `git add -A` / 子代理 / 新依赖 | **一次都没用**（`git add <三个显式路径>`） |
| 临时探针 | 6 个，全部删除（`test_zz_probe_*` 在提交前已不存在，见 §11.9） |
| 新依赖 | 无（新增 import 只有测试侧的 `pydantic.ValidationError`，已在依赖内） |
| Conventional Commits | 提交 1 = `fix(aicore): …`；提交 2 = `docs(aicore): …` |

## 11.7 新增/改动的判据清单（+10 收集项）

| 用例 | 落点 | 性质 |
|---|---|---|
| `test_cross_account_with_a_broken_result_row_is_still_403` | 越权 | **新增**（I-2） |
| `test_read_order_discriminates_before_ownership` | 自证区 | **新增**（I-2 自证） |
| `test_the_processing_state_gate_discriminates` | 自证区 | **新增**（I-1 自证） |
| `test_error_code_is_only_for_failed_tasks` | M-1 区 | **新增**（M-1，service 层） |
| `test_error_code_is_null_for_a_succeeded_task_with_a_stale_column_via_http` | M-1 区 | **新增**（M-1，HTTP 层） |
| `test_error_code_is_only_for_failed_tasks_discriminates` | M-1 区 | **新增**（M-1 自证） |
| `test_pydantic_is_the_layer_that_rejects_the_out_of_range_confidence` | M-2 区 | **新增**（M-2，pydantic 层） |
| `test_an_out_of_range_confidence_from_the_service_mapping_reaches_pydantic` | M-2 区 | **新增**（M-2，HTTP 层） |
| `test_a_dirty_row_whose_task_id_and_created_at_disagree_fails_loudly` | 同月自检区 | **新增**（M-5，裸 SQL 库级） |
| `test_values_that_only_pydantic_can_reject_return_500_5000_over_http` | M-2 区 | **新增**（M-2，HTTP 层） |
| — | — | 共 **10** 个新函数 + M-1 的 `FAILED` 档既有参数化不动 ⇒ 收集项 25 → **35** |

> **⚠ 更正（Task 8 轮，2026-09-21）**：本表原记 **9** 个 ⇒ 实为 **10**。
> 漏数的是 `test_values_that_only_pydantic_can_reject_return_500_5000_over_http`
> （上一版的行列在 9 条里根本没出现它）。核对命令（可复现）：
>
> ```
> $ git show --numstat 6fd77d0 -- services/aicore/tests/api/test_task_poll.py
> 332	107	services/aicore/tests/api/test_task_poll.py
> $ git diff -U0 6cf4516 6fd77d0 -- services/aicore/tests/api/test_task_poll.py |
>     Select-String -Pattern '^\+(async )?def test_'
> ```
>
> 该用例在 Task 8 轮被**合并**进
> `test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http`
> （理由：两条剥掉 docstring 后 18 条语句**逐字相同**），见 `task-8-report.md` §4.5/§7.5。

**既有判据一字未松**：`test_processing_task_polls_with_empty_result` 只**加**了一行结果行与
一句更严的断言（`result is None` 的文案点名"库里有一行合法结果"）；
`test_succeeded_ocr_task_returns_the_full_ocr_result_shape` 只**加**了 docstring 说明
"这一条在本夹具上无判别力"（断言本身没改，也没删）；`test_failed_task_reports_error_code_as_a_string`
与 `SNAPSHOT_WHITELIST` 系列**未动**。

## 11.8 残余风险与如实登记（MUST 被独立复核）

1. **pydantic 逃逸异常的响应文案与其它 500 不一致**（本轮**新发现**，未改）：
   service 拒的那档（`AiCoreError`）经应用处理器成 `5000` + 业务文案，而逃出中间件的
   `pydantic.ValidationError` 在 `raise_server_exceptions=False` 下是 `500` + `code=5000`
   + **通用文案**（`服务内部错误`，探针实测）。**对外状态码与业务码一致**，差别只在文案；
   两档响应体都没有回显结果内容。我**没有**动全局异常处理器：那超出本修复轮工单
   （M-2 只要求"另加一条只有 pydantic 能拒的用例"），且会牵动全服务 500 的文案口径。
2. **`api_client` 夹具下 `ValidationError` 会抛回用例**（`raise_server_exceptions=True`）：
   故 M-2 的 pydantic 层判据不用 `_get` 的响应对象，而是直接断言
   `_to_result` 抛 `ValidationError`（报错字段 `confidence`）；HTTP 形态另起客户端取原始响应。
   这是**测试夹具的既有语义**，本轮不改（改它影响全仓）。
3. **`MANUAL_REVIEW` 的 `errorCode` 收口只有代码、没有专属用例**：M-1 的收口比
   `finishedAt` 的 `is_terminal` 更窄（只有 `FAILED`），`MANUAL_REVIEW` 因此也不带 `errorCode`；
   但该状态在 M1 **无触发者**（`tests/structural/test_no_manual_review_writes.py` 机械守着），
   故与 §9.1 同一理由没有造专属用例——**这是本轮唯一"改了行为但没有直接判据"的一处**
   （行为本身由 `FAILED`/`SUCCEEDED` 两档判据 + 一行代码共同界定）。
4. **`TaskSnapshot` 现拼快照的变异体**（I-2 自证）**没有读库**：它用 `task_id` 现拼一个快照
   再让**真** `load_task_result` 去读 `ocr_result`——分片键的 `account_id` 取自请求头，
   与"先读别人的结果"这一形态的差别只在"行本身是查出来的还是现拼的"。
   我判断这不影响判据的判别力（判据钉的是**顺序**导致的状态码差异，而已由探针与自证双向证实）；
   若评审认为变异体必须真的查一次 `ai_task`，那需要给变异模块注入 repository 能力
   （`api` 层禁止依赖 repository，只能用 `query.py` 的入口），代价与预期收益需控制者裁定。
5. **裸 SQL 库级判据（M-5）依赖 `ai_task_202608` 这张表的列形态**：它与生产表同构
   （`tests/support/db_sandbox.py` 建表），若哪天沙盒不再建 8 月表，该用例会以
   `no such table` 失败（**带判定力的失败**，不是静默通过）。
6. **`_july_result_task` 现造任务的副作用**：它不经提交接口（`_submit` 有幂等，同一用例连提两次
   会拿到同一个 `taskId`——实测 `first == second`，这也是被测行为），故自证里的两个任务
   由裸 SQL 现造。若将来提交接口的幂等口径变了，这里不受影响。
7. **§11.5(a) 的"变异真的生效"断言都是"输出不同"型**，不是"变异体源码里那一行确实换了"型；
   后者由 `_mutated_query_module` / `_mutated_tasks_module` 的 `count == 1` 自检 + `exec` 覆盖
   （锚点漂了就是显式失败）。

## 11.9 本报告自身的可核验标识

| 项 | 值 |
|---|---|
| 提交 1（代码+用例） | `6fd77d02f0bd0d36ff2e73e2f5a95a540e6c5524` = `6fd77d0` |
| 提交 1 的 blobs | `api/tasks.py` = `0540f20a374a2583c941951a771a7b1a05843ea2`；`service/task/query.py` = `713ce7a15d8bf6198e93069df0f56096db3e4083`；`tests/api/test_task_poll.py` = `ced9c791d8eeff016edc39f5a337c91a00ba28a0` |
| 本报告（提交 2 的对象） | `task-7-report.md`（修复轮前为 25571 B，SHA256 `5F1D4B54…DB100`，见评审 §4.1） |
| 提交 2 | `docs(aicore): 修复轮报告 …`（本文件；SHA 见台账/`git log`） |
| 修复提交的父 | `6cf4516`（台账记 Task 7 交付与独立评审） |
| 工作树 | 提交 1 之后、写本报告之前：`git status --porcelain` **无输出**（探针已全删） |

### 11.9.1 提交 1 的暂存清单复核（等价于 `.githooks` 的人工项）

```
$ git add services/aicore/src/aicore/api/tasks.py services/aicore/src/aicore/service/task/query.py services/aicore/tests/api/test_task_poll.py
$ git diff --cached --check ; if ($LASTEXITCODE -ne 0) { throw }
（无输出）
$ git diff --cached --name-only
services/aicore/src/aicore/api/tasks.py
services/aicore/src/aicore/service/task/query.py
services/aicore/tests/api/test_task_poll.py
$ git commit --no-verify -F <临时消息文件>
[feature/aicore-ocr-k01 6fd77d0] fix(aicore): 修复轮收口 Task 7 评审发现（I-1/I-2/M-1 + 文档行号与措辞）
 3 files changed, 915 insertions(+), 59 deletions(-)
```

**一处过程如实登记**：第一次 `git commit -m` 用了 PowerShell here-string，
多行消息被 PowerShell 拆成多个参数交给 git（`error: pathspec '→' did not match…`），
提交**没有发生**（`git log` 仍是 `6cf4516`）；改用"消息写进临时文件 + `git commit -F`"成功，
临时文件随即删除。这条不影响仓库状态，但**据实记下**以免外部看到失败输出时误判。

## 12. 独立复审（`Approved with Minor`）发现项的处置 —— **Task 8 轮折进（R39）**

> 本节由 Task 8 轮（2026-09-21）追加。复审结论是 `Approved with Minor`，
> 遗留 **4 Minor + 3 Nit**；它们**全部在 `tests/api/test_task_poll.py`** 与本报告里，
> 故随 Task 8 一并收口。**逐项证据见 `task-8-report.md` §4.5 / §7。**

| # | 复审发现 | 处置 | 落点（代码） | 自证 / 证据 |
|---|---|---|---|---|
| 1 | **Minor1** M-1 判据本体 FAILED 分支**恒真**（自证④自称"反向对照"却从未用 FAILED 调过判据本体） | 期望值改由**形参** `expected_ok` 给出；自证第 ④ 段真的用 FAILED（经真路由）调一次同一份判据本体 | `_assert_error_code_follows_the_contract`；`_assert_failed_task_reports_error_code` | 非 FAILED 数据 + `expected_ok="4003"` ⇒ 必红（`match="与库里的列值不符"`） |
| 2 | **建议补强** I-2 的调用顺序判据（比现拼快照更便宜且更强） | **采纳**：monkeypatch 包 `aicore.api.tasks` 的 `load_owned_task` / `load_task_result`（记录序 + **原样委托真实现**） | `test_the_read_order_is_load_owned_task_then_load_task_result` | 本人 ⇒ `["load_owned_task", "load_task_result"]`；跨账号 ⇒ `["load_owned_task"]`（**一次都没调**第二个）；判据本体各喂一份反序/多余 `calls` ⇒ 必红 |
| 3 | **成本极低** `MANUAL_REVIEW` 的 `errorCode` 缺常驻判据 | `_set_task_columns(status="MANUAL_REVIEW", error_code="4003")` 造该档 | `test_manual_review_carries_no_error_code_but_has_finished_at` | `errorCode is None` + `finishedAt` 有值（两条闸门**宽窄不同**，FAILED/SUCCEEDED 两档看不出） |
| 4 | **报告更正** §11.7「9 个新函数」实为 **10** | §11.7 就地更正（保留原行 + 更正块） | 本报告 §11.7 | 核对命令写在该更正块里 |
| 5 | **报告更正** `validity` 枚举档的**机制**说错了（裸 SQL 实测插得进去） | 三处措辞 + 本报告 §11.8 第 2 条改按新口径（**结论「造不出来」仍成立**） | 测试文件 `_PYDANTIC_ONLY_BROKEN` 注释 + 两条 docstring | 裸 SQL 探针原始输出（四格）抄在 §11.8 |
| 6 | **报告更正** `:1846` 引用**不存在的用例名** | 指向真名（合并后为新名） | `test_a_result_row_that_violates_the_contract_fails_loudly` 的 docstring | — |
| 7 | **报告更正** I-1 的阳性对照**未喂判据本体** | 阳性对照补喂判据本体 | `test_the_processing_state_gate_discriminates` 第 ② 段 | — |
| 8 | **报告更正** 两条 M-2 HTTP 用例剥 docstring 后 **18 条语句逐字相同** | **合并为一条**并说明是"**两层**而非两档" | `test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http` | — |

**一处如实登记的取舍**：第 8 项选择了"参数化合并"这一支（另一支是"改名说清是两层而非两档"）。
理由写在新用例的 docstring 里：同一件事写两遍的代价不是"多跑一次"，
而是**两条会各自演化**（改了一条的断言，另一条看起来还在守着同一口径）。
若控制者更希望保留两条，可原样恢复——但那时**必须**让两条不再逐字相同
（否则本条复审发现会原样重现）。

---
