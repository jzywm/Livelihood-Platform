# Task 5 报告：`POST /aicore/ocr` 契约收口（Task 5.2）

> **本报告有两轮**：§1~§6 是**首轮**（Step 1~5）；末章「**§6 修复轮 1（R31）**」是控制者裁定后的修复轮。
> 首轮正文（含其"未改契约/实现"的结论与担忧 1）**按当时事实原样保留**，不追改；现状以修复轮为准。

- **状态**：完成（Step 1~5 全绿；Step 3 无缺口 ⇒ 首轮 **未改** `docs/openapi.yaml`、**未改** `src/`；
  修复轮按 R31 改了契约成功码 `'200'`→`'202'` 与一处 docstring，见末章）。
- **commit**：首轮 `398d91f`（测试）+ `21211a1`（本报告）；修复轮见末章。
- **新增行数（`git diff --cached --numstat`）**：`487  0  services/aicore/tests/api/test_ocr_contract.py`
  （提交前 `git diff --cached --name-only` 复核：暂存清单**只含**该路径）。
- **`test_ocr_submit.py` 未改**：见「§5 偏离与未做」第 1 条（该文件第 16 条的延伸用例**已经在**钉幂等键路径与新载荷的一致性）。

---

## §1 Step 1：新增 `services/aicore/tests/api/test_ocr_contract.py`（14 条）

| 用例 | 判据 | 期望值来源 |
|---|---|---|
| `test_request_schema_fields_match_the_contract_exactly` | `OcrRequest.model_fields` == 契约 `properties`；且契约 `required` ⊆ `properties` ⊆ 模型字段 | **现读** `openapi.yaml` |
| `test_request_field_comparison_discriminates` | 变异体（少 `scene` / 多 `region`，真 `create_model` 模型）⇒ 判据必红 + 阳性对照 | `pydantic.create_model` 变异体 |
| `test_enum_members_match_the_independent_contract_schemas[DocType/OcrScene]` | 两个 `StrEnum` 成员**逐值** == 契约里**独立枚举 schema** 的 `enum`；并钉住该字段在 `OcrRequest` 里确实是 `$ref` | **现读**契约 |
| `test_enum_comparison_discriminates` | 契约枚举多一个值 ⇒ 必红；阳性对照 | 内存变异现读结果（不落盘） |
| `test_the_document_we_read_really_carries_the_declared_values` | 接线自证：现读器真拿到了那两个枚举与 `TaskAccepted` 的键；契约文件里内联 `enum:` 行数 ≥ 10 | 工单 §2 的定档值（见 §3 说明） |
| `test_task_accepted_response_matches_the_contract` | 真提交回执键集合 == 契约 `TaskAccepted.properties`；`taskId` 命中契约 `pattern`；`status` == 契约声明的唯一取值 | **现读**契约（**不 import `TaskAccepted`**） |
| `test_task_accepted_comparison_discriminates` | 多键 / `taskId` 写死 / `status=SUCCEEDED` ⇒ 必红；阳性对照 | 内存变异体 |
| `test_scene_is_accepted_and_persisted_not_silently_dropped[三个枚举值]` | 裸 SQL 读回 `ai_task_202607.input_json`，`payload["scene"]` == 提交值 | `OcrScene` 成员 |
| `test_omitted_scene_is_persisted_as_an_explicit_null` | 没给 `scene` ⇒ 载荷键**仍在**、值为 `null` | 同上 |
| `test_scene_persistence_comparison_discriminates` | 把 `scene` 在落库前抹掉（内存变异 `api/ocr.py::submit_ocr_task`）⇒ 判据必红 | 与上两条**逐字同一份判据** |
| `test_the_orm_read_path_used_by_the_handler_also_sees_the_scene` | ORM 读回的 `input_json["scene"]` == 裸 SQL 读回的那一份 | 同上 |

- 夹具照工单：`api_client: TestClient` + `sandbox_engine: Engine`（只验响应形状处用 `client` 亦可，本文件统一走前者）；
  `clock` 在本文件内**重声明**一份最小的（跨测试文件 import 夹具名会与别的模块的 `clock` 相撞，
  与 `test_ocr_submit.py` / `test_task_poll.py` 同一处置）。
- 默认段**离线**（只用 sqlite 沙盒）、**无** `sleep`、**无**新增依赖（`pyyaml` 是既有开发依赖）。
- 契约路径取自既有先例 `tests/api/test_task_poll.py:45`（`PROJECT_ROOT / "docs" / "openapi.yaml"`）。

## §2 Step 2~4：命令与原始输出

（`$py = .\.venv\Scripts\python.exe`，cwd = `services\aicore`；每条命令均带 `-o addopts=""` 与显式 `-m`。）

| # | 命令 | 汇总行 |
|---|---|---|
| Step 2 | `& $py -m pytest tests/api/test_ocr_contract.py -o addopts="" -m "not integration" -q` | `14 passed in 3.74s` |
| Step 4 | `& $py -m pytest tests/api -o addopts="" -m "not integration" -q` | `79 passed, 1 warning in 9.36s`（基线 65 + 新增 14） |
| 门禁 1 | `& $py -m pytest -o addopts="" -m "not integration" -q` | `1449 passed, 13 skipped, 64 deselected, 1 warning in 66.53s`（基线 1435 + 14） |
| 门禁 2 | `& $py -m pytest -o addopts="" -m integration -q` | `64 passed, 1462 deselected in 29.46s` |
| 门禁 3 | `& $py -m ruff check .` | `All checks passed!`（exit 0）；另 `ruff format --check tests/api/test_ocr_contract.py` → `1 file already formatted` |
| 门禁 4 | `& $py -m mypy --strict src` | `Success: no issues found in 62 source files` |
| 门禁 5 | `& .\.venv\Scripts\lint-imports.exe` | `Contracts: 4 kept, 0 broken.` |

**Step 2 的红因（TDD 先红后绿，三次都是真红，不是形式）**：

1. `test_request_schema_fields...` 红：我一度把契约 `required` 与 `properties` 比**相等**
   （`实现缺少 ['scene']`）——契约里 `scene` 可选，正确口径是**子集**；已改为子集断言。
2. `test_task_accepted_comparison_discriminates` 红：我编的 `taskId` 字面量
   （`task_202607` + 27 位）不匹配契约 `pattern '^task_[0-9]{6}[0-9a-f]{21}$'`。**这条红恰好正面证明**
   `taskId` 的 pattern 断言有判别力（改用 21 位 hex 后绿）。
3. `test_scene_persistence_comparison_discriminates` 红：变异后第二次提交与对照提交用同一
   `imageKey`+`docType` ⇒ **命中幂等拿回对照那一行**，"变异生效了吗"永远是否。已给变异那次
   换 `imageKey` + 显式 `Idempotency-Key`（`_submit` 的 docstring 记了这次踩坑）。

**Step 3 结论：无缺口，故生产代码与契约都未改。** 逐项现读比对结果：

- `OcrRequest`：契约 `properties = {imageKey, docType, scene}`（`openapi.yaml:705-713`）、
  `required = [imageKey, docType]`（`:704`）；实现 `OcrRequest.model_fields` 三个字段逐字一致，
  必填由 `require_image_key` / `require_doc_type` 显式判定（与契约 `required` 对齐）。
- `DocType` / `OcrScene`：契约 `:695` / `:700` 与实现的 `StrEnum` 成员**逐值相等**。
- `TaskAccepted`：契约 `:783-797` 的 `properties = {taskId, status}`、`required` 同集、
  `pattern '^task_[0-9]{6}[0-9a-f]{21}$'`、`status.enum = [PROCESSING]`；实现回执逐项命中。
- 故**不存在**"契约声明了而实现缺"或"实现多出契约没有的字段"这两种需要二选一处置的形态。

**提交门复核（`.githooks/*` 在本沙箱物理不可执行，用 `--no-verify` + 逐项等价复核）**：

| 项 | 结果 |
|---|---|
| `git diff --cached --name-only` 只含我的路径 | ✅ `services/aicore/tests/api/test_ocr_contract.py` |
| `git diff --cached --check` | ✅ exit 0（`if ($LASTEXITCODE -ne 0) { throw }` 已过） |
| 冲突标记 `^(<<<<<<<|=======$|>>>>>>>)` | 0 |
| 行尾空白 / Tab | 0 / 0 |
| 文件末换行（且非双空行） | ✅ `ends_with_newline=True`、`ends_with_2newlines=False`、`has_CR=False` |
| 文件大小 | 25290 字节 ≪ 1MB |
| 私钥/凭据扫描（`BEGIN ... PRIVATE KEY`/`password=`/`secret=`/`AKIA…`） | 0 |
| 真实 `.env` | 未涉及（只新增 1 个测试文件） |
| Conventional Commits | `test(aicore): 现读契约钉住 OCR 提交接口的字段与响应形状` |
| `--amend` / push / 切分支 / `git add -A` / 子代理 / 新依赖 | 全部未使用 |

## §3 判别力自证

**(a) 常驻测试（每次门禁都在跑）**

- `test_request_field_comparison_discriminates`：两个**真** `create_model` 模型（少一个字段 / 多一个字段）
  ⇒ 逐字同一份 `_assert_equal_member_sets` 必红；并先跑阳性对照（真 `OcrRequest` 对齐真契约）排除"恒红"。
- `test_enum_comparison_discriminates`：内存里给现读的 `DocType.enum` 加 `ID_CARD` ⇒ 必红且红因点到该值；阳性对照同上。
- `test_task_accepted_comparison_discriminates`：多键 / `taskId` 写死 / `status=SUCCEEDED` 三个变异体 ⇒ 必红；阳性对照为真回执形状。
- `test_scene_persistence_comparison_discriminates`：内存变异 `api/ocr.py::submit_ocr_task`（把 `scene` 抹成 `None` 再转交真实现）
  ⇒ 先断言**变异真的生效**（载荷里 `scene` 是 `None`），再把**同一份判据**喂给变异后的行 ⇒ 必红。
- 「期望值 MUST NOT 抄自被测对象常量」的**两处显式例外**，各自附理由：
  1. `test_the_document_we_read_really_carries_the_declared_values` 里三个 `DocType` / 三个 `OcrScene` 字面量：
     它们是**工单 §2 表格逐字给出的定档值**（控制者已核死的独立事实源，对应 `openapi.yaml:695` / `:700`），
     **不是**从 `api/ocr.py` 读来的；判据本体是"包含"，作用是**接线自证**——挡住"解析器只读回半个文档"
     导致其它判据退化成"空集合 == 空集合"的假绿。真正的"相等"判定在另外三条按现读契约比实现的用例上。
  2. `test_task_accepted_comparison_discriminates` 里的 `real_shape` 字面量：
     它的角色是**变异喂料**（阳性对照 + 三个变异体的基底），不是对生产的期望值；
     理由与 `test_ocr_submit.py::_assert_distinct_tasks` 被自证复用时同一取向。

**(b) 生产变异探针（`src/` 物理改一处 → 跑 → 立即还原；探针代码不入库，已删）**

| 探针 | 变异（锚点命中数） | 结果（原始断言） |
|---|---|---|
| M1 | `api/ocr.py` 的 `DocType` 加成员 `ID_CARD`（1） | `FAILED …::test_enum_members_match_the_independent_contract_schemas[DocType]`；`AssertionError: DocType 的取值域 与现读契约不一致：实现多出 ['ID_CARD']，实现缺少 []`（1 failed, 1 passed） |
| M2 | `OcrRequest` 加字段 `region: str \| None = None`（1） | `FAILED …::test_request_schema_fields_match_the_contract_exactly`；`AssertionError: OcrRequest 的字段集合 与现读契约不一致：实现多出 ['region']，实现缺少 []` |
| M3 | `TaskAccepted` 加字段 `note: str \| None = None`（1） | `FAILED …::test_task_accepted_response_matches_the_contract`；`AssertionError: 受理回执的键集合 与现读契约不一致：实现多出 ['note']，实现缺少 []`（1 failed, 1 passed） |
| M4 | `service/task/submit.py:326` 把载荷 `"scene": scene` 改成 `"scene": None`（1） | `FAILED …[MERCHANT_ONBOARDING] / [CERT_RENEWAL] / [SUPERVISOR_REVIEW]` 三条全红；`AssertionError: 载荷里的 scene 应为 '…'，实际 None：场景值没有逐字落库` |

- 四个锚点都**恰好命中 1 次**（命中 0 或 >1 时探针自行 ABORT，不允许"什么都没变"的假绿）。
- 探针跑完 `git status --porcelain` 为空（`TREE_CLEAN`），随后**重跑**新文件：`14 passed`。

## §4 覆盖口径（该验的都验了）

- **三条判据**：判据一（请求字段）+ 判据二（受理回执）+ 判据三（`scene` 落库）全部落地；
  额外补了工单 §2 第 4 行要求的**枚举逐值比对**（含"必须单独比"的理由：`docType`/`scene` 在契约里是 `$ref`）。
- **集成段**：基线 `64 passed`（本机 MySQL `Running`、Redis `PING -> True`，真跑了）。
  **未新增集成用例**，理由：`scene` → 真 MySQL `input_json` 的判据**已存在**——
  `tests/integration/test_submit_mysql.py::test_submitted_payload_is_persisted_in_real_mysql`
  （单独跑过：`1 passed in 0.14s`，断言 `row["input_json"] == {"imageKey": …, "docType": …, "scene": scene}`）
  ⇒ 重复登记一遍只会增加维护面，不增加信息。

## §5 偏离与未做

1. **未修改 `test_ocr_submit.py`**（工单 Files 里列了它）。理由：它第 16 条的延伸用例
   `test_scene_is_validated_and_persisted_inside_the_payload`（:402）与
   `test_submitted_payload_is_persisted_so_the_handler_can_read_it`（:444）**已经在**钉
   "幂等键路径与新载荷的一致性"（前者用**新的显式幂等键**发非法 `scene`，并断言载荷里的 `scene`
   与请求逐字一致）；本任务要补的两条验收句落在新文件里更清楚（现读契约 vs 行为），
   故**不动**那个 977 行的高风险文件。**这是偏离工单 Files 的一项，如实登记。**
2. **契约里 `'200'` vs 实现 `202`**：既有用例（`test_ocr_submit.py:144`）已把该差异**显式钉住**
   （同时断言 202 与响应体契约），且已在 ledger 登记为控制者裁定 ⇒ 本任务**不新开**处置，
   `openapi.yaml` 的 `'200'` 保持原样。**担心的点见 §6 第 1 条。**
3. 未做的其它项：无。`--amend`/push/切分支/`git add -A`/子代理/新依赖**全未使用**；
   `docs/superpowers/**` 只新增本报告这一个文件（按 §4 的指定路径），台账/评审/工单一个字未动。

## §6 担忧（如实登记）

1. **`202` 与契约 `'200'` 的一致性风险仍在契约文本里**：本项目口径是 `openapi.yaml` 为"唯一可手改源"，
   而此处文档写 200、实现回 202。前端若按契约生成客户端并断言 200 会红。
   现状靠"用例显式钉住差异 + ledger 登记"兜着，**不是**文档层面的解决；建议控制者裁定后
   把 `openapi.yaml` 的 `'200'` 改成 `'202'`（或反过来），否则这条差异会一直被当作"已知噪音"。
2. **契约字段比对只比键集合，不比类型/描述/`example`**：`imageKey` 在契约里只是 `type: string`（无 `minLength`），
   实现也**不拒空串**（`api/ocr.py::require_image_key` 的 docstring 已登记该边界）；
   若哪天要收紧，得先改契约。本任务按"现读契约"办事，MUST NOT 擅自收紧。
3. **`OcrRequest` 不设 `extra="forbid"`**：契约未声明 `additionalProperties: false`，
   故多余字段被静默忽略（字段名写错仍会被必填判定拦住 → `400/1001`）。
   本任务的键集合判据会在**契约与实现之间**抓漂移，但抓不到"调用方多发了一个字段"这种运行期行为
   （那是契约层面的决定，不属本任务）。
4. **`input_json` 的 ORM 读回只在 sqlite 上验**：真 MySQL 的那一半在 `test_submit_mysql.py`（集成段，
   本轮 64 passed 覆盖）。若将来有人跳过集成段只跑默认段，`JSON` 列在真库上的形状就没有本文件的证据。

---

# §6 修复轮 1（R31：契约成功码改 `202`）

- **裁定**：控制者 R31 —— **契约改 `202`，以实现的响应码为准**。理由：`202` 是 Task 4.5 当时的控制者裁定
  （依据 `spec.md:30` 逐字「系统**立即返回**任务号与受理状态（`PROCESSING`）」+ `tasks.md` 4.5
  「**提交即写** `ai_task` 返回 `taskId`」+ RFC 9110 的 `202 Accepted` 定义），**当时只改了代码、没改契约**，
  故我上一轮看到的文本滞后是**遗留**，不是新问题。§6 担忧 1 就此关闭。
- **commit**：`d5a5a02`（`fix(aicore): R31 契约成功码同步为 202 并新增契约-路由一致性判据`，
  4 files / `+234 −7`：`openapi.yaml`、`api/ocr.py`（**仅 docstring**）、`test_ocr_contract.py`、本报告）。
  紧接其后一个 commit 只把本行补成这句说明（报告不能自指自身 hash，故本行的 hash 指**代码那一个**）。

## §6.1 改动文件（`git diff --cached --numstat`）

| 文件 | 改动 |
|---|---|
| `services/aicore/docs/openapi.yaml` | `/aicore/ocr` 的 `'200':` → `'202':`（`description: 受理成功，返回任务号（异步处理）` **原文保留**）+ 该响应处 12 行 YAML 注释（依据三条 / 判据文件名 / `openapi.apifox.json` 的已知缺口登记） |
| `services/aicore/src/aicore/api/ocr.py` | **仅 docstring**：模块 docstring 第 1 条的标题与正文从「HTTP `202`（而不是 openapi 里写的 `'200'`）」改成「HTTP `202`（**Task 5 修复轮 1 / R31 起，契约已同步为 `'202'`**）」，并补了那条新判据的名字。**`status_code=202` 与任何一行可执行代码都未改**（`git diff` 可核） |
| `services/aicore/tests/api/test_ocr_contract.py` | 新增 §5 两条用例 + 三个夹具助手（`_success_code_from_contract` / `_full_path` / `_app_route`）+ 两个模块常量（`OCR_PATH` / `OCR_METHOD`） |
| `docs/openapi.apifox.json` | **未动**（按 R31 第 3 条：外部工具生成物、仓库内无生成脚本 ⇒ 该文件里 `/aicore/ocr` 的成功码仍是 `200`，登记为**已知缺口**，待下次重生成时同步） |

## §6.2 新判据（本轮最有价值的产出）

`tests/api/test_ocr_contract.py::test_declared_success_response_matches_the_route(app: FastAPI)`：

- 现读 `openapi.yaml` 该 path+method 的 **唯一 2xx** 响应码（0 个或多个都立刻抛）；
- 在**已经装配好的 app** 上按 (路径, 方法) 找到真的 `APIRoute`（递归下钻 `include_router` 的包装层，
  只认公开类 `APIRoute`；找不到即抛，**绝不返回 `None`**）——为什么不在模块级 router 上找：
  那会绕开「这条路由到底有没有被 `app.include_router` 挂进 app」（本仓库 L2 同型缺陷的形态）；
- 断言 `route.status_code` **逐字等于**契约的成功码，且 `status_code` 必须是真整数
  （`type(...) is int`：`None` / `Response` 实例这两种形态下本判据没有可比值，必须显式失败，
  MUST NOT 被 `int(None)` 悄悄变成 0 后给出误导红因）；
- 配套**接线自证** `test_success_code_judge_finds_that_one_real_route`：① 阳性（真路由找得到、
  完整路径逐字等于契约键 `/aicore/ocr`）；② 阴性对照（不存在的路径 MUST 抛，证解析器不是"给什么都返回第一条"）；
  ③ 方法维度（`"POST"` 与 `OCR_METHOD` 找到同一对象）。

## §6.3 命令与原始输出（门禁各一次、不并发，每条带 `timeoutMs`）

| # | 命令 | 汇总行 |
|---|---|---|
| 定向 | `& $py -m pytest tests/api/test_ocr_contract.py -o addopts="" -m "not integration" -q` | `16 passed in 2.77s`（本轮前 14 ⇒ +2） |
| api 段 | `& $py -m pytest tests/api -o addopts="" -m "not integration" -q` | `81 passed, 1 warning in 7.78s`（上一轮 79 ⇒ +2） |
| 门禁 1 | `& $py -m pytest -o addopts="" -m "not integration" -q` | `1451 passed, 13 skipped, 64 deselected, 1 warning in 62.26s`（上一轮 1449 ⇒ +2） |
| 门禁 2 | `& $py -m pytest -o addopts="" -m integration -q` | `64 passed, 1464 deselected in 29.49s` |
| 门禁 3 | `& $py -m ruff check .` | `All checks passed!`（exit 0）；另 `ruff format tests/api/test_ocr_contract.py` → `1 file reformatted`（随后已格式化） |
| 门禁 4 | `& $py -m mypy --strict src` | `Success: no issues found in 62 source files` |
| 门禁 5 | `& .\.venv\Scripts\lint-imports.exe` | `Contracts: 4 kept, 0 broken.` |

**修好前的真实红（先红后绿，均非形式）**：

1. 新判据第一次跑就红在**解析器**上：`AssertionError: 在 app.routes 里找不到 POST /aicore/ocr（探到过 (no route)）`。
   根因：`route.matches(scope)` 返回的是 `(Match, scope)` **元组**，我写成 `if path in route.matches(...)`
   ——`Match.NONE` 是真值元组的一部分、成员判定又对 `Match` 枚举做 `in` ⇒ 既不选真路由也不抛错。
   已改为按 `.original_router` 下钻 + 只认 `APIRoute` + 逐字比 `_full_path`。
   这条红本身是"接线自证"价值的证据：没有它，一个"永远找不到路由"的解析器会让新判据**永远抛**，
   而看起来像"契约有问题"。
2. 同一轮里我还写出两处语法级缺陷（多余的 `or ()`、f-string 里嵌了成对双引号）——`pytest` 收集期即红，
   已修。

## §6.4 新判据的判别力自证（**双向**探针，改后即还原）

探针手法：临时改文件 → 跑定向用例 → **立即整文件还原**（`git status` 复核只剩本轮 3 个预期改动）。

| 探针 | 变异 | 结果（原始断言） |
|---|---|---|
| **A：契约改回 `200`** | `openapi.yaml` 的 `        '202':` → `        '200':`（锚点命中 1 次） | `FAILED …::test_declared_success_response_matches_the_route`；`AssertionError: POST /aicore/ocr 的成功码漂移了：契约声明 200、路由实际 202（/aicore/ocr）——契约与实现必须逐字一致（R31：以实现的 202 为准，契约已同步）`（1 failed, 15 deselected） |
| **B：路由改成 `200`** | `api/ocr.py` 的 `    status_code=202,` → `    status_code=200,`（锚点命中 1 次） | `FAILED …::test_declared_success_response_matches_the_route`；`AssertionError: POST /aicore/ocr 的成功码漂移了：契约声明 202、路由实际 200（/aicore/ocr）——…`（1 failed, 15 deselected） |
| 还原后 | 两条都不动 | `1 passed, 15 deselected` |

即：**契约侧漂移**与**实现侧漂移**都能被这一条判据机械抓住（上一轮的问题正是缺了它）。

## §6.5 偏离与未做

1. **`api/ocr.py` 的 docstring 超出行文范围**：R31 只要求改 `openapi.yaml` + 补判据。我额外动了该模块的
   **docstring**——因为原文逐字写着「HTTP `202`（而不是 openapi 里写的 `'200'`）」，契约同步后会变成
   **反向误导**（读者会以为文档仍写 200）。只改注释、**零行可执行代码**，且 `mypy --strict` / 全部用例复跑通过。
2. **`docs/openapi.apifox.json` 未动**（R31 第 3 条），其 `/aicore/ocr` 成功码仍写 `200` ⇒ 已登记为已知缺口
   （同时写进了 `openapi.yaml` 的注释与本节）。
3. **§5 偏离 1（未改 `test_ocr_submit.py`）保持不变**：本轮新增的判据落在新文件里，那个 977 行文件仍未动。
4. 纪律：`git diff --cached --check` 当门（throw）、`--no-verify` 提交、提交前复核暂存清单只含本轮路径；
   `--amend` / push / 切分支 / `git add -A` / 子代理 / 新依赖**全未使用**；探针用完即删；`docs/superpowers/**`
   只改本报告。

## §6.6 新增担忧

1. **同型的下一处就在旁边**：`/aicore/vision-review`（`openapi.yaml:190`）的成功响应也写着 `'200'` 而
   `description` 同样是「受理成功，返回任务号（异步处理）」——它是 M2 的接口、当前**没有实现**
   （`REGISTRY` 里 `VISION_REVIEW` 是"M1 未实现"），故本轮的判据**覆盖不到它**（判据按 path 收口）。
   建议该接口落地时（或控制者裁定后）把同一条判据扩成"契约里每个已实现的 path 都要有一条"，
   否则同一个坑会在 M2 再踩一次。
2. 本判据现读的是**契约文件**里该 path 的 `responses` 键集合；若将来有人把成功码写成 `default:`
   或 `2XX`，`_success_code_from_contract` 会以"恰好一个 2xx"的断言红——这是有意的（成功码必须定档），
   但会让那类"泛指写法"无法通过，需在此登记。

---

# §7 修复轮 2（评审 2 条 Important + 3 条 Minor）

- **状态**：完成，全绿；工作树干净。
- **commit**：`be56a1b`（解析器/自证/常驻变异初版 + §7 初稿）、`e3a6911`（§7 补过程记录）、
  **`1f12d8c`（本轮最终形态：解析器第三版"各层挂载前缀累加" + 更正自证里两处错误前提）**。
  其后如再有一个 commit，只用于补本行的说明文字（报告不能自指自身 hash）。
- **评审结论**：Spec ✅ / 质量 Approved，Critical 0；**无第四条恒真假绿**（4 条自证都带阳性对照、
  判据本体与真用例是同一函数对象）。
- **本轮最终计数**：契约用例 20 条（修复轮 1 为 16）；api 段 85；默认段 1455。

## §7.1 改动文件（`git diff --cached --numstat`）

| 文件 | 改动 |
|---|---|
| `services/aicore/tests/api/test_ocr_contract.py` | Important-1：重写路由解析（删掉错误的 `_full_path`，新增 `_routes_with_effective_paths` / `_app_route`）+ 自证与接线用例；Important-2：新增 2 条常驻变异用例 + `_mutant_module` 助手；Minor-3：模块 docstring 的数目对齐并补第 5 条 |
| `services/aicore/src/aicore/api/ocr.py` | **仅 docstring**（Minor-1）：契约来源不再写死行号（`L696-707` / `L774-786` 在 R31 之后已过时），改为按 schema 名字找 |
| `services/aicore/tests/api/test_ocr_submit.py` | **仅 docstring + 一条断言消息**（Minor-2）：删掉"`openapi.yaml:62` 写的是 `'200'`"这句 R31 之后已为假的话，改为 R31 口径（该文件其余部分仍按原决定不动） |

> **过程记录（一次自查发现并回退的越界）**：改 Minor-2 时我顺手对该文件跑了 `ruff format`，
> 它按行宽把**与本次无关的 16 行**也重排了（`git diff` 一度是 `+19 −21`）。
> 已确认 `ruff format` **不是本仓库的门禁项**（`.githooks/pre-commit` 只查冲突标记/行尾空白/大文件/
> 密钥/`.env`；门禁跑的是 `ruff check .`，新旧两种形态都过）⇒ 那批重排属**越界改动**，
> 已 `git checkout HEAD --` 还原后**只重贴目标两处**，最终该文件 diff = `+7 −4`。
> 纪律外的一条教训：**格式化工具不要对"只允许改一句"的文件整文件跑**。

## §7.2 Important-1：判据自身的假红 / 假绿（已修 + 判红证据）

**评审实测的两条错路**（我按"真源码 + 真挂法"复现，探针脚本在 `%TEMP%`，**已删除、不入库**）：

```text
== 额外前缀 /v2 ==
  有效路径: ['/aicore/ocr', '/aicore/tasks/{taskId}', '/health', '/v2/aicore/ocr']
  旧写法结果: 找到路由 status_code = 202 => 判据会【绿】(假绿)
== 双层 include /v2/inner ==
  有效路径: ['/v2/inner/aicore/ocr']
  旧写法结果: OLD: 找不到 POST /v2/inner/aicore/ocr => 判据会【红】但红因是找不到路由 (假红)
  内层 router 的 route.path 实测: []
```

> **两处更正（都是我自己写错、被"前置条件断言"抓出来的）**
>
> 1. **§6.3 对假红成因的归因不准**。§6.3 说是"`route.path` 是未折叠前缀的**相对**形态"（拼不齐）；
>    探针实测真正的成因是**遍历层数不足**：双层 include 时内层 router 的 `.routes` 里
>    **一个真 `APIRoute` 都没有**（输出末行 `[]`，全是包装对象），旧写法"只往下看一层"根本拿不到
>    路由对象。两种说法都会导致"找不到路由"，但修法不同——按实测的成因修才修得对。
> 2. **我一度用 `app.include_router(ocr.router, prefix="/v2")` 去造"假绿"，那是错的**。
>    实测该 app 的有效路径**同时**含 `/aicore/ocr` 与 `/v2/aicore/ocr`——额外挂载只会**新增**一条
>    路径，契约键**仍被服务**，判据**本来就该绿**。真正该红的形态是"**契约键不再被服务**"
>    （把 router 独占挂到 `/v2`：`/aicore/ocr` 不在有效路径里）。该错误写法已删，最终用例改用
>    `moved_app`（见下）。**这是本组"前置条件断言"第二次替我抓到错误推理**（第一次是修复轮 1 的
>    `required` 相等）。
>
> 另外，第三版解析器**不用** `app.url_path_for(name)`：它靠路由**名**反解路径，而同一条 router
> 挂两次时两层 `name` 相同、`url_path_for` 只回第一条（实测挂到 `/v2` 后仍返回 `/aicore/ocr`）
> ⇒ 会让"挂两次"静默判错。最终用**各层挂载前缀累加**（`include_context.prefix`，实测在包装对象上
> 可取到），每层前缀各自独立、无歧义。

**最终修法**（两条独立筛选，缺一不可）：

1. **有效路径**：`app.openapi()["paths"]`（FastAPI 按实际挂载渲染）——契约键不在里面即红
   （挡住"契约键不再被服务"那种假绿）；
2. **定位路由对象**：`_routes_with_effective_paths()` 递归下钻包装层、**累加各层挂载前缀**，
   再按有效路径 + 方法过滤（要求恰好 1 条）——挡住"只下一层就报找不到"那种假红，
   也挡住"按 `route.path` 相对形态误命中"。

**判红证据（常驻测试，每次门禁都跑）**：

| 用例 | 阳性对照 | 判红 / 判绿（原始断言消息） |
|---|---|---|
| `test_success_code_judge_is_not_fooled_by_a_re_mounted_router` | 真 `create_app()` 上绿 | `pytest.raises(AssertionError, match="有效路径")`：`契约声明的路径 /aicore/ocr 不在装配后 app 的有效路径里：['/aicore/tasks/{taskId}', '/v2/aicore/ocr']——路由被挂到了别的前缀下…` |
| 同上（双层 include 一侧） | 同上 | 判据在**有效路径** `/v2/inner/aicore/ocr` 上**绿**（旧写法在这里假红；前置条件断言正面钉住"内层 `.routes` 里真 `APIRoute` 数 = 0"，成因变了即红） |
| `test_success_code_judge_finds_that_one_real_route` | — | 接线自证：`submit_ocr` 的有效路径**恰好** `['/aicore/ocr']`；解析出的路由端点**就是** `submit_ocr`；`/health`（无 POST）MUST 抛 |

## §7.3 Important-2：探针固化成常驻测试（+ 与旧描述的一致性）

**做法（照本组 Task 2/3 的既有口径）**：判据本体抽成**唯一一份函数** + 变异**打在真源码**上 +
阳性对照。新增两条常驻用例（第 6 节，`_mutant_module` 在**内存**里 `compile`+`exec`，**文件从不被写**）：

| 常驻用例 | 变异（真源码，锚点必须恰好命中 1 次） | 判红 |
|---|---|---|
| `test_extra_field_injected_into_the_real_request_model_is_caught` | `api/ocr.py` 的 `    scene: str | None = None` → 追加 `    region: str | None = None` | `pytest.raises(AssertionError, match="实现多出")` |
| `test_scene_dropped_from_the_real_payload_is_caught` | `service/task/submit.py` 的 `"docType": doc_type, "scene": scene}` → `…"scene": None}` | `pytest.raises(AssertionError, match="载荷里的 scene")`，且先断言变异后拿到的 `taskId` **不同于**对照（防幂等把两次合并） |

两条都**先跑阳性对照**（真实现下判据绿）再跑变异；锚点命中数不是 1 就立刻抛（不让变异静默失效）。

**与 §3(b) / §6.4 的一致性说明（评审第 2 点）**：

- §3(b)（首轮）与 §6.4（修复轮 1）记的 M1~M4 是**一次性探针**：**临时改 `src/` 真文件 → 跑 → 立即整文件还原**
  （§6.4 原文已写明"临时改文件"，§3(b) 原文只写了表、没写手法 ⇒ 两份描述**确实不一致**，评审指出的问题成立）；
- 本轮**不再依赖那种手法**：M2/M4 两个最有价值的变异已固化成常驻测试，手法是**内存变异**（不写文件）；
- 因此现在的口径是：**M2/M4 = 内存变异（常驻）**；**M1（枚举加成员）/ M3（回执加字段）仍是文档记录的
  一次性探针**（同样以"临时改文件 + 还原"完成，未固化）；**契约侧的成功码变异 = 内存/临时改动两种都已覆盖**
  （§6.4 的 A 探针 + §7.2 的重挂自证）。M1/M3 的未固化**已如实登记**（需要时可按 `_mutant_module` 同样固化）。

## §7.4 Minor（按 R19 折进本批的三条，均已改）

1. `api/ocr.py` 模块 docstring 的契约来源**不再写死行号**（原文 `L696-707` / `L774-786` 在 R31 改契约后已过时；
   改成按 `components.schemas` 的名字找，并注明"写死就会随文档同步而过时"）。
2. `tests/api/test_ocr_submit.py:149` 那句"`openapi.yaml:62` 写的是 `'200'`"**已删**（R31 之后是假话），
   改成 R31 口径 + 指向新判据；断言消息里的"openapi 写 200 的差异已登记"同步改掉。
3. `test_ocr_contract.py` 模块 docstring 的数目对齐：**四条 → 补成五条**（第 5 条即 R31 判据），
   并加了一段"判别力"说明。
4. **其余 Minor 一律缓期、未顺手修**：`maxLength: 32` 未纳入比对、`/aicore/vision/reviews` 同型问题等。

## §7.5 命令与原始输出（门禁各一次、不并发，每条带 `timeoutMs`）

| # | 命令 | 汇总行（**本轮最终形态**） |
|---|---|---|
| 定向 | `& $py -m pytest tests/api/test_ocr_contract.py -o addopts="" -m "not integration" -q` | `20 passed in 5.07s`（修复轮 1 为 16 ⇒ +4） |
| api 段 | `& $py -m pytest tests/api -o addopts="" -m "not integration" -q` | `85 passed, 1 warning in 9.95s`（81 ⇒ +4） |
| 门禁 1 | `& $py -m pytest -o addopts="" -m "not integration" -q` | `1455 passed, 13 skipped, 64 deselected, 1 warning in 64.46s`（1451 ⇒ +4） |
| 门禁 2 | `& $py -m pytest -o addopts="" -m integration -q` | `64 passed, 1468 deselected in 29.48s` |
| 门禁 3 | `& $py -m ruff check .` | `All checks passed!`（exit 0） |
| 门禁 4 | `& $py -m mypy --strict src` | `Success: no issues found in 62 source files` |
| 门禁 5 | `& .\.venv\Scripts\lint-imports.exe` | `Contracts: 4 kept, 0 broken.` |

**修好前的真实红（本轮，共 5 次）**：

1. 换掉 `matches()` 初版后新判据红在 `_IncludedRouter` 上：
   `AssertionError: POST /aicore/ocr 命中的是 _IncludedRouter 而不是路由对象：读不到 status_code`
   ——根因：`_IncludedRouter.matches()` 对整棵子树就返回 `Match.FULL`，且它的命中 scope 是**空 dict**
   （拿不到真路由）。
2. 变异锚点 `"    scene: str | None = None\n"` 在 CRLF 文件里**命中 0 次**（我用 `\n` 拼锚点，
   而 `api/ocr.py` 是 CRLF）⇒ 常驻变异第一次跑就红在"锚点漂了"。已改成**不含换行**的锚点，
   并在 `_mutant_module` 里保留"命中数必须为 1"的硬断言。
3. 我一度在自证里断言"内层 router 的相对 `path` 是 `/aicore/ocr`"——探针实测为**空**
   （内层 `.routes` 里没有真 `APIRoute`），该前置条件已按实测改正（见 §7.2 的更正）。
4. 第三版解析器我先后试了 `matches()` 与 `url_path_for()` 两条路：前者红在
   "命中的是 `_IncludedRouter` 不是路由对象"（见第 1 条）；后者红在自证的**前置条件**上
   ——`include_router(ocr.router, prefix="/v2")` 之后 `url_path_for("submit_ocr")` **仍返回
   `/aicore/ocr`**（路由名相同 ⇒ 只回第一条）⇒ 证明它无法区分"同一 router 挂两次"，故弃用。
5. 我一度把"额外挂一层前缀"当成**假绿**场景写进自证，实测该 app 的有效路径**同时**含两条路径
   ⇒ 契约键**仍被服务**、判据本应绿：**我的前提是错的**（被 `moved_paths` 前置条件断言抓到）。
   已改成"契约键不再被服务"的 `moved_app` 形态（见 §7.2 更正第 2 条）。

## §7.6 偏离与未做

1. 报告 §6.3 对假红成因的描述**已被本轮实测更正**（见 §7.2 引注）；§6.3 正文按"当时事实原样保留"，
   更正写在 §7.2，避免两处都改造成"事后看起来一直对"。
2. 固化的是 M2/M4 两个变异；M1/M3 仍是一次性探针记录（如实登记，理由见 §7.3）。
3. 未做：`maxLength` 比对、`vision/reviews` 同型、把成功码判据推广到"每个已实现 path"——均按"缓期"处理。
4. 纪律同前：`--amend` / push / 切分支 / `git add -A` / 子代理 / 新依赖**全未使用**；探针脚本用完即删
   （`%TEMP%` 下，未入库）；`docs/superpowers/**` 只改本报告。
5. `review-task-5.md` 是评审者在工作区留下的**未跟踪文件**，**未 stage、未提交、未改动**。

## §7.7 新增担忧

1. **有效路径靠"各层挂载前缀累加"，而前缀取自框架的 `include_context.prefix`**：这是 FastAPI 的
   私有实现细节（评审原本也是因为 `route.include_context` 取不到而判 Important-1）。本判据在
   `_routes_with_effective_paths` 的 docstring 里写明了这条依赖，且**两条自证**会随框架行为变化
   立刻红（前缀取不到 ⇒ 有效路径变相对形态 ⇒ 前缀断言与"恰好 1 条"断言都会失败）——
   但升级 FastAPI 时这是首个要复跑的用例。
2. **常驻变异是"内存编译真源码"**：它锚在**字符串**上（`"docType": doc_type, "scene": scene}`、
   `    scene: str | None = None`）。源码换行风格或这行被重构，锚点会命中 0 次并**立刻红**（不会静默失效），
   但需要维护者按新形态改锚点——这是刻意的取舍（宁可红，不要假绿）。
2. 本判据现读的是**契约文件**里该 path 的 `responses` 键集合；若将来有人把成功码写成 `default:`
   或 `2XX`，`_success_code_from_contract` 会以"恰好一个 2xx"的断言红——这是有意的（成功码必须定档），
   但会让那类"泛指写法"无法通过，需在此登记。
