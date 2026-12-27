# 4.3 七条未通过项只读分诊报告（W175 / W178）

- 工单：W178（来源 W175，软件公司-总经理派发）；执行：软件公司-前端工程师
- 日期：2026-12-22
- 被分诊证据：`docs/qa/w157-4.3-inventory-walk-20261221/`（W157 / W165，2026-12-21；**仅 H5 端**；H5 通过 18、受限 19、未通过 7；MP 端 0 条）
- 本报告只做只读分诊：**不判 4.3 / 8.3、不重判测试结论、不修改 W157 任何文件、不修改业务代码/测试/compose/tasks/PRD/specs/design、不造假数据、不起容器、不重启服务、不开开发者工具、不构建、不 commit、不跑 4.3/8.3b。**
- 本单唯一新增文件：本文件。行号对应 2026-12-22 当前工作树；当前工作树另有 **271 条**未提交改动，均非本单产生，本单未回退、未清理。

> **W180 标注（2026-12-22）**：产品经理 W180 裁决已追加于本报告 **§11**。**条目 23 的「每 2 秒轮询」结论已推翻，原记录保留不改写**（W157 原始证据与 INDEX 未改）；23 / 30 / 31 / 40 / 41 / 43 改记「受限」，15 维持「未通过」。本报告 §1–§10 为 W178 原分诊原文，保留不改；§11 为追加的裁决与记录修正（含最小补证、三张票、计数与校验）。4.3 仍不通过。

## 0. 证据口径与局限

1. **端侧覆盖**：W157 只走了 H5（`http://127.0.0.1:5173`），MP 端未走查。因此 15 的助手动作、23/30/31/40/41/43 的页面行为在 H5 上被观察；小程序端相关辅助逻辑本报告以源码核对为主，不把 H5 结论直接等同 MP 结论。
2. **日志局限**：W157 `requests/h5-requests.log` 570 行；`h5lib.mjs` 的 `writeReq` 使用**写入时刻**的 `new Date().toISOString()`，`classify` 的 `ms` 未写入日志或 entry，日志时间不是请求发起时间，不能据此判断轮询周期。日志不记录响应体，页面快照的 `d: !!e.disabled` 对 uni-app 自定义按钮元素不可靠，点击动作的 `clicked:true` 只表示坐标点击发生。
3. **源码版本**：H5 产物 `成果/06-启动包/h5/index.html` 为 2026-12-20T09:29:48.022Z、578,426 B、sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`；本次未改动。抽查的相关源码文件 mtime 早于该产物，但**未拆包比对 H5 与当前源码**，当前工作树又有 271 条未提交改动，故存在少量版本偏差可能；关键结论均以 W157 实测事实与当前源码互证，若有矛盾另行标注。
4. **P-59 记录口径**：`docs/联调口径/pending.md:97` 要求 cancel/accept/review 三条在验收记录中一律记「样本 / 二次鉴权阻塞」，**MUST NOT 记为功能通过或功能失败**。W157 把 40、41、43 写入「未通过」与该口径不一致。本报告指出这一记录问题，但不修改 W157，也不改判 4.3。
5. **P-59 证据现状**：台账引用 `.tmp/mp-seed/evidence.json` / `EVIDENCE.md`；本次执行 `ls .tmp/mp-seed`、`find .tmp -maxdepth 3 -iname '*mp-seed*'` 均无结果，当前工作树未见 `mp-seed` 临时证据目录（可能已被清理）。P-59 的样本结论仍作为台账口径引用，但复验前需按种子脚本/台账重建，不能把缺失文件当现存证据引用。
6. 七条中只有 **15 有明确的产品缺陷证据链**；其余 6 条的主要阻塞是未点、无样本、错误单号/直开路径或状态守卫，**不等于功能失败**。W157 对 23「每 2 秒轮询」、40/41「会不可逆改状态」的两处推断不成立，见各条与第 8 节。

## 1. 总览

| 条目 | 归类 | 是否等于功能失败 | 主要阻塞 |
|---|---|---|---|
| 15 我的钱包 | **产品缺陷**（主）+ 规格/契约缺口 | 是（产品缺陷） | 后端返回 PC 路径 `/wallet`；MP 无钱包页；helper 因 route 非空绕过 `/assist/navigate`，`isNavigableRoute` 又要求 `/pages/` |
| 23 物流 | **测试数据/测试路径缺口**（主） | 否 | 用交易单号 `O-` 直开物流页；DELIVERY 接口要配送单号 `D-`，正确返回 404+3006；无有效 D- 在途/非在途样本 |
| 30 秒杀扣减 | **测试数据/测试路径缺口**（主）+ 产品风险待裁决 | 否（未超出当前 spec） | 未点「立即抢购」；收货信息为空；先扣库存后校验收货信息，测试方为避免不可逆数据变更未点 |
| 31 秒杀建单 | **测试数据/测试路径缺口**（主） | 否 | 与 30 同步未触发购买，无真实 voucher，`POST /trade/orders` 未发出；INDEX 引用的 401 属于序号 34 的下单确认页 |
| 40 取消订单 | **测试数据/测试路径缺口**（主）+ P-59 记录口径冲突 | 否 | 两单均 PAID，取消按钮禁用；无 PENDING_PAYMENT 样本；W157 的「会不可逆改状态」不成立 |
| 41 确认收货 | **测试数据/测试路径缺口**（主）+ P-59 记录口径冲突 + **ACC 缺 MFA 完成链路**（产品能力缺口） | 否（4.3 阻塞原因）；真实链路另有能力缺口 | 两单均 PAID，验收按钮禁用；无 SHIPPED/PENDING_ACCEPTANCE 且已完成 MFA 的样本 |
| 43 评价 | **测试数据缺口**（主） | 否 | 无 COMPLETED 订单；用 PAID 单直开评价页，前端按状态不渲染表单，POST review 未发出 |

---

## 2. 条目 15：助手「打开我的钱包」

### ① 归类 + 依据

**产品缺陷（主因）+ 规格或契约口径缺口。**
依据：W157 页面点击后提示「没找到可跳转的页面，换个说法」，`afterLoc` 仍在助手页，日志全程无 `POST /assist/navigate`；当前源码显示后端动作带 PC 路径 `/wallet`，小程序页面表没有钱包页，助手 helper 在 `route` 非空时又明确不调用 `/assist/navigate`。这是可复现的跨端动作路由/白名单漂移，不是数据缺失。

### ② 现有事实与证据

- W157：[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L134) 行 15、[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L175) 原因；[assistant-wallet.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/assistant-wallet.json) 中 `actions` 为「已为您找到「我的钱包」，点击直达」、`labels=[]`、`clicked=true`、点击后 `afterLoc` 仍为 `#/pages/assistant/index`、提示「没找到可跳转的页面，换个说法」。
- 请求日志：[h5-requests.log](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/requests/h5-requests.log#L391) 有该步 marker，后续为 quick-actions 401/2001、refresh、quick-actions 200、`/assist/chat` 200；全文件 `grep -c '/assist/navigate'` = **0**（本次实测）。
- 小程序助手动作帧：[action-frame.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/assistant/action-frame.ts#L100-L108) 的 `isNavigableRoute` 只接受已注册的 `/pages/...`；[action-frame.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/assistant/action-frame.ts#L150-L156) 注释明确「route 非空直接使用、不再额外调 `/assist/navigate`」；[action-frame.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/assistant/action-frame.ts#L159-L177) 只在 route 为空且有 intent 时调用 resolve，两者皆无则 `notFound`。真正发 `POST /assist/navigate` 的是 [navigation-deps.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/assistant/navigation-deps.ts#L19)。
- 助手页处理：[index.vue](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/assistant/index.vue#L320-L329) 的 `handleAction` 直接执行动作帧并展示 outcome.message，没有其他跳转兜底。
- 后端动作构造：[chat.py](C:/soft/progrom/Livelihood-Platform/services/assist/src/assist/service/chat.py#L143-L189) 在 NAVIGATE 时调用 `navigator.resolve(intent_key, role)`，把解析出的 route 写入 action；[config.py](C:/soft/progrom/Livelihood-Platform/services/assist/src/assist/core/config.py#L139-L144) 里 wallet 的 route 是 **`/wallet`**，roles 为 consumer/merchant/supplier/worker，标题「我的钱包」。
- 路由现状：PC 路由表 [registry.ts](C:/soft/progrom/Livelihood-Platform/apps/pc/src/routes/registry.ts#L207) 的 G-07 是 `/me/wallet`，PC `src` 内搜索 `'/wallet'` 为 0 命中；小程序 [routes.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/router/routes.ts#L39-L57) 的 `PAGE_PATHS` 只有 14 个页面，**没有任何钱包页**；因此 `isNavigableRoute('/wallet')` 必拒绝。
- 小程序侧约定：[02-页面接口映射.md](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/docs/02-页面接口映射.md#L86-L110) 写的是收 `/assist/chat` 动作帧后调 `/assist/navigate`；与当前 helper「route 非空不调 navigate」不一致。

### ③ 根因 / 不确定点 / 最小补证

**根因链（源码可复现）**：后端默认白名单给 wallet 配的是 PC 端路径 `/wallet`（PC 真实路由还是 `/me/wallet`，小程序则根本没有钱包页）→ 小程序 helper 看到 `action.route` 非空，按 L150-L156 不再调 `/assist/navigate` → 交给 `isNavigableRoute` 时因非 `/pages/` 未注册被拒 → `notFound`，页面显示「没找到可跳转的页面」→ 请求日志没有 navigate。即使 helper 调了 navigate，后端返回的也是 PC 路径，MP 仍无处可跳；即使 PC 端使用 local 白名单而未受影响，跨端白名单与真实路由的漂移也客观存在。

**不确定点**：W157 不记录响应体，未抓到实际 `/assist/chat` 响应里的 `action.route`；也不确定运行态 Nacos 是否覆盖了默认 `config.py` 的 `/wallet`。**最小补证**：抓一次 `/assist/chat`（或 SSE）的 action 帧，确认 `route` 实际值；或在运行态查看 assist 白名单。现有「容器内无 navigate、提示没找到、默认配置 `/wallet`、MP 路由表无钱包」已形成闭环，但仍应补这一张响应证据。

### ④ 用户影响

- 小程序用户点「我的钱包」类动作，**必定**看到「没找到可跳转的页面」，无法直达；若产品本来就不打算在 MP 提供钱包，则应从 MP 推荐/动作中移除，而不是给出错误提示。
- 因请求未发出，`/assist/navigate` 的服务端 401+2001 校验、白名单二次校验与权限确认在这个入口上实际未被验证；测试清单里本条的 401 分支只能靠修复后或直接调接口补证。
- PC 端是否受影响未在本轮核对（PC 助手使用本地白名单）；不据此断言 PC 用户受影响。

### ⑤ 建议最小修复方向 / 所需票（不实施）

- 产品/架构票：裁决「各端助手动作白名单」与「小程序本期是否有钱包页」。若 MP 不设钱包页，移除 MP 的 wallet 动作或返回明确的「该端暂不支持」。
- ASSIST 服务票：白名单按平台/角色拆分，route 从各端权威路由表校对（PC `/wallet` 至少应为 `/me/wallet`；小程序用 `/pages/...` 已注册路径），不要用一套跨端路径。
- 小程序前端票：维持已注册 `/pages/` 校验；决定在 route 非空时是否仍调 `/assist/navigate` 做服务端校验与确认，避免端侧单独信任动作帧。若产品要求「直达前确认」，需按配置的 confirm 文案实现。
- 规格/文档票：写明 route 是否分端、`/assist/navigate` 的职责（再次校验？权限确认？）、以及 MP 钱包页的去留；同步 `02-页面接口映射.md` 与实现差异。

### ⑥ 安全复验路径（避免不可逆数据变更）

- 纯只读/导航类，不改业务数据。负例用失效 token 直调 `POST /api/v1/assist/navigate`，确认返回 401+2001 且请求确实发出；不要通过页面跳过请求（当前页就是不发，必须说明）。
- 正例用有效 token + 小程序已注册路由，先核对运行态白名单；核对跳转后的页面路径与角色权限。整个复验不写订单/库存/账户数据。
- 修复前若要记录 W157 本条，保留「产品缺陷」及证据，不把 401 未验写成通过。

---

## 3. 条目 23：物流轨迹

### ① 归类 + 依据

**测试数据与测试路径缺口（主因）**；次要口径问题：404+3006 的页面文案是否要专门化为「轨迹暂不可用」待产品裁决；W157 所称「每 2 秒轮询」无证据支持；缺参步骤中出现的旧订单请求来源不确定，未立为缺陷。

### ② 现有事实与证据

- W157：[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L142) 行 23、[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L182) 原因；[logistics.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/logistics.json) 的 `logistics-load` 打开的 URL 为 `#/pages/logistics/index?orderId=O-128015142347608064`，页面出现「服务暂时不可用 / 服务开小差了，请稍后重试 / 重新加载 / 对象不存在」，`missing=false`。同一 JSON 的 `logistics-missing` 缺参页显示「缺少订单参数…请从订单详情重新进入。| 返回上一页」，`missing=true`。
- 请求日志：[h5-requests.log](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/requests/h5-requests.log#L342) 的 logistics-load 步骤下，[L349-L360](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/requests/h5-requests.log#L349-L360) 只有 **3 组** track/rider-location 的 `404 + 3006`（同一短时间的页面导航/刷新/重试页面加载各触发一次，不是约每 2 秒一次的持续轮询）；[L361-L372](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/requests/h5-requests.log#L361-L372) 的缺参步骤，在 [L368/L370](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/requests/h5-requests.log#L368-L370) 仍出现旧单的 track/rider-location 404+3006。
- 物流页代码：[use-logistics.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/logistics/use-logistics.ts#L336-L394) 的 `fetchOnce` 在非幂等业务错误且 `position` 为空时置 `phase=error` 并 `clearTimers()`（L379-L384），`finally` 仅在 `phase==='ready'` 且页面可见时调度下一次轮询（L390-L392）；`schedulePoll` 只给 ready 态用（L225-L232）；`POLL_INTERVAL_MS=2000` 见 [logistics-data.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/logistics/logistics-data.ts#L249)。因此 404+3006 **不会**进入每 2 秒轮询；W157 的观察可由页面加载/重试次数解释，日志写入时刻也不能证明周期。
- 正常入口：订单页 [list-controller.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-controller.ts#L563-L590) 的 `openLogistics` 先取订单详情，只认详情回显的 `fresh.deliveryOrderId`；[list-data.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-data.ts#L275) 只在 SHIPPED 或 PENDING_ACCEPTANCE 开放物流入口。W157 是直接拼 URL 打开物流页，绕过了正常入口。
- 后端契约：DELIVERY [openapi.yaml](C:/soft/progrom/Livelihood-Platform/services/delivery/docs/openapi.yaml#L228) 的 `orderId` 是**配送单号**（示例 `D-2026090801`）；[RiderLocationQueryService.java](C:/soft/progrom/Livelihood-Platform/services/delivery/src/main/java/com/msz/delivery/application/location/RiderLocationQueryService.java#L76-L84) 与 [TrackQueryService.java](C:/soft/progrom/Livelihood-Platform/services/delivery/src/main/java/com/msz/delivery/application/track/TrackQueryService.java#L98) 对不存在的配送单返回 404+3006，非 DELIVERING 的骑手位置返回 422+3007；异常映射见 [GlobalExceptionHandler.java](C:/soft/progrom/Livelihood-Platform/services/delivery/src/main/java/com/msz/delivery/controller/GlobalExceptionHandler.java#L223-L224)。`O-` 交易单号不是配送单号，接口正确拒绝。
- 历史样本可参考：[MP-缺陷台账.md](C:/soft/progrom/Livelihood-Platform/docs/qa/MP-缺陷台账.md#L413) 记录直开 `?orderId=D-123384775489617920` 时 track 200（`points: []`）、rider-location 200（`data:null`，位置暂不可用），页面显示「位置暂不可用」+「暂无轨迹」；该样本可作 200 分支的既有证据线索（本轮未重跑）。P-61 已落地正常入口的 `deliveryOrderId` 形态；P-63 取货点坐标无人登记导致部分订单不建配送单，是既有背景。

### ③ 根因 / 不确定点 / 最小补证

**根因**：W157 把交易单号 `O-128015142347608064` 直接作为 `orderId` 打开物流页，而 DELIVERY 的 track/rider-location 路径参数要配送单号，404+3006 是接口的正确行为。正常页面入口只接受订单详情里的 `deliveryOrderId`，且 PAID 单的物流入口不可点；W157 环境没有 SHIPPED/PENDING_ACCEPTANCE 且带有效配送单的样本，因此 200 起点、在途状态与 422+3007 都未验到。**主因是测试数据/路径，不是物流接口缺陷。**

**不确定点 1**：缺参步骤 [L368/L370](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/requests/h5-requests.log#L368-L370) 的旧单请求没有记录 initiator；可能是从旧物流页切换 hash 时旧页面实例的 `onShow`/刷新等生命周期造成，也可能是多步导航瞬间的残留，不证明缺参页自身会发请求。**最小补证**：全新标签页直接打开 `#/pages/logistics/index`（不带 orderId），抓请求的 initiator 与页面生命周期；若仍出现则由前端排查，若没有则不立缺陷。

**不确定点 2**：404+3006 时页面目前给通用「服务暂时不可用 + 对象不存在」，不是 P-61 口径想看的「轨迹暂不可用」业务终态；是否要专门文案属产品口径裁决。代码确实停止了轮询，未观察到轮询（见上）。

### ④ 用户影响

- 正常 PAID 单：物流入口置灰（「物流信息暂不可用」），这是正确状态守卫；用户不会看到 404。
- 正常 SHIPPED/PENDING_ACCEPTANCE 且已有 `deliveryOrderId` 的订单：入口可用；若取货点坐标未登记（P-63）导致无配送单/无 `deliveryOrderId`，用户只能看到「物流信息暂不可用」——这是既有 P-61/P-63 数据/流程限制。
- 错误单号或直接粘贴 URL：用户会看到通用系统错误和重试按钮，而不是业务终态文案；虽可重试恢复，但体验与错误分类不理想。页面不会持续每 2 秒轮询。

### ⑤ 建议最小修复方向 / 所需票（不实施）

- QA/种子票：补有效配送单 `D-` 样本（配送中用于 200 和在途态；非 DELIVERING 用于 3007），并覆盖正常入口；若 P-63 导致新样本无法生成，先解决/使用既有有效 D- 单。
- 产品票：裁决 404+3006 的文案与终态（是否统一「轨迹暂不可用」），以及直开错误单号的展示口径。
- 前端票（可选）：仅当全新标签页补齐证据证明缺参页仍发旧单请求时，再查页面生命周期；本轮不修改。
- 本条的 4.3 记录应改为「测试路径/样本受限」，不记物流接口功能失败；401 分支待用有效 token/失效 token 的组合补验。

### ⑥ 安全复验路径（避免不可逆数据变更）

- 只读 GET；不改订单状态、不建配送单、不造订单。401 用失效 token 直调 track/rider-location，确认 401+2001。
- 正例用已有有效配送单（如台账的 `D-123384775489617920` 或专用样本）验证 200；3007 用既有非 DELIVERING 的 `D-` 单，只读查 DB/接口确认状态，不复用交易单号 `O-`。
- 缺参页用全新标签页复验请求来源；页面层验证需确认 entry 后不新增副作用。测后不改变任何数据，无需回滚。

---

## 4. 条目 30：秒杀第一步 `POST /prod/seckill/activities/{actId}/order`

### ① 归类 + 依据

**测试数据与测试路径缺口（主因）**；另有**产品风险/体验待裁决**（不是对当前 spec 明示场景的违背）。W157 没有点「立即抢购」，扣减请求未发出；当前表单收货信息为空，而代码按 spec 是「先扣库存、后校验收货信息」，点击会真实扣库存并占用额度，测试方为避免不可逆数据变更而不点，属合理保守但导致 3007/401 未验。

### ② 现有事实与证据

- W157：[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L149) 行 30、[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L184) 原因；[seckill.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/seckill.json) 中步骤 marker 为 `seckill-load`，页面显示「演示·有机小米…剩 20 件…本账号已抢 0 件…还可抢 2 件…收货信息（下单必填）…立即抢购」，三个收货输入框为空；`clicked:true` 表示选中活动，不等于点击购买。该步骤脚本与请求集合只有读接口（INDEX 与请求日志 [h5-requests.log](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/requests/h5-requests.log#L237) 附近），无扣减请求，也无 `/trade/orders`。
- 前端实现：[use-seckill.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/seckill/use-seckill.ts#L513-L524) 注释写明「先扣库存取得凭证，再建单；失败重试保存凭据+幂等键，扣减次数=1；收货信息校验在扣减之后、建单之前；不得提前到扣减之前或重复扣减」。`purchase`（[L525-L537](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/seckill/use-seckill.ts#L525-L537)）在无 pendingIntent 时若活动关闭/非 ONGOING/剩余额度<=0 则直接 return；随后 [L547-L585](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/seckill/use-seckill.ts#L547-L585) 发扣减（带重放）成功后把 voucher 和新幂等键存入内存 `pendingIntents`；没有任何撤销/释放入口。之后 [L589-L593](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/seckill/use-seckill.ts#L589-L593) 才 `receiver.showErrors()`，无效直接 return；有效才组装含 `seckillVoucher` 的请求走建单（[L595-L609](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/seckill/use-seckill.ts#L595-L609)），失败时仅建单阶段 `isStateNotAllowed` 删除 pending，其他保留。
- 规格：[miniprogram-consumer spec](C:/soft/progrom/Livelihood-Platform/openspec/specs/miniprogram-consumer/spec.md#L226) 规定两步、幂等与失败重试；[L254-L256](C:/soft/progrom/Livelihood-Platform/openspec/specs/miniprogram-consumer/spec.md#L254-L256) 写「扣减已成功但缺收货信息」时阻止建单；[L282-L285](C:/soft/progrom/Livelihood-Platform/openspec/specs/miniprogram-consumer/spec.md#L282-L285) 写缺收货信息应阻止提交。当前实现的顺序与这些文字一致，故**不是当前 spec 违背**。
- 已知背景：P-62（整数 Redis 解码）已落地并有真网关 `act9005` 扣减 200/voucher 的验收证据；P-44（[pending.md](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L78)）秒杀扣减的 `Idempotency-Key` 契约已改为**可选**，但未消费，后端 `SeckillController.order` 尚未读该头，前端当前会发送键；P-47（[pending.md](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L82)）凭证先核销后落库、落库失败无法回滚。
- 3007：正常页面加载后若活动为 ONGOING 且有余量，UI 先通过上述预检再发扣减；要出现 3007 需页面加载后服务端状态发生变化（售罄/关闭/超限购），或专用样本/接口级构造；本轮没有观察到 3007。401：失效 token 在页面守卫处可能先回登录，不能默认请求已发出；本轮未观察到扣减 401。

### ③ 根因 / 不确定点 / 最小补证

**根因**：W157 未触发购买，因此没有扣减请求，也没有 3007/401 的实际样本。页面当前收货信息为空，若点「立即抢购」，代码会先发扣减并真实改库存/额度，之后才因收货信息为空停止；测试方为避免不可逆数据变更而未点，这是测试路径/样本缺口，不是产品功能按 spec 失败。W157 清单本项未覆盖成功分支，不能从「未点」推出扣减功能失败。

**不确定点**：本轮未实际执行点击，无法从日志证明扣减后的真实库存/额度变化；这一点由源码顺序和 spec 文字推出。**最小补证**（在隔离环境）：点一次并连续记录扣减响应、`remainingStock`/`myPurchased`、pendingIntent 与是否建单；或者在专用环境只请求扣减并核对数据变化后回滚。

### ④ 用户影响

- **真实风险**：普通用户不填收货信息就点「立即抢购」，会先扣掉库存额度并拿到 voucher，然后停在「请补收货信息」；若离开页面，voucher 存在内存 `pendingIntents` 中会丢失，前端无撤销/释放入口，P-30 的库存回补又未裁决，用户可能白占额度、无法自助恢复。如果补完信息后建单失败，P-47 下凭证已核销且无法回滚，需人工补偿。
- 对 4.3 而言：本轮未观测到实际扣减/3007/401，不能判该功能通过或失败；现实现没有超出 spec 已写场景，但交互风险值得产品确认。

### ⑤ 建议最小修复方向 / 所需票（不实施）

- 产品裁决票（优先）：确认是否接受「空表单点击也先扣库存」；若接受，前端需在扣减前明确确认/提示「提交后即占用额度」并设计离开页面后的恢复或释放；若不接受，则改为扣减前预校验收货信息，同时修改 spec 中「扣减已成功但缺收货信息」场景的文字，不能只改代码不改规格。
- 若选「保留两步」：需要 PROD/MP 服务与产品另立**撤销/释放 voucher** 或**恢复 pendingIntent** 能力票，以及 P-30 回补裁决；否则空表单扣减风险仍在。
- 测试票：QA 补专用活动/账号、可回滚环境；3007 需专用售罄/未开始/超限购样本或页面加载后状态变化；401 需确认请求实际发出；不要把失败令牌先被守卫重定向当作扣减 401 通过。
- 工程侧 P-44 与 P-47 作为背景风险单独排期/跟踪，不因本单 30 的测试阻塞而临时改动。

### ⑥ 安全复验路径（避免不可逆数据变更）

- 只在**专用/可回滚环境**，使用独立测试账号与独立秒杀活动/商品；**禁止**使用共享演示账号或真实用户数据。
- 测前备份相关 MySQL 表（秒杀活动库存、用户购买记录、凭证/订单、托管、事件等）和 Redis 键，记录扣减前的 `remainingStock`、`myPurchased`、订单数、凭证数；测后按备份回滚并清理测试订单/凭证（清理动作需走环境约定的回滚流程，不能手改共享库）。
- 负例 401：页面加载后使 token 失效，确认 `/prod/seckill/activities/{actId}/order` 请求确实发出并收到 401+2001；若页面守卫未发请求，只能记为「受限」，不得伪造请求或绕过守卫。
- 3007：用专用售罄/未开始/超限购样本，或在页面加载后只改变该专用活动的服务端状态；确认 3007 后库存/`myPurchased`/订单/凭证数量**无新增**；不要为了造状态去改共享演示活动。
- 200/扣减成功仅可在一次性环境中验；不得手造 voucher；不把 `actId+accountId` 一人一单当作可重复点击的借口。P-62 已修复整数解码，P-44 尚未消费 Idempotency-Key，重试观察需保留证据，不以幂等重放为默认。

---

## 5. 条目 31：秒杀第二步建单 `POST /trade/orders`

### ① 归类 + 依据

**测试数据与测试路径缺口（主因）**；P-47（凭证先核销不可回滚）与 P-44（幂等键可选、后端未消费）是已知背景风险，不是本轮 31 未通过的根因。W157 未走完第一步扣减，没有真实 voucher，建单请求根本未发出。

### ② 现有事实与证据

- W157：[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L150) 行 31、[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L185) 原因；与 30 共用 `seckill-load` 步骤，收货信息为空，未点购买，无扣减响应，也就无 voucher，`POST /trade/orders` 未发出（[seckill.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/seckill.json)）。
- INDEX 的 [L91](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L91) 已说明日志 L298 的 401 属于下单确认页；[L270-L300](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/requests/h5-requests.log#L298) 对应的步骤是确认页提交，**不是 31 的秒杀建单**，不能拿来证明 31 发出过建单请求。
- 前端建单路径：[use-seckill.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/seckill/use-seckill.ts#L589-L605) 只有收货信息有效后才组装 `{itemId, qty:SECKILL_ORDER_QUANTITY, receiverName, receiverPhone, receiverAddress, seckillVoucher:intent.voucher}` 调用建单；[L609-L625](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/seckill/use-seckill.ts#L609-L625) 成功后删除 pendingIntent。没有 voucher 就不会走到建单。
- 后端：[OrderCommandService.java](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java#L309) 的 `create` 先校验收货信息，缺失返回 400+1001；带 voucher 时先在 [L344-L353](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java#L344-L353) 校验并 `consumeSeckillVoucher`（L481）；[L401-L404](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java#L401-L404) 落库失败只 WARN 留痕，注释即 P-47：凭证已核销、订单未落库也无法回滚。P-47 见 [pending.md](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L82)。
- 规格：[miniprogram-consumer spec](C:/soft/progrom/Livelihood-Platform/openspec/specs/miniprogram-consumer/spec.md#L226) 的两步链路与 `trade-service` 建单契约；秒杀建单携带 `seckillVoucher`，不是普通下单。P-44 见 [pending.md](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L78)。

### ③ 根因 / 不确定点 / 最小补证

**根因**：30 未触发购买，所以没有扣减成功返回的 voucher；前端在收货信息无效/无 voucher 时不会发建单。要验 31 的 401 或 3007，必须先（在隔离环境）获得有效 voucher；W157 没有，因而 `POST /trade/orders` 未发出。这不是建单功能失败，也不能用确认页 L298 的 401 代替。

**不确定点**：成功建单、凭证核销与落库在真实环境中未执行；P-47 落库失败路径也无本轮实测。**最小补证**：在隔离环境走完 30 得到真实 voucher，随后分两种负例（失效 token 触发 401；使用已无效/已使用凭证等触发 3007）和一次成功建单；每一步核对订单与托管写入，并准备回滚。

### ④ 用户影响

- 本轮没有建单请求，没有直接观测到用户影响。
- 若走到建单阶段后失败，按 P-47，凭证可能已在 PROD 原子核销且无法回滚，用户已占用的库存/额度可能无法自动恢复，需要人工补偿；页面/接口需要有清晰的失败提示与后续处理口径。
- P-44 下前端会携带幂等键，但后端尚未消费，秒杀扣减的超时重试语义不能宣称已可重放；建单侧 `trade.order` 的幂等键由后端实现，仍需按契约验证。上述是背景风险，不改变 31 本轮是样本缺口。

### ⑤ 建议最小修复方向 / 所需票（不实施）

- QA 测试票：准备隔离环境与真实 `seckillVoucher` 链路，执行 30→31；不得手造 voucher 或绕过扣减。3007/401 分别准备可用样本与失效 token，并记录请求是否真的发出。
- TRADE 票：P-47 已有 WARN 留痕，但「落库失败后凭证不可退回」仍需产品或运维补偿口径（人工补偿流程），本单不实施；P-44 后端是否补消费 Idempotency-Key 属 PROD 排期，且若要实现需同步契约「可选」语义。
- 产品/架构票：与 30 同一张空表单扣减风险票；另确认建单失败后的库存/额度补偿与用户告知。
- 本条的 4.3 记录应保留「测试数据受限」，不要写成建单功能失败或通过。

### ⑥ 安全复验路径（避免不可逆数据变更）

- **前置**：在专用/可回滚环境完成 30，使用 30 实际返回的 voucher（或同步生成的 orderId）；**禁止假 voucher、禁止复用共享演示账号/活动**。
- 测前备份 MySQL 与 Redis，记录 seconds 活动库存、`myPurchased`、凭证、订单、托管、事件；测后回滚并清理测试订单/凭证。成功建单会消耗凭证并写入订单/托管/事件，**不可**在共享库直接做。
- 401 负例：在持有有效 voucher 后使 token 失效，确认建单请求发出并返回 401+2001；若页面守卫未发请求，只能记受限，不要绕过守卫。3007 负例：用专用已用/失效 voucher 样本，确认无新订单、无新托管、库存/额度无新增。成功分支只在一次性环境执行一次并记录全部前后数据。
- 测前复核 P-44 与 P-47 的当前状态；不要以「后端不消费幂等键」为前提做重复扣减/建单实验。任何清理/回滚都按环境约定执行，不手改状态字段或伪造评价/凭证。

---

## 6. 条目 40：取消订单 `POST /trade/orders/{orderId}/cancel`

### ① 归类 + 依据

**测试数据与测试路径缺口（主因）** + **P-59 记录口径冲突**。两单均为 PAID，取消按钮按状态禁用，W157 的步骤里没有任何 cancel 请求；取消成功路径需要 PENDING_PAYMENT 样本，本轮没有。另按 P-59，缺样本的取消应记「样本/阻塞」，不应记「未通过」。

### ② 现有事实与证据

- W157：[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L159) 行 40、[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L192) 原因；[orderlist.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/orderlist.json) 中列表/详情两单均为 PAID（「已付款」：`O-128015142347608064` 12-20 14:06、`O-128002603958145024` 12-20 13:16），页面文本有「取消订单｜确认收货｜去评价｜查看详情」，但步骤请求只有 GET 列表/详情/events，**无 cancel/accept 请求**；`statusAct=PAID`。
- 快照的 `d:false` 不可靠（uni-app 自定义按钮元素），本报告不以它判断按钮启用性；源码才是准据。
- 按钮启用规则：[list-data.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-data.ts#L251-L262) `cancel.enabled = status === 'PENDING_PAYMENT'`，`accept.enabled = SHIPPED || PENDING_ACCEPTANCE`。点击处理 [list-controller.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-controller.ts#L510-L519) 先判断 `!row.actions.cancel.enabled` 即 return，不发请求；验收同逻辑见 [L532-L543](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-controller.ts#L532-L543)。PAID 单的取消/验收按钮禁用是**正确状态守卫**。
- 前端幂等键：cancel/accept 都调用 `resolveActionKey` 并发送 `Idempotency-Key`（[list-controller.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-controller.ts#L518-L521) / [L540-L545](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-controller.ts#L540-L545)）；只有成功后换键，失败复用同键。**注意**：前端注释 [L107-L111](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-controller.ts#L107-L111) 与 L518 写「契约里 Idempotency-Key 可选、建议携带」，但 [trade openapi](C:/soft/progrom/Livelihood-Platform/services/trade/docs/openapi.yaml#L242) / [L388](C:/soft/progrom/Livelihood-Platform/services/trade/docs/openapi.yaml#L388) 写「**必填**——缺键返回 400+1001」，参数 `required: true`（L249/L394/L401）。前端实际始终携带，功能不受影响，但注释/契约口径过期，建议同步（低优先级）。
- 后端：[OrderCommandService.java](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java#L602-L612) 的 `cancel` 校验买家后幂等执行；`doCancel`（[L618-L640](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java#L618-L640)）只允许 `PENDING_PAYMENT → CLOSED`，条件更新 0 行即 3007；成功后托管 `FROZEN → REFUNDED` 与 CANCELLED 事件同一事务；库存回补默认不执行（P-30，未裁决）。
- P-59：[pending.md](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L97) 明写「这三条在验收记录里一律记样本/二次鉴权阻塞，MUST NOT 记为功能通过或功能失败」；同页记录 2026-12-07 用本地种子 `.tmp/mp-seed/seed.mjs` 验证过 cancel 200 / PENDING_PAYMENT→CLOSED / 托管 REFUNDED。**本次核对 `.tmp/mp-seed` 已不在工作树**（见第 0.5 节），复验前需重建种子/证据。

### ③ 根因 / 不确定点 / 最小补证

**根因**：W157 只有两笔 PAID 单，取消按钮被前端状态守卫禁用，当然没有 cancel 请求；取消成功必须用 PENDING_PAYMENT 单，本轮没有这样的样本。W157 给出的理由「PAID 取消会不可逆改订单状态」不成立：PAID 单即便直调接口也因状态不满足返回 3007（条件更新 0 行），不会改状态；前端更是根本 disabled。**真正不可逆的是 PENDING_PAYMENT 成功取消（关单+托管退款），因此成功分支必须用专用/可回滚样本。** 另外 W157 将本条记「未通过」违反 P-59 的记录口径。

**不确定点**：PENDING_PAYMENT 取消成功分支本轮未验；W157 的 401 分支也未验（按钮禁用，不会有请求，需要可见按钮 + 失效 token 才会发请求）。**最小补证**：在隔离环境准备一笔 PENDING_PAYMENT 订单，先验取消成功（读回 CLOSED/REFUNDED），再准备另一笔或回滚后验 3007/401；不要用 PAID 单代替。

### ④ 用户影响

- PAID 单不能取消，正确；PAID 单取消/验收按钮禁用，用户不会误触。
- PENDING_PAYMENT 用户理论上可取消（前端 enabled + 后端只允许该状态）；本轮因无样本未验证成功路径。若取消成功，库存不会自动回补（P-30 未裁决），用户/运营需知晓该限制。
- 真实用户在本轮样本上不存在「误点导致 PAID 单被取消」的路径。

### ⑤ 建议最小修复方向 / 所需票（不实施）

- QA 测试票：补 PENDING_PAYMENT 样本（P-59 本地种子或专用环境）+ 可回滚环境；成功取消路径只能在这些样本上验。
- 产品/ACC 票：与 41 共用的 MFA 完成链路缺口另立条目；本条的取消不依赖 MFA，但测试账号/会话准备需明确。
- 文档/契约同步票（低）：把前端注释中的 Idempotency-Key「可选」改为「契约必填、前端必带」，或反向修订契约；不改当前行为。
- 记录票：按 P-59 将 40 的记录改为「样本阻塞 / 待补证」，不记功能失败或通过。

### ⑥ 安全复验路径（避免不可逆数据变更）

- 负例不改数据：PAID 单直调 cancel 应为 422+3007；401 用失效 token（但按钮 disabled 的页面不会发请求，需在 PENDING_PAYMENT 样本上、点击前使 token 失效，并确认请求真的发出；若被页面守卫先重定向只能记受限）。
- 正向成功取消只在**专用/可回滚 PENDING_PAYMENT 订单**上做；测前备份订单、托管、事件、库存相关表，记录取消前状态；测后按环境约定回滚/清理（不要手改 PAID 单、不要手改状态字段）。
- 不碰真实用户/共享演示的 PAID 订单；不为了触发按钮而绕前端守卫；P-59 种子/SESSION 若使用，只作为「样本」，不是真实业务数据。

---

## 7. 条目 41：确认收货 `POST /trade/orders/{orderId}/accept`

### ① 归类 + 依据

**测试数据与测试路径缺口（主因）** + **P-59 记录口径冲突** + **ACC 缺真实 MFA 完成/校验链路的产品能力缺口**。两单均 PAID，验收按钮按状态禁用，W157 的步骤里没有 accept 请求；缺 SHIPPED/PENDING_ACCEPTANCE 且会话 `mfa=true` 的样本。真实链路层面，ACC 无 MFA 完成/校验端点，普通非 MFA 用户会被 `403 + 2003` 拒绝，需另立产品/ACC 票。

### ② 现有事实与证据

- W157：[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L160) 行 41、[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L193) 原因；[orderlist.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/orderlist.json) 两单均为 PAID，步骤无 accept 请求；源码按钮 `accept.enabled = SHIPPED || PENDING_ACCEPTANCE`（[list-data.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-data.ts#L258-L262)），控制器先判 enabled 再发请求（[list-controller.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-controller.ts#L532-L543)）。
- 后端验收：[OrderCommandService.java](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java#L739-L758)：`requireBuyer` 先于 MFA、`requireMfa` 要求 `X-User-Mfa` 逐字 `"true"` 否则 403+2003；`doAccept` 在 [L787-L790](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java#L787-L790) 只允许 SHIPPED（两跳）或 PENDING_ACCEPTANCE，否则 3007；SHIPPED→PENDING_ACCEPTANCE→COMPLETED/REFUNDING 与托管同一事务（[L798](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java#L798)）。
- 网关：[JwtAuthFilter.java](C:/soft/progrom/Livelihood-Platform/services/gateway/src/main/java/com/msz/gateway/filter/JwtAuthFilter.java#L84-L101) 从 token claim 取 `mfa`、删除外部伪造的 `X-User-Mfa` 再写入服务头；前端不能伪造。
- ACC 现状：[SessionFlow.java](C:/soft/progrom/Livelihood-Platform/services/acc/src/main/java/com/msz/acc/application/SessionFlow.java#L223-L234) 与 [L278-L283](C:/soft/progrom/Livelihood-Platform/services/acc/src/main/java/com/msz/acc/application/SessionFlow.java#L278-L283) 只回放/放行 `family.mfa()`；ACC 现有端点清单（[openapi.yaml](C:/soft/progrom/Livelihood-Platform/services/acc/docs/openapi.yaml#L43-L794)）没有 MFA 完成或校验端点，仅 token 声明中出现 `mfa`（[L1215](C:/soft/progrom/Livelihood-Platform/services/acc/docs/openapi.yaml#L1215)、[L1233](C:/soft/progrom/Livelihood-Platform/services/acc/docs/openapi.yaml#L1233)）。普通登录会话 `mfa=false`，真实用户**没有路径**把会话置为 true。
- P-59 的落地样本：[pending.md](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L97) 记录 2026-12-07 用本地种子 `.tmp/mp-seed/seed.mjs` 使 `accept` 返回 200、SHIPPED→COMPLETED、托管 RELEASED；同条附注明确「ACC 没有任何 MFA 完成/校验端点……种子是会话族数据态预置，不是真实 MFA 链路，需另立条目」。本次核对 `.tmp/mp-seed` 不在工作树（第 0.5 节）。
- 前端验收请求体：`{ result: 'ACCEPTED' }`，且带幂等键；参见 [list-controller.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-controller.ts#L540-L545)。幂等键注释与契约不一致同 40。

### ③ 根因 / 不确定点 / 最小补证

**对 4.3 未通过的根因**：两单 PAID，验收按钮被状态守卫禁用，W157 未发出 accept 请求；验收成功必须先有 SHIPPED 或 PENDING_ACCEPTANCE 单，且会话需 `mfa=true`。P-59 样本能提供这两项，但本轮未用/证据已不在临时目录。W157 的「PAID 验收会不可逆改状态」不成立：普通非 MFA 会话在 `requireMfa` 就会 403+2003（MFA 检查先于状态检查，见 L743-L744）；即便有 MFA，PAID 也会因状态不符 3007；按钮本身 disabled。

**独立的产品能力缺口（需单独立项）**：ACC 没有 MFA 完成/校验/升级端点，普通用户无法把会话 `mfa` 置为 true。P-59 的种子只预置会话族，不是真实链路。对真实用户来说，即使订单已 SHIPPED，确认收货也会恒 `403 + 2003`；这是比「本轮无样本」更根本的问题，但它是能力缺口，不是 W157 的测试操作错误。是否需要本轮里程碑补 MFA 完成链路，应由产品裁决。

**不确定点**：真实 MFA 产品形态（短信/OTP/其他）未定；P-59 种子成功案例本轮未复跑且证据目录不在工作树。**最小补证**：先按 P-59 在隔离环境重建 SHIPPED/PENDING_ACCEPTANCE 且已完成 MFA 的会话样本，只作为样本复跑 accept 200 与托管 RELEASED；同时由产品确认真实用户的 MFA 入口。不得手写 `X-User-Mfa:true` 或伪造 token claim 冒充真实链路。

### ④ 用户影响

- PAID 单用户看到验收按钮禁用，符合状态；不会出现误验收。
- **真实用户影响大**：任何非 MFA 会话用户（当前普通登录链路下就是全部用户）在 SHIPPED/PENDING_ACCEPTANCE 订单上会被 403+2003 拦下，无法确认收货→无法触发托管放款；且 ACC 没有入口可完成 MFA，用户只能被卡住，除非使用预置会话样本。P-59 种子不能替代线上链路。
- 4.3 的 41 未通过本身是样本阻塞；但「确认收货在真实链路不可达」应作为独立能力缺口上报，不要藏在样本问题里。

### ⑤ 建议最小修复方向 / 所需票（不实施）

- 产品/ACC 票（高优先）：定义并实现 MFA 完成/校验/升级端点与前端入口（是否本轮里程碑由产品定）。没有该链路，任何真实用户都无法通过验收闸门。
- QA 测试票：重建 P-59 的 SHIPPED/PENDING_ACCEPTANCE 样本 + 已完成 MFA 的会话，只在隔离/可回滚环境复跑；复验前核对 `.tmp/mp-seed` 证据是否重建。
- TRADE 侧无需改状态机/MFA 闸门；前端注释与 openapi 的幂等键口径同步同 40；前端可选 UX：按钮禁用原因提示需与真实能力缺口一致，不伪造 MFA。
- 记录票：按 P-59 将 41 记「样本/二次鉴权阻塞」，同时另加「ACC MFA 完成链路缺失」条目；不要记成验收功能失败或通过。

### ⑥ 安全复验路径（避免不可逆数据变更）

- 负例不改数据：PAID/无 MFA 单的 API 直调 accept 应为 403+2003（普通会话），不改订单/托管；有 MFA 时 PAID 应 3007，也不改；401 用失效 token。不要手写 `X-User-Mfa`，不要伪造 token claim，不要绕网关。
- 成功验收只在**专用/可回滚环境**的 SHIPPED 或 PENDING_ACCEPTANCE 样本上做；测前备份订单、托管、事件/账本表，记录状态与托管；成功后是 SHIPPED→PENDING_ACCEPTANCE→COMPLETED/REFUNDING 与托管释放，**不可在共享库做**；测后按约定回滚/清理。
- P-59 种子仅作为样本使用并明确标注，不能声称验证了真实 MFA 链路；测前复查不存在的 `.tmp/mp-seed` 证据是否已按台账重建，不拿缺失文件当现成证据。
- 不修改真实用户订单；不为了造 SHIPPED 去手改状态字段。

---

## 8. 条目 43：评价 `POST /trade/orders/{orderId}/review`

### ① 归类 + 依据

**测试数据缺口（主因）**。W157 打开的订单是 PAID，不是可评价的 COMPLETED；前端按状态不进入评价表单、不发 POST review，这是正确守卫。P-59 同样要求评价缺样本时记样本/阻塞，不记功能失败。

### ② 现有事实与证据

- W157：[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L162) 行 43、[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L194) 原因；[review.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/review.json) 打开 `?orderId=O-128015142347608064`（PAID），页面显示「评价 / 发表评价 / 暂无访问权限 / 订单当前状态为「已支付」，仅已收货订单可评价 / 返回」；`submit=false`、`form` 不渲染、点击「返回」后 `loc` 未变（`review-back`）；日志无 `POST .../review`。
- 前端：[use-review.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/review/use-review.ts#L258-L295) 加载订单详情后，`isReviewableStatus(order.status)` 不满足即 `reject` 并提示「仅已收货订单可评价」（L287-L295）；可评价状态只有 `COMPLETED`（[data.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/review/data.ts#L53-L54) `REVIEWABLE_STATUSES`）；表单仅在 `phase==='ready'` 且未成功后显示（[use-review.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/review/use-review.ts#L226-L228)）；提交去重（[L349-L371](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/review/use-review.ts#L349-L371)）。
- 返回按钮：[index.vue](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/review/index.vue) 的 `goBack` 调 `uni.navigateBack({delta:1})`；当且仅当页面栈为空（直开/刷新后在根栈）时无反应，源码注释也写明此时留在原页。W157 直开/刷新使栈空，所以这是**设计边界**，不是功能失败；从正常订单入口进入时有页面栈，原则上可返回。
- 后端：[ReviewCommandService.java](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/review/ReviewCommandService.java#L38-L40) 同评论述仅 COMPLETED 可评、重复互评 422+3007；[L156](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/review/ReviewCommandService.java#L156) 检查状态；幂等重放不写第二条、不重复上报 CRED（[L130](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/review/ReviewCommandService.java#L130)），`uk_order_reviewer` 兜底。
- P-53（[pending.md](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L91)）是 PROD 商品评价只读聚合，已落地，与本页评价**提交**不是同一接口，不能替代 43 的样本。
- 无 COMPLETED 订单：W157 环境未造 COMPLETED 数据；测试有意不造。

### ③ 根因 / 不确定点 / 最小补证

**根因**：W157 用 PAID 订单直开评价页，前端按「仅 COMPLETED」的状态守卫正确阻止表单渲染和提交，所以 `submit=false`、POST review 未发出；本轮没有 COMPLETED 订单可选。PAID 不是可评价状态，不是评价功能失败。另 P-59 要求评价缺样本时记阻塞；在专用环境用已完成订单即可补上成功分支。

**不确定点**：真实 COMPLETED 订单下的评价提交/幂等/重复互评/CRED 上报本轮未验。**最小补证**：用隔离环境的一笔 COMPLETED 订单（可由 P-59 的 accept 样本产生，或专用测试订单）从正常订单入口进入评价页提交一次；另用已评价订单验证 3007，用失效 token 验证 401；每次读回评价/订单/CRED 并准备回滚。

### ④ 用户影响

- PAID 单不能评价，正确；用户从正常订单入口进入评价页时如果订单未完成，会得到明确「仅已收货订单可评价」提示。
- 正常 COMPLETED 用户应可评价（本轮未验）；完成评价后不可轻易撤回，且可能触发 CRED 上报，属于需在隔离环境验证的不可逆写入。
- 直开/刷新进入评价页且页面栈为空时，「返回」无反应（设计边界）；从正常订单列表进入不受影响。可作为可选 UX 改进（栈空时回退订单页/首页），但不是 4.3 失败根因。

### ⑤ 建议最小修复方向 / 所需票（不实施）

- QA 测试票：在专用/可回滚环境准备 COMPLETED 订单（可复用 P-59 验收样本生成）与已完成评价订单，补成功分支、3007、401；不要再把 PAID 单当作评价成功样本。
- 产品/设计票（可选）：是否要求评价页在页面栈为空时回退到订单页/首页；若要求则前端小改，否则维持现状并在记录中说明直开边界。
- TRADE 侧无需改状态守卫/唯一键；P-59 记录口径同步：43 缺样本记阻塞，不记功能失败。

### ⑥ 安全复验路径（避免不可逆数据变更）

- 负例不改数据：失效 token（401）、不存在订单 404+3006、PAID 直调 POST review 应 422+3007、已完成订单重复评价 3007；前端状态守卫下 PAID 不会发 POST。不要在共享库对 PAID 单补评价。
- 正例只在**专用/可回滚环境的 COMPLETED 订单**上提交；测前备份订单、评价、事件、CRED 相关表，记录评价/互评/积分状态；测后按约定回滚/清理，不能手改状态或手造评价。
- 使用 P-59 的 accept 样本产生 COMPLETED 时，复验记录要标注该订单/会话来自种子样本；不伪造评价或绕过唯一键。

---

## 9. 共性问题与结论

### 9.1 七条的总体结论

1. **15 是明确的产品缺陷**（跨端动作白名单/路由契约漂移：ASSIST 默认给 `/wallet`，PC 真实路由 `/me/wallet`，MP 无钱包页；MP helper 带 route 时绕过 `/assist/navigate` 与 MP 页面规范冲突）。这是 7 条中唯一可直接归为产品缺陷的主因。
2. **23、30、31、40、41、43 主要是测试数据/测试路径缺口**：错误单号/直开、未触发购买、没有 PENDING_PAYMENT/SHIPPED+COMPLETED 样本、按钮正确禁用等。**不能把「未点/无样本」写成功能失败**；它们只能记为受限/阻塞，待补样本后复验。
3. **40、41、43 的「未通过」记录与 P-59 冲突**：P-59 要求这三条缺样本时一律记「样本/二次鉴权阻塞」，MUST NOT 记功能通过或失败。本报告保留 W157 原文不改，但建议主记录复核时按 P-59 重记。
4. **41 还暴露出独立的能力缺口**：ACC 没有真实 MFA 完成/校验链路，普通用户无法验收；种子只预置会话数据态，不是真实 MFA 流程。该问题在本轮 4.3 的实际操作中未直接触发（因为按钮 disabled），但真实用户会受影响，需另立产品/ACC 票，建议高优先。
5. **W157 两处推断需纠正**：
   - 23「404+3006 后每 2 秒轮询」不成立：日志只有 3 组请求且都是页面加载/刷新/重试，代码对 404+3006 置 error 并清定时器；日志写入时刻不代表请求发起时间。
   - 40/41「PAID 会不可逆改订单状态」不成立：取消只允许 PENDING_PAYMENT（3007），验收先校验 MFA（普通会话 403+2003），且前端按钮已 disabled；真正需要可回滚样本的是 PENDING_PAYMENT/SHIPPED 的成功分支。
6. **测试数据缺口清单**（供 QA 排期，不实施）：
   - MP 钱包页/跨端动作白名单裁决（15）；
   - 有效 D- 配送单：在途 200 与非 DELIVERING 的 3007 样本；P-63 若限制建单需先解决或使用既有 D- 单（23/24）；
   - 秒杀专用活动/账号 + 可回滚环境；3007 需售罄/未开始/超限购样本或加载后状态变化；401 需确认请求真实发出（30/31）；
   - PENDING_PAYMENT 取消成功样本（40）；
   - SHIPPED/PENDING_ACCEPTANCE + 已完成 MFA 会话样本（41），同时补真实 MFA 完成链路（独立票）；
   - COMPLETED 评价样本（43）；
   - P-59 的 `.tmp/mp-seed` 证据/种子当前不在工作树，复验前需重建。
7. **背景风险不等于本轮根因**：P-44（秒杀扣减键契约可选、后端未消费）、P-47（凭证先核销不可回滚）、P-30（回补未裁决）、P-62（整数解码已修）、P-53（评价聚合已落地）、P-61（物流入口按 `deliveryOrderId` 已落地）、P-63（取货点坐标登记）、P-34（到货回调仍缺）。这些应在相关票中跟踪，不用来替代 7 条的根因分类。
8. **低优先文档口径**：前端 [list-controller.ts](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/order/list-controller.ts#L107-L111) / L518 注释写订单 cancel/accept 的 `Idempotency-Key` 可选，但 trade openapi [L242](C:/soft/progrom/Livelihood-Platform/services/trade/docs/openapi.yaml#L242) / [L388](C:/soft/progrom/Livelihood-Platform/services/trade/docs/openapi.yaml#L388) 写必填；前端实际总带键，功能不受影响，建议同步。P-59 证据缺失、H5 未拆包比对源码、W157 快照 `d` 字段不可靠等均已在前文列明。

### 9.2 建议的票方向汇总（均不实施）

| 方向 | 内容 | 建议责任 |
|---|---|---|
| 产品/架构 | MP 钱包页去留、助手白名单分端/分角色、`/assist/navigate` 职责；空表单先扣库存风险；404+3006 文案；评价页直开返回 UX | 产品 + ASSIST/MP/PC |
| ACC/产品 | MFA 真实完成/校验链路（41 的独立缺口，建议高优先） | ACC + 产品 |
| QA/种子 | D- 配送单样本；秒杀专用环境与状态样本；PENDING_PAYMENT、SHIPPED+MFA、COMPLETED 样本；重建 `.tmp/mp-seed` 证据 | QA |
| TRADE/PROD | 建单失败后 P-47 人工补偿口径；P-44 后端是否消费幂等键；P-30 回补裁决（按既有票跟踪） | TRADE / PROD / 产品 |
| 文档 | trade openapi 与前端幂等键注释同步；P-59 记录口径；W157 两处推断纠偏 | 各端负责人 |

### 9.3 复验通用纪律

- 所有 30/31、40/41 的正向写入类复验都应在**专用/可回滚环境**，先备份相关 MySQL 表与 Redis 键，记录关键计数，测后按环境约定清理/回滚；禁止在共享演示账号、真实用户订单上操作；禁止手改状态、手造 voucher/评价、伪造 `X-User-Mfa` 或 token claim。
- 401 必须先确认请求真的发出、再确认 401+2001；页面守卫先重定向的只记受限，不能写成请求已验。
- 200 只证明对应样本/权限下的功能；未取得样本的分支保留「未验」字样。不得把失败令牌或未点操作的步骤当通过。
- 本报告不修改 W157/W165 目录，也不重判 4.3/8.3。

---

## 10. 本次核对索引（关键文件）

- W157 索引与原因：[INDEX.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L1-L30)、[同文件 §4.2 原因](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/INDEX.md#L175-L194)
- W157 日志：[h5-requests.log](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/requests/h5-requests.log)（570 行；关键区段 L342-L372、L391-L398）
- 运行记录：[assistant-wallet.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/assistant-wallet.json)、[logistics.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/logistics.json)、[seckill.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/seckill.json)、[orderlist.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/orderlist.json)、[review.json](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/review.json)
- 口径/台账：[pending.md](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md) 的 P-30（L57）、P-44（L78）、P-47（L82）、P-53（L91）、P-59（L97）、P-61（L100）、P-63（L102）；[MP-缺陷台账.md](C:/soft/progrom/Livelihood-Platform/docs/qa/MP-缺陷台账.md#L413)
- H5 产物：`成果/06-启动包/h5/index.html`（sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`，578,426 B，mtime 2026-12-20T09:29:48.022Z）；本单未改动。
- 本次未运行 4.3/8.3b、未起容器、未重启服务、未构建、未开微信开发者工具、未改任何业务代码/测试/配置/旧证据。

---

## 11. W180 产品经理裁决与记录修正（2026-12-22）

- **裁决来源**：软件公司-产品经理 W180（2026-12-22）。
- **执行与留痕**：软件公司-总经理；本单完整记录见 [W180 REPORT.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w180-4.3-record-amendment-tickets-20261222/REPORT.md)，票据见 [W180 TICKETS.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w180-4.3-record-amendment-tickets-20261222/TICKETS.md)。
- **范围**：只修正 4.3 的记录口径、登记三张票；不修代码、不重跑走查、不判 4.3 通过、不改 `tasks.md`、不 commit。
- **原文保留**：本节为追加裁决；本报告 §1–§10 为 W178 原分诊原文，不改写；W157 原始证据目录与 `INDEX.md` 不改。

### 11.1 逐条裁决与记录修正

| 条目 | 修正前 | 修正后 | 裁决要点 | 票 |
|---:|---|---|---|---|
| 15 | 未通过 | **未通过（维持）** | 属产品缺陷，不是样本问题。后端给 MP 的 `action.route` 是 PC 路径 `/wallet`，MP `isNavigableRoute` 只认 `/pages/`，且助手因 `route` 非空跳过 `/assist/navigate`。不接受改记「受限」。 | W180-T1 |
| 23 | 未通过 | **受限（缺 D- 配送单样本）** | `O-` 单号对 DELIVERY 是接口正确行为；**「每 2 秒轮询」结论已推翻，原记录保留不改写**。需用 D- 有效样本重验缺参页请求来源。 | 无 |
| 30 | 未通过 | **受限（路径阻塞）** | 未点击、无扣减请求。空收货信息点击先扣库存 / 额度且无释放入口，属数据一致性缺陷；不得以 spec 未明说为由不立票。 | W180-T2（P1） |
| 31 | 未通过 | **受限（路径阻塞）** | 与 30 同步未触发购买，无真实 voucher。缺陷由 W180-T2 跟踪。 | W180-T2 |
| 40 | 未通过 | **受限（样本阻塞）** | 按 P-59 修正；两单均为 PAID。原「PAID 取消会不可逆改状态」推断已推翻，原记录保留不改写；需 `PENDING_PAYMENT` 样本重验取消路径。 | 无 |
| 41 | 未通过 | **受限（样本阻塞）** | 按 P-59 修正；两单均为 PAID。需 `SHIPPED / PENDING_ACCEPTANCE` 且已完成 MFA 样本。ACC 无完成 / 校验 MFA 端点、普通用户恒 403+2003 的能力缺口另立票，**不算本里程碑阻断项**。 | W180-T3 |
| 43 | 未通过 | **受限（缺 COMPLETED 样本）** | 按 P-59 修正；无 COMPLETED 订单、评价页不渲染表单。直开后「返回」无反应是页面栈为空的已知边界，不列缺陷。 | 无 |

**修正后计数**：通过 **18** / 受限 **25** / 未通过 **1（仅 15）**；修正前为通过 18 / 受限 19 / 未通过 7。逐条原因为 W157 记录，未改写 W157。

### 11.2 两项必须保留的限定

1. **23 的轮询结论**：W157 与 `INDEX.md` 中的「每 2 秒轮询」判断**已推翻，原记录保留不改写**。W178 §3 与 §9.1 已复核：日志只有页面加载 / 重试的 3 组请求，源码在 404+3006 后进入 error 并清除定时器。W157 原文与 INDEX 未改。后续补证要求：取得 D- 有效配送单样本后，重验缺参页的旧订单请求来源（原 L368 / L370）。
2. **15 的最小补证**：抓一次实际 `action.route` 响应体（`/assist/chat` 响应或 SSE action 帧），核对运行态 Nacos 的 wallet 白名单；修复方向由研发决定，**不得为了让 15 变绿去放宽 `isNavigableRoute` 白名单而不修后端路径**。本节不预设实现。

### 11.3 三张票

票据统一登记在 [W180 TICKETS.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w180-4.3-record-amendment-tickets-20261222/TICKETS.md)，均为 **Open（待受理，只建票不实施）**：

- **W180-T1**：MP 助手「我的钱包」路由口径不一致导致跳转失败（15）；优先级待 PM 指派；4.3 阻断项。
- **W180-T2**：秒杀空收货信息点击「立即抢购」先扣库存 / 额度且无释放入口；**P1**（PM 明确）；无撤销 / 释放入口，属数据一致性缺陷。
- **W180-T3**：ACC 无完成 / 校验 MFA 端点，普通用户验收恒 403+2003；非本里程碑阻断项，单独跟踪；优先级待 PM 指派。

当前仓库没有统一缺陷 / 工单编号系统；W180-T1～T3 为 W180 票据册内编号，正式编号与承载系统待产品经理确认，未改历史台账。

### 11.4 4.3 结论不变

**4.3 仍判不通过，`tasks.md` 仍为 `[ ]`。** 理由：① 15 是真缺陷且未修；② MP 端 44 条本轮一条未走，「两端」要求未满足。记录修正不改变 4.3 结论，也不是对 15 的验收或修复。

### 11.5 文件与校验

- 修正记录文件（仅改这两份）：`成果/03-测试截图/inventory-results.json`（51170 → 56006 字节；sha256 `c13ca544…3ef` → `476f277f…aa7`）与由 `scripts/fill-inventory-results.mjs` 回写的 `成果/03-测试截图/inventory.md`（29395 → 29377 字节；sha256 `3bac49a5…6f5` → `ef66f19c…efa`）。第二次运行 0 行改动，幂等。
- 本报告只追加本 §11 和文首 W180 标注；§1–§10 原文不改。W157 原始证据目录与 `INDEX.md` 未改。
- `npx --no-install openspec validate --all --strict`、`node scripts/check-doc-consistency.mjs`、`.tmp/w157/verify-sha.mjs` 的原始输出与退出码见 W180 REPORT。
- 未起栈、未构建、未开微信开发者工具、未重启宿主服务、未改 `tasks.md`、未 commit。本轮只读核对与文档轻作业。
