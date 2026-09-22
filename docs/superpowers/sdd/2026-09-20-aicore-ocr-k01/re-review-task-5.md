# Task 5 修复轮 2 限定范围复审（`3324310..1f12d8c`）

- **复审者**：独立限定范围复审者（与实现者、上一轮评审者均无共享上下文）。
- **区间**：`3324310..1f12d8c`（`be56a1b` / `e3a6911` / `1f12d8c` + 尾部追加；4 files, +501/−71）。
  > **提交号口径更正（供控制者）**：`git log --oneline 3324310..1f12d8c` 只回出 3 个提交
  > （`be56a1b` / `e3a6911` / `1f12d8c`）；任务书与报告写的第 4 个 `0f1fb4a`
  > （"报告 §7 补入修复轮 2 的 commit 号"，+3/−2）**是 `1f12d8c` 的子提交、不在该区间内**。
  > 该分支在区间端点之后还有 `0f1fb4a` 与 `bf2755c`（当前 `HEAD`），两者**只改 docs**
  > （`progress.md` / 评审包 / 本报告），`git diff 1f12d8c bf2755c -- services/aicore` 为空
  > ⇒ **被评审的代码终态与 `HEAD` 一致**，故本复审的裁决对 `HEAD` 同样成立。
- **纪律**：全程只读；未改任何被评审文件、未派子代理、未提交。两个一次性探针写在
  `D:\progrom\.probe-task5-r2\`（工作树**之外**），用完已删；结束时 `git status --porcelain` 为空。
- **环境**：`fastapi 0.141.1` / `pydantic 2.13.5`；定向用例实跑 `20 passed in 5.04s`。

## 0. 结论速览

| 项 | 结论 |
|---|---|
| Important-1（有效路径 / 假红假绿） | **ADDRESSED** |
| Important-2（探针固化 + §7.3 如实） | **ADDRESSED**（§7.3 内两处表述不实，见 F6，属 Minor） |
| Minor-1（契约 schema 行号引用） | **NOT ADDRESSED**（只改了模块 docstring；同类过时行号仍在同文件） |
| Minor-2（`test_ocr_submit.py:149`） | **ADDRESSED** |
| Minor-3（docstring 数目） | **NOT ADDRESSED**（"三条"→"四条"，但列了 5 条） |
| ① 既有判据是否被削弱 | **无削弱**（旧文件 61–407 / 495–600 行逐字节未动；R31 两条用例的断言等价或更强） |
| ② 新自证是否真打被测对象 | **是**（两条常驻变异打在真源码、锚点命中数自检、阳性对照、"变异生效"断言齐全；仅一处 monkeypatch 无效，Minor） |
| 修复 diff 内的新破坏 | **无 Critical / 无 Important**（7 条 Minor，其中 F1/F2 是未闭合的评审项） |
| 自我更正 1（假红成因 = 遍历层数不足） | **不成立**（实测证伪；原评审的"不拼前缀"才对） |
| 自我更正 2（额外挂载只新增路径） | **成立**（实测确认；其 `moved_app` 形态与上一轮评审的假绿现场同形） |
| 担忧 A（依赖 `include_context.prefix`） | **可接受的已知边界**（Minor 级，已登记；失效会是显式红，不是假绿） |
| 担忧 B（锚点是源码字符串） | **可接受**（`count == 1` 硬断言 + 现状命中 1 次，属"宁红不假绿"） |
| `ruff format` 越界是否已还原 | **是**（`test_ocr_submit.py` 终态只有一个 hunk：`@@ -146,14 +146,17 @@`，+7/−4） |

---

## 1. 五条逐条裁决

### Important-1 —— ADDRESSED

原话两点：`_full_path` 不拼 `include_context.prefix`、`_app_route` 比 `route.path` 而非有效路径 ⇒
① 双层 include 假红；② 改前缀后按契约键接受 ⇒ 假绿。

**现状（按有效路径判定）**：

- 有效路径源 = **公开 API** `app.openapi()["paths"]`：`test_ocr_contract.py:426-433`（`_effective_paths`）。
- 判据第一道断言：`test_ocr_contract.py:493-497`——`assert path in declared`，即"契约键必须是这个 app
  真的在服务的路径"，不满足即红。这条是 `test_declared_success_response_matches_the_route`（`:511-524`）
  用来判定的**同一个** `_assert_success_code_matches_the_contract`（`:484-508`），不是自证专用副本。
- 定位路由对象：`:436-461`（`_routes_with_effective_paths`）递归下钻包装层并**累加各层
  `include_context.prefix`**，再按 (有效路径, 方法) 过滤且要求恰好 1 条（`:464-481`）。

**两条错路都已不复现（我的独立探针，真 FastAPI 0.141.1）**：

```
# ② 假绿现场（空 FastAPI + 独占挂 /v2）——与上一轮评审 app4 同形
openapi paths: ['/v2/aicore/ocr']
OLD parser on moved app for contract key: FOUND          <-- 旧写法确实假绿
new parser: ['/v2/aicore/ocr']                            <-- 契约键不在有效路径 ⇒ 判据必红

# ① 假红现场（真外层 /v2 + 真内层 /inner）
openapi paths: ['/v2/inner/aicore/ocr']
OLD parser(layered, /v2/inner/aicore/ocr): ('NOTFOUND', ['/aicore/ocr[POST]'])
new parser 有效路径: ['/v2/inner/aicore/ocr']              <-- 新写法在此路径上判绿
```

**"契约键不再被服务时会红"这条判据存在**：`:493-497`；其常驻判红证据是
`test_success_code_judge_is_not_fooled_by_a_re_mounted_router:608-618`（先跑真 `create_app()` 阳性对照，
再对 `moved_app` `pytest.raises(..., match="有效路径")`）。→ 两条错路都不再成立，且红分支有常驻用例。
（唯一 Minor 见 F7：判据**下游**的两条红分支无常驻证据。）

### Important-2 —— ADDRESSED

**常驻测试承载了最有价值的变异（打真源码 + 阳性对照 + "变异生效"断言）**：

| 常驻用例 | 变异（真源码，内存编译） | 阳性对照 | "变异生效"断言 | 判红 |
|---|---|---|---|---|
| `:808-830` | `ocr.py` 注入 `region` 字段（锚点 `    scene: str \| None = None`） | `:817` | `:826-828` | `:829` `match="实现多出"` |
| `:833-866` | `submit.py` 载荷 `"scene": scene` → `None`（`:851`） | `:846-847` | 先阳性再变异 + `:862-864`（新 taskId ≠ 对照，防幂等合并） | `:865` `match="载荷里的 scene"` |

`_mutant_module`（`:777-805`）在内存 `compile`+`exec`，**文件从不被写**；锚点 `count != 1` 立刻抛
（`:787-791`）。两条锚点现状实测**各命中 1 次**（我在真源码上直接数过）：
`    scene: str | None = None` → 1；`"docType": doc_type, "scene": scene}` → 1（`submit.py:326`）。
判据本体与真用例是同一函数对象：`:817`/`:830` 用 `_assert_equal_member_sets`（判据一 `:259` 同一份）、
`:847`/`:865` 用 `_assert_scene_is_persisted`（判据三 `:669`/`:681`/`:703` 同一份）。

**§7.3 的分类基本如实**：M2/M4 = 内存变异（常驻）；M1（枚举加成员）/M3（回执加字段）仍是一次性探针、
未固化 → 属实且已登记（`task-5-report.md:341-346`）。且 M1/M3 的判别力方向另有既存常驻自证兜住
（`test_enum_comparison_discriminates` 的契约侧收窄、`test_task_accepted_comparison_discriminates` 的
"多一个键"变体）。**但 §7.3 有两处不实**（F6，Minor）：①"§3(b) 原文只写了表、没写手法"与事实不符；
②"契约侧的成功码变异…都已覆盖"高估（重挂自证不是契约侧成功码变异）。

### Minor-1 —— NOT ADDRESSED（部分）

模块 docstring 已按 schema 名写、行号不再写死：`src/aicore/api/ocr.py:3-7`（diff 的 `+3/−2` 就在此）。
**但同一文件里被点名的两个行号逐字还在**：

- `src/aicore/api/ocr.py:141`：`"""POST /aicore/ocr` 请求体形状（`openapi.yaml:696-707`）。`
- `src/aicore/api/ocr.py:160`：`"""受理回执（`openapi.yaml:774-786`）…`

实测现状：`OcrRequest` 在 `docs/openapi.yaml:712`，`TaskAccepted` 在 `:790` ⇒ 两处均**已过时**。
同类过时引用还有 `:116`（`L686-690` → 实为 `:702`）与 `:128`（`L691-695` → 实为 `:707`）。
讽刺的是新写的"写死就会随文档同步而过时"（`:5`）正悬在这两处旧行号上方约 140 行。

**建议**：把 `:116`/`:128`/`:141`/`:160` 也改成"按 `components.schemas` 名字找"（或删除行号），
否则"行号会过时"这条教训只落在了模块 docstring 一处。**严重度 Minor**（纯注释，无行为影响）。

### Minor-2 —— ADDRESSED

`services/aicore/tests/api/test_ocr_submit.py:149-154` 已改为 R31 口径（"契约的成功响应已从 `'200'`
同步为 `'202'`"），并指向新判据；`:159` 的断言消息同步改为"R31 裁定；契约已同步为 `'202'"`。
全文再无"契约写 200"的假话（grep `openapi.yaml:62` 无命中）。

### Minor-3 —— NOT ADDRESSED

`test_ocr_contract.py:6` 现在是"本文件只验**契约四条**"，而 `:8-14` 列的是**五条**（新增第 5 条即 R31 判据）。
即把"三条 vs 4 条"的错位整体后推一位，数目仍不对齐。报告 §7.4.3 自称"四条 → 补成五条"，与代码不符。
**建议**：`:6` 的"四条"→"五条"。**严重度 Minor。**

---

## 2. 必须查实的两点

### ① 既有判据有没有被削弱 —— 没有

**位置法证明**（`git diff --unified=0 3324310..1f12d8c -- tests/api/test_ocr_contract.py` 的 hunk 列表）：
改动只落在旧行 `6 / 12 / 38 / 46 / 52 / 54 / 60`（模块 docstring + import）、`408–494`（解析器 +
R31 两条用例）、`600`（文件尾部追加 113 行）。旧文件共 600 行，故旧行 **61–407** 与 **495–600**
（`scene` 三值参数化、缺省 `null`、ORM 读路径 + 裸 SQL 双路径）**逐字节未动** ⇒
`OcrRequest` 键集合 + `required ⊆`、`DocType`/`OcrScene` 逐值集合、`TaskAccepted` 形状 + 现读
`taskId` pattern + `status.enum[0]`、三条读路径断言全部原样在册（现文件 `:250-269`、`:303-323`、
`:169-192`、`:378-387`、`:658-753`）。

**唯一被改写的判据区（旧 408–494 / 现 426–647）逐条核对**：

| 旧断言 | 现状态 |
|---|---|
| `type(status_code) is int` 守卫 | 保留（`:500-504`，消息改为参数化） |
| `status_code == declared` | 保留（`:505-508`） |
| `_app_route` 找不到即抛 | 保留且**加强**：`len(matches) == 1`（`:477-481`） |
| `assert _full_path(found) == OCR_PATH` | 替换为更强：`paths_of_ocr == [OCR_PATH]`（`:572-574`）+ `path in _effective_paths(app)`（`:494`） |
| `pytest.raises(match="找不到")`，路径用**编造的** `/aicore/not-a-real-path` | 换成真路径 `/health`（无 POST）→ 命中数 0 → `match="恰好 1 条"`（`:577-578`）；**0 命中这条分支仍在**，只是不再用"编造路径"这一具体形态 |
| `assert _app_route(app, OCR_PATH, "POST") is found`（与上一行同一次调用，冗余） | 删除，换成 `found.endpoint is submit_ocr`（`:576`，更强） |

**结论**：无被删除的有效断言、无被放松的判据；`_full_path` 的消失是随其实现一起被更强的有效路径断言取代。
（唯一"形态变化"：编造路径的阴性对照改成了真路径 + 错方法；另由 `moved_app` 用例在判据层覆盖
"契约键不被服务 ⇒ 红"。）

### ② 新自证是否真打被测对象 —— 是（一处无效代码，Minor）

三条"恒真假绿"的既往教训（断言对象是测试自己写的代码）在这两条新常驻变异上**不成立**：

- 变异对象是**真源码文件**（`OCR_PY` / `SUBMIT_PY`，`:77-78` 由 `__file__` 定位），内存改一处；不是
  测试自造对象。
- 判据是**同一个函数对象**（见 Important-2 表）。
- 两条都有**阳性对照**，都有**"变异生效"前置断言**，锚点命中数有硬断言。
- `submit.py` 那条是**端到端**的：`monkeypatch.setattr(ocr_module, "submit_ocr_task", mutant.submit_ocr_task)`
  （`:854`）能生效，因为路由是在 `ocr.py:314` 以**模块全局名**调用的；且 `:865` 的 `raises` 只有在
  "变异真的跑过"时才可能通过（变异没生效 ⇒ 落库仍有真 scene ⇒ 不抛 ⇒ 用例红）。

**但有一处无效代码（F5，Minor）**：`:824` 的
`monkeypatch.setattr(ocr_module, "OcrRequest", mutant.OcrRequest)` 对**被断言对象没有作用**——
`:830` 直接读 `mutant.OcrRequest.model_fields`，而真 app 的 body 模型在 import 期已绑定到真
`OcrRequest`（`:811` 的 docstring 也自述判据本体是 `_assert_equal_member_sets`）。该用例签名里的
`api_client` / `clock`（`:809`）同样未被使用。建议删掉 `:824` 与两个未用夹具（或改成经真接口驱动，
那才是"生产变异"的完整形态）；不影响判别力。

---

## 3. 自我更正与两条担忧的判定

### 自我更正 1（§7.2：假红真因是"遍历层数不足"）—— 不成立，实测证伪

旧写法（`3324310` 的 `_full_path` / `_app_route`）**不是**"只往下看一层"：它对每个带
`original_router` 的包装对象**递归**下钻（`search(wrapper)`），层数不设限。我把旧实现**逐字**重贴后
在双层 include 的真结构上跑，`seen` 里出现了叶子 `APIRoute`：

```
inner_router.routes types: ['_IncludedRouter']   真 APIRoute 数: 0
   inner cand: _IncludedRouter | path: <none> | ctx.prefix: '/inner'
   outer cand: _IncludedRouter | path: <none> | ctx.prefix: '/v2'
leaf APIRoute in ocr.router.routes: APIRoute | leaf.path = /aicore/ocr
leaf has include_context: False | prefix: None           <-- 前缀根本取不到
OLD parser(layered, /v2/inner/aicore/ocr): ('NOTFOUND', ['/aicore/ocr[POST]'])
```

`seen = ['/aicore/ocr[POST]']` 证明旧写法**走到了叶子**、拿到了真路由对象；它失败在**字符串比较**
（叶子没有 `include_context` ⇒ 前缀拼不出来 ⇒ `/aicore/ocr` ≠ `/v2/inner/aicore/ocr`）。
⇒ **上一轮评审的原话（"并不拼 `include_context.prefix`、prefix 取不到"）才是真成因**，§7.2 的"更正 1"
把一个正确归因改成了错误归因。修法（累加各层前缀）在两套成因说下都对，故**无行为影响**，但
`test_ocr_contract.py:595-597` 的 docstring 与 `:636-642` 的前置条件断言（"内层 `.routes` 里没有真
APIRoute ⇒ 旧写法拿不到路由"）**钉的是错前提**：`inner.routes` 里没有真 APIRoute 是真的，但它并不能
推出"旧写法拿不到路由"——旧写法拿到了。**严重度 Minor**（F4）。

### 自我更正 2（额外挂载只新增路径；真正的假绿是"契约键不再被服务"）—— 成立

```
# create_app() + 额外 include_router(prefix="/v2")
openapi paths: ['/aicore/ocr', '/aicore/tasks/{taskId}', '/health', '/v2/aicore/ocr']
OLD parser on extra app for contract key: FOUND          <-- 契约键仍被服务 ⇒ 本就该绿
# 空 FastAPI + 独占挂 /v2（= 上一轮评审 app4）
openapi paths: ['/v2/aicore/ocr']
OLD parser on moved app for contract key: FOUND          <-- 这才是真假绿
```

两处"实测"都复现成功，其结论（"额外挂载只**新增**一条路径"只在 app 本来就服务该键时成立）与
终态 `moved_app` 形态（`:608-618`，与上一轮评审的假绿现场**同形**）一致。**判定：诚实且正确。**

### 担忧 A（有效路径依赖框架私有 `include_context.prefix`）—— 可接受的已知边界

- 主判据（"契约键是否被服务"）走的是**公开** API `app.openapi()["paths"]`（`:433`）；私有属性只用于
  **定位路由对象**这一辅助步骤。
- 私有属性一旦改名/移除，`getattr(context, "prefix", "")` 退化为 `""` ⇒ 各层路径全部塌成
  `/aicore/ocr` ⇒ `_app_route(layered_app, "/v2/inner/aicore/ocr")` 找到 0 条 ⇒
  `test_success_code_judge_is_not_fooled_by_a_re_mounted_router` **立刻红**（`:643-647`），
  即失效模式是**显式红**而非静默假绿。报告 §7.7-1 已如实登记，docstring（`:436-447`）也写明。
- 唯独"真 app 单独跑时"改名不会红（真 app 的有效路径恰好等于无前缀形态），所以这条依赖的哨兵是那两条
  自证用例——够用。**判定：可接受（不需要报 Important/Minor 之外的动作）**；若要在工程上更稳，可在
  `_routes_with_effective_paths` 里加一句"累加结果集合必须 ⊇/== `_effective_paths(app)`"的自检，
  把私有属性的失效变成不依赖自证用例的红。

### 担忧 B（常驻变异锚在源码字符串上，重构即红）—— 可接受

`count == 1` 是硬断言（`:787-791`），命中 0 次即红；现状两个锚点各命中 1 次（已实测）。这与本仓库
既有的 `test_ocr_submit.py::_mutant_submit_module` 同一取向，且"红"正是想要的方向（宁红不假绿）。
报告 §7.7-2 已登记；F3（`endpoint` 同一性）说明这类"实测"表述要更谨慎，但锚点策略本身无需改。
**判定：可接受。**

### 自报的 `ruff format` 越界 —— 确已还原，终态只剩目标两处

`git diff 3324310..1f12d8c -- tests/api/test_ocr_submit.py` 只有**一个 hunk**：
`@@ -146,14 +146,17 @@`，+7/−4，内容 = docstring（`:149-154`）+ 断言消息（`:159`）。
其余 16 行重排**不在**终态。旁证：`ruff format --check tests/api/test_ocr_submit.py` 现在仍报
`1 file would be reformatted`（多处历史未格式化处）⇒ 终态**没有**夹带整文件格式化。
`ruff check` 对三个改动文件 `All checks passed!`。**判定：属实。**

---

## 4. 发现清单（只含修复 diff 内）

| # | 位置 | 依据 | 建议 | 严重度 |
|---|---|---|---|---|
| F1 | `tests/api/test_ocr_contract.py:6` vs `:8-14` | 写"契约四条"，列 5 条 | "四条"→"五条"；Minor-3 才算闭合 | **Minor** |
| F2 | `src/aicore/api/ocr.py:141` / `:160`（另 `:116` / `:128`） | 仍写死过时行号 `openapi.yaml:696-707` / `:774-786`（实为 `:712` / `:790`） | 与模块 docstring 同处置（按 schema 名找） | **Minor** |
| F3 | `tests/api/test_ocr_contract.py:542-544` | 注释称"两次挂载的 `endpoint` 不是同一个对象（实测）"，实测**是**同一个对象（两次挂载 `r.endpoint is submit_ocr` 皆 True） | 改成"按限定名比更稳/不依赖对象同一性"，去掉不实的"实测" | **Minor** |
| F4 | 同文件 `:595-597` + `:636-642`；`task-5-report.md` §7.2 更正 1 | 假红成因说成"遍历层数不足"，实测旧写法递归到叶子（`seen=['/aicore/ocr[POST]']`），真因是"前缀取不到" | 按实测改写 docstring/报告，把前置条件断言改成钉真成因（叶子 `include_context` 取不到前缀） | **Minor** |
| F5 | 同文件 `:824`（+ `:809` 未用夹具） | `monkeypatch.setattr(ocr_module, "OcrRequest", …)` 对被断言对象无效（`:830` 直接读 `mutant.OcrRequest`；真路由的 body 模型 import 期已绑定） | 删除该行与未用夹具，或改走真接口 | **Minor** |
| F6 | `task-5-report.md:341`（§7.3） | ①"§3(b) 原文只写了表、没写手法"不实——`:106` 在 `3324310` 已写"`src/` 物理改一处 → 跑 → 立即还原"（与 §6.4 一致）；②"契约侧的成功码变异…都已覆盖（§6.4 的 A 探针 + §7.2 的重挂自证）"高估：重挂自证变的是挂载，不是契约成功码 | 更正这两句 | **Minor** |
| F7 | 同文件 `:484-508` 的两条下游红分支 | 常驻判红证据只覆盖"有效路径"分支（`:493-497`）；`type(status_code) is int`（`:500`）与 `status_code != declared_code`（`:505`）无常驻变异（修复轮 1 §6.4 的 A/B 探针已一次性证过） | 补一条**内存改契约**（把现读 `202` 改 `200`，照 `test_enum_comparison_discriminates:337-347` 的做法）的常驻自证 | **Minor** |

**修复 diff 内的新破坏：无 Critical / 无 Important。**

## 5. 范围外观察（不在本 diff 内，不计入裁决）

1. 同类过时行号还有一批（均为 R31 之前/之后遗留，未在本次改动范围）：`api/ocr.py:30` 与
   `tests/api/test_ocr_submit.py:387` 的 `openapi.yaml:73-74`（`'400'` 现为 `:83-84`）；
   `test_ocr_contract.py:356` 的 `openapi.yaml:695 / :700`（`DocType`/`OcrScene` 现为 `:702`/`:707`）。
2. `test_ocr_submit.py` 全文仍**不是** `ruff format` 干净（多处历史未格式化）——非门禁项，仅供参考。
3. 上一轮 Minor E-1（`TaskAccepted.taskId` 的 `maxLength: 32` 未纳入比对）按"缓期"未做
   （报告 §7.4.4 / §7.6.3 已登记）。
4. 模块 docstring 的小节编写顺序为 1、2、3、5、4、6（R31 小节插在中段）——纯版式，无判据影响。

## 6. 取证命令与原始输出（只读；门禁未重跑，仅定向 + 单文件 lint）

```
# 定向用例（本文件一次）
& .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_contract.py -o addopts="" -m "not integration" -q
→ 20 passed in 5.04s
& .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_contract.py ... --collect-only -q
→ 20 tests collected（= 修复轮 1 的 16 + 新增 4）

# 改动文件 lint（一次）
& .\.venv\Scripts\python.exe -m ruff check tests/api/test_ocr_contract.py tests/api/test_ocr_submit.py src/aicore/api/ocr.py
→ All checks passed!

# 结构取证（内存探针，工作树外，用完即删）
& .\.venv\Scripts\python.exe D:\progrom\.probe-task5-r2\probe_task5_r2.py   # 输出见 §1/§3 引用
& .\.venv\Scripts\python.exe D:\progrom\.probe-task5-r2\probe2.py
→ leaf has include_context: False | prefix: None
→ extra url_path_for('submit_ocr') = /aicore/ocr        # 报告弃用 url_path_for 的理由属实
→ moved url_path_for('submit_ocr') = /v2/aicore/ocr
→ real openapi paths = ['/aicore/ocr','/aicore/tasks/{taskId}','/health']；契约键在其中

# 差分范围（证明未动区域）
git diff --unified=0 3324310..1f12d8c -- services/aicore/tests/api/test_ocr_contract.py | Select-String '^@@'
git diff 3324310..1f12d8c -- services/aicore/tests/api/test_ocr_submit.py      # 单 hunk，+7/−4
git show 3324310:docs/.../task-5-report.md                                     # :106 原文已写"物理改一处"
git status --porcelain → （空）
```
