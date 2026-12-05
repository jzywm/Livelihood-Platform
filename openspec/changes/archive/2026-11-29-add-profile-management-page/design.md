# Design

## Context

动机见 proposal.md「Why」。影响实现方式的事实：

- `G-08` 已在 `apps/pc/src/routes/registry.ts` 登记为 `consumer` / `M1`，路径 `/me/profile`；`routes/pages.ts` 目前只映射 6 个页面，未映射的条目统一回落 `PagePlaceholder`。
- `packages/api-client/src/endpoints/profile/index.ts` 已有 11 个端点函数，`apps/pc/src/query/keys.ts` 已有 `profile.listMe` / `listAudit` / `listFeeds` / `listGuidance` / `listMeHabits` / `getMerchants` 键，页面不需要新写请求层。
- 网关当前没有 `profile` 路由，且 `gateway.internal-paths` 含 `/api/v1/profile/`；`GatewayRoutingIntegrationTest` 里已有「内部接口不可经网关访问」的用例，改动后会命中该用例。
- PC 端既有页面范式：`features/<域>/` 放取数与交互、`pages/*.tsx` 只做版式、`mocks/handlers/<域>.ts` 提供 MSW、`routes/acceptance.test.tsx` 做端到端准入。
- D31 把 PC 定位为「经营 + 监管后台」，保留的消费端页面只有 5 个；G-08 是消费端个人中心，属于对 D31 的有意扩展。

## Goals / Non-Goals

**Goals:**

- G-08 可用：四权、数据源授权、习惯与因素、审计、信息流与引导都能在页面上完成。
- 网关开放 `/api/v1/profile/**`，内部前缀继续被守卫。
- 页面在画像不可用时如实降级，不伪造数据。

**Non-Goals:**

- 不改后端接口与表结构（P1 / P2 已交付）。
- 不做移动端 / 小程序画像页。
- 不新增画像之外的配置中心或运营后台页面。

## Decisions

### D1 页面归属：消费端 G-08，作为 D31 的有意例外

页面挂在 `/me/profile`、`consumer` 角色下，路径来自注册表；不新建路由字面量。

理由：G-08 在注册表中已是 M1 消费端页面，四权是 R-07 的验收点；把它改成后台页会改变角色与入口。备选：放到运营端（四权主体是用户本人，不是运营人员，角色语义不成立）；不做页面只留接口（四权无法验收）。D31 的例外写入 D33 与提案的 Impact。

### D2 页面结构：五个分区，单页锚点导航

概览（个性化开关、更新时间、删除入口）、数据源授权（六类，三类可切换）、我的习惯（六类习惯 + 十类因素，可展开证据）、操作审计（分页）、个性化信息流与使用引导（`personalized` 标识）。

理由：四权与习惯同属「我的画像」，拆多页会增加跳转；单页锚点符合「核心信息一屏可查」。备选：按四权拆四页（导航成本高，且删除入口分散）；只做查看（四权不完整）。

### D3 取数与变更：复用既有 query keys，变更后失效重取

- 读：`useQuery` + 既有 `profile.*` 键。
- 写：授权、修改、关闭、删除、清除习惯用 `useMutation`，成功后 `invalidateQueries` 对应键；不做乐观更新。

理由：画像数据一致性优先于交互速度；乐观更新在删除/关闭场景容易展示错误状态。备选：乐观更新（回滚逻辑复杂）；每次全页刷新（体验差）。

### D4 删除与关闭的确认语义

删除用二次确认弹窗，必须展示「30 天内清理衍生数据、不影响基本功能」；关闭个性化展示「推荐回退通用规则、价格不变」；两个动作都不要求输入文本。

理由：与契约的 `cleanupDays=30` 与不杀熟口径一致；输入文本对演示无增量。备选：输入「删除」二次确认（更重，但用户是本人，收益低）。

### D4a 个性化开关的两个方向走不同端点（实现期补充裁决，2026-11-23）

`POST /profile/me/opt-out` 的契约语义是单向：响应 `OptOutResult.status = DISABLED`，服务端把画像置为停止个性化，不提供「重新开启」。因此：

- **关闭**：`POST /profile/me/opt-out`；
- **开启**：`PUT /profile/me { personalized: true }`（openapi.yaml 的 `ProfileUpdateRequest.personalized`）。

两者成功后都 `invalidateQueries(profile.listMe)`，均不做乐观更新（D3）。

理由：tasks 2.2 把「关闭 / 开启」都写成调用 opt-out，与契约单向语义冲突；按「spec 与契约优先于 tasks」处理，避免给 opt-out 加反向语义（那会改动已交付的 P1 契约）。代价：一个开关对应两个端点，页面需按当前状态选择调用。

### D5 降级与空态：分区独立，不伪造数据

每个分区独立错误态与重试；画像接口失败时其余分区仍可用；习惯空态说明「样本不足或尚未开启个性化」；MUST NOT 用本地常量冒充画像结论。

理由：画像不可用不应拖垮个人中心；假数据会破坏「画像可控」的信任叙事。备选：整页错误（过度阻断）；本地兜底数据（演示可信度受损）。

### D6 MSW handlers 按契约形状生成

`mocks/handlers/profile.ts` 覆盖 9 个页面用到的 operation，字段与 `openapi.yaml` 一致；只在 `VITE_MSW_ENABLED` 打开时启用，测试复用同一份 handler。

理由：仓库既有「MSW 先行」口径要求 mock 严格按契约形状；与 `add-prod-trade-contract-gap` 的结论一致。备选：页面内写死数据（无法测试契约漂移）。

### D7 网关：新增 profile 路由，内部前缀收窄

- 新增 `id: profile` 路由：`Path=/api/v1/profile/**`，`RewritePath=/api/v1/(?<segment>.*)` → `/${segment}`，目标 `${GATEWAY_PROFILE_URI:http://localhost:8088}`，超时 `1000`ms，熔断实例 `profileCircuitBreaker`。
- `internal-paths` 由 `/api/v1/profile/` 收窄为 `/api/v1/profile/internal/`。
- 同步 `GATEWAY_PROFILE_URI` 到 `env.md` 与网关 `.env.example`。

理由：内部读契约在 `/profile/internal/**`，一条前缀即可守卫；前端路径必须可达。备选：把内部接口挪到根路径（不满足服务前缀约定，且网关守卫要加第二条）；放开整段 `/profile/`（内部接口会暴露）。

### D8 访问控制：消费端角色 + 网关 JWT

页面走 `scope: consumer` 的角色守卫；未登录引导登录，非消费端角色展示无权限并给返回入口；网关继续校验 JWT。

理由：与既有路由守卫一致；四权只对本人开放。备选：页面内自行判断角色（与注册表守卫重复）。

### D8a 根命名空间条目按条目覆盖角色（实现期补充裁决，2026-11-23）

实施 1.2 时发现与既有口径的两处冲突，本变更按下列方式收口：

1. **G-08 缺 `delivery`**：`RouteSeed.delivery` 缺省为 `out-of-scope`，导致 `/me/profile` 不进路由树、直达落 `NotFoundPage`。G-08 条目补 `delivery: 'in-scope'`。
2. **根命名空间只判登录**：`REQUIRED_ROLES_BY_SCOPE.consumer` 为空数组，`router.tsx` 把所有根命名空间条目统一包在 `requiredRoles={[]}` 的守卫下，因而「非消费端角色被拒绝」不可能发生。引入 `RouteSeed.requiredRoles?` 逐条目覆盖，仅 G-08 一条在根命名空间带 `[CONSUMER]`；其余根条目行为不变。

理由：spec「页面准入与路由」的 Requirement 明写「MUST 受消费端角色守卫」，D8 也要求非消费端角色展示无权限；二者与「根命名空间只判登录」的既有约定冲突时，以 spec 为准，并把例外收窄到唯一一条页面。备选：给 G-08 放开交付但接受「所有角色可访问」（与 spec 的 Scenario 直接矛盾）；新增 `consumerProfile` 作用域键（改动面更大，且只为一条页面）。代价：根命名空间出现唯一一条带角色限定的条目，可路由集合由 16 条增至 17 条、in-scope 由 11 条增至 12 条，相关计数断言随之更新。

### D9 测试与门禁

- 页面单测：四权交互、空态、错误态、二次确认。
- 路由验收：`routes/acceptance.test.tsx` 增加 G-08 用例（实现页不出现占位）。
- 网关：路由可达 + 内部前缀仍 `404 + 3006`，更新既有内部接口用例。
- 前端门禁：`pnpm lint`、`pnpm typecheck`、`pnpm test`。

## Risks / Trade-offs

- [与 D31「PC 只做后台」冲突] → 在 D33 里显式记为有意例外，并说明四权必须由本人操作。
- [网关内部守卫用例会红] → 同步修改 `GatewayRoutingIntegrationTest` 的断言，改为 `/api/v1/profile/internal/profile`。
- [MSW 与真实契约漂移] → 复用契约漂移门禁与契约解析测试。
- [习惯区在无数据时显得空] → 空态文案解释原因，并提供「关闭/开启个性化」入口。
- [页面体积增长] → 路由懒加载，G-08 独立 chunk。

## Migration Plan

- 前端：新增页面与映射，移除 G-08 的占位回退；回滚时删映射即回到占位页。
- 网关：新增路由与收窄前缀，回滚时删路由并恢复 `/api/v1/profile/` 整段守卫。
- 无数据迁移。

## Open Questions

- G-08 是否需要给运营端一个只读视图（当前只做本人视角）？
- 个性化信息流与使用引导是否长期留在画像页，还是后续迁到首页 / 助手侧栏？