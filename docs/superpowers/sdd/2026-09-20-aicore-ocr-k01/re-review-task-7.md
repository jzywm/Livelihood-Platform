# Task 7 修复轮 · 限定范围复审（scoped re-review）

**结论**：`Approved with Minor`

- 评审对象 = `git diff 6cf4516..6fd77d0`（3 文件 **+915 / −59**，全部在 `services/aicore/{src,tests}`，
  不含 `docs/superpowers/**` —— 已核 `--name-only` 恰好三条路径）。
- HEAD `82839a7`（= `6fd77d0` + 报告提交），父 `6cf4516`；评审期间工作树 **始终干净**
  （`git status --porcelain` 无输出、`git diff --quiet -- services/aicore` 退出 0，见 §6）。
- 三条必核项：**I-1 ADDRESSED / I-2 ADDRESSED / M-1 ADDRESSED**。
- 新发现：**0 Critical / 0 Important / 4 Minor / 3 Nit**（无一条推翻修复的有效性）。
- 本文件是本轮唯一写入（`.superpowers/**` 已 gitignore，见 §7）；**未 commit、未 `git add`、
  未留下任何变异体**。

---

## 1. I-1（`PROCESSING` 判据恒真假绿）→ **ADDRESSED**

修法：① `test_processing_task_polls_with_empty_result` 补一行**合法**结果行；
② 判据本体抽成 `_assert_processing_result_is_empty`；③ 新增常驻自证
`test_the_processing_state_gate_discriminates`。

### ① 变异真的生效（独立断言，不是"红了就算数"）——成立

`tests/api/test_task_poll.py:2391-2396`：

```python
        # ① 变异真的生效：变异体把结果读了出来。
        mutant_result = mutant.load_task_result(session, snapshot)

    assert mutant_result is not None, (
        "变异没有生效：变异体对 PROCESSING 任务仍然读不到结果，本自证的前提不成立"
    )
```

这是对**变异体产物**的直接断言（不是"判据红了 ⇒ 变异生效"的反推），并带显式前提文案。

### ② 阳性对照（未变异不红）——成立（有一处**形式**偏差，Nit 6）

`2385-2389`：真实现对同一任务返回 `None`（`assert production_result is None`）。
**但**它没有把生产输出喂给同一份判据本体（对比 I-2 自证 ② 是喂了的）。
`_assert_processing_result_is_empty` 只有一条断言，`production_result is None`
与"该判据不抛"在此**逻辑等价**，故不构成判别力缺陷，仅记 Nit 6。

### ③ 红在**该红的那一条**上——成立

`2398-2400`：`with pytest.raises(AssertionError, match="PROCESSING")`，喂的是
`_assert_processing_result_is_empty`，其消息逐字含 "`PROCESSING` 时 result 为空"，match 命中该条。
函数体只有一条断言，不存在"红在别处"。

### ④ 补进去的结果行**确实是合法的**——成立（有独立证据）

`test_processing_task_polls_with_empty_result:521-526` 用的是 `sample=JULY_RESULT`，
与 `succeeded_ocr_july_task` 夹具**同一份样本**，而后者被判据
`_assert_result_matches_persisted_row(..., expected=EXPECTED_JULY_OCR_RESULT)` 逐字比对过
（`test_succeeded_ocr_task_returns_the_full_ocr_result_shape`，本段绿）。故这一行**不违约**，
service 的违约分支不会短路状态闸门——判据分得清"按状态判空"与"查不到/违约"两件事。
（新增的常驻断言目标也检查了服务层整体测试，未破坏任何既有用例。）

### ⑤ 变异**只**打在状态闸门上——成立

锚点就是 `service/task/query.py:252` 那一行整行（含缩进），独立计数：

```
state-gate anchor count = 1
```

替换为 `if snapshot.status == FAILED:` 只弱化该条件；`load_task_result` 的类型闸门
（`snapshot.task_type != OCR_TASK_TYPE`）、分片键与自检、`OcrRepo` 读取路径一字未动。
`_mutated_query_module` 的 `count == 1` 自检在运行期也守着"锚点漂了 = 显式失败"。

---

## 2. I-2（先判归属、再读结果"零判据"）→ **ADDRESSED**

修法：新增常驻判据 `test_cross_account_with_a_broken_result_row_is_still_403`
（`test_task_poll.py:1021-1073`）+ 自证 `test_read_order_discriminates_before_ownership`
（`2414-2492`）。

### ① 新判据在**冻结态**是绿的——成立

该用例属于我独立复现的默认段（`1482 passed`，§5），且判据自带前提自检
（`:1053-1057`：本人身份请求必须先 `500`/`5000`，否则"下面那句断言与读取顺序无关"）。
我另用独立探针**从零构造**同一场景（见 §4 残余 ① 探针的 case 1/2/3）：

```
== 1. cross-account, confidence=5.0 row == status= 403 body= {"code":2002,...}
== 2. cross-account, missing confidence == status= 403 body= {"code":2002,...}
== 3. cross-account, validity=NOT_A_VALIDITY == status= 403 body= {"code":2002,...}
```

即：**三类**违约结果行（service 拒 / pydantic 拒 / 读回层拒）在越权身份下**都是** `403`/`2002`，
不出现任何 `500`/`5000` —— 判据钉住的性质在真实路由上成立。

### ② 反转顺序后**必红**——成立（自证绿 = 变异真的把状态码改了）

自证在运行期断言 `broken.status_code == 500 and broken.json()["code"] == 5000`
且 `"confidence" in broken.text`，再断言同一份 `_assert_denial_leaks_nothing` 以
`match="跨账号应回 403"` 抛错。该用例在本轮默认段里是绿的 ⇒ 上述四步全部真实发生过。

### ③ **既有**跨账号判据在同变异下**仍绿**（= 新增判别力，不是重跑）——成立

`2469-2474`：同一变异体下，对**结果行合法**的另一任务发跨账号请求，仍回 `403`/`2002`。
读合法行不报错 ⇒ 顺序反转**不可观测**；只有违约行把它变成状态码差异。
故既有判据（`test_cross_account_poll_is_403_and_leaks_nothing` /
`test_cross_account_poll_does_not_leak_the_ocr_result`）对该变异**无感**，本轮这条确为增量。
我另核：既有判据本体 `_assert_denial_leaks_nothing` 在本次 diff 里**一行未改**
（`git diff` 中该函数只有上下文行，无 `-`）。

### ④ 变异是否仍打在真实的 `api/tasks.py::_load_in_session` 上——**成立，但有一条必须写清的边界**

**成立的部分（这是关键）**：变异模块是**从真源码编译**的
（`_mutated_tasks_module`：`TASKS_MODULE_PY.read_text()` → 锚点 `count == 1` 自检 → 内存 `compile`），
再经 `monkeypatch.setattr("aicore.api.tasks._load_in_session", mutant._load_in_session)`，
而真路由 `get_task` 是在**模块全局命名空间里运行期查名字**的（`api/tasks.py:237`），
故**真实 HTTP 路由确实跑在变异实现上**——这条不是"另写一份实现在旁边跑"。
锚点独立计数（我实测）：`read-order anchor count = 1`。

**边界**：变异体"先读"那一步**没有查 `ai_task`**，而是按 `task_id` 现拼一个
`TaskSnapshot(task_type="OCR", status=SUCCEEDED, progress=100, created_at=task_id 内嵌月)`，
再交给**真** `load_task_result`。对这一场景它**忠实**：真实那行就是
`SUCCEEDED`/`OCR`/7 月表（`_july_result_task`），现拼快照的 `account_id` 取自请求头、
分片月与 `task_id` 一致，故它真的打开了**同一张物理月表、同一个 `task_id`**，
违约校验真的跑在**别人的**脏行上。"先读别人的结果"这一形态被真实复现。
但它**是场景定制的**：`status=SUCCEEDED` 是硬编码的（也正因如此它能穿过状态闸门，
与真实反转一致），换个状态/类型就不再忠实。

**给控制者的建议（你尚未裁定的"是否要加强为真查一次"）**：

1. **不建议**要求变异体真查 `ai_task`。`api` 层禁止依赖 repository（`.importlinter` 契约 1，
   `tasks.py:12-15` 逐字），要实现只能绕道 `query.py` 的新入口——那等于为测试在生产 service 上
   开一个"跳过归属判定"的口子，与本组"一条规则一处实现"的取向冲突，代价大于收益。
2. **建议**补一条**更便宜且更强**的判据：在 `api` 层做**调用顺序记录**——
   用 `monkeypatch.setattr` 把 `aicore.api.tasks.load_owned_task` / `load_task_result`
   换成记录型包装，然后断言 ① 冻结态顺序 = `["load_owned_task", "load_task_result"]`；
   ② 跨账号请求时 `load_task_result` **一次都没被调用**。这条：
   - 直接钉住不变量本身，不依赖"违约行才可观测"这条间接路径（合法行、无结果行都适用）；
   - 对任何形态的顺序反转都会红（包括不触发 `UnboundLocalError` 的写法）；
   - 仍是 `api` 层内部只读观测，不碰 repository、不碰共享夹具。
   现有那条状态码判据可作为端到端补充保留（**不**重复，两者判的东西不同）。
3. 报告 §11.8 第 4 条已**如实登记**了这条边界（"现拼快照的变异体没有读库"），我确认自述与代码一致。

---

## 3. M-1（`SUCCEEDED` 透出陈旧 `errorCode`）→ **ADDRESSED**

修法（唯一功能代码改动）：`api/tasks.py:316-318`

```python
        errorCode=(
            loaded.snapshot.error_code if loaded.snapshot.status == FAILED else None
        ),
```

### ① 是否真的只在 `FAILED` 给出——成立（我的端到端实测）

独立探针（自建沙盒 + 真组合根 + 真路由，未写任何文件）：

```
== 0. SUCCEEDED + stale error_code=4003 ==
   status= 200  keys= ['createdAt','errorCode','finishedAt','progress','result','status','taskId','type']
   errorCode present= True  value= None  raw contains 4003 = False
```

`404 → 404`？不适用；关键是**库列 `'4003'` 在 `SUCCEEDED` 上不再透出**，
且响应体里连字符串 `4003` 都不出现（`test_..._via_http` 与自己那条 `assert "4003" not in response.text` 同口径）。
取值用的是 `state.py` 的常量 `FAILED`（`tasks.py:70-75` 导入），不是字面量 —— 状态语义仍只有一处实现。

### ② 是否**误伤** `FAILED` 档——未误伤，且有**真反向对照**

我的实测：

```
== 0b. FAILED + error_code=4003 == errorCode= '4003'
```

判据侧的反向对照在 `_assert_failed_task_reports_error_code:869-875`
（`assert data["errorCode"] == error_code` + `isinstance(..., str)`，并另有
`assert data["result"] is None`），且 `test_failed_task_reports_error_code_as_a_string`
是 `@pytest.mark.parametrize("error_code", ["4003","5002"])` —— 一个"一律回 None"的实现
会当场把它判红。故判据**不是**"一律要 None"。

### ③ 是否动了 `errorCode: null`（键缺席）约定 / 引入 `response_model_exclude_none`——都没动

- 全局检索 `src/**/*.py`：`exclude_none` / `response_model_exclude` **零命中**。
- 键**在而值为 `null`**（不是缺键）的既有约定保持：我的探针在 `SUCCEEDED`/`MANUAL_REVIEW`
  两档都拿到 8 个键（含 `errorCode`/`result`/`finishedAt`）。
- 契约侧核对 `services/aicore/docs/openapi.yaml`：`required: [taskId, type, status, createdAt]`（L810）、
  `errorCode` 不在 required 里（L836-839）、`result` 可选（L829-835）——修正后的形状与之逐字一致。

### ④ `MANUAL_REVIEW` 态行为与契约一致——一致

```
== 0c. MANUAL_REVIEW + stale error_code=4003 == errorCode= None  finishedAt= '2026-07-15T10:31:00Z'  raw has 4003 = False
```

契约把 `errorCode` 只挂在 FAILED 上（L836-839「FAILED 时的业务码」），把 `finishedAt`
挂在三个终态上（L845-848「完成时间（SUCCEEDED/FAILED/MANUAL_REVIEW 时）」）。
修正后的行为 = `errorCode: null` + `finishedAt` 有值 ⇒ 与逐字契约一致；
`MANUAL_REVIEW` 在 M1 无触发者（由 `tests/structural/test_no_manual_review_writes.py` 守着），
故"只有代码、无专属用例"**可接受**（残余 ② ，见 §4）。

### 既有 `SerializeAsAny` 移除（Nit 2）——不削弱任何东西

`api/tasks.py` 里 `SerializeAsAny` 仅剩注释（L191-192），无功能引用。注释声称
"`SerializeAsAny[OcrResult] | None` 与 `OcrResult | None` 的 JSON schema 逐字相同"——
我实测该**字段注解**的 schema 两侧完全相同
（`{"anyOf":[{"$ref":"#/$defs/OcrResult"},{"type":"null"}],"default":null}`），
整模型比较的差异只在顶层 `title`（类名），与注解无关。**声明成立**。

---

## 4. 新发现（分级）

### Minor 1 — M-1 判据本体里有一条**恒真断言分支**（本会话第 6 次"恒真假绿"的形态）

- **位置**：`tests/api/test_task_poll.py:688-707`，问题行 `:702`
  ```python
  expected = data["errorCode"] if status == "FAILED" else None
  assert data["errorCode"] == expected, (...)
  ```
  `status == "FAILED"` 时 `expected` 就是 `data["errorCode"]` 本身 ⇒ **断言恒真**。
- **原始证据**（我直接导入该函数调用）：
  ```
  TAUTOLOGY CONFIRMED: helper passed with errorCode=THIS_IS_WRONG under status=FAILED
  # 同一函数、status=SUCCEEDED 时：
  AssertionError: `status=SUCCEEDED` 时 `errorCode` 必须是 None，实际 'THIS_IS_WRONG'——...
  ```
- **当前影响**：**无活的掩盖**。四个调用点全是 `status="SUCCEEDED"`
  （`:755`/`:777`/`:811`/`:829`），FAILED 档走 `_assert_failed_task_reports_error_code`
  （真断言）。故今天它只是**死分支**，不是假绿通道。
- **为什么仍然要记**：它坐在"判据本体"里，任何后来者按形参语义调用
  `status="FAILED"` 都会得到一条**永远为真的断言**；且自证 ④（`:831-839`）自称是
  "反向对照：说明这条判据不是一律要求 None"，**却从未用 FAILED 调过该判据**
  （只是直接断言变异体输出），措辞比事实强。
- **建议**：把形参删掉、函数名改为 `_assert_error_code_is_none_for_non_failed`（一行改动，语义自明）；
  或在 `status == "FAILED"` 分支改成"显式期望值由调用方给出"的断言。自证 ④ 的文案同时收紧。

### Minor 2 — 报告 §11.7 的"新增判据清单"少数一个用例，且算术自相矛盾

- **位置**：`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-7-report.md:626-639`。
  表里列 9 条并写「共 **9** 个新函数 + M-1 的 `FAILED` 档既有参数化不动 ⇒ 收集项 25 → **35**」。
- **原始证据**：
  ```
  $ git diff 6cf4516..6fd77d0 -- services/aicore/tests | Select-String '^\+def test_'
  → 10 条（含 test_values_that_only_pydantic_can_reject_return_500_5000_over_http，
        §11.7 表里**没有**它）
  # 静态计数：旧文件 24 个 def + 1 个 parametrize = 25；新文件 34 个 def + 1 个 parametrize = 35
  $ pytest --collect-only -q tests/api/test_task_poll.py  → "35 tests collected"
  ```
- **为什么是问题**：`25 → 35` 是对的，但"9 个新函数 ⇒ +10 收集项"不成立；§11.7 是控制者据以
  点收新增判据的表，漏一条会让"收集项 +10"的来源无法逐条对上。
- **建议**：补上该行（并说明它与另一条 M-2 HTTP 用例的关系，见 Minor 3）；或把"9"改成"10"。

### Minor 3 — 两条 M-2 HTTP 用例**逐字重复**（同一判据跑两遍）

- **位置**：`test_values_that_only_pydantic_can_reject_return_500_5000_over_http`（`:1955-1997`）
  与 `test_an_out_of_range_confidence_from_the_service_mapping_reaches_pydantic`（`:2000-2054`）。
- **原始证据**（脚本剥离 docstring 后逐语句比对）：
  ```
  A stmt count = 18   B stmt count = 18
  identical code bodies = True
  ```
  两者名称、docstring 不同（一个自称"HTTP 形态"、一个自称"走真路由的判据"），
  但**执行体与三条断言完全相同**（同一夹具前置、同一原始客户端、同一 `500`/`code=5000`/`"5.0" not in text`）。
- **为什么是问题**：它把一个判据计成两个收集项，让"25 → 35"里有一项是**重复计数**，
  读起来像两层覆盖；实际只覆盖一层。
- **建议**：删掉其中一条（保留名字更直白的那条），或让其中一条断言**另一件事**
  （例如断言原始响应 `message` 逐字为"服务内部错误"，把 §11.8 残余 ① 从"自述"变成判据）。

### Minor 4 — 残余 ③ 的自述**机制**不准确（结论仍成立）

- **位置**：`test_task_poll.py:1877-1883`、`task-7-report.md:445-449`、`progress.md:1140-1141`
  三处同口径写：「写一个枚举外的值会在 **SQLAlchemy 的绑定参数阶段**就抛 `LookupError`……
  **连脏行都插不进去**」。
- **我的独立实测**（沙盒 + 裸 SQL，与本文件 `_insert_result_row` 同一条路径）：
  ```
  == A. raw text() insert, validity=NOT_A_VALIDITY ==
     RESULT: INSERT SUCCEEDED (no exception)
     stored = NOT_A_VALIDITY
  == B. core insert through OcrResult.__table__, validity=NOT_A_VALIDITY ==
     RESULT: raised StatementError : (builtins.LookupError) 'NOT_A_VALIDITY' is not among the
     defined enum values. Enum name: ocr_result_validity. Possible values: VALID, EXPIRING, ...
  ```
  即：绑定期 `LookupError` 只在**经 ORM/Core 的 `Enum` 列**写时发生；**裸 SQL（`text()`）能写进去**
  ——而本文件造脏行用的正是裸 SQL（`:229-250`）。
- **但结论仍成立**（我又做了端到端实测）：这样插进去的脏行**到不了 pydantic**——
  读回时在 SQLAlchemy 的 Enum **结果处理器**上就炸（`sqltypes._object_value_for_elem`），
  位置是 `OcrRepo.get_by_id`（`repository/base.py::_select_one`）：
  ```
  == 3. validity=NOT_A_VALIDITY (raw-SQL dirty row) ==
     status= 500   body= {"code":5000,"message":"服务内部错误",...}
  # 服务端日志：LookupError: 'NOT_A_VALIDITY' is not among the defined enum values
  #             at ocr_repo.py:57 → base.py:301 → sqltypes.py:1716
  ```
  故"pydantic-only 枚举档不可达"这个**判断**是对的，只有**理由**（"插不进去"→"读不出来"）写错了。
- **为什么值得改**：按现文字，后来者会以为"这种脏行在库里不可能存在"，
  从而不会去想"读回层会以通用 5000 暴露数据异常"这条路径（那正是 I-2 关心的一类状态码差异）。
- **建议**：三处统一改成"**经 ORM 写**会在绑定期抛；**裸 SQL 能写进去，但读回时在
  SQLAlchemy 的 Enum 结果处理器上抛** ⇒ 仍到不了 pydantic"。

### Nit 5 — 一处文档交叉引用指向**不存在**的用例名

`test_task_poll.py:1846`：
```
由 `test_values_that_only_pydantic_can_reject_fail_loudly` 覆盖（修复轮新增）。
```
文件里没有这个名字（实际是 `..._return_500_5000_over_http` / `..._reaches_pydantic`）。
这是改名/拆分时的遗留，建议同步（否则后人按名搜不到落点，与 Minor 2 是同一处漂移的表征）。

### Nit 6 — I-1 自证 ② 的阳性对照没有喂同一份判据本体

`test_the_processing_state_gate_discriminates:2385-2389` 直接断言 `production_result is None`，
而未调用 `_assert_processing_result_is_empty(...)`（I-2 自证 ② 是喂了的）。
单断言函数下两者逻辑等价，仅**形式**上与"自证喂同一份判据"的口径不一致。

### Nit 7 — （观察，非本轮引入）`AiCoreError` 那档 500 的文案比 pydantic 逃逸那档**更泄露内部结构**

实测（同为本人身份）：

```
1) missing confidence  →  {"code":5000,"message":"ocr_result.fields_json 的元素缺契约必填键
                            ['confidence']：OcrField.required 是 ['confidence','fieldName','value']（openapi.yaml）",...}
2) confidence=5.0      →  {"code":5000,"message":"服务内部错误",...}
```

`openapi.yaml:158-159` 只规定「code=5000，堆栈只进日志不进响应体」——两档都合规，
但**"不一致"的方向与直觉相反**：业务档把内部列名（`ocr_result.fields_json`）与契约键清单
放进了响应文案。它**只对持有人可见**（同一行的越权请求一律 `403`/`2002`，见 §2 ①），
故不是跨账号泄露面，本轮也不在工单范围内；建议登记进 Task 9 清单（要么统一走通用文案，
要么把列名从文案里去掉）。

---

## 5. 残余风险独立评估（含实测）

### ① 逃出中间件的 `pydantic.ValidationError` vs service 的 `AiCoreError`：**实测结论**

探针：自建沙盒 + 真组合根 + `TestClient(app, raise_server_exceptions=False)`，取原始响应体。

```
== 2. confidence=5.0 (escaped ValidationError) ==
   status= 500
   body= {"code":5000,"message":"服务内部错误","data":null,"traceId":"a229dba7858a64b6","timestamp":"..."}
```

- **响应体里出现什么文案**：`message` = **`服务内部错误`**（通用文案），`code` = `5000`。
- **是否泄露内部结构或取值**：**否**。body 里没有 pydantic 的 `ValidationError` 明细、
  没有字段路径（`fields.0.confidence`）、没有 `input_value`、没有 `input_type`、没有异常类名/栈。
  取值 `5.0` 不在 body 中（新增用例 `assert "5.0" not in response.text` 与我这次实测一致）。
- **值得注意的是**：**服务端日志**里 `未预期异常` 那条 ERROR **带完整 traceback**，其中含
  `input_value=5.0, input_type=float` 与 `ocr_result` 的列名 —— 但 `openapi.yaml:158-159`
  恰好只要求"堆栈只进日志不进响应体"，日志侧的行为**合规**。
- **是否可被外部利用来区分内部状态**：**不能用于区分"别人的"内部状态**。
  要观察到文案差异，调用方必须是**该任务的持有人**（越权身份对同一批违约行一律 `403`/`2002`，
  见 §2 ① 的三档实测）；对自己的任务，两档差异不含任何"别人的"信息。
  另外两档的**状态码与业务码完全相同**（`500`/`5000`），不存在"用状态码区分层级"的预言机。
- **定级**：**不高于 Nit**（登记项，非缺陷），且与报告 §11.8 第 1 条的自述一致
  （"对外状态码与业务码一致，差别只在文案；两档响应体都没有回显结果内容"）。
  我唯一要补的是方向性提示（见 Nit 7）与"日志里有值"这一句。

### ② `MANUAL_REVIEW` 的 `errorCode` 收口只有代码、无专属用例

- 实测行为与契约一致（§3 ④：`errorCode=None`、`finishedAt` 有值）。
- 该态在 M1 **无触发者**，由 `tests/structural/test_no_manual_review_writes.py` 机械守着；
  报告 §11.8 第 3 条**主动登记**了"这是本轮唯一改了行为但没有直接判据的一处"。
- **我的判断：可接受，但有一处便宜的一步**——用例里本来就有一条现成的入口
  （`_set_task_columns(status="MANUAL_REVIEW", error_code="4003")`，我探针里就是这么做的），
  补 3 行就能把"MANUAL_REVIEW 不带 errorCode"变成常驻判据，成本极低。
  建议放进 Task 9 或本轮顺手补（**不是**阻断项）。

### ③ `validity` 枚举档 pydantic-only 用例"造不出来"的自述——**部分成立（结论成立、机制不成立）**

见 Minor 4：裸 SQL **能**插进去（我实测 `stored = NOT_A_VALIDITY`），ORM 写入才在绑定期抛；
但读回时在 SQLAlchemy 的 Enum 结果处理器上抛 `LookupError`，**到不了 service/pydantic**，
响应是通用 `500`/`5000`。故"这一档在本仓库数据形态下不可达"**成立**，
"连脏行都插不进去"**不成立**。`categoryMatch`/`needsManualReview` 是 `Boolean()` 列，
驱动/结果处理器会把任意整数收成布尔，同一结论（我没有单独实测这两列，列出为**未验**，见 §8）。

---

## 6. 门禁原始输出（我自己跑的，各一次、不并发）

```
$ cd D:\progrom\.worktrees\aicore-architecture\services\aicore ; $env:PYTHONUTF8='1'
$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration" -q
1482 passed, 13 skipped, 64 deselected, 9 warnings in 72.21s (0:01:12)

$ .\.venv\Scripts\python.exe -m pytest -o addopts="" -m integration -q
64 passed, 1495 deselected in 28.00s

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

- 默认段**独立复现**控制者的数字（`1482 / 13 / 64`；耗时 72.21s vs 69.97s，机器抖动）。
- 集成段**环境可用、真跑**（64 passed / **0 skipped** —— 夹具在连不上 MySQL/Redis 时是显式 skip，
  0 skip 说明连接真的建立了）。故集成段**算作已验**。
- `lint_imports` 作为模块名不存在（`No module named lint_imports`），入口是
  `.venv\Scripts\lint-imports.exe`（`import-linter>=2.15`）；这不是失败，是我第一次调用的命令形态不对，
  改用 console script 后通过。

**注**：`pytest` 用了 `-o addopts=""` 关闭默认 addopts（与本组口径一致）；
未加 `-p no:randomly` 也不影响结论（我复跑的数字与报告一致）。

---

## 7. 报告与台账核对（逐条对 diff）

| 核对项 | 结论 | 原始证据 |
|---|---|---|
| §11.2 `--shortstat 56ca576..015fd03` | **一字不差** | `4 files changed, 1317 insertions(+), 84 deletions(-)` |
| §11.2 `--shortstat 6cf4516..6fd77d0` | **一字不差** | `3 files changed, 915 insertions(+), 59 deletions(-)` |
| §11.2 `--numstat` 三行 | **一字不差** | `45/18`、`8/6`、`862/35` |
| §11.2 `--shortstat 56ca576..6fd77d0` | **一字不差** | `8 files changed, 3145 insertions(+), 97 deletions(-)` |
| §11.2 `--name-only` 三路径 | **一字不差** | `api/tasks.py` / `service/task/query.py` / `tests/api/test_task_poll.py` |
| §11.9 blob/提交/父 | **一字不差** | `0540f20a…`、`713ce7a1…`、`ced9c791…`；`6fd77d02…`；父 `6cf4516998…` |
| §11.4 "10 项行号全部核实更正" | **10/10 正确** | 用 `read` 工具逐项回读 `services/aicore/docs/openapi.yaml`：`830`(result.description)、`836`(errorCode)、`845`(finishedAt)、`810`(required)、`L808-849`(TaskResult 全文)、`767`(`OcrResult.required: [fields, matchResult]`)、`L836-839`、`L829-835`、`L822-828`、`156-157`(`'404'`) —— 全部命中 |
| §11.5(a) 三条新自证的"变异真的生效"断言 | **与代码一致** | I-1 `mutant_result is not None`；I-2 `500/5000 + "confidence" in text`；M-1 `mutant_data["errorCode"] == "4003"` + FAILED 反向对照 |
| §11.6 五道门禁 | **复现** | 见 §6（仅耗时为 72.21s / 28.00s） |
| §11.7 新增判据清单 | **少数一条 + 算术矛盾** | 见 Minor 2 |
| §11.8 残余风险 1/3/4 | **自述与代码一致**，但第 4 条（现拼快照）与第 3 条（枚举档）措辞需修 | 见 §2 ④、Minor 4 |
| `progress.md:1120-1142` 修复轮落账 | **无夸大** | `+915/−59`、`6fd77d0`、父 `6cf4516`、"4 Minor + 4 Nit 全改"（M-1 已升 Important，故 Minor 从 5 减 1）、`25 → 35`、默认/集成段数字——逐项与实测相符；**唯一问题**是 1140-1141 重复了 Minor 4 的错误机制 |
| "既有判据一字未松"（§11.7 末） | **成立** | `git diff … \| Select-String '^-'` 里与断言有关的删除只有 3 行：`assert data["result"] is None`（→ 更强的 `_assert_processing_result_is_empty`）、`assert data["errorCode"] is None, "SUCCEEDED 不得带 errorCode"`（→ `:657` 同条件、更长文案）、`assert data["result"] is None, "FAILED 时 result 为空（openapi.yaml:806）"`（→ `:877` 同条件、更新行号）。**没有删掉或放宽任何既有断言**；`_assert_denial_leaks_nothing` 本体未动 |

---

## 8. 未能验证的项（如实列出，不推测填空）

1. **修复前基线 `1472 passed` 我没有跑**。跑它需要取出旧版本文件（会改工作树），本轮纪律不允许。
   我只能在**结构**上证 `25 → 35`（旧 24 个 `def test_` + 1 组 parametrize；新 34 + 1；
   `pytest --collect-only` = 35），以及"既有断言只被等价或更严替换"。
2. **报告 §11.5(b) 提到的两个临时探针**（`test_zz_probe_red*.py`）文件已删，我无法复跑原文；
   其结论我用**自己的**端到端探针覆盖了（I-1 的状态闸门结论 = §1；M-2 的"绕不过响应模型"我**没有**独立复现，
   只核了 pydantic 层用例的断言内容与 `OcrField.confidence` 的契约边界 `maximum: 1`（`openapi.yaml:736-740`））。
3. **`categoryMatch` / `needsManualReview` 两列的"驱动层就收成布尔"**（Minor 4 的附带自述）
   我没有单独实测（只实测了 `validity` 那一列）。同一机制的判断我相信，但按纪律标为未验。
4. **MySQL 侧 `enum(...)` 原生枚举与 `sql_mode` 的关系**未在真库上实测
   （非严格模式下非法枚举值会变成 `''` 并告警），故"生产库里能否存在枚举脏值"这一点我**不主张**——
   我只主张：**沙盒（= 用例实际运行的环境）里裸 SQL 插得进去，但读不出到 pydantic**。
5. **§11.9 的"提交 1 之后、写报告之前 `git status --porcelain` 无输出"**属于历史过程陈述，
   无法回溯验证；我只能验证**现在**工作树干净。
6. **`.githooks` 在本沙箱是否物理不可执行**（报告 §11.6 的 `--no-verify` 理由）我没有核。

---

## 9. 卫生

- 本文件是本次唯一写入（`.superpowers/sdd/2026-09-20-aicore-ocr-k01/re-review-task-7.md`，
  该目录被 gitignore）。
- 受控文件**零变异**：所有探针都是 `python -c` 内存执行（临时内存库、内存变异模块），
  没有写任何 `src/`、`tests/` 文件，没有 `git checkout` / `git add` / commit。
- 收尾核验：

```
$ git status --porcelain
（无输出）
$ git diff --quiet -- services/aicore ; echo $LASTEXITCODE
0
```
