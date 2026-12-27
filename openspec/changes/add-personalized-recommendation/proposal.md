# Proposal

## Why

画像权重的读取契约（`POST /profile/internal/profile`）、助理推荐链路（候选 → eligible → 画像权重 → rank）、LLM 端口都已具备，但个性化没有落到用户看得见的商品列表上：小程序首页当前没有推荐位（`pages/home/home-data.ts:173-180` 只有账户与红黑榜），助理推荐卡也只在显式 RECOMMEND 动作帧才带上下文，对话里的模糊需求无法结合画像收窄。一店一档（P-04）展示的是商户自主维护的价目表（`GET /cred/merchants/{merchantId}/price`，平台只做公示载体、不代定价），按画像重排会引出「平台是否干预商户公示」的定性问题（R-07），故不作为个性化落点（2026-12-17 Q4 ①）。同时大模型边界、成本配额与合规降级还缺可判定的落地口径。BUG 修复正在收口（#W28），前端与 ASSIST 主干已就绪，现在落地个性化才能拿到数据证明画像值得继续投入。

## What Changes

- 小程序首页新增「为你推荐」商品卡片流（唯一个性化列表落点）：在规则四因子（信用 40 / 溯源 30 / 价格 20 / 好评 10）之上叠加「品类偏好」画像权重，只进排序、不进定价；每条卡片标注可回溯的画像依据；四态表达（加载 / 空 / 错误 / 候选不足），演示目录必须标「演示数据」，未登录、画像关闭/删除一律走通用规则并标 `mode=GENERAL`。
- 一店一档（P-04）价目表保持商户原顺序，不做画像重排，也不新增 CRED 排序适配。
- 助理对话推荐：结合当前会话多轮上下文与画像返回推荐卡片；大模型仅用于模糊意图分类与槽位补齐（≤3 步）、候选池内语义补充召回、结构化理由串句，每请求 ≤1 次；最终排序由规则 + 画像权重决定。
- M1 候选来自演示目录（`assist.switches.catalog_provider=mock`，响应 `demo=true`，卡片标「演示数据」，AC-14）；真实候选目录适配器（`CatalogPort` http 实现）**列 M2**，前置是 PROD 新增内部候选读接口并补齐溯源/好评口径（W30 D1）。
- 网关为推荐读路径单列配额，避免撞 AI 档 10 次/分钟/账号的通用限流。
- **未成年判定不在本变更内**（2026-12-17 用户「关于未成年的东西可以先放一放」）：M1 不做三态判定、不做 fail-safe、不改 ACC 与 PROFILE、不记录判定来源；与「适龄过滤（含未成年标识全链路透传）」合并为 M2 独立项，AC-05 随之挂起。
- 契约与边界不变：画像权重沿用 `POST /profile/internal/profile`；助理沿用 `POST /assist/recommend`；PROD `GET /prod/items/recommended` 不接收画像入参、不塞个性化。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `miniprogram-consumer`: 新增「首页为你推荐商品流」一条行为要求（含画像加权、理由标注、四态、演示标注、画像缺失时的回退，以及一店一档价目表不得被重排的约束）。
- `smart-assistant`: 新增「对话内个性化推荐」行为要求（多轮上下文 + 画像 + 受限 LLM 边界 + 降级）。

## Impact

- 前端：`apps/miniprogram/src/pages/home`（新增推荐位）、`apps/miniprogram/src/pages/assistant`（对话内推荐卡片）；`apps/miniprogram/src/pages/shop` 只加回归断言、不改排序；PC 端 M1 不改版式。
- 后端：`services/assist` 的 `service/ranking.py`（新增品类偏好计分维度）、`service/recommend.py`（理由串句与五级降级标记）、LLM 成本轻量护栏；`services/gateway` 推荐读路径配额配置。`provider/` 的真实候选 CatalogPort 适配器**不在 M1 范围（M2）**。
- 契约：`POST /profile/internal/profile`、`POST /assist/recommend` 沿用现有形态，无破坏性变更。
- 既有规格冲突：`consumer-home`「今日推荐商品卡片流」现有约束为「M1 推荐流 MUST NOT 基于用户行为画像做个性化排序（R-07 通用推荐口径）」。本变更 M1 不触碰 PC 首页，保持该约束；是否在 M2 放开 PC 首页个性化需单独评审并改该条要求。
- 依赖缺口：真实候选目录未接、在线效果埋点未做、`/profile/internal/events` 事件生产未接（P-29），因此 M1 验收只出离线指标与工程指标，在线转化指标列 M2。
- 已知风险（M1 不消除，只登记）：**M1 完全不判定未成年**——`minorFlag` 恒 false、`MinorStatusPort` 为桩，用户已指示挂起，故本期不做三态也不做 fail-safe；未成年账号会被当作成年处理，不满足 28 号 C7 的实质要求。对外口径固定「M1 不含未成年判定，已登记 M2」，MUST NOT 称「守卫已就位」；拦截能力随 M2 适龄过滤补齐（PRD §7.1 R-M1、design D7）。
