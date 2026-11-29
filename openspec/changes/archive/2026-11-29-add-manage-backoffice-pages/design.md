# Design

## Context

经营端 6 页当前 0 页交付。依赖面：档案与价目表用 CRED-5/6/7（已实现）、证照 OCR 用 AI-1/AI-3（AICORE 已实现）、商户工作台用 TRD-2 + ACC-9（ACC 可用、TRADE 是骨架）、商品库存用 PRD-1/2/4 与订单处理用 TRD-2/3/4/5（PROD/TRADE 均为骨架）、秒杀配置用 PRD-6/7/8（契约尚未定义，见 `add-prod-trade-contract-gap`）。外壳与表格件由 `adopt-antd-backoffice-shell`、`add-backoffice-data-table` 提供。

## Goals / Non-Goals

**Goals:**
- 六个页面可独立验收、独立上线，互不阻塞。
- 每页的数据来源在「联调通道 ↔ 真网关」之间切换时零改动。
- 写操作不产生重复提交。

**Non-Goals:**
- 不实现 PROD/TRADE 的服务端逻辑。
- 不做商品 SKU 的图片上传与富文本描述。
- 不做经营端之外的页面。

## Decisions

### D1 页面与特征模块分离

沿用既有结构：`pages/XxxPage.tsx` 负责版式与四态装配，`features/manage/<domain>/` 放数据注入层与纯展示件。页面不直接写表格列数组，列由工厂产出。
备选：页面内联全部逻辑（否决：与既有 S-01/S-04 的结构不一致）。

### D2 数据一律经端点函数与 `useApiPagedQuery`

每页只有一个数据注入模块（`features/manage/<domain>/data.ts`），开发态分支由 MSW 承接，页面只消费 `useApiPagedQuery` 的返回值。
备选：页面内直接调 `request()`（否决：击穿端点层，且参数拼装会各写一份）。

### D3 商户工作台的指标并行取，失败降级

指标来自不同服务（TRD-2 计数、CRED-5 档案状态、ACC-9 用户），并行请求；任一失败只让对应指标卡进入错误态，不阻塞整页。
备选：串行取（否决：首屏至少三倍 RTT）。

### D4 秒杀页以契约为前提，先只读后写

秒杀配方依赖 PRD-6/7/8 的契约形状，因此在 `add-prod-trade-contract-gap` 落地前只做列表骨架；契约落地后再开放新建/编辑，且写操作在 PROD 骨架未实现前禁用并说明。**补正（实测）**：PROD 秒杀契约只有「列表 / 详情 / 买家下单」三个端点，没有 admin 新建或编辑端点；因此本变更的 6.1/6.2 以只读契约字段为源，做表单、客户端时间区间冲突校验与「进行中不可改库存」，真实写请求由 `PROD_WRITE_ENABLED = false` 守住并说明，不臆造端点。
备选：按自造字段先做（否决：与「mock 按契约形状」的纪律冲突，将来必改）。

### D5 证照 OCR 走「创建任务 → 轮询结果」

`AI-1` 返回任务号，页面按固定间隔轮询 `AI-3` 直到成功/失败/超时；超时给重试入口，不无限轮询。
备选：短连接等待（否决：OCR 可能超过网关 5s 超时）。

### D6 写操作统一经意图层

下架、取消订单、保存档案与价目表、启停活动一律经 `useIntentKey` 取键；页面不自行生成键。
备选：页面各写一份（否决：13 页必漏，切换真后端整片失败）。

## Risks / Trade-offs

- [PROD/TRADE 仍是骨架，页面只能演示] → 以 MSW 契约数据交付，并在切换清单里逐端点标注前置。
- [秒杀契约先于实现，字段可能再调整] → 契约变更走漂移门禁，页面只经端点函数，字段调整只改注入层。
- [工作台指标依赖三个服务] → 指标卡独立降级，避免一个服务拖垮首屏。
- [证照 OCR 轮询放大请求] → 固定间隔 + 上限次数 + 超时后停止。

## Migration Plan

按页分批：档案与价目表、证照 OCR（接口就绪）先上；工作台次之；商品库存、订单处理在 PROD/TRADE 就绪后；秒杀最后（依赖契约）。

### D7 实现期口径补遗（父 agent 裁决，供各组与验收者统一执行）

文档前面未定、但实现必须定下来的取值，统一在此裁决，子 agent 不得另行自拟：

- **OCR 低置信阈值**：`LOW_CONFIDENCE_THRESHOLD = 0.8`（0~1 归一）。低于该值一律展示「需人工复核」，且 MUST NOT 出现「已通过」字样；阈值以具名常量导出，测试引用该常量而非硬编码字面量。
- **OCR 轮询**：固定间隔 `2s`，上限 `15` 次（约 30s 判超时）；成功/失败/超时三态各停止轮询，超时给「重新查询/重试」入口，不无限轮询。
- **秒杀写操作**：按 D4，契约已落地故表单可编辑；冲突校验在提交前执行并阻止提交。PROD 骨架未实现期间以功能开关 `PROD_WRITE_ENABLED = false` 守住真实写请求：开关为 false 时点击提交只展示「服务端尚未实现，本次提交不会生效」说明、不发写请求；冲突校验先于该开关判定，保证 `时间重叠被拒绝` 场景独立可测。
- **四态验收记录**（任务 7.2）：每页加载/空/错误/无权限四态 MUST 各有一条自动化断言，记录表写入 `openspec/changes/add-manage-backoffice-pages/manual-test.md`（页 × 状态 → 测试名 + 结论），不虚报手测。
- **待办 0 条**：按 spec `无待办时不留空壳`，计数为 0 的待办项整卡不渲染。

### D8 契约与 spec 冲突的裁决（2026-11-23，经用户确认）

- **取消订单的幂等**：`POST /trade/orders/{orderId}/cancel` 的客户端与契约都明确不接受幂等键（非资金流写操作，重复取消由状态机 `3007` 拒绝）。裁决：不改 TRADE 契约，改本变更 spec 的 Scenario 措辞为「重复提交不产生第二次状态迁移」；页面仍经 `useIntentKey` 防连点。依据：`packages/api-client/src/endpoints/trade/index.ts` 取消函数注释、`services/trade/docs/openapi.yaml` 仅下单声明 `Idempotency-Key`。
- **商品规格与库存**：`ItemListItem` 只有 `itemId/name/category/price/unit/status/createdAt`，无 `spec`、无库存字段（`ItemDetail` 有 `spec` 但同样无库存）。原裁决：5.1 按现有契约交付——状态筛选、规格经详情端点按需展示、批量下架二次确认照做；「库存为 0 可辨识」因无数据源不实现，任务 5.1 不勾选，缺口登记在 tasks.md 的「已知缺口」并要求另立 PROD 契约变更。**补正（2026-11-29 实测，经用户确认）**：上述「全仓 PROD 契约均无库存字段」只核了列表与详情两个端点，结论不成立——`GET /prod/items/{itemId}/skus` 一直存在（`SkuList` / `SkuView{skuId,spec,price,stock,available}`，`services/prod/docs/openapi.yaml:1062-1101`），且 `packages/api-client/src/endpoints/prod/index.ts:115` 已导出 `getItemsSkus`，其注释即写明供「商品与规格库存管理」页使用。故「库存为 0 可辨识」改由该端点实现，不再另立契约变更：详情抽屉打开时按商品取一次 SKU（`enabled` 控制，禁止列表逐行请求，列表不设库存列），`available === false` 呈现「售罄」，`stock` 只作数字展示（`available` 由服务端派生，前端 MUST NOT 自行计算），SKU 为空呈现「该商品暂无规格」。任务 5.1 据此勾选。
- **商户编号来源**：会话 store 只有 `userId`，契约无「我的商户编号」端点。裁决：页面以可选 `merchantId` 入参承接；缺失时展示「商户编号未就绪」且不发请求，不臆造编号；7.1 登记路由时允许页面读取 `?merchantId=` 作为试点演示入口，缺口登记为 follow-up。
- **信用分来源**：ACC 的 `Account` 契约无信用分字段，改用 CRED-13（`cred.listScoreMine`）；ACC 契约补字段前不引用 ACC-9。
- **秒杀状态词**：`UPCOMING/ONGOING/ENDED` 暂在 `features/manage/seckill/display.ts` 本地映射，待 `packages/shared` 登记后再收归。

## Open Questions

- 商品图片是否进本期？（默认否，`imageKeys` 只展示占位）