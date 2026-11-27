# 验收记录 · close-pc-frontend-gate-debt

> 本文件是本变更的验收记录（`design.md` D6：证据交付形式为「一段可被引用的复跑证据」，不代勾他人任务）。

## 一、门禁复跑证据（可被五个进行中变更直接引用）

**引用方式**：在各变更自己的门禁任务下写一行即可——
`证据见 openspec/changes/close-pc-frontend-gate-debt/ACCEPTANCE.md「一、门禁复跑证据」`

### 1. 全量门禁（三项，均 exit 0）

| # | 命令 | 退出码 | 结果 | 耗时 / 备注 |
|---|---|---|---|---|
| 1 | `pnpm test`（第 1 次） | **0** | Test Files **185 passed (185)**、Tests **2329 passed (2329)**、skipped 0、Unhandled Error 0 | **687.87 s** |
| 2 | `pnpm test`（第 2 次） | **0** | Test Files **185 passed (185)**、Tests **2329 passed (2329)**、skipped 0 | **740.28 s**；文件数与用例总数与第 1 次**完全一致** |
| 3 | `pnpm lint` | **0** | 0 条 error / 0 条 warning | — |
| 4 | `pnpm typecheck` | **0** | 4 个 tsconfig（`apps/pc`、`packages/shared`、`packages/api-client`、`packages/ui`）全过 | — |
| 5 | `openspec validate --all --strict` | **0** | 22 passed, 0 failed（22 items） | — |
| 6 | `node scripts/check-doc-consistency.mjs` | **0** | PASS 19 / FAIL 0 / SKIP 3（任务 4.1 的验证命令） | 该脚本的 1 项 FAIL（`services/acc/docs/README.md` 接口数 19 vs 21）由并发会话在 21:56 自行修正后消失，**非本变更改动**；本变更未新增任何 FAIL |

- 执行时间：2026-11-26 21:15:54 – 21:55（Asia/Shanghai）
- 环境：Windows 11 Home China `10.0.26300`、Node v24.8.0、pnpm 9.14.0、**完全权限**（受限沙箱下 `vitest` 加载配置即 `spawn EPERM`，0 条用例执行，属 `BASELINE.md` 第 16 行同一权限假象）
- 隔离复跑（旧 5 个红文件）：37 条 + 23 条，均 exit 0，见 `evidence/triage-2026-11-26.md`

### 2. 失败分诊

**本次两次全量失败数均为 0，分诊表为空表**——没有失败条目需要归类，不是「未判」。
分诊表与逐条复核：`openspec/changes/close-pc-frontend-gate-debt/evidence/triage-2026-11-26.md`
原始失败清单（本次实测）：`openspec/changes/close-pc-frontend-gate-debt/evidence/failures-2026-11-26.md`
长期台账：仓库根 `BASELINE.md`「一·续·3、2026-11-26 · 前端门禁复跑与失败分诊」

2026-11-24 20:15 的旧记录（2159/2165、6 条失败）已被本次两次复跑取代：该 6 条涉及的文件本次全部通过，旧记录点名的 `assist/sse` base URL 一项本次无失败。

### 3. 五条门禁任务的引用对照

| 变更 | 门禁任务 | 该任务要求 | 本证据是否覆盖 |
|---|---|---|---|
| `add-manage-backoffice-pages` | 7.3 | `pnpm lint` / `pnpm typecheck` / `pnpm test` 三条 exit 0 | ✅ 全量三项 exit 0（两跑） |
| `add-profile-management-page` | 8.1 | 同上，逐条命令与退出码记录 | ✅ 同上 |
| `add-supervise-pages` | 5.3 | 同上 | ✅ 同上 |
| `close-contract-gap-followups` | 5.2 | 上述三项 + `openspec validate --all --strict` 均 exit 0 | ✅ 四项全有（含 validate 22 passed） |
| `add-assistant-dock` | 7.1 | `pnpm lint`、`pnpm typecheck` exit 0；`pnpm test` 全绿；若命中 BASELINE R-1 须说明 | ✅ `pnpm test` 两跑全绿、R-1 现象未复现（见 `BASELINE.md` R-1 的状态更新） |

**本变更未修改任何他人的 `tasks.md`**：上表五个文件的最后修改时间分别为 2026-11-24 20:16:02、2026-11-24 20:04:24、2026-11-23 22:12:33、2026-11-22 21:08:39、2026-11-26 19:35:56，**均早于本会话开始时间（2026-11-26 21:12）**；五条门禁任务的勾选状态保持原样（7.1 此前已被他人勾选，其余四条仍未勾）。

## 二、变更面（任务 5.2）

### 1. 本变更实际写域（穷举，不依赖 `git diff`）

本变更（含派发的子 agent）在本会话内只写了以下文件：

| 文件 | 性质 | 写入者 |
|---|---|---|
| `BASELINE.md` | 台账：新增「一·续·3」节 + 更新 R-1 状态 | 父 agent |
| `docs/frontend/联调切换清单.md` | 文档：过期事实回写 | 子 agent G-doc |
| `openspec/changes/close-pc-frontend-gate-debt/tasks.md` | 勾选复选框 | 父 agent |
| `openspec/changes/close-pc-frontend-gate-debt/evidence/failures-2026-11-26.md` | 新增：实测失败清单 | 父 agent |
| `openspec/changes/close-pc-frontend-gate-debt/evidence/triage-2026-11-26.md` | 新增：分诊表 | 父 agent |
| `openspec/changes/close-pc-frontend-gate-debt/ACCEPTANCE.md` | 新增：本验收记录 | 父 agent |

`.tmp/fanout/close-pc-frontend-gate-debt/**` 为过程日志，不提交、不计入变更面。

### 2. 未改任何源码与测试（可核验）

- 旧记录点名的 5 个测试文件最后修改时间全部**早于本会话开始时间（2026-11-26 21:12）**：
  `ProfilePage.test.tsx` 2026-11-24 20:05:54、`RankingsPage.test.tsx` 2026-11-21 16:09:12、`SourceSection.test.tsx` 2026-11-24 20:06:02、`merchants.test.ts` 2026-11-21 16:09:12、`sse.test.ts` 2026-11-24 20:29:14。
- 被指向的实现文件同样早于本会话：`sse.ts` 2026-11-24 20:32、`AssistantDock.tsx` 2026-11-24 21:22。
- 故 `git diff` 中不存在 `skip` / `only` / 删除断言的改动——本变更没有改过任何断言（任务 2.2 的验证条件按空集成立）。

### 3. 未改他人 `tasks.md`

五个变更的 `tasks.md` 最后修改时间均早于本会话（见「一、3」的对照表），本变更未写入它们。

### 4. 工作区里与本次无关的脏文件（不得记到本变更账上）

- `git status` 共 190+ 条未提交项，绝大多数是五个进行中变更的存量工作（本会话 21:12 的存量快照为 183 条，已存 `.tmp/fanout/close-pc-frontend-gate-debt/dirty.before`）。
- 会话期间**新增**的 `services/acc/**` 改动（`docs/openapi.yaml` +141 行、`test-plan.md`、`AuthController.java`、`ClientSessionView.java`、3 个新测试类等）由**另一并发会话**（`add-miniprogram-session-endpoints`）产生，本变更一行未碰 `services/`。
- 因此 `node scripts/check-doc-consistency.mjs` 当前的唯一 FAIL（`services/acc/docs/README.md` 接口数 19 vs 实际 21）**由该并发会话的在途改动造成，本变更未新增任何 FAIL**。父 agent 裁决：不碰 `services/acc`（改动它会与在途会话撞车），该项登记为遗留，见「三、遗留」。该 FAIL 已于 21:56 由并发会话自行修正，脚本现在 exit 0。
- 同一会话窗口内还新出现以下脏项，均**非本变更**所写（本变更写域见本节第 1 小节，逐项穷举）：`apps/miniprogram/docs/01-页面清单与路由.md`、`apps/miniprogram/docs/02-页面接口映射.md`、`services/gateway/src/test/java/com/msz/gateway/filter/JwtAuthFilterMiniprogramWhitelistTest.java`、`services/prod/src/main/java/com/msz/prod/controller/RecommendController.java`、`.g3tmp/`、`services/acc/**`。它们的出现时间晚于 21:12 的存量快照，但内容与本变更主题无关（小程序会话端点、推荐接口等），属其他并发会话的在途工作面。本变更对 `apps/`、`packages/`、`services/` 零写入——由「旧 5 个测试文件与 `sse.ts` 的 mtime 早于 21:12」与「本变更穷举写域」两侧共同背书。

### 5. 文档回写的改动面（任务 4.1）

对 `.tmp/fanout/close-pc-frontend-gate-debt/doc-before.md`（改前快照）与 `docs/frontend/联调切换清单.md` 做 diff：

| 项 | 值 |
|---|---|
| hunk 数 | **5**（`@@ -28` §0.1、`@@ -180` §3、`@@ -211` §4.1、`@@ -263` §5、`@@ -351` §8） |
| 增 / 删 | **10 / 10** 行 |
| 总行数 | 改前 411 行 → 改后 411 行（未增删结构） |
| 助手浮层相关行 | 12 行，改前 / 改后 `sha256 = 1ba9179f…637ef` **完全一致**（12 行逐字未动，未触碰 `add-assistant-dock` 6.3 的边界） |

改动内容（逐条取证）：

| # | 位置 | 原表述 | 新表述 | 取证 |
|---|---|---|---|---|
| 1 | §0.1 第 4 行 | 注册表**尚无**此条，`refactor-pc-route-scope` 待登记 | `registry.ts:295`（任务 1.2 已登记） | `apps/pc/src/routes/registry.ts:295` |
| 2 | §3 第 3 行（订单处理） | TRD-8 契约未定义 | 已定：`trade/openapi.yaml:171` | 该文件 `:171` `/trade/orders/{orderId}/cancel` |
| 3 | §3 第 4 行（秒杀） | PRD-6/7 契约未定义、M-41 未登记 | 已定：`prod/openapi.yaml:598` / `:632`；M-41 已登记 `registry.ts:295` | 该文件 `:598`、`:632` |
| 4 | §4.1 第 3 行（cancel） | **未定义**、任务 2.1 未落地 | 已定义（`trade/openapi.yaml:171`、`trade.d.ts:196`、`endpoints/trade/index.ts:106`）；来源改 `mock handler`（`mocks/handlers/manage-orders.ts:170`，`index.ts:72` 注册） | 同上 |
| 5 | §4.1 第 4/5 行（秒杀列表 / 详情） | **未定义**：PRD-6 / PRD-7，任务 1.1 未落地 | 已定义（`prod/openapi.yaml:598` / `:632`、`prod.d.ts:729` / `:783`、`endpoints/prod/index.ts:251` / `:267`）；来源改 `mock handler`（`manage-seckill.ts:106` / `:121`） | 同上 |
| 6 | §5 第 10 行（cancel） | TRADE 未放行 **+ 契约未定义**；无端点函数 | TRADE 未放行；端点函数已存在（`trade/index.ts:106`） | 同上 |
| 7 | §5 第 11/12 行（秒杀列表 / 详情） | PROD 未放行 **+ 契约未定义** | PROD 未放行 | 同上 |
| 8 | §8 末行（依赖表） | 秒杀 / 取消 / 事件契约**未落地** | 已落地（PRD-6/7、TRD-8/9 行号） | 同上 |

全文检索「契约未定义 / 未定义 / 未落地 / 契约无」残留 9 处，逐处核对为**仍属实**（PRD-4/5 SKU 与 TRD-7 支付确实无契约；§0.2 的「未定义端点」是分类标签；§6-① 秒杀写端点确实不存在；§3 第 2 行 PRD-4 契约确实无）。详见子 agent 报告的 RESIDUAL 清单。

## 三、遗留（已登记，不阻塞本次收口）

| # | 遗留项 | 事实与影响 | 建议 |
|---|---|---|---|
| L-1 | `docs/frontend/联调切换清单.md` §3 第 7–10 行与 §8 第 3 行的 `pages.ts:` 行号偏移 | `apps/pc/src/routes/pages.ts` 于 2026-11-26 19:38 被改动（插入 `R-01` 映射；**该时点早于本会话，推测为另一会话所为，仅有 mtime 佐证**）。实测四页映射现为 `R-02 :107-111`、`R-11 :112-116`、`R-04 :117-121`、`R-22 :122-126`，文中仍写 `:97-101` / `:102-106` / `:107-111` / `:112-116`，即**整体偏移 +10 行**（§8 的 `:93-116` 同此偏移）。**被引的 4 个 `Supervise*Page.tsx` 路径本身均正确，只有行号偏移** | 由页面归属变更（`add-supervise-pages` / `trim-pc-to-delivered-scope`）收尾时一次性对齐；现在对齐会随该文件继续编辑再次过期 |
| L-2 | `services/acc/docs/README.md` 接口数与 `openapi.yaml` 的一致性 | 会话期间由另一并发会话（`add-miniprogram-session-endpoints`）改动造成 FAIL，已由其自行修正，现 `check-doc-consistency` exit 0 | 无（已自愈） |
| L-3 | 负载型偶发的残余不确定性（`design.md` D4） | 两次全量均在机器空闲时执行，未复现 R-1 式并发超时；CI 并发条件不同 | 以 CI 一次独立证据另行确认，不并入本结论 |

## 四、裁决记录（父 agent 对子 agent NEEDS 的裁定）

| # | 问题 | 裁决 | 依据 | 猜错的代价 |
|---|---|---|---|---|
| R-1 | 本次实测 0 条失败，任务 2.1–2.3 无作用对象，勾不勾 | **勾选，并在行内注明「本轮 0 条待修（空集）」** | 用户明确选择；`design.md` 风险栏「只 在失败数非 0 时要求分诊，全绿时仍是一行台账」 | 若把「空集」写成「已修」，等于伪造修复记录；故必须在 tasks.md 行内写明空集依据 |
| R-2 | §8 已改「契约已落地」，但 §4.1 / §5 仍写「契约未定义」，是否扩展范围 | **扩展回写**这三处（`trade:171`、`prod:598/:632` 已核实存在） | 用户明确选择；同一份文档不能自相矛盾 | 若契约其实未落地，会把「未定义」错写成「已定义」；已按 openapi 实文件复核 |
| R-3 | `check-doc-consistency` 的唯一 FAIL 来自他人在途改动，是否顺手改绿 | **不碰 `services/acc`**，只证明本变更未新增 FAIL | 用户明确选择；该文件 21:12 尚干净、现在才脏，属在途工作面 | 若强行改绿，会与该会话继续加接口的动作冲突并再次变红 |
| R-4 | `pages.ts:` 行号偏移是否本轮对齐 | **不对齐**，登记为遗留 L-1 | 任务 4.1 点名的三处过期事实均已完成；行号随该文件并发编辑持续漂移 | 若对齐后该文件再被编辑，文档会再次出现「刚改就过期」的假更新 |

## 五、结论

- 13 条任务全部有可追溯证据（命令 + 退出码 + 原始日志），见本文件与两份 evidence。
- 本变更的实际产出：**证据 + 台账 + 文档回写**，未改任何源码、测试或断言；红灯在本次实测中不再出现（点名的 5 个文件全绿，未点名的负载型超时未复现）。这些文件尚未提交，故不推断「由谁修好」，只登记现状与证据。
- 五个进行中变更的门禁任务可据「一、门禁复跑证据」各自勾选；本变更**未代勾**、也未修改任何他人的 `tasks.md`。