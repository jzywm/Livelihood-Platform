# Review package 5a4dea1..HEAD

## Commits

4e80c9f docs(aicore): 报告补入修复轮 1 的 commit 号
d5a5a02 fix(aicore): R31 契约成功码同步为 202 并新增契约-路由一致性判据
21211a1 docs(aicore): Task 5（2/2）报告——契约收口三条判据 + 四个生产变异探针
398d91f test(aicore): 现读契约钉住 OCR 提交接口的字段与响应形状

## Stat

 .../sdd/2026-09-20-aicore-ocr-k01/task-5-report.md | 250 +++++++++
 services/aicore/docs/openapi.yaml                  |  12 +-
 services/aicore/src/aicore/api/ocr.py              |  16 +-
 services/aicore/tests/api/test_ocr_contract.py     | 600 +++++++++++++++++++++
 4 files changed, 873 insertions(+), 5 deletions(-)

## Diff

```diff
diff --git a/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-5-report.md b/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-5-report.md
new file mode 100644
index 0000000..ab51476
--- /dev/null
+++ b/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-5-report.md
@@ -0,0 +1,250 @@
+# Task 5 报告：`POST /aicore/ocr` 契约收口（Task 5.2）
+
+> **本报告有两轮**：§1~§6 是**首轮**（Step 1~5）；末章「**§6 修复轮 1（R31）**」是控制者裁定后的修复轮。
+> 首轮正文（含其"未改契约/实现"的结论与担忧 1）**按当时事实原样保留**，不追改；现状以修复轮为准。
+
+- **状态**：完成（Step 1~5 全绿；Step 3 无缺口 ⇒ 首轮 **未改** `docs/openapi.yaml`、**未改** `src/`；
+  修复轮按 R31 改了契约成功码 `'200'`→`'202'` 与一处 docstring，见末章）。
+- **commit**：首轮 `398d91f`（测试）+ `21211a1`（本报告）；修复轮见末章。
+- **新增行数（`git diff --cached --numstat`）**：`487  0  services/aicore/tests/api/test_ocr_contract.py`
+  （提交前 `git diff --cached --name-only` 复核：暂存清单**只含**该路径）。
+- **`test_ocr_submit.py` 未改**：见「§5 偏离与未做」第 1 条（该文件第 16 条的延伸用例**已经在**钉幂等键路径与新载荷的一致性）。
+
+---
+
+## §1 Step 1：新增 `services/aicore/tests/api/test_ocr_contract.py`（14 条）
+
+| 用例 | 判据 | 期望值来源 |
+|---|---|---|
+| `test_request_schema_fields_match_the_contract_exactly` | `OcrRequest.model_fields` == 契约 `properties`；且契约 `required` ⊆ `properties` ⊆ 模型字段 | **现读** `openapi.yaml` |
+| `test_request_field_comparison_discriminates` | 变异体（少 `scene` / 多 `region`，真 `create_model` 模型）⇒ 判据必红 + 阳性对照 | `pydantic.create_model` 变异体 |
+| `test_enum_members_match_the_independent_contract_schemas[DocType/OcrScene]` | 两个 `StrEnum` 成员**逐值** == 契约里**独立枚举 schema** 的 `enum`；并钉住该字段在 `OcrRequest` 里确实是 `$ref` | **现读**契约 |
+| `test_enum_comparison_discriminates` | 契约枚举多一个值 ⇒ 必红；阳性对照 | 内存变异现读结果（不落盘） |
+| `test_the_document_we_read_really_carries_the_declared_values` | 接线自证：现读器真拿到了那两个枚举与 `TaskAccepted` 的键；契约文件里内联 `enum:` 行数 ≥ 10 | 工单 §2 的定档值（见 §3 说明） |
+| `test_task_accepted_response_matches_the_contract` | 真提交回执键集合 == 契约 `TaskAccepted.properties`；`taskId` 命中契约 `pattern`；`status` == 契约声明的唯一取值 | **现读**契约（**不 import `TaskAccepted`**） |
+| `test_task_accepted_comparison_discriminates` | 多键 / `taskId` 写死 / `status=SUCCEEDED` ⇒ 必红；阳性对照 | 内存变异体 |
+| `test_scene_is_accepted_and_persisted_not_silently_dropped[三个枚举值]` | 裸 SQL 读回 `ai_task_202607.input_json`，`payload["scene"]` == 提交值 | `OcrScene` 成员 |
+| `test_omitted_scene_is_persisted_as_an_explicit_null` | 没给 `scene` ⇒ 载荷键**仍在**、值为 `null` | 同上 |
+| `test_scene_persistence_comparison_discriminates` | 把 `scene` 在落库前抹掉（内存变异 `api/ocr.py::submit_ocr_task`）⇒ 判据必红 | 与上两条**逐字同一份判据** |
+| `test_the_orm_read_path_used_by_the_handler_also_sees_the_scene` | ORM 读回的 `input_json["scene"]` == 裸 SQL 读回的那一份 | 同上 |
+
+- 夹具照工单：`api_client: TestClient` + `sandbox_engine: Engine`（只验响应形状处用 `client` 亦可，本文件统一走前者）；
+  `clock` 在本文件内**重声明**一份最小的（跨测试文件 import 夹具名会与别的模块的 `clock` 相撞，
+  与 `test_ocr_submit.py` / `test_task_poll.py` 同一处置）。
+- 默认段**离线**（只用 sqlite 沙盒）、**无** `sleep`、**无**新增依赖（`pyyaml` 是既有开发依赖）。
+- 契约路径取自既有先例 `tests/api/test_task_poll.py:45`（`PROJECT_ROOT / "docs" / "openapi.yaml"`）。
+
+## §2 Step 2~4：命令与原始输出
+
+（`$py = .\.venv\Scripts\python.exe`，cwd = `services\aicore`；每条命令均带 `-o addopts=""` 与显式 `-m`。）
+
+| # | 命令 | 汇总行 |
+|---|---|---|
+| Step 2 | `& $py -m pytest tests/api/test_ocr_contract.py -o addopts="" -m "not integration" -q` | `14 passed in 3.74s` |
+| Step 4 | `& $py -m pytest tests/api -o addopts="" -m "not integration" -q` | `79 passed, 1 warning in 9.36s`（基线 65 + 新增 14） |
+| 门禁 1 | `& $py -m pytest -o addopts="" -m "not integration" -q` | `1449 passed, 13 skipped, 64 deselected, 1 warning in 66.53s`（基线 1435 + 14） |
+| 门禁 2 | `& $py -m pytest -o addopts="" -m integration -q` | `64 passed, 1462 deselected in 29.46s` |
+| 门禁 3 | `& $py -m ruff check .` | `All checks passed!`（exit 0）；另 `ruff format --check tests/api/test_ocr_contract.py` → `1 file already formatted` |
+| 门禁 4 | `& $py -m mypy --strict src` | `Success: no issues found in 62 source files` |
+| 门禁 5 | `& .\.venv\Scripts\lint-imports.exe` | `Contracts: 4 kept, 0 broken.` |
+
+**Step 2 的红因（TDD 先红后绿，三次都是真红，不是形式）**：
+
+1. `test_request_schema_fields...` 红：我一度把契约 `required` 与 `properties` 比**相等**
+   （`实现缺少 ['scene']`）——契约里 `scene` 可选，正确口径是**子集**；已改为子集断言。
+2. `test_task_accepted_comparison_discriminates` 红：我编的 `taskId` 字面量
+   （`task_202607` + 27 位）不匹配契约 `pattern '^task_[0-9]{6}[0-9a-f]{21}$'`。**这条红恰好正面证明**
+   `taskId` 的 pattern 断言有判别力（改用 21 位 hex 后绿）。
+3. `test_scene_persistence_comparison_discriminates` 红：变异后第二次提交与对照提交用同一
+   `imageKey`+`docType` ⇒ **命中幂等拿回对照那一行**，"变异生效了吗"永远是否。已给变异那次
+   换 `imageKey` + 显式 `Idempotency-Key`（`_submit` 的 docstring 记了这次踩坑）。
+
+**Step 3 结论：无缺口，故生产代码与契约都未改。** 逐项现读比对结果：
+
+- `OcrRequest`：契约 `properties = {imageKey, docType, scene}`（`openapi.yaml:705-713`）、
+  `required = [imageKey, docType]`（`:704`）；实现 `OcrRequest.model_fields` 三个字段逐字一致，
+  必填由 `require_image_key` / `require_doc_type` 显式判定（与契约 `required` 对齐）。
+- `DocType` / `OcrScene`：契约 `:695` / `:700` 与实现的 `StrEnum` 成员**逐值相等**。
+- `TaskAccepted`：契约 `:783-797` 的 `properties = {taskId, status}`、`required` 同集、
+  `pattern '^task_[0-9]{6}[0-9a-f]{21}$'`、`status.enum = [PROCESSING]`；实现回执逐项命中。
+- 故**不存在**"契约声明了而实现缺"或"实现多出契约没有的字段"这两种需要二选一处置的形态。
+
+**提交门复核（`.githooks/*` 在本沙箱物理不可执行，用 `--no-verify` + 逐项等价复核）**：
+
+| 项 | 结果 |
+|---|---|
+| `git diff --cached --name-only` 只含我的路径 | ✅ `services/aicore/tests/api/test_ocr_contract.py` |
+| `git diff --cached --check` | ✅ exit 0（`if ($LASTEXITCODE -ne 0) { throw }` 已过） |
+| 冲突标记 `^(<<<<<<<|=======$|>>>>>>>)` | 0 |
+| 行尾空白 / Tab | 0 / 0 |
+| 文件末换行（且非双空行） | ✅ `ends_with_newline=True`、`ends_with_2newlines=False`、`has_CR=False` |
+| 文件大小 | 25290 字节 ≪ 1MB |
+| 私钥/凭据扫描（`BEGIN ... PRIVATE KEY`/`password=`/`secret=`/`AKIA…`） | 0 |
+| 真实 `.env` | 未涉及（只新增 1 个测试文件） |
+| Conventional Commits | `test(aicore): 现读契约钉住 OCR 提交接口的字段与响应形状` |
+| `--amend` / push / 切分支 / `git add -A` / 子代理 / 新依赖 | 全部未使用 |
+
+## §3 判别力自证
+
+**(a) 常驻测试（每次门禁都在跑）**
+
+- `test_request_field_comparison_discriminates`：两个**真** `create_model` 模型（少一个字段 / 多一个字段）
+  ⇒ 逐字同一份 `_assert_equal_member_sets` 必红；并先跑阳性对照（真 `OcrRequest` 对齐真契约）排除"恒红"。
+- `test_enum_comparison_discriminates`：内存里给现读的 `DocType.enum` 加 `ID_CARD` ⇒ 必红且红因点到该值；阳性对照同上。
+- `test_task_accepted_comparison_discriminates`：多键 / `taskId` 写死 / `status=SUCCEEDED` 三个变异体 ⇒ 必红；阳性对照为真回执形状。
+- `test_scene_persistence_comparison_discriminates`：内存变异 `api/ocr.py::submit_ocr_task`（把 `scene` 抹成 `None` 再转交真实现）
+  ⇒ 先断言**变异真的生效**（载荷里 `scene` 是 `None`），再把**同一份判据**喂给变异后的行 ⇒ 必红。
+- 「期望值 MUST NOT 抄自被测对象常量」的**两处显式例外**，各自附理由：
+  1. `test_the_document_we_read_really_carries_the_declared_values` 里三个 `DocType` / 三个 `OcrScene` 字面量：
+     它们是**工单 §2 表格逐字给出的定档值**（控制者已核死的独立事实源，对应 `openapi.yaml:695` / `:700`），
+     **不是**从 `api/ocr.py` 读来的；判据本体是"包含"，作用是**接线自证**——挡住"解析器只读回半个文档"
+     导致其它判据退化成"空集合 == 空集合"的假绿。真正的"相等"判定在另外三条按现读契约比实现的用例上。
+  2. `test_task_accepted_comparison_discriminates` 里的 `real_shape` 字面量：
+     它的角色是**变异喂料**（阳性对照 + 三个变异体的基底），不是对生产的期望值；
+     理由与 `test_ocr_submit.py::_assert_distinct_tasks` 被自证复用时同一取向。
+
+**(b) 生产变异探针（`src/` 物理改一处 → 跑 → 立即还原；探针代码不入库，已删）**
+
+| 探针 | 变异（锚点命中数） | 结果（原始断言） |
+|---|---|---|
+| M1 | `api/ocr.py` 的 `DocType` 加成员 `ID_CARD`（1） | `FAILED …::test_enum_members_match_the_independent_contract_schemas[DocType]`；`AssertionError: DocType 的取值域 与现读契约不一致：实现多出 ['ID_CARD']，实现缺少 []`（1 failed, 1 passed） |
+| M2 | `OcrRequest` 加字段 `region: str \| None = None`（1） | `FAILED …::test_request_schema_fields_match_the_contract_exactly`；`AssertionError: OcrRequest 的字段集合 与现读契约不一致：实现多出 ['region']，实现缺少 []` |
+| M3 | `TaskAccepted` 加字段 `note: str \| None = None`（1） | `FAILED …::test_task_accepted_response_matches_the_contract`；`AssertionError: 受理回执的键集合 与现读契约不一致：实现多出 ['note']，实现缺少 []`（1 failed, 1 passed） |
+| M4 | `service/task/submit.py:326` 把载荷 `"scene": scene` 改成 `"scene": None`（1） | `FAILED …[MERCHANT_ONBOARDING] / [CERT_RENEWAL] / [SUPERVISOR_REVIEW]` 三条全红；`AssertionError: 载荷里的 scene 应为 '…'，实际 None：场景值没有逐字落库` |
+
+- 四个锚点都**恰好命中 1 次**（命中 0 或 >1 时探针自行 ABORT，不允许"什么都没变"的假绿）。
+- 探针跑完 `git status --porcelain` 为空（`TREE_CLEAN`），随后**重跑**新文件：`14 passed`。
+
+## §4 覆盖口径（该验的都验了）
+
+- **三条判据**：判据一（请求字段）+ 判据二（受理回执）+ 判据三（`scene` 落库）全部落地；
+  额外补了工单 §2 第 4 行要求的**枚举逐值比对**（含"必须单独比"的理由：`docType`/`scene` 在契约里是 `$ref`）。
+- **集成段**：基线 `64 passed`（本机 MySQL `Running`、Redis `PING -> True`，真跑了）。
+  **未新增集成用例**，理由：`scene` → 真 MySQL `input_json` 的判据**已存在**——
+  `tests/integration/test_submit_mysql.py::test_submitted_payload_is_persisted_in_real_mysql`
+  （单独跑过：`1 passed in 0.14s`，断言 `row["input_json"] == {"imageKey": …, "docType": …, "scene": scene}`）
+  ⇒ 重复登记一遍只会增加维护面，不增加信息。
+
+## §5 偏离与未做
+
+1. **未修改 `test_ocr_submit.py`**（工单 Files 里列了它）。理由：它第 16 条的延伸用例
+   `test_scene_is_validated_and_persisted_inside_the_payload`（:402）与
+   `test_submitted_payload_is_persisted_so_the_handler_can_read_it`（:444）**已经在**钉
+   "幂等键路径与新载荷的一致性"（前者用**新的显式幂等键**发非法 `scene`，并断言载荷里的 `scene`
+   与请求逐字一致）；本任务要补的两条验收句落在新文件里更清楚（现读契约 vs 行为），
+   故**不动**那个 977 行的高风险文件。**这是偏离工单 Files 的一项，如实登记。**
+2. **契约里 `'200'` vs 实现 `202`**：既有用例（`test_ocr_submit.py:144`）已把该差异**显式钉住**
+   （同时断言 202 与响应体契约），且已在 ledger 登记为控制者裁定 ⇒ 本任务**不新开**处置，
+   `openapi.yaml` 的 `'200'` 保持原样。**担心的点见 §6 第 1 条。**
+3. 未做的其它项：无。`--amend`/push/切分支/`git add -A`/子代理/新依赖**全未使用**；
+   `docs/superpowers/**` 只新增本报告这一个文件（按 §4 的指定路径），台账/评审/工单一个字未动。
+
+## §6 担忧（如实登记）
+
+1. **`202` 与契约 `'200'` 的一致性风险仍在契约文本里**：本项目口径是 `openapi.yaml` 为"唯一可手改源"，
+   而此处文档写 200、实现回 202。前端若按契约生成客户端并断言 200 会红。
+   现状靠"用例显式钉住差异 + ledger 登记"兜着，**不是**文档层面的解决；建议控制者裁定后
+   把 `openapi.yaml` 的 `'200'` 改成 `'202'`（或反过来），否则这条差异会一直被当作"已知噪音"。
+2. **契约字段比对只比键集合，不比类型/描述/`example`**：`imageKey` 在契约里只是 `type: string`（无 `minLength`），
+   实现也**不拒空串**（`api/ocr.py::require_image_key` 的 docstring 已登记该边界）；
+   若哪天要收紧，得先改契约。本任务按"现读契约"办事，MUST NOT 擅自收紧。
+3. **`OcrRequest` 不设 `extra="forbid"`**：契约未声明 `additionalProperties: false`，
+   故多余字段被静默忽略（字段名写错仍会被必填判定拦住 → `400/1001`）。
+   本任务的键集合判据会在**契约与实现之间**抓漂移，但抓不到"调用方多发了一个字段"这种运行期行为
+   （那是契约层面的决定，不属本任务）。
+4. **`input_json` 的 ORM 读回只在 sqlite 上验**：真 MySQL 的那一半在 `test_submit_mysql.py`（集成段，
+   本轮 64 passed 覆盖）。若将来有人跳过集成段只跑默认段，`JSON` 列在真库上的形状就没有本文件的证据。
+
+---
+
+# §6 修复轮 1（R31：契约成功码改 `202`）
+
+- **裁定**：控制者 R31 —— **契约改 `202`，以实现的响应码为准**。理由：`202` 是 Task 4.5 当时的控制者裁定
+  （依据 `spec.md:30` 逐字「系统**立即返回**任务号与受理状态（`PROCESSING`）」+ `tasks.md` 4.5
+  「**提交即写** `ai_task` 返回 `taskId`」+ RFC 9110 的 `202 Accepted` 定义），**当时只改了代码、没改契约**，
+  故我上一轮看到的文本滞后是**遗留**，不是新问题。§6 担忧 1 就此关闭。
+- **commit**：`d5a5a02`（`fix(aicore): R31 契约成功码同步为 202 并新增契约-路由一致性判据`，
+  4 files / `+234 −7`：`openapi.yaml`、`api/ocr.py`（**仅 docstring**）、`test_ocr_contract.py`、本报告）。
+  紧接其后一个 commit 只把本行补成这句说明（报告不能自指自身 hash，故本行的 hash 指**代码那一个**）。
+
+## §6.1 改动文件（`git diff --cached --numstat`）
+
+| 文件 | 改动 |
+|---|---|
+| `services/aicore/docs/openapi.yaml` | `/aicore/ocr` 的 `'200':` → `'202':`（`description: 受理成功，返回任务号（异步处理）` **原文保留**）+ 该响应处 12 行 YAML 注释（依据三条 / 判据文件名 / `openapi.apifox.json` 的已知缺口登记） |
+| `services/aicore/src/aicore/api/ocr.py` | **仅 docstring**：模块 docstring 第 1 条的标题与正文从「HTTP `202`（而不是 openapi 里写的 `'200'`）」改成「HTTP `202`（**Task 5 修复轮 1 / R31 起，契约已同步为 `'202'`**）」，并补了那条新判据的名字。**`status_code=202` 与任何一行可执行代码都未改**（`git diff` 可核） |
+| `services/aicore/tests/api/test_ocr_contract.py` | 新增 §5 两条用例 + 三个夹具助手（`_success_code_from_contract` / `_full_path` / `_app_route`）+ 两个模块常量（`OCR_PATH` / `OCR_METHOD`） |
+| `docs/openapi.apifox.json` | **未动**（按 R31 第 3 条：外部工具生成物、仓库内无生成脚本 ⇒ 该文件里 `/aicore/ocr` 的成功码仍是 `200`，登记为**已知缺口**，待下次重生成时同步） |
+
+## §6.2 新判据（本轮最有价值的产出）
+
+`tests/api/test_ocr_contract.py::test_declared_success_response_matches_the_route(app: FastAPI)`：
+
+- 现读 `openapi.yaml` 该 path+method 的 **唯一 2xx** 响应码（0 个或多个都立刻抛）；
+- 在**已经装配好的 app** 上按 (路径, 方法) 找到真的 `APIRoute`（递归下钻 `include_router` 的包装层，
+  只认公开类 `APIRoute`；找不到即抛，**绝不返回 `None`**）——为什么不在模块级 router 上找：
+  那会绕开「这条路由到底有没有被 `app.include_router` 挂进 app」（本仓库 L2 同型缺陷的形态）；
+- 断言 `route.status_code` **逐字等于**契约的成功码，且 `status_code` 必须是真整数
+  （`type(...) is int`：`None` / `Response` 实例这两种形态下本判据没有可比值，必须显式失败，
+  MUST NOT 被 `int(None)` 悄悄变成 0 后给出误导红因）；
+- 配套**接线自证** `test_success_code_judge_finds_that_one_real_route`：① 阳性（真路由找得到、
+  完整路径逐字等于契约键 `/aicore/ocr`）；② 阴性对照（不存在的路径 MUST 抛，证解析器不是"给什么都返回第一条"）；
+  ③ 方法维度（`"POST"` 与 `OCR_METHOD` 找到同一对象）。
+
+## §6.3 命令与原始输出（门禁各一次、不并发，每条带 `timeoutMs`）
+
+| # | 命令 | 汇总行 |
+|---|---|---|
+| 定向 | `& $py -m pytest tests/api/test_ocr_contract.py -o addopts="" -m "not integration" -q` | `16 passed in 2.77s`（本轮前 14 ⇒ +2） |
+| api 段 | `& $py -m pytest tests/api -o addopts="" -m "not integration" -q` | `81 passed, 1 warning in 7.78s`（上一轮 79 ⇒ +2） |
+| 门禁 1 | `& $py -m pytest -o addopts="" -m "not integration" -q` | `1451 passed, 13 skipped, 64 deselected, 1 warning in 62.26s`（上一轮 1449 ⇒ +2） |
+| 门禁 2 | `& $py -m pytest -o addopts="" -m integration -q` | `64 passed, 1464 deselected in 29.49s` |
+| 门禁 3 | `& $py -m ruff check .` | `All checks passed!`（exit 0）；另 `ruff format tests/api/test_ocr_contract.py` → `1 file reformatted`（随后已格式化） |
+| 门禁 4 | `& $py -m mypy --strict src` | `Success: no issues found in 62 source files` |
+| 门禁 5 | `& .\.venv\Scripts\lint-imports.exe` | `Contracts: 4 kept, 0 broken.` |
+
+**修好前的真实红（先红后绿，均非形式）**：
+
+1. 新判据第一次跑就红在**解析器**上：`AssertionError: 在 app.routes 里找不到 POST /aicore/ocr（探到过 (no route)）`。
+   根因：`route.matches(scope)` 返回的是 `(Match, scope)` **元组**，我写成 `if path in route.matches(...)`
+   ——`Match.NONE` 是真值元组的一部分、成员判定又对 `Match` 枚举做 `in` ⇒ 既不选真路由也不抛错。
+   已改为按 `.original_router` 下钻 + 只认 `APIRoute` + 逐字比 `_full_path`。
+   这条红本身是"接线自证"价值的证据：没有它，一个"永远找不到路由"的解析器会让新判据**永远抛**，
+   而看起来像"契约有问题"。
+2. 同一轮里我还写出两处语法级缺陷（多余的 `or ()`、f-string 里嵌了成对双引号）——`pytest` 收集期即红，
+   已修。
+
+## §6.4 新判据的判别力自证（**双向**探针，改后即还原）
+
+探针手法：临时改文件 → 跑定向用例 → **立即整文件还原**（`git status` 复核只剩本轮 3 个预期改动）。
+
+| 探针 | 变异 | 结果（原始断言） |
+|---|---|---|
+| **A：契约改回 `200`** | `openapi.yaml` 的 `        '202':` → `        '200':`（锚点命中 1 次） | `FAILED …::test_declared_success_response_matches_the_route`；`AssertionError: POST /aicore/ocr 的成功码漂移了：契约声明 200、路由实际 202（/aicore/ocr）——契约与实现必须逐字一致（R31：以实现的 202 为准，契约已同步）`（1 failed, 15 deselected） |
+| **B：路由改成 `200`** | `api/ocr.py` 的 `    status_code=202,` → `    status_code=200,`（锚点命中 1 次） | `FAILED …::test_declared_success_response_matches_the_route`；`AssertionError: POST /aicore/ocr 的成功码漂移了：契约声明 202、路由实际 200（/aicore/ocr）——…`（1 failed, 15 deselected） |
+| 还原后 | 两条都不动 | `1 passed, 15 deselected` |
+
+即：**契约侧漂移**与**实现侧漂移**都能被这一条判据机械抓住（上一轮的问题正是缺了它）。
+
+## §6.5 偏离与未做
+
+1. **`api/ocr.py` 的 docstring 超出行文范围**：R31 只要求改 `openapi.yaml` + 补判据。我额外动了该模块的
+   **docstring**——因为原文逐字写着「HTTP `202`（而不是 openapi 里写的 `'200'`）」，契约同步后会变成
+   **反向误导**（读者会以为文档仍写 200）。只改注释、**零行可执行代码**，且 `mypy --strict` / 全部用例复跑通过。
+2. **`docs/openapi.apifox.json` 未动**（R31 第 3 条），其 `/aicore/ocr` 成功码仍写 `200` ⇒ 已登记为已知缺口
+   （同时写进了 `openapi.yaml` 的注释与本节）。
+3. **§5 偏离 1（未改 `test_ocr_submit.py`）保持不变**：本轮新增的判据落在新文件里，那个 977 行文件仍未动。
+4. 纪律：`git diff --cached --check` 当门（throw）、`--no-verify` 提交、提交前复核暂存清单只含本轮路径；
+   `--amend` / push / 切分支 / `git add -A` / 子代理 / 新依赖**全未使用**；探针用完即删；`docs/superpowers/**`
+   只改本报告。
+
+## §6.6 新增担忧
+
+1. **同型的下一处就在旁边**：`/aicore/vision-review`（`openapi.yaml:190`）的成功响应也写着 `'200'` 而
+   `description` 同样是「受理成功，返回任务号（异步处理）」——它是 M2 的接口、当前**没有实现**
+   （`REGISTRY` 里 `VISION_REVIEW` 是"M1 未实现"），故本轮的判据**覆盖不到它**（判据按 path 收口）。
+   建议该接口落地时（或控制者裁定后）把同一条判据扩成"契约里每个已实现的 path 都要有一条"，
+   否则同一个坑会在 M2 再踩一次。
+2. 本判据现读的是**契约文件**里该 path 的 `responses` 键集合；若将来有人把成功码写成 `default:`
+   或 `2XX`，`_success_code_from_contract` 会以"恰好一个 2xx"的断言红——这是有意的（成功码必须定档），
+   但会让那类"泛指写法"无法通过，需在此登记。
diff --git a/services/aicore/docs/openapi.yaml b/services/aicore/docs/openapi.yaml
index 75c8fb1..ceda01e 100644
--- a/services/aicore/docs/openapi.yaml
+++ b/services/aicore/docs/openapi.yaml
@@ -52,21 +52,31 @@ paths:
         异步任务化：受理即返回 taskId，前端轮询 GET /aicore/tasks/{taskId} 取结果（任务结果 = OcrResult）。
         异常：OCR 通道失败/超时（4003）→ 任务降级转人工核验队列，不阻塞入驻流程；图像模糊 → 结果提示重传。
         幂等：同 imageKey 同 docType 重复提交返回原任务号（支持 Idempotency-Key 头）。
       requestBody:
         required: true
         content:
           application/json:
             schema:
               $ref: '#/components/schemas/OcrRequest'
       responses:
-        '200':
+        # **R31 裁定（2026-09-21，Task 5 修复轮 1）：`202` 是权威口径**，依据三条——
+        # ① `spec.md:30` 逐字「系统**立即返回**任务号与受理状态（`PROCESSING`）」+
+        #    `tasks.md` 4.5「**提交即写** `ai_task` 返回 `taskId`」⇒ 语义是**受理**（Accepted）；
+        # ② RFC 9110 的 `202 Accepted` 定义逐字「请求已被接受处理，但处理尚未完成」；
+        # ③ `200` 会与「轮询已有结果」的语义混同（结果在 `GET /aicore/tasks/{taskId}`）。
+        # Task 4.5 当时只改了实现（`api/ocr.py` 的 `status_code=202`），本文档滞后到本轮才同步。
+        # 判据：`tests/api/test_ocr_contract.py::test_declared_success_response_matches_the_route`
+        # 现读本处与路由对象的 `status_code` 逐字比对（改回 `'200'` 立刻红）。
+        # **已知缺口**：`docs/openapi.apifox.json` 是 Apifox 外部工具生成的产物、仓库内没有生成脚本，
+        # 它对 `/aicore/ocr` 的成功码仍写着 `200`——**待下次重生成时同步**（MUST NOT 手改该文件）。
+        '202':
           description: 受理成功，返回任务号（异步处理）
           content:
             application/json:
               schema:
                 allOf:
                   - $ref: '../../_common/openapi.yaml#/components/schemas/Envelope'
                   - type: object
                     properties:
                       data:
                         $ref: '#/components/schemas/TaskAccepted'
diff --git a/services/aicore/src/aicore/api/ocr.py b/services/aicore/src/aicore/api/ocr.py
index 9b4a23f..636785f 100644
--- a/services/aicore/src/aicore/api/ocr.py
+++ b/services/aicore/src/aicore/api/ocr.py
@@ -1,27 +1,35 @@
 """证照 OCR 提交（K-01）。Task 4.5。

 **契约来源**：`docs/openapi.yaml` 的 `/aicore/ocr`（L44-106）与 `OcrRequest`（L696-707）、
 `TaskAccepted`（L774-786）；业务码与状态码的映射由 `core/errors.py` 统一出口负责
 （路由只抛业务异常，MUST NOT 自行拼装信封）。

 ## 四处口径，逐条说明理由

-### 1. HTTP `202`（而不是 openapi 里写的 `'200'`）
+### 1. HTTP `202`（**Task 5 修复轮 1 / R31 起，契约已同步为 `'202'`**）

 控制者裁定，已在 ledger 登记：`spec.md:30` 逐字「系统**立即返回**任务号与受理状态
 （`PROCESSING`）」、`tasks.md` 4.5 逐字「**提交即写** `ai_task` 返回 `taskId`」，
-语义是**受理**（Accepted）；`openapi.yaml:63` 自己就写着「受理成功，返回任务号（异步处理）」。
+语义是**受理**（Accepted）；`openapi.yaml` 该响应自己就写着「受理成功，返回任务号（异步处理）」。
 RFC 9110 的 `202 Accepted` 定义即「请求已被接受处理，但处理尚未完成」，与本接口逐字一致；
 `200` 会与「轮询已有结果」的语义混同。
-**风险已被告知**：若前端契约测试按 `200` 断言会红，故用例**同时**断言「状态码是 202」
-与「响应体是 `TaskAccepted` 契约」，让该差异显式可见而不是被藏起来。
+
+**契约侧的滞后已在本轮修掉**：`openapi.yaml` 的 `/aicore/ocr` 成功响应此前写 `'200'`
+（Task 4.5 只改了实现），R31 裁定以实现的 `202` 为准，本文档已同步，并在该响应处留了
+YAML 注释记依据。两条判据把这件事钉死（任一改动都会立刻红）：
+
+- `tests/api/test_ocr_submit.py` 的受理用例（同时断言「状态码是 `202`」与「响应体是
+  `TaskAccepted` 契约」）；
+- `tests/api/test_ocr_contract.py::test_declared_success_response_matches_the_route`
+  （**现读**契约该 path 的成功码 == 路由对象的 `status_code`）——它才是"契约与实现口径
+  漂移"的机械判据，本轮之前正是缺了它才让文本滞后了三个任务。

 ### 2. 本接口自己声明的「必填 / 枚举」走**业务路径**（`400` + `1001`/`1003`），不走框架校验

 本接口在 `openapi.yaml:73-74` 声明的是 `'400'`（`BadRequest`），**没有**声明 `422`；
 而 FastAPI 的 pydantic 校验路径会把「缺必填 / 枚举非法」渲染成 **HTTP 422**
 （`core/errors.py` 的 `VALIDATION_HTTP_STATUS`，第 2 组定档、既有用例钉住，本任务 MUST NOT 改）。
 两条口径不能同时成立，故本模块把**本接口自己声明的规则**（`imageKey`/`docType` 必填、
 两个枚举的取值域）收回到业务异常路径：`ParamError(1001/1003)` → `400`，
 响应体仍是平台信封。**如实登记的边界**：请求体不是 JSON 对象、字段类型不是字符串这类
 **解析/类型层**失败仍由框架渲染（`422` + `1002`/`1001`）——那是平台全局行为，
diff --git a/services/aicore/tests/api/test_ocr_contract.py b/services/aicore/tests/api/test_ocr_contract.py
new file mode 100644
index 0000000..a21b768
--- /dev/null
+++ b/services/aicore/tests/api/test_ocr_contract.py
@@ -0,0 +1,600 @@
+"""`POST /aicore/ocr` 的**契约收口**用例（Task 5.2）。
+
+## 它与 `test_ocr_submit.py` 的分工
+
+`test_ocr_submit.py` 验的是**行为**（幂等、落库、准入、月边界）；
+本文件只验**契约**三条，且每条的期望值都**现读 `docs/openapi.yaml`**：
+
+1. 请求模型 `OcrRequest` 的字段集合 == 契约 `OcrRequest.properties`（外加 `required ⊆ 字段`）；
+2. 两个**独立枚举 schema**（`DocType` / `OcrScene`）的取值域 == 实现里两个 `StrEnum` 的成员；
+3. 受理回执的键集合 == 契约 `TaskAccepted.properties`，且 `taskId` 命中契约 pattern、`status` 固定
+   —— 这一步刻意**不 import `TaskAccepted`**（否则「回执形状」的期望值就取自被测对象自己了）；
+4. `scene` **被接受且落库**（v1.4 起进 `ai_task.input_json`，不是"校验后丢弃"）。
+
+## 为什么契约里的枚举必须**单独**比对一次
+
+`OcrRequest.docType` / `OcrRequest.scene` 在契约里是 `$ref` 到**独立的** `DocType` / `OcrScene`
+schema，故「只比 `properties` 的键集合」对取值域**一个字都没验**：给 `scene` 加一个
+`SUPERVISOR_REVIEWS`（多一个 s）在两边的键集合上都看不见，而那个值会在运行期被
+`OcrScene(...)` 判成 `1003`——接口"看起来对齐"、实际多收/少收一个值。任务 3 就是那条判据。
+
+## 为什么 `openapi.yaml` 是唯一可手改源
+
+本项目口径：接口契约以 `services/aicore/docs/openapi.yaml` 为准（FastAPI 自动生成的
+`/openapi.json` 里 `docType` 只显示 `string`——理由见 `api/ocr.py` 的模块 docstring 第 2 条）。
+故本文件的期望值**一律现读那份文件**，MUST NOT 抄成常量。
+
+## 夹具口径（工单：不存在 `sandbox` 这个夹具）
+
+本文件只经真接口发请求，故与 `test_ocr_submit.py` 同一套夹具：`api_client` + `sandbox_engine`
+（权限范例 `test_ocr_submit.py` 的提交/落库用例）。时钟夹具在本文件内**重声明**一份最小的：
+跨测试文件 import 夹具名会让 pytest 把它当成模块级定义而与别的模块的 `clock` 相撞
+（仓库里 `test_ocr_submit.py` / `test_task_poll.py` 已各自持有一份，同一条口径）。
+"""
+
+from __future__ import annotations
+
+import json
+import re
+from collections.abc import Iterable
+from datetime import UTC, datetime
+from pathlib import Path
+from typing import Any
+
+import pytest
+import yaml
+from fastapi import FastAPI
+from fastapi.routing import APIRoute
+from fastapi.testclient import TestClient
+from pydantic import create_model
+from sqlalchemy import Engine, MetaData, select, text
+from sqlalchemy.orm import Session
+
+from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
+from aicore.api.ocr import IDEMPOTENCY_KEY_HEADER, DocType, OcrRequest, OcrScene
+from aicore.repository.base import physical_table
+from aicore.repository.models import AiTask
+
+PROJECT_ROOT = Path(__file__).resolve().parents[2]
+#: **接口契约的唯一可手改源**（`api/ocr.py` 模块 docstring 第 2 条）。
+OPENAPI = PROJECT_ROOT / "docs" / "openapi.yaml"
+
+ACCOUNT_ID = "acc_ocr_contract"
+IMAGE_KEY = "cert/oss/2026/07/contract.jpg"
+DOC_TYPE = "BUSINESS_LICENSE"
+#: 沙盒有表的那个月（`SANDBOX_TABLES` 的 `ai_task_202607`）。
+JULY = datetime(2026, 7, 15, 10, 30, tzinfo=UTC)
+
+#: 契约里两个**独立枚举 schema** 的名字（`openapi.yaml` 的 `components.schemas`）。
+ENUM_SCHEMAS: tuple[tuple[str, str, type[OcrScene] | type[DocType]], ...] = (
+    ("DocType", "docType", DocType),
+    ("OcrScene", "scene", OcrScene),
+)
+
+#: 被收口的那条接口（契约 `paths` 键 == 路由对象上拼出来的完整路径）。
+OCR_PATH = "/aicore/ocr"
+#: 它的方法（`openapi.yaml` 的 `/aicore/ocr` 只声明了 `post`）。
+OCR_METHOD = "POST"
+
+
+class _Clock:
+    """可注入时钟（`api/deps.py::get_now` 的替身），把分片月钉进沙盒有表的那一个月。"""
+
+    def __init__(self, now: datetime) -> None:
+        self.now = now
+
+    def __call__(self) -> datetime:
+        return self.now
+
+
+@pytest.fixture
+def clock(api_client: TestClient) -> _Clock:
+    """替换 `get_now` 依赖（FastAPI 的标准通道）：本文件每个用例都要走一次真提交。"""
+    holder = _Clock(JULY)
+    api_client.app.dependency_overrides[get_now] = holder
+    return holder
+
+
+def _document() -> dict[str, Any]:
+    """现读契约文件（缺文件 / 坏 YAML 时立刻抛，而不是静默返回空段）。"""
+    loaded = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
+    assert isinstance(loaded, dict), f"{OPENAPI} 解析结果不是映射：{type(loaded).__name__}"
+    return loaded
+
+
+def _read_declared(schema_name: str) -> dict[str, Any]:
+    """现读 `components.schemas.<schema_name>`（工单 §2 钉住的三个结构走这一个口子）。"""
+    schema = _document()["components"]["schemas"][schema_name]
+    assert isinstance(schema, dict), f"契约的 {schema_name} 不是映射：{type(schema).__name__}"
+    return schema
+
+
+def _properties_of(schema_name: str) -> set[str]:
+    return set(_read_declared(schema_name)["properties"])
+
+
+def _enum_values_of(schema_name: str) -> set[str]:
+    """现读独立枚举 schema 的 `enum` 取值域。"""
+    values = _read_declared(schema_name)["enum"]
+    assert isinstance(values, list) and values, f"契约的 {schema_name}.enum 不是非空列表"
+    return {str(value) for value in values}
+
+
+def _load_input_json(engine: Engine, task_id: str) -> Any:
+    """读回那一行的 `input_json` 原始值（JSON 列在裸 SQL 下是**文本**，这里如实返回）。"""
+    with engine.connect() as conn:
+        raw = conn.execute(
+            text("select input_json from ai_task_202607 where task_id = :task_id"),
+            {"task_id": task_id},
+        ).scalar_one()
+    return raw
+
+
+def _payload(**fields: str) -> dict[str, str]:
+    """只把**显式给了的**字段放进请求体（"没给"与"给了空串"是两件事，不能混）。"""
+    return dict(fields)
+
+
+def _assert_equal_member_sets(actual: Iterable[str], declared: Iterable[str], what: str) -> None:
+    """**"两个集合逐一相等"的判据本体**（本文件每条用例与每份自证共用同一份）。
+
+    单独抽出来是为了让"把实现换成缺一个成员的变异体 ⇒ 本判据必红"这条自证
+    喂给**与真判据逐字相同**的表达式——否则自证验的是另一份代码，会与真判据漂移。
+    """
+    actual_set, declared_set = set(actual), set(declared)
+    assert actual_set == declared_set, (
+        f"{what} 与现读契约不一致：实现多出 {sorted(actual_set - declared_set)}，"
+        f"实现缺少 {sorted(declared_set - actual_set)}"
+    )
+
+
+def _assert_matches_task_accepted_contract(data: Any) -> None:
+    """受理回执形状的判据本体：**现读**契约的键集合 + 现读 pattern。
+
+    `data` 是响应体的 `data` 段（原始 JSON 对象），**不是**任何 pydantic 模型的 dump——
+    这正是本判据不 import `api/ocr.py::TaskAccepted` 的原因（见模块 docstring 第 3 条）。
+    """
+    assert isinstance(data, dict), f"受理回执的 data 应为对象，实际 {type(data).__name__}"
+    declared = _read_declared("TaskAccepted")
+    _assert_equal_member_sets(data, declared["properties"], "受理回执的键集合")
+    # `required` 是**子集**关系（契约可以说"某些字段可选"），MUST NOT 比相等。
+    assert set(declared["required"]) <= set(declared["properties"]), (
+        f"契约 TaskAccepted.required={sorted(declared['required'])} 不在 properties "
+        f"{sorted(declared['properties'])} 里"
+    )
+    task_id = data["taskId"]
+    assert isinstance(task_id, str), f"taskId 应为字符串，实际 {type(task_id).__name__}"
+    assert re.fullmatch(declared["properties"]["taskId"]["pattern"], task_id), (
+        f"taskId 不符合契约 pattern {declared['properties']['taskId']['pattern']!r}：{task_id!r}"
+    )
+    statuses = declared["properties"]["status"]["enum"]
+    assert isinstance(statuses, list) and statuses, "契约 TaskAccepted.status.enum 不是非空列表"
+    assert data["status"] == statuses[0], (
+        f"受理回执的 status 应等于契约声明的唯一取值 {statuses[0]!r}，实际 {data['status']!r}"
+    )
+
+
+def _assert_scene_is_persisted(engine: Engine, task_id: str, expected: str | None) -> None:
+    """`scene` 必须逐字进 `ai_task.input_json` 载荷（判据本体，供真用例与自证共用）。
+
+    先断言原始列**非空**，是因为 `json.loads(None)` 会抛 `TypeError`——那是一条**与本判据无关**
+    的红；换成显式断言，"实现压根没写载荷"这件事才落在本判据自己身上。
+    """
+    raw = _load_input_json(engine, task_id)
+    assert raw is not None, f"task_id={task_id} 那一行的 input_json 是 NULL：载荷根本没落库"
+    payload = json.loads(raw)
+    assert isinstance(payload, dict), f"载荷应为 JSON 对象，实际 {type(payload).__name__}"
+    assert "scene" in payload, (
+        f"载荷里没有 scene 键（{sorted(payload)}）——契约的 OcrRequest 声明了它，"
+        f"载荷缺键会让处理器分不清「没给」与「载荷残缺」"
+    )
+    assert payload["scene"] == expected, (
+        f"载荷里的 scene 应为 {expected!r}，实际 {payload['scene']!r}：场景值没有逐字落库"
+    )
+
+
+def _submit(
+    client: TestClient,
+    *,
+    scene: str | None,
+    image_key: str = IMAGE_KEY,
+    idempotency_key: str | None = None,
+) -> dict[str, Any]:
+    """发一次真提交（缺省即"字段不出现"），返回响应体的 `data` 段。
+
+    `image_key` / `idempotency_key` 是给**变异自证**用的：变了实现之后还要再发一次，
+    若两次用同一个 `imageKey`+`docType`，第二次会命中幂等、拿回**第一次那一行**
+    ——于是"变异生效了吗"看起来永远是否（本用例第一次跑就是这么红的）。
+    """
+    response = client.post(
+        "/aicore/ocr",
+        json=_payload(
+            **(
+                {"imageKey": image_key, "docType": DOC_TYPE}
+                | ({"scene": scene} if scene is not None else {})
+            )
+        ),
+        headers={
+            ACCOUNT_ID_HEADER: ACCOUNT_ID,
+            **({IDEMPOTENCY_KEY_HEADER: idempotency_key} if idempotency_key else {}),
+        },
+    )
+    assert response.status_code == 202, (
+        f"前置提交失败（{response.status_code}）：{response.text[:200]}"
+    )
+    data: dict[str, Any] = response.json()["data"]
+    return data
+
+
+# ---------------------------------------------------------------------------
+# 1. 请求模型 vs 契约 OcrRequest
+# ---------------------------------------------------------------------------
+def test_request_schema_fields_match_the_contract_exactly() -> None:
+    """判据一：`OcrRequest.model_fields` 的键集合 **==** 契约 `OcrRequest.properties`（现读）。
+
+    守的回归：`properties` 里加一个字段（例如给契约加了 `region`）而实现没跟 ⇒ 调用方按契约
+    发过来、FastAPI 按模型静默丢弃（`OcrRequest` 不设 `extra="forbid"`），请求"成功"了但那个
+    参数没生效；反过来实现多一个字段（例如有人加 `extra`）⇒ 模型收得进、契约里没有，前端
+    无从知道该不该发。
+    """
+    declared = _read_declared("OcrRequest")
+    _assert_equal_member_sets(
+        OcrRequest.model_fields, declared["properties"], "OcrRequest 的字段集合"
+    )
+    assert set(declared["required"]) <= set(declared["properties"]), (
+        f"契约 OcrRequest.required={sorted(declared['required'])} 不在 properties "
+        f"{sorted(declared['properties'])} 里"
+    )
+    assert set(declared["required"]) <= set(OcrRequest.model_fields), (
+        f"契约声明必填 {sorted(declared['required'])}，模型字段 {sorted(OcrRequest.model_fields)}"
+        f"——必填字段在模型里不存在（或拼错）时，本接口的必填判定形同不存在"
+    )
+
+
+def test_request_field_comparison_discriminates() -> None:
+    """判别力自证：模型的字段集合**少一个 / 多一个**时，上面那条判据必须红。
+
+    用 `pydantic.create_model` 造两个**真模型**（真 `model_fields`，不是玩具对象）喂给
+    `_assert_equal_member_sets`——与判据一逐字同一份表达式。两个阳性对照（真 `OcrRequest`
+    与它自己的键集合）先证明这条表达式不是"恒红"：否则"变异体必红"可能只是因为判据对什么都红。
+    """
+    _assert_equal_member_sets(OcrRequest.model_fields, _properties_of("OcrRequest"), "阳性对照")
+    fields = dict.fromkeys(OcrRequest.model_fields, (str | None, None))
+    without_one = create_model(
+        "OcrRequestWithoutOne", **{k: v for k, v in fields.items() if k != "scene"}
+    )
+    with_extra = create_model("OcrRequestWithExtra", **{**fields, "region": (str | None, None)})
+    with pytest.raises(AssertionError, match="实现缺少"):
+        _assert_equal_member_sets(
+            without_one.model_fields, _properties_of("OcrRequest"), "缺一个字段"
+        )
+    with pytest.raises(AssertionError, match="实现多出"):
+        _assert_equal_member_sets(
+            with_extra.model_fields, _properties_of("OcrRequest"), "多一个字段"
+        )
+
+
+# ---------------------------------------------------------------------------
+# 2. 两个独立枚举 schema vs 实现里的 StrEnum
+# ---------------------------------------------------------------------------
+@pytest.mark.parametrize(
+    ("schema_name", "field_name", "model"),
+    [(name, field, model) for name, field, model in ENUM_SCHEMAS],
+    ids=[name for name, _field, _model in ENUM_SCHEMAS],
+)
+def test_enum_members_match_the_independent_contract_schemas(
+    schema_name: str, field_name: str, model: type[DocType] | type[OcrScene]
+) -> None:
+    """判据一之补：`docType` / `scene` 的取值域与契约里**独立枚举 schema** 逐值相等（现读）。
+
+    为什么必须单独一条：`OcrRequest.properties` 对这两个字段是 `$ref`，只比键集合**看不见
+    取值域**（见模块 docstring）。而取值域是运行期唯一被 `DocType(...)` / `OcrScene(...)`
+    真正判定的东西——多一个值就是"接口收得进、编排认不出"，少一个就是"契约让发、接口 400"。
+    顺带断言这两个字段在契约里确实是 `$ref` 到那个枚举 schema：若哪天有人把 `$ref` 内联成
+    `type: string`，那条 `_enum_values_of` 会红（拿不到 enum），这条断言给出更直白的红因。
+    """
+    declared = _read_declared("OcrRequest")["properties"][field_name]
+    assert declared.get("$ref") == f"#/components/schemas/{schema_name}", (
+        f"契约里 OcrRequest.{field_name} 应 $ref 到独立的 {schema_name} schema"
+        f"（才能单独比取值域），实际 {declared!r}"
+    )
+    _assert_equal_member_sets(
+        (member.value for member in model),
+        _enum_values_of(schema_name),
+        f"{model.__name__} 的取值域",
+    )
+
+
+def test_enum_comparison_discriminates() -> None:
+    """判别力自证：契约枚举**多一个值** ⇒ 上面那条判据必须红（且红因点到那个值）。
+
+    两个阳性对照先证表达式不恒红：真 `DocType` 对齐真契约、真 `OcrScene` 对齐真契约。
+    变体在**内存里**改现读结果（照 `services/_common/openapi.yaml` 与本仓库
+    `test_provider_real.py` 的既有做法）：不落盘、不改契约，用完即还原。
+    """
+    for _schema, _field, model in ENUM_SCHEMAS:
+        _assert_equal_member_sets(
+            (member.value for member in model), _enum_values_of(_schema), "阳性对照"
+        )
+    spec = _document()
+    doc_type = spec["components"]["schemas"]["DocType"]
+    doc_type["enum"] = [*doc_type["enum"], "ID_CARD"]
+    try:
+        read_back = {str(value) for value in spec["components"]["schemas"]["DocType"]["enum"]}
+        with pytest.raises(AssertionError, match="ID_CARD"):
+            _assert_equal_member_sets(
+                (member.value for member in DocType), read_back, "被加了值的 DocType"
+            )
+    finally:
+        doc_type["enum"].remove("ID_CARD")
+
+
+def test_the_document_we_read_really_carries_the_declared_values() -> None:
+    """**接线自证**：证明 `_read_declared` / `_enum_values_of` 真读到了契约里那几行。
+
+    它挡的是「解析器只读回半个文档」这一类退化——那样的解析器会让上面每一条判据都变成
+    "空集合 == 空集合"的假绿。这里的三个 `DocType` 成员与三个 `OcrScene` 成员是
+    **工单 §2 表格逐字给出的定档值**（控制者已核死的独立事实源），不是从实现读来的：
+    `openapi.yaml:695` / `:700` 逐字如此。判据本体是"包含"而非"相等"——相等那一半
+    已由上面按现读契约比对实现的两条负责；若哪天**两者同时漂移**（契约与实现一起改成
+    四个值），本模块的键/值比对会一起绿，故这里多钉一条"契约文件里那几行还在"。
+    """
+    assert _enum_values_of("DocType") >= {"BUSINESS_LICENSE", "PERMIT", "INSPECTION_REPORT"}
+    assert _enum_values_of("OcrScene") >= {
+        "MERCHANT_ONBOARDING",
+        "CERT_RENEWAL",
+        "SUPERVISOR_REVIEW",
+    }
+    assert _properties_of("TaskAccepted") >= {"taskId", "status"}
+    raw_lines = OPENAPI.read_text(encoding="utf-8").splitlines()
+    inline_enums = [line for line in raw_lines if re.match(r"^\s*enum:\s*\[", line)]
+    assert len(inline_enums) >= 10, (
+        f"契约文件里只解析出 {len(inline_enums)} 行内联 enum（下限 10）："
+        f"要么文档被裁掉了枚举，要么本模块现读的不是那份文档"
+    )
+
+
+# ---------------------------------------------------------------------------
+# 3. 受理回执 vs 契约 TaskAccepted
+# ---------------------------------------------------------------------------
+def test_task_accepted_response_matches_the_contract(api_client: TestClient, clock: _Clock) -> None:
+    """判据二：真提交的受理回执 == 契约 `TaskAccepted`（键集合 + pattern + status）。
+
+    与 `test_ocr_submit.py::test_accepted_returns_202_with_the_task_accepted_contract` 的分工：
+    那条用**实现自己的** `TaskAccepted` 模型校验形状（多/少字段会红）；本条**不 import 那个
+    模型**，期望值全部现读契约——两条一起才排除"实现与模型一起漂移、而契约没跟"。
+    状态码仍是 `202`（工单裁定的差异），本用例只针对**响应体**，状态码由那条既有用例守。
+    """
+    data = _submit(api_client, scene=None)
+    _assert_matches_task_accepted_contract(data)
+
+
+def test_task_accepted_comparison_discriminates() -> None:
+    """判别力自证：回执**多一个键**、`taskId` 形态**被写死**、`status` 改成别的值 ⇒ 必须红。
+
+    三个变异体都喂给 `_assert_matches_task_accepted_contract`（与上一条逐字同一份判据），
+    且都先看阳性对照（真回执形状的等价 dict）：证明这条判据不是"恒红"。
+    第三个变异体（`status`）刻意用**契约 `TaskAccepted.status.enum` 之外**的
+    `TaskStatus` 四值之一——受理回执说的是"已受理"，不是任务当前状态（`api/ocr.py` 的
+    `TaskAccepted` docstring 逐字）。
+    """
+    real_shape = {"taskId": "task_202607" + "0123456789abcdef01234", "status": "PROCESSING"}
+    _assert_matches_task_accepted_contract(real_shape)
+    with pytest.raises(AssertionError, match="实现多出"):
+        _assert_matches_task_accepted_contract({**real_shape, "extra": 1})
+    with pytest.raises(AssertionError, match="pattern"):
+        _assert_matches_task_accepted_contract({**real_shape, "taskId": "hard-coded-idem-key"})
+    with pytest.raises(AssertionError, match="唯一取值"):
+        _assert_matches_task_accepted_contract({**real_shape, "status": "SUCCEEDED"})
+
+
+# ---------------------------------------------------------------------------
+# 5. 契约声明的成功响应码 vs 路由实际声明的 `status_code`（Task 5 修复轮 1 / R31）
+# ---------------------------------------------------------------------------
+def _success_code_from_contract(path: str, method: str) -> int:
+    """现读契约：该 path+method 的唯一 `2xx` 响应码（声明 0 个或多个都立刻抛）。"""
+    responses = _document()["paths"][path][method.lower()]["responses"]
+    assert isinstance(responses, dict), (
+        f"契约 {path} 的 responses 不是映射：{type(responses).__name__}"
+    )
+    declared = {int(code) for code in responses if str(code).startswith("2")}
+    assert len(declared) == 1, (
+        f"契约 {path} 应恰好声明一个 2xx 成功码，实际 {sorted(declared)}："
+        f"0 个说明它把成功码写成了别的形态，多个说明「哪个才是受理成功」没有定档"
+    )
+    return declared.pop()
+
+
+def _full_path(route: Any) -> str:
+    """在错误消息里显示"契约里写的那条路径"（前缀来自 include 上下文，取不到就用路由自己的）。"""
+    path = str(getattr(route, "path", route))
+    context = getattr(route, "include_context", None)
+    prefix = getattr(context, "prefix", "") or ""
+    return f"{prefix}{path}"
+
+
+def _app_route(app: FastAPI, path: str, method: str) -> Any:
+    """在**已经装配好的 app** 上按 (路径, 方法) 找路由对象（找不到即抛，绝不返回 None）。
+
+    为什么在 app 上递归找而不是直接读 `api/ocr.py::router.routes`：本判据要守的回归是
+    「**部署形态**里这条路由声明的成功码与契约不一致」——直接读模块级 router 会绕开
+    "这条路由到底有没有被 `app.include_router` 挂进 app"（本仓库 L2 同型缺陷的形态）。
+
+    两跳结构：顶层是 `include_router` 的包装（**它没有 `path`/`methods`**，只有
+    `original_router` + `include_context`），下钻一层才是真的 `APIRoute`。按类型分派：
+    "是不是路由"用 `APIRoute` 判（那是公开类），"是不是包装"用 `original_router` 判。
+    """
+    seen: list[str] = []
+
+    def search(container: Any) -> Any:
+        for candidate in getattr(container, "routes", ()):
+            wrapper = getattr(candidate, "original_router", None)
+            if wrapper is not None:
+                found = search(wrapper)
+                if found is not None:
+                    return found
+                continue
+            if not isinstance(candidate, APIRoute):
+                continue
+            seen.append(f"{_full_path(candidate)}[{','.join(sorted(candidate.methods))}]")
+            if _full_path(candidate) == path and method in candidate.methods:
+                return candidate
+        return None
+
+    for top in app.routes:
+        if getattr(top, "original_router", None) is not None:
+            found = search(top.original_router)
+            if found is not None:
+                return found
+    raise AssertionError(
+        f"在已经装配好的 app 上找不到 {method} {path}；实际探到：{sorted(set(seen))}"
+    )
+
+
+def test_declared_success_response_matches_the_route(app: FastAPI) -> None:
+    """**R31 判据**：契约该 path 声明的成功码 == 路由对象实际声明的 `status_code`。
+
+    本轮修复轮 1 的起因正是缺了这条判据：`/aicore/ocr` 的契约成功码写着 `'200'`、
+    而实现从 Task 4.5 起就回 `202`（控制者裁定），两个任务没人发现——因为既有用例
+    只钉"实现回 202"这一半，**没有任何判据把契约文本与实现口径对起来**。
+    这条判据是机械的：谁把契约改回 `'200'`（或把实现的 `status_code` 改成 200），它立刻红。
+
+    `status_code` 断言 `type(...) is int`：路由对象上它也可能是 `None`（表示"按各响应各自声明"）
+    或 `Response` 实例——那两种形态下本判据**没有可比的整数**，必须显式失败而不是被 `int()`
+    悄悄转换（例如把 `None` 变成 0）后给出一个误导的红因。
+    """
+    declared = _success_code_from_contract(OCR_PATH, OCR_METHOD)
+    route = _app_route(app, OCR_PATH, OCR_METHOD)
+
+    status_code = route.status_code
+    assert type(status_code) is int, (
+        f"{OCR_METHOD} {OCR_PATH} 路由的 status_code 应为整数，"
+        f"实际 {status_code!r}（{type(status_code).__name__}）——"
+        f"契约声明的是 {declared}，两者无法比对"
+    )
+    assert status_code == declared, (
+        f"{OCR_METHOD} {OCR_PATH} 的成功码漂移了：契约声明 {declared}、"
+        f"路由实际 {status_code}（{_full_path(route)}）——"
+        f"契约与实现必须逐字一致（R31：以实现的 202 为准，契约已同步）"
+    )
+
+
+def test_success_code_judge_finds_that_one_real_route(app: FastAPI) -> None:
+    """接线自证：路由解析器**真的按路径挑出了那一条**，而不是"随便挑一条 / 永远抛"。
+
+    三条一起看：① 阳性——真路由找得到且路径正是 `/aicore/ocr`；② 阴性对照——不存在的路径
+    MUST 抛（证明解析器不是"给什么都返回第一个路由"）；③ 方法维度——比契约多设一个方法仍
+    找得到（说明方法匹配没写死成"只认某一个"）。
+    `_full_path` 的拼接也在这条上被验到（找到的路由完整路径必须逐字等于契约键）。
+    """
+    found = _app_route(app, OCR_PATH, OCR_METHOD)
+    assert _full_path(found) == OCR_PATH
+    with pytest.raises(AssertionError, match="找不到"):
+        _app_route(app, "/aicore/not-a-real-path", OCR_METHOD)
+    assert _app_route(app, OCR_PATH, "POST") is found
+
+
+# ---------------------------------------------------------------------------
+# 4. `scene` 被接受且**落库**（不是"校验后丢弃"）
+# ---------------------------------------------------------------------------
+@pytest.mark.parametrize(
+    "scene",
+    [member.value for member in OcrScene],
+    ids=[member.name for member in OcrScene],
+)
+def test_scene_is_accepted_and_persisted_not_silently_dropped(
+    api_client: TestClient, sandbox_engine: Engine, clock: _Clock, scene: str
+) -> None:
+    """判据三：`scene` 给了就必须**逐字落库**（Task 1 的 `ai_task.input_json`）。
+
+    判据的**原始事实源是裸 SQL 读回的 `input_json` 列**，不是接口响应、也不是仓储读路径——
+    用被测代码自己的读路径去验它自己的写路径，等于让同一个缺陷在两侧同时成立。
+    值取自 `OcrScene` 的成员（"契约声明了哪些场景"由上面按 `openapi.yaml` 现读的判据负责），
+    三条参数化覆盖**全部三个**枚举值：少写一个值就会在对应参数下红。
+    """
+    data = _submit(api_client, scene=scene)
+    _assert_scene_is_persisted(sandbox_engine, data["taskId"], scene)
+
+
+def test_omitted_scene_is_persisted_as_an_explicit_null(
+    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
+) -> None:
+    """`scene` **没给**时载荷里是 `null` 且**键仍在**（`submit.py` 的口径）。
+
+    "没给 scene"与"载荷残缺"必须分得开：载荷缺键会让第 5 组的处理器无从判断这次请求
+    到底带没带场景。`None` 那一半只能这么测——它是"未提交"的三态里唯一不能靠传值构造的。
+    """
+    data = _submit(api_client, scene=None)
+    _assert_scene_is_persisted(sandbox_engine, data["taskId"], None)
+
+
+def test_scene_persistence_comparison_discriminates(
+    api_client: TestClient, sandbox_engine: Engine, clock: _Clock, monkeypatch: pytest.MonkeyPatch
+) -> None:
+    """判别力自证：把 `scene` 在落库前**丢掉**（退回 v1.4 之前的"校验后丢弃"）⇒ 判据必红。
+
+    **内存变异**（文件从不被写）：`api/ocr.py` 模块内的 `submit_ocr_task` 被换成一个
+    "把 `scene` 参数抹成 None 再转交真实现"的包装——这正是本任务要防的那个退化形态
+    （枚举照校验、值不进载荷）。三条一起看才算数：
+
+    1. 阳性对照：真实现下落 `SUPERVISOR_REVIEW`，判据绿（证明判据不是恒红）；
+    2. 变异**真的生效**（第一次提交确实没把值写进载荷）；
+    3. 把**同一份判据**（`_assert_scene_is_persisted`，与上面两条逐字相同）喂给变异后的行
+       ⇒ **必须抛**，且红在"载荷里的 scene"那一条上。
+    """
+    from aicore.api import ocr as ocr_module
+    from aicore.service.task import submit as submit_module
+
+    scene = OcrScene.SUPERVISOR_REVIEW.value
+    control = _submit(api_client, scene=scene)
+    _assert_scene_is_persisted(sandbox_engine, control["taskId"], scene)
+
+    real_submit = submit_module.submit_ocr_task
+
+    def dropping_scene(*args: Any, **kwargs: Any) -> Any:
+        """把 `scene` 抹成 None：枚举校验照做，值不进载荷（v1.4 之前的口径）。"""
+        kwargs["scene"] = None
+        return real_submit(*args, **kwargs)
+
+    monkeypatch.setattr(ocr_module, "submit_ocr_task", dropping_scene)
+    # 换一个 imageKey + 显式幂等键：否则第二次提交会命中幂等、拿回**对照那一行**，
+    # 于是"变异生效了吗"看起来永远是否（`_submit` 的 docstring 记了这次踩坑）。
+    mutated = _submit(
+        api_client,
+        scene=scene,
+        image_key=f"{IMAGE_KEY}.mutant",
+        idempotency_key="idem-contract-mutant",
+    )
+
+    assert _load_input_json(sandbox_engine, mutated["taskId"]) is not None
+    assert json.loads(_load_input_json(sandbox_engine, mutated["taskId"]))["scene"] is None, (
+        "变异没有生效（载荷里仍有 scene 值）：本自证的前提不成立"
+    )
+    with pytest.raises(AssertionError, match="载荷里的 scene"):
+        _assert_scene_is_persisted(sandbox_engine, mutated["taskId"], scene)
+
+
+def test_the_orm_read_path_used_by_the_handler_also_sees_the_scene(
+    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
+) -> None:
+    """载荷经 **ORM** 也读得出来（处理器走的就是映射），且与裸 SQL 那一份**同一个值**。
+
+    为什么两条读路径都要看：裸 SQL 证"库里真的写了"（不被 ORM 的 JSON 反序列化掩盖），
+    ORM 证"处理器读得到"（`JSON` 列在裸读下是字符串，两边的**形状**不同——只测一边就会把
+    "类型对不对"这个关切漏掉）。物理表名必须显式给：`AiTask` 的逻辑名是 `ai_task`，
+    库里只有 `ai_task_YYYYMM`（分片由 `repository/sharding.py` 现算）。
+    """
+    scene = OcrScene.CERT_RENEWAL.value
+    data = _submit(api_client, scene=scene)
+    physical = AiTask.__table__.to_metadata(MetaData(), name=physical_table("ai_task", "202607"))
+    with Session(sandbox_engine) as session:
+        row = (
+            session.execute(select(physical).where(physical.c.task_id == data["taskId"]))
+            .mappings()
+            .one()
+        )
+
+    assert row["input_json"]["scene"] == scene
+    assert json.loads(_load_input_json(sandbox_engine, data["taskId"]))["scene"] == scene, (
+        "ORM 读出的 scene 与裸 SQL 读出的不是同一个值：两条读路径对不上"
+    )

```
