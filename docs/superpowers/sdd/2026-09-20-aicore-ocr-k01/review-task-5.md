# Task 5 独立评审：`POST /aicore/ocr` 契约收口（`5a4dea1..4e80c9f`）

- **评审者**：独立任务评审者（与实现者无共享上下文）。
- **区间**：`5a4dea1..4e80c9f`（`398d91f` 测试 / `21211a1` 报告 / `d5a5a02` R31 修复轮 / `4e80c9f` 报告补号）。
- **纪律执行**：全程只读；未改任何被评审文件、未派子代理、未提交、未跑整套门禁。
  一次性探针只写在 `%TEMP%` 与工作区 `.tmp/`（两者**均已删除**），取证结束 `git status --porcelain` 为空。
- **本机复现环境**：`fastapi 0.141.1` / `pydantic 2.13.5` / `sqlalchemy 2.0.54` / `pytest 9.1.1`。

## 0. 结论速览

| 项 | 结论 |
|---|---|
| 对照工单的合规性 | ✅ 两条验收句（契约字段逐项比对、OpenAPI 响应结构校验）都被**现读文档**的判据钉住；无缺失验收句、无范围外**代码**改动 |
| 任务质量 | **Approved（含 2 条 Important 待修）** |
| A 第四条"恒真假绿" | ❌ 未发现（4 条自证均带阳性对照，且判据本体与真用例同一函数对象——已实测） |
| B R31 落地 | ⚠️ 实质达成（`202` 已改、`description` 原文保留、双向判据实测真能判红），但**路由定位层有"恰好通过"隐患**（B-1/B-2，Important） |
| C 枚举逐值比对 | ✅ 现读两个**独立枚举 schema** 的 `enum` 并与 `StrEnum` 成员逐值集合比对（实测读到真值） |
| D `scene` 落库 | ✅ 三值 + 缺省 `null` 均断言真写入 `ai_task_202607.input_json`；夹具用的是 `sandbox_engine: Engine` + `Session(...)`，无 `sandbox` 夹具 |
| E `taskId` 形态 | ⚠️ 现读了契约 `pattern` 并作用于真 `taskId`（等价于 `task_`+`YYYYMM`+21 hex、总长 32），但契约声明的 `maxLength: 32` **未纳入比对**（Minor） |
| F 未改 `test_ocr_submit.py` | ✅ 偏离成立：`:436` 用**新的显式幂等键**发非法 `scene` 并断言行数不增；`:467-477` 断言新载荷；`:144` 钉 202+回执契约 |
| G apifox 缺口 | ✅ 已在 `openapi.yaml` 该处注释登记"待外部重生成时同步"；`openapi.apifox.json` **未被人手改**（git 证明） |

---

## 1. 对照工单的合规性

工单 `task-5-brief.md` 的两条验收句（`tasks.md` 5.2）：

1. **「契约字段与 `openapi.yaml` 逐项比对一致」**
   - `test_request_schema_fields_match_the_contract_exactly`（`test_ocr_contract.py:232`）：`OcrRequest.model_fields` **现读**契约 `properties` 比对 + `required ⊆ 字段`。
   - `test_enum_members_match_the_independent_contract_schemas`（`:285`）：两个 `$ref` 枚举 schema 逐值比对（这一条是本任务**超出工单字面**的必要补充，见 `:14-19` 的自述理由，成立）。
   - 期望值不是抄常量：探针实测 `_enum_values_of("DocType")` → `['BUSINESS_LICENSE','INSPECTION_REPORT','PERMIT']`、`_enum_values_of("OcrScene")` → `['CERT_RENEWAL','MERCHANT_ONBOARDING','SUPERVISOR_REVIEW']`，均来自 `docs/openapi.yaml:705`/`:710` 的现读。
2. **「OpenAPI 响应结构校验用例通过」**
   - `test_task_accepted_response_matches_the_contract`（`:360`）：**不 import** `TaskAccepted`，键集合 + `pattern` + `status.enum[0]` 全部现读 `TaskAccepted`（`openapi.yaml:790-807`）。
   - 实测 16 passed（`pytest tests/api/test_ocr_contract.py -o addopts="" -m "not integration" -q` → `16 passed in 3.01s`，与报告 §6.3 一致）。

**无缺失**：两条验收句各有判据，且都走真接口/真契约。**无多做**（代码层面）：`git diff 5a4dea1..4e80c9f -- '*.py'` 在本区间内对 `src/` 只有 `api/ocr.py` 的 **docstring**（12 增 4 删，零行可执行代码），符合 R31；新增测试与报告均在本任务范围内。

**唯一的"逐项"缺口**：见 §E-1（`maxLength` 未比对）。

## 2. 任务质量（命名/分层/注释、真行为、假绿）

- 命名/分层：文件只做"契约 vs 实现"，行为留给 `test_ocr_submit.py`（`:5-6` 写明分工）；判据本体抽成 `_assert_*` 供真用例与自证**共用同一函数对象**，这是本组前几轮缺失的纪律，本任务做对了。
- 真行为：所有落库断言都走**真组合根** `api_client` + 裸 SQL 读回 `input_json`（`:123-130`）；`test_the_orm_read_path...`（`:577`）再加一条 ORM 读路径，两条读路径互证。
- 无 `sleep`、无新增依赖、默认段离线（只用 sqlite 沙盒）、未在 Python 里循环调 `pytest.main()`（本评审亦未用）。
- **假绿**：见 A 项——未发现第四条"恒真假绿"。

---

## A（最高优先）有没有第四条"恒真假绿"

**结论：没有。** 逐条核查与实测：

| 自证用例 | 判据对象 | 同一函数对象？ | 阳性对照？ | 实测 |
|---|---|---|---|---|
| `test_request_field_comparison_discriminates:254` | `pydantic.create_model` 造的**真模型**（少/多一个字段） | ✅ `_assert_equal_member_sets`（`:138`） | ✅ `:261` 真 `OcrRequest` vs 真契约 | 逻辑与 M2 同型 |
| `test_enum_comparison_discriminates:308` | **内存变异现读结果**（`spec["...DocType"]["enum"] += ID_CARD`，`finally` 还原） | ✅ 同一判据 | ✅ `:315-318` 两个 | 实测同一表达式对 `+ID_CARD` 必红：`AssertionError: mutant 与现读契约不一致：实现多出 ['ID_CARD']` |
| `test_task_accepted_comparison_discriminates:372` | 内存 dict 变异（多键/写死 `taskId`/`status=SUCCEEDED`） | ✅ `_assert_matches_task_accepted_contract`（`:151`） | ✅ `:382` 真回执形状 | 三变异体各自匹配到 "实现多出"/"pattern"/"唯一取值" |
| `test_scene_persistence_comparison_discriminates:531` | **真源码函数替换**（`monkeypatch.setattr(ocr_module, "submit_ocr_task", dropping_scene)`），并**先断言变异生效**（`:570`） | ✅ `_assert_scene_is_persisted`（`:177`） | ✅ `:549-550` 真实现先绿 | 设计正确：用的是**真模块属性**，不是测试自己写的桩 |
| `test_success_code_judge_finds_that_one_real_route:482` | 真路由解析器 | — | ✅ 阳性 + 阴性（不存在路径 MUST 抛） | 实测：错路径 → `AssertionError: 找不到` |

**A-1（Important，取证可复核性）——4 个"生产变异探针"M1~M4 未给可复核证据。**
报告 §3(b) 只给了「锚点 + 命中数 + 断言原文」，**没有给探针脚本、没有给可复现的命令行、没有给落盘输出文件**。我独立核了锚点的**存在性**（都真在源码/真契约上）：

- M1 锚点 `api/ocr.py` 的 `class DocType(StrEnum)`（`ocr.py:114-123`）真实存在；
- M2 锚点 `class OcrRequest(BaseModel)`（`ocr.py:139-155`）真实存在；
- M3 锚点 `class TaskAccepted(BaseModel)`（`ocr.py:158-168`）真实存在；
- M4 锚点 `service/task/submit.py:326` 逐字为 `input_payload={"imageKey": image_key, "docType": doc_type, "scene": scene},`——**命中且只命中一处**，与报告一致。

我也**独立复现**了同类判据的判别力（见上表 A-1 行与 §B-3），并核了 M1/M2/M3/M4 的红因文本与判据代码里对应的 f-string **逐字一致**（`"实现多出 {sorted(actual_set - declared_set)}"` 等）。但**"可复核"这一条没被满足**——尤其 M2/M3 是"真源码物理改一处"的形态，报告 §6.4 自己也承认探针手法是"临时改文件 → 跑 → 还原"，与 §3(b) 的"内存编译"式描述并不一致（两种手法在**是否落盘**上不同，报告没写清）。建议：把 4 个探针做成**可重跑的一次性脚本 + 原始输出文件**（或改成 `monkeypatch` 式内存变异，像 `test_scene_persistence_comparison_discriminates` 那样常驻），否则后来者只能"信报告"。**严重度 Important（不是 Critical：判据本体已被我实测证明有判别力，缺的是证据链而非判据）。**

## B（R31 的落地）

**B-0 契约真改成 `'202'`，`description` 原文保留** ✅
`openapi.yaml:72` 为 `'202':`，`:73` 逐字 `description: 受理成功，返回任务号（异步处理）`；该 path 的 `responses` 只剩一个 2xx。R31 依据写进 12 行 YAML 注释（`:62-71`），与 ledger `progress.md:874-892` 一致。

**B-1 判据真现读两边** ✅
`test_declared_success_response_matches_the_route:454`：契约侧 `_success_code_from_contract`（`:394`，现读 `paths[/aicore/ocr].post.responses` 的**唯一** 2xx，0 个或多个都抛）；实现侧 `_app_route(app, ...)` 返回**真 `APIRoute`**（实测 `type = APIRoute`、`route.status_code = 202`）。两处都是现读，没有把 `202` 抄成常量。

**B-2 双向探针真能判红** ✅（我用内存变异独立复现，未改任何文件）
- 路由侧内存变异（真 app 的真路由对象 `status_code = 200`）→ 真判据红：
  `AssertionError: POST /aicore/ocr 的成功码漂移了：契约声明 202、路由实际 200（/aicore/ocr）…`
- 契约侧内存变异（现读结果里 `'202'` → `'200'`）→ 真判据红：
  `AssertionError: … 契约声明 200、路由实际 202 …`
- 额外：路由侧改成非整数（`None`）→ 红在类型守卫：`status_code 应为整数，实际 None（NoneType）`。
  即 `type(...) is int` 那道守卫不是装饰。

**B-3（⚠️ Important）递归下钻写法有"恰好通过/恰好失败"隐患——`_full_path` 并不拼 `include_context.prefix`。**
`_full_path`（`:408-413`）的 docstring 声称"前缀来自 include 上下文"，但**实测在本仓库的装配形态下取不到任何前缀**：
`main.py:344` 是 `app.include_router(ocr.router)`（无 prefix），`route.include_context` 根本不存在，路由的 `/aicore` 前缀是**定义期**就写进 route.path 的。实测：

```
N2 wrapper ctx.prefix = '' | inner route has ctx: False | inner_route.path = /aicore/ocr
   | wrapper type: _IncludedRouter | wrapper is APIRoute: False
R1 route is ocr_router.routes[0]: True          # 解析器返回的就是模块级 router 的那个对象
```

由此两个可复现的行为（都用真 FastAPI 0.141.1 实测）：

1. **双层 include 会"找不到"（假红）**：`inner = APIRouter(prefix="/inner")` 被 `outer(prefix="/outer")` 包含、`outer` 被 app 包含时，实际服务路径是 `/outer/inner/thing`（实测 `openapi paths: ['/outer/inner/thing']`、`GET /outer/inner/thing -> 200`、`GET /inner/thing -> 404`），而 `_full_path()` 只报 `/inner/thing` ⇒ 判据 `AssertionError: 在已经装配好的 app 上找不到 GET /outer/inner/thing`。注释里"下钻一层就是真 APIRoute"的"两跳结构"描述对 0.141.1 不成立。
2. **挂载前缀漂移会"恰好通过"（假绿）**：`app4.include_router(ocr.router, prefix="/v2")` 时实际服务 `/v2/aicore/ocr`（实测 `v2 openapi paths: ['/v2/aicore/ocr']`），但 `tc._app_route(app4, "/aicore/ocr", "POST")` **成功返回**该路由对象。也就是说：**契约键与实际部署路径不再相等**时，本判据仍然绿——而 `test_success_code_judge_finds_that_one_real_route` 的阴性对照只用了编造路径 `/aicore/not-a-real-path`，挡不住这一类。判据自述要守的正是"这条路由到底有没有被挂进 app / 挂在哪"，这一半目前**没有被机械验证**（今天能绿只是因为 `main.py:344` 恰好没传 prefix）。

建议（任一即可，均不改判据语义）：
- 把"命中"条件改为在 `app.openapi()["paths"]` 的**有效路径集合**里核对契约键（实测 `FastAPI.openapi()` 已把 `/outer/inner/thing`、`/v2/aicore/ocr` 正确展开，是现成的有效路径源），再在该 path 下取 route；
- 或至少在 `_app_route` 里对命中的 wrapper 断言 `include_context.prefix == ""`（本仓库口径），使"前缀被改"立刻红；
- 并顺手修掉 `_full_path` 的 docstring（它现在描述了一个不存在的机制）。

严重度 **Important**：当前生产树没有实际缺陷，但这是"契约-实现漂移"这一**唯一**机械判据上的假绿通道，且修法明确。

## C（枚举逐值比对）✅

`test_enum_members_match_the_independent_contract_schemas:285` 先断言 `OcrRequest.docType/scene` 在契约里确实 `$ref` 到独立 schema（实测 `{'$ref': '#/components/schemas/DocType'}` / `OcrScene`），再 `_enum_values_of(schema)` 现读 `enum:` 列表与 `StrEnum` 成员**逐值集合相等**。实测读到的真值：

```
DocType  keys: ['description', 'enum', 'example', 'type']   enum → 3 值
OcrScene keys: ['description', 'enum', 'example', 'type']   enum → 3 值
```

`test_the_document_we_read_really_carries_the_declared_values:332` 里的三个/三个字面量是**接线自证**（`>=` 包含，非期望值），且报告 §3(a)1 已把这一例外连同理由登记——取向可接受（它挡的是"解析器只读回半个文档"导致其它判据退化成"空集 == 空集"）。**无缺陷。**

## D（`scene` 落库）✅

- 三值全覆盖：`test_scene_is_accepted_and_persisted_not_silently_dropped`（`:500-516`，`parametrize` 取自 `OcrScene` 成员 = 契约现读过的同一取值域）+ 缺省 `null`：`test_omitted_scene_is_persisted_as_an_explicit_null`（`:519`）。
- 断言的是**真列**：`_load_input_json`（`:123`）走裸 SQL `select input_json from ai_task_202607`，并 `json.loads` 后逐字比 `payload["scene"]`（`:191`），且**要求键仍在**（`:187`）。
- 夹具口径正确：用例签名为 `api_client: TestClient, sandbox_engine: Engine, clock: _Clock`（`:505-506`、`:519-521`、`:531-533`、`:577-579`）；ORM 读回用 `with Session(sandbox_engine) as session`（`:590`）——**没有**任何 `sandbox` 夹具引用（全文只有注释 `:27` 提到"不存在 `sandbox` 这个夹具"）。
- 变异自证防了幂等假绿：变异那次换 `imageKey` + 显式 `Idempotency-Key`（`:562-567`），并先证变异生效（`:570`）。

## E（`taskId` 形态）

**E-0** ✅ 现读 `pattern` 并作用于**真回执**：`_assert_matches_task_accepted_contract:167` 用 `re.fullmatch(declared["properties"]["taskId"]["pattern"], task_id)`——不是抄常量；实测契约该字面量为 `^task_[0-9]{6}[0-9a-f]{21}$`，与产生端 `core/idgen.py:170`（`prefix + month + uuid4().hex[:21]`，`MAX_ID_LENGTH=32`）逐项吻合，等价于"`task_` + `YYYYMM` + 21 位 hex、总长 32"。

**E-1（Minor）契约的 `maxLength: 32` 未纳入比对。** `TaskAccepted.taskId` 在契约里声明了 `pattern` **和** `maxLength: 32`（实测该字段 keys = `['description','example','maxLength','pattern','type']`），而新文件全文**不含** `maxLength`（实测 `False`），也没有 `len(taskId) == 32` 的断言。今天由 pattern 蕴含，但"契约字段与 `openapi.yaml` **逐项**比对"这句验收语在 `maxLength` 上是空的。建议：`_assert_matches_task_accepted_contract` 里补一条"若契约给了 `maxLength`/`minLength` 就现读并断言"的通用约束检查。**不改契约、不收紧实现**，属本任务范围内的判据补齐。

## F（未改 `test_ocr_submit.py` 是否真的已覆盖）✅

控制者已接受该偏离，我按要求核"确实已覆盖"——**成立**：

- `:402 test_scene_is_validated_and_persisted_inside_the_payload`：`:425` 合法 `SUPERVISOR_REVIEW` → `:432` 断言 `json.loads(row["input_json"])["scene"] == "SUPERVISOR_REVIEW"`（新载荷一致性）；`:436` 用**新的显式幂等键** `idempotency_key="idem-bogus-scene"` 发非法值，`:439` 断言行数仍为 1（幂等键路径）。docstring `:421-423` 明确写了"不带键会因幂等导致假绿"的踩坑。
- `:444 test_submitted_payload_is_persisted_so_the_handler_can_read_it`：`:467-477` 真提交后断言载荷（camelCase 键名口径）。
- `:144 test_accepted_returns_202_with_the_task_accepted_contract`：`:155` 断言 202、`:164-165` 断言回执契约——报告 §5.2 对它的引用成立（**唯一**措辞瑕疵：`:149` 的 docstring 仍写 `openapi.yaml:62` 写的是 `'200'`，与 R31 后的契约相反；该文件被控制者接受为"不改"，此行留作后续清理）。

## G（apifox 缺口）

- **契约里明确登记** ✅：`openapi.yaml:63-71` 注释逐字："**已知缺口**：`docs/openapi.apifox.json` 是 Apifox 外部工具生成的产物、仓库内没有生成脚本，它对 `/aicore/ocr` 的成功码仍写着 `200`——**待下次重生成时同步**（MUST NOT 手改该文件）"。
- **没有人手改那份 JSON** ✅：`git diff --name-only 5a4dea1..4e80c9f -- '*apifox*'` 为空；该文件最后一次改动是更早的 `5bc0f0f`。实测现状：`services/aicore/docs/openapi.apifox.json` 的 `paths./aicore/ocr.post.responses` = `['200','400','401','403','429','502']`（仍为 200）——与登记的缺口一致。
- 附注（不属本任务）：区间之后还有一个 `3324310`（`docs(aicore): Task 5 交付与 R31 裁定入库 …apifox 缺口登记`），只改 `progress.md` 与本评审包（+1013 行），未碰源码/契约，不影响本结论。

---

## 3. 发现清单

| # | 位置 | 依据 | 建议 | 严重度 |
|---|---|---|---|---|
| 1 | `services/aicore/tests/api/test_ocr_contract.py:408-451`（`_full_path` / `_app_route`） | 判据自述要守"这条路由有没有被挂进 app、挂在哪"（`:419-421`）；`report §6.2` 同口径 | 用 `app.openapi()["paths"]` 的有效路径集合校验契约键，或对命中的 wrapper 断言 `include_context.prefix == ""`；同时修正 `_full_path` docstring | **Important** |
| 2 | `task-5-report.md:106-116`（M1~M4 生产变异探针） | 评审要求"若报告未给可复核的命令与原始输出，请报出来"；报告只有锚点+断言文本，无脚本/命令行/输出文件；且 §6.4 自述"临时改文件"与 §3(b) 的"内存编译"描述不一致 | 落一份可重跑的一次性脚本+原始输出，或把 M1/M3/M4 改成常驻 `monkeypatch` 变异（如已有 `test_scene_persistence_comparison_discriminates`） | **Important** |
| 3 | `test_ocr_contract.py:151-174`（`_assert_matches_task_accepted_contract`） | `TaskAccepted.taskId` 契约声明 `maxLength: 32`（`openapi.yaml:801`），本文件未读；验收语要求"逐项比对" | 通用地现读 `maxLength`/`minLength`（有则断言），不改契约 | Minor |
| 4 | `test_ocr_contract.py:1-33`（模块 docstring） | `:6` 写"只验契约**三条**"，`:8-12` 却列了 4 条；`api/ocr.py:3-4` 引用的 `OcrRequest（L696-707）/TaskAccepted（L774-786）` 与 R31 后的实际行号（`712-723` / `790-807`）已不符 | 与 `api/ocr.py` 的 `:63` 同类处置，把行号锚点去掉或改成 schema 名 | Minor |
| 5 | `services/aicore/tests/api/test_ocr_submit.py:149`（未改文件，仅记录） | R31 后该 docstring 仍称契约写 `'200'`（已被控制者接受"不改此文件"） | 后续轮次顺手清理 | Minor（观察项） |
| — | `test_ocr_submit.py:144` 引用 | 报告 §5.2 称它"已把该差异显式钉住" | **不是缺陷**：`:155` 断 202、`:164-165` 断回执契约，成立；但它按的是**派生**幂等键，显式键的幂等断言在 `:222-223` | — |

## 4. ⚠️ 无法从 diff 判定 / 未独立复核

1. **M1~M4 的探针是否真按其描述执行过**：只能核锚点存在性与红因文本的一致性，无法复核"探针代码/命令/落盘输出"（→ 发现 2）。
2. **报告 §1 首轮"未改契约/实现"的过程性断言**（如"Step 2 三次真红的具体报错"）无法从 diff 复核，只能核终态。
3. 未跑整套门禁（按纪律），报告 §2/§6.3 的 `1451 passed` / `64 passed` 等汇总行**采信报告**，我只复跑了定向文件（`16 passed in 3.01s`，与报告一致）。
4. 报告 §6.6-1 提到 `/aicore/vision-review`（`openapi.yaml` 该处成功码仍 `'200'`）是同型下一处——**不在本任务范围**，未展开核。

## 5. 对工单/裁定的异议

无。R31 的三条依据（`spec.md:30` 逐字、`tasks.md` 4.5 逐字、RFC 9110 `202 Accepted`）与"`200` 会与轮询已有结果混同"在契约 `:62-71` 有留痕，我未发现需要挑战之处；工单要求"契约字段逐项比对 + 响应结构校验"两条也没有把"比类型/边界"写进来（与"只比键集合、不比类型/边界"的已接受裁定一致，故 `imageKey` 空串一节不作为缺陷）。

## 6. 取证命令（本评审实际跑过的，供复核；均**只读**）

```
# 定向用例（一次）
& .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_contract.py -o addopts="" -m "not integration" -q
→ 16 passed in 3.01s

# 判据判别力 / 路由解析语义 / 双向探针（内存变异，脚本用完即删）
& .\.venv\Scripts\python.exe <.tmp\review-task5-probe*.py>   # 见正文引用的原始输出

# 静态核对
& .\.venv\Scripts\python.exe -m ruff check tests/api/test_ocr_contract.py   → All checks passed!
git diff --name-only 5a4dea1..4e80c9f -- '*apifox*'                          → （空）
git status --porcelain                                                       → （空）
```
