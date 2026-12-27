# 小程序页面缺陷台账（2026-12-07 首轮页面级巡页）

> 口径：**只登记，不修复**。每条必须带「现象 / 复现 / 期望 / 实际 / 证据 / 归属」六项；证据要么是浏览器实测（URL + 网络状态 + 页面文案），要么是仓库里的 `文件:行`。
> 未复现的猜测一律进「疑似」区并标「未复现」，不得混进缺陷表冒充实测。
> 修复另开变更承接，本文只作为交接清单。
>
> **2026-12-07 回写（`fix-miniprogram-page-defects` 任务 4.3 / 5.5）**：本文从「只登记」转为「登记 + 回写状态」。18 条既有缺陷逐条补「状态」行（每条都指向 `fix-miniprogram-page-defects` 的对应任务与回归用例）；覆盖表「部分」7 行按 4.2 逐页复跑结果更新；新增 BUG-019～BUG-022（本轮复跑新暴露：3 条前端已修、1 条后端未修）。

## 0. 轮次信息

| 项 | 值 |
|---|---|
| 日期 | 2026-12-07（Asia/Shanghai） |
| 提交 | `7a94722`（开局工作区含 PC 侧未提交改动，本轮未动 PC） |
| 前端 | 小程序 H5 dev（uni-app，`127.0.0.1:5190`，`VITE_MP_AUDIT_PROXY=true` 走同源代理） |
| 后端 | MySQL `127.0.0.1:3307`（root/changeme）；Redis 经 `127.0.0.1:16379` Node 桥 → WSL `6380`；ACC 8080 / GATEWAY 8081 / DELIVERY 8084 / CRED 8085 / PROD 8086 / TRADE 8087 |
| 未起 | ASSIST 8082 / AICORE 8083 / PROFILE 8088（P-07、P-08 因此无法运行时验证） |
| 登录 | 手机号 `13800001111`（账户 `1002`，本轮用测试密钥补写 mobile/mobile_hash）；ACC `ACC_CAPTCHA_TEST_MODE=true`，验证码答案从服务端测试入口取 |
| 结论计数 | 已确认缺陷 **22**（F 16 / C 4 / B 2），观察 **5**，静态疑似 **0**；运行时已验 **13** 页、部分 **1** 页（P-11，BUG-022）、未验 0 页 |
| 回写 | 2026-12-07 `fix-miniprogram-page-defects`（任务 4.3 / 5.5）：18 条既有缺陷补「状态」行、覆盖表 7 行按 4.2 复跑更新、新增 BUG-019～BUG-022 |

### 0.1 本轮环境偏差（必须读，否则会误读结论）

1. **H5 不是微信运行时**：本轮点击发生在 uni-app H5（Chromium），tabBar、软键盘、地图层级、`cover-view` 与真机不同；真机项一律未验。
2. **网关无 CORS**：H5 直连 `8081` 会被浏览器拦（OPTIONS 403）。为取证在 `apps/miniprogram/vite.config.js` 增加了**默认关闭**的 `VITE_MP_AUDIT_PROXY` 代理分支，并用 `apps/miniprogram/.env.local`（gitignore）把 base 指到同源 `/api/v1`；常规开发行为不变。
3. **种子数据是构造的**：`cred` 库新建后无商户，本轮插入 `m_90001`（餐饮，信用分 92.5，一条红榜）并把 3 笔既有交易单的 `buyer_id` 改到 `1002`。这些是**上游数据**，页面调用的仍是真实服务；但店铺名密文、订单状态样本因此可能与真实种子不同。
4. **网关熔断**：CRED/TRADE 冷启动后的一段时间里，网关对相关路由返回 `504 + 5002`，页面显示「服务暂时不可用 / 依赖超时 / 熔断」。这是基建态，不是页面缺陷；重试或等半开后可恢复。
5. **`.env.local` 与单测**：为 H5 取证临时改过 `apps/miniprogram/.env.local`；取证后已把 base URL 去掉（只留 `VITE_MP_DEMO_ENABLED=`），单测恢复全绿（`src/pages/mine` + `confirm-page.spec.ts` 53/53）。原因是 base 非空会让 `config.url` 带前缀，与 `toContain('/prod/items/...')` 这类 path 断言冲突；dev 的 base 改为启动时内联传入。
6. **`PROFILE_CRYPTO_KEY` 模板值非法 → PROFILE 8088 起不来（本轮已绕，模板待修）**：`.env.example` 的 `PROFILE_CRYPTO_KEY` 占位值不是合法的 32 字节 base64，PROFILE 按该值启动即失败、8088 无监听。本轮改用合法 32 字节 base64 起服务后复跑；模板值本身仍待维护方替换，不得把「换成本地值能起」记成「已修」。
7. **`merchant.name` 为 `k1:` 密文（本机种子加密密钥与运行中 CRED 密钥不一致）**：CRED 返回 `archive.name = k1:Z1jJQHBYqIJNUayJ:MO4ADqS6…`，页面照原样渲染密文。P-04 的「已验」按「正常档案渲染 + 含店名密文环境偏差」记：解密属 CRED / 种子口径，端侧不解密、不猜值（OBS-003 的横向溢出即由此数据触发）。
8. **本地需 `order_202612` / `escrow_202612` 月表（种子前置）**：TRADE 按 `created_at` 月分片，2026-12 的单据落 `order_202612` / `escrow_202612`；空库直接跑种子会因缺当月月表在建单 / 详情处报错，须先由种子脚本建月表，再复跑 P-12 / P-13。

## 1. 缺陷表（已确认）

### BUG-001 首页「商品详情」入口不带 `itemId`，点进去必落缺参死路

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.2）：入口保持可见但 `disabled`、文案合为「商品详情暂未开放」，点击不跳转；spec「页面互达」按产品裁决补「商品未就绪时入口不可点」例外。证据 `home/home-board.spec.ts:204-218`「两个接口都失败时入口仍可见但不可点:标注「暂未开放」、点击不跳转」，全套件 68 文件 / 828 用例通过。**注**：这是「入口置灰」口径落地，不是商品列表已交付。**2026-12-17 运行时缺失同源补记（fix-miniprogram-uni-runtime）**：微信小程序里「点击入口没反应」类跳转失效的同源根因是宿主 `uni` 不挂 `globalThis`，`quick-entries` 等 12 处读取拿到空值；本变更已统一经 `src/runtime/uni.ts` 的 `getRuntime/tryRuntime` 取用，`globalThis.uni` 在源码与产物均归零。该补记只说明**运行时层**根因，不改变本条「入口不带 itemId/置灰」的页面级结论。证据：`grep -rn globalThis apps/miniprogram/src --include=*.ts --include=*.vue \| wc -l` → `0`；`grep -rEo "globalThis(\.uni\|\[.uni.\]\|\.uni)" apps/miniprogram/dist/build/mp-weixin \| wc -l` → `0`；`VITE_API_BASE_URL='' pnpm --filter @minsheng/miniprogram test` → 69 文件 / 848 passed、0 failed（环境覆盖说明见 `AI_DEV_LOG/2026-12-17.md`）。 |
| 严重度 | 高（spec「页面互达」硬违反；唯一入口不可用） |
| 页面 | P-02 首页 → P-10 商品详情 |
| 现象 | 首页「商品与秒杀」区点「商品详情」，落到 `/pages/item/detail`（**无 query**），整页「缺少商品参数」，提示「请从商品列表或首页重新进入」——但首页入口本身就不带参，商品列表又未交付（P-18 已裁），用户无路可走。 |
| 复现 | ① 登录后首页点「商品详情」；② 地址栏 `#/pages/item/detail`（无 `itemId`）；③ 页面显示「缺少商品参数 / 链接需要带商品编号 itemId，请从商品列表或首页重新进入。」；④ 唯一动作是「返回首页」。 |
| 期望 | 首页入口带一个契约内 `itemId`（或先给商品列表/推荐位承载），进入 P-10 正常态；缺参文案不应让用户去一个不存在的「商品列表」。 |
| 实际 | 纯导航、不带参；P-10 只能直开 URL 才能用，违反 spec「14 页 MUST 全部可由页内入口到达」。 |
| 证据 | 实测（2026-12-07，5190）：点击后 URL `#/pages/item/detail`、页面文本「缺少商品参数」；`apps/miniprogram/src/pages/home/quick-entries.ts:54-57`（`PRODUCT_ENTRIES` 纯导航）；`apps/miniprogram/src/pages/item/detail-body.vue:4-10`（缺参面板）；`apps/miniprogram/src/pages/item/use-item-detail.ts:296-301`（缺 `itemId` 不发请求）。 |
| 归属 | **C（spec「页面互达」与 design D8「不用前端猜值」冲突）**：`quick-entries.ts` 注释明确「首页没有可信的商品编号来源，编造参数违反 D8」，所以页面行为符合 D8，但结果违反 spec，需产品裁决 |
| 建议 | 三选一并写回 spec：① 给入口一个可信 `itemId` 来源（推荐位/配置）；② 入口置灰并注明「商品详情暂未开放」；③ 先补商品列表，由列表承载入口。**不得**继续保留「可点 + 必落缺参」的组合 |

### BUG-002 登录页一次进入连发 3 次 `/acc/captcha`，2 张挑战白建

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.1 / 5.2）：取码加 in-flight 单飞锁（`login/logic.ts:227` 注释段与实现）；控制器用例 `login/logic.spec.ts:557-559`「BUG-002:一次进入只取一张挑战,同一 tick 内两次取码只发 1 次 `GET /acc/captcha`」；并完成 H5 手工回归（一次进入只 1 条 `/acc/captcha` 200，任务 5.2）。 |
| 严重度 | 中（每次登录白建 2 个挑战；弱网下先到的旧响应可能覆盖新挑战） |
| 页面 | P-01 登录 |
| 现象 | 进入登录页（未点「换一张」）即发出 3 条 `GET /acc/captcha?type=IMAGE`，间隔 7ms / 20ms，全部 200；页面只保留最后一 challenge。 |
| 复现 | ① 打开 `#/pages/login/index`；② Network 面板连续 3 条同名请求；③ Console 三条 `[miniprogram-request] /api/v1/acc/captcha 200`。 |
| 期望 | 一次进入只取一张挑战；重复触发走单飞（in-flight 复用）。 |
| 实际 | 3 次请求 = 3 个 `cap_*` 挑战，前两张从未被使用；若响应乱序，页面可能展示已被覆盖的挑战。 |
| 证据 | 实测（2026-12-07，5190）：三条 200 的时间戳 `1796632738371 / 378 / 398`；Console 三条对应 traceId。 |
| 归属 | 前端（页面生命周期/守卫重复触发，未做单飞） |
| 建议 | 登录页取码加 in-flight 锁；排查 `onLoad` 与守卫各自触发一次的问题 |

### BUG-003 红黑榜品类输入回车一次，发两条完全相同的请求

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.4）：`confirm` / `blur` 合并为单一提交入口，同值只发一次；12 条 `it.fails` 钉之一已转正为 `it`（`rankings/RankingsFilters.spec.ts:22`「BUG-003:回车确认后失焦不得再发一次品类变更」，同文件 `:34` / `category-request.spec.ts:46` 另有同值幂等与「改值仍能发一条」两条）。 |
| 严重度 | 低（请求放大；排序/分页场景可能双写 URL） |
| 页面 | P-05 红黑榜 |
| 现象 | 品类输入 60 字后按回车，同一毫秒内发出两条 `GET /cred/redblack?...&category=<同值>`。 |
| 复现 | ① `/pages/rankings/index` 品类输入任意值；② 回车；③ Network 两条完全相同的 URL（同一毫秒）。 |
| 期望 | 一次确认只发一条请求。 |
| 实际 | 两条；列表只按后到响应渲染。 |
| 证据 | 实测（2026-12-07）：两条请求时间戳均 `1796633128884/885`；`apps/miniprogram/src/pages/rankings/RankingsFilters.vue:46-54`（confirm 与变更路径未去重）。 |
| 归属 | 前端 |
| 建议 | 输入确认改单入口（form submit），或对同值请求做 100ms 去重 |

### BUG-004 品类超契约长度（>50）不拦，直接过滤到空列表，无任何提示

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.4）：输入控件 `:maxlength="CATEGORY_MAX_LENGTH"`（=50，`rankings/RankingsFilters.vue:55`）并就地提示超长、不发请求；证据 `rankings/category-request.spec.ts`「BUG-004:品类输入框的 maxlength 等于契约值 50」「BUG-004:超过 50 字时就地提示,且不提交超长值」「BUG-004:缩回 50 字以内后提示消失并可正常提交」。**残留**：服务端仍未校验长度（契约 / 后端侧，另开变更，不在本变更范围）。 |
| 严重度 | 中（用户会以为「没有数据」，实际是输入被原样当筛选条件） |
| 页面 | P-05 红黑榜 |
| 现象 | 品类输入 60 个字符（契约 `maxLength: 50`），回车后请求原样带上 60 字，服务端回 `200` + 空列表；页面不截断、不提示「输入过长」，用户看到的是「无数据」。 |
| 复现 | ① 品类输入 60 个「餐」；② 回车；③ 请求 `category=` 为 60 字；④ HTTP 200，列表为空；⑤ 输入框仍显示 60 字，无长度提示。 |
| 期望 | 页面截断到 50 或提示超长；契约长度应由端与服务端至少一方兜住，不应把「输入非法」表现成「没有数据」。 |
| 实际 | 端不拦、服务端不拒（200），结果为空。 |
| 证据 | 实测（2026-12-07）：请求 URL 含 60 字 `category`，HTTP 200；契约长度见 `apps/miniprogram/src/pages/rankings/params.ts:87-91`；输入控件 `RankingsFilters.vue:46-54` 未设 maxlength。 |
| 归属 | 前端（缺 maxlength/超长提示）+ 契约（服务端未校验长度） |
| 建议 | 输入框加 `maxlength=50` 与就地提示；服务端补 1002 参数校验（另开契约/后端变更） |

### BUG-005 找好店最低信用分非法值被静默丢弃，列表照旧、无提示

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.3）：非法 `minScore` 就地提示「请输入 0-100 的数字」且不发请求（`shops/params.ts:134`），12 条 `it.fails` 钉之一已转正（`shops/shops-page.spec.ts:304`「BUG-005:非法 minScore 就地提示且不发请求,列表保持原状」；页面文案 `shops/index.spec.ts:94`）。 |
| 严重度 | 中（控件撒谎：用户以为按 abc 过滤了） |
| 页面 | P-03 找好店 |
| 现象 | 最低信用分输入 `abc`，点「筛选」，请求只有 `?page=1&pageSize=20`（无 `minScore`），列表仍是全量，输入框仍显示 `abc`，无任何错误提示。 |
| 复现 | ① `/pages/shops/index` 最低信用分输入 `abc`；② 点「筛选」；③ Network 无 `minScore`；④ 列表不变、无提示。 |
| 期望 | 非法值就地提示「请输入 0-100 的数字」并阻止筛选，或清空并说明。 |
| 实际 | 静默丢弃，表现为「筛选没生效」。 |
| 证据 | 实测（2026-12-07）：请求 `GET /cred/merchants?page=1&pageSize=20`；`apps/miniprogram/src/pages/shops/params.ts:125-130`（非法值返回 null 后不报错）；`shops/index.vue:29-34,87-93`（无校验提示）。 |
| 归属 | 前端 |
| 建议 | 端侧校验 + 提示；与 BUG-004 同批处理输入类问题 |

### BUG-006 评价提交 `POST /trade/orders/{id}/review` → 405，页面只显示「内部错误」

| 项 | 内容 |
|---|---|
| 状态 | **端侧已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.8）：405 / 5xx 映射为「评价通道暂不可用，请稍后再试」，不再显示「内部错误」（`review/use-review.ts:21` 口径、`review/ReviewView.spec.ts:193-214` 两条用例）；后端 `POST /trade/orders/{orderId}/review` 已实现并纳入 `trade_write_idempotency`（P-43 已落地）。**未复验**：本轮 4.2 复跑未覆盖 P-14 提交成功态，成功态页面文案只由单测覆盖。 |
| 严重度 | 高（P-14 主操作不可用；错误文案对用户无意义） |
| 页面 | P-14 评价 |
| 现象 | 从 P-13「已完成」订单点「去评价」进入 P-14，表单正常；选 5 星、填内容后点「提交评价」，Network `POST /api/v1/trade/orders/O-120783742582132736/review` 返回 **405 Method Not Allowed**，表单下方出现红字「内部错误」。 |
| 复现 | ① P-13 已完成订单点「去评价」；② 填评分/内容；③ 点「提交评价」；④ Network 405；⑤ 页面红字「内部错误」，按钮仍可再点。 |
| 期望 | 评价成功并提示；若后端未就绪，页面应给「评价通道暂不可用」这类可理解文案，且不把 405 原样说成内部错误。 |
| 实际 | 405 + 「内部错误」。 |
| 证据 | 实测（2026-12-07）：Console `[miniprogram-request] /api/v1/trade/orders/O-.../review 405`；页面 `review__error` 文本「内部错误」；`apps/miniprogram/src/pages/review/use-review.ts`（提交路径）；`services/trade` 侧 405 属后端缺口（与 P-59 同域，待单列 P 号）。 |
| 归属 | 后端（端点/方法未落地）+ 前端文案（405 不应等同内部错误） |
| 建议 | 后端补 POST 评价端点；端侧把 405/5xx 映射为「评价通道暂不可用，请稍后再试」，并保留幂等键 |

### BUG-007 「无信用档案」被当成服务错误：整块显示「服务暂时不可用 / 对象不存在」，重试无意义

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.6）：3006 落「暂无信用档案」空态、不给重试；12 条 `it.fails` 钉之一已转正（`mine/use-mine.spec.ts:344`「BUG-007:404 + 3006 落「暂无信用档案」空态,而不是服务错误态」，页面层 `:156`）。 |
| 严重度 | 中（首次进入「我的」的用户看到系统故障，而不是「还没有信用档案」） |
| 页面 | P-06 我的 |
| 现象 | 账户无信用档案时，`GET /cred/score/mine` 返回 `404 + 3006`；页面信用分区块显示「服务暂时不可用 / 服务开小差了，请稍后重试」+「重新加载」，区块下方又露出 `对象不存在`。点「重新加载」结果不变。 |
| 复现 | ① 登录后进「我的」；② 信用分区块为错误态；③ Network `GET /cred/score/mine` 404；④ 点「重新加载」仍 404。 |
| 期望 | 3006 是「没有档案」这一合法空态，应显示「暂无信用档案」类文案并说明如何获得；不应与 5xx 共用「服务开小差」+ 重试。 |
| 实际 | 错误态 + 原始错误类别「对象不存在」；重试无意义。 |
| 证据 | 实测（2026-12-07）：Network 404；页面文本「服务暂时不可用」「服务开小差了，请稍后重试」「对象不存在」；`apps/miniprogram/src/pages/mine/use-mine.ts:57-68`（`toRegionFailure` 把非 2002 一律折成 error/service）。 |
| 归属 | F 前端（错误态映射） |
| 建议 | 3006 → `ready` + 空档案；重试按钮只在 network/5xx 出现 |

### BUG-008 P-12 缺参页两套文案互相打架，且指向一个本身不可达的入口

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.9）：缺参走专用面板、不再叠加通用空态；12 条 `it.fails` 钉之一已转正（`order/confirm-page.spec.ts:529`「BUG-008:缺 itemId 不出现「换个筛选条件」这类无筛选场景的通用空态文案」）。**注**：其指向的 P-10 入口按 BUG-001 已置灰，文案不再把用户送去死路。 |
| 严重度 | 中（用户被要求「从商品详情页重新进入」，而该入口就是 BUG-001 的死路） |
| 页面 | P-12 下单确认 |
| 现象 | 直开 `/pages/order/confirm`（无 `itemId`）时，页面顶部红字「缺少商品参数（itemId），请从商品详情页重新进入」，下方同时是通用空态「暂无内容 / 换个筛选条件或稍后再试」+「返回首页」。确认页没有筛选，且「商品详情页」入口本身不带参。 |
| 复现 | ① 打开 `#/pages/order/confirm`；② 页面同时出现专用提示与通用空态；③ 按提示去「商品详情」→ 落 BUG-001 的缺参页。 |
| 期望 | 缺参只保留一套文案，给出可达的去路（返回首页 / 去商品列表），不出现「筛选」措辞。 |
| 实际 | 两套文案叠加；去路不可达。 |
| 证据 | 实测（2026-12-07）：页面文本如上；`apps/miniprogram/src/pages/order/confirm.vue:7-17`（专用提示）与 `components/states/DataState.vue:86-88`（通用空态）叠加；`confirm-page.ts:294-295`（`missingParam=true` 时 `state='empty'`）。 |
| 归属 | F 前端（缺参态应走专用面板，不套通用空态） |
| 建议 | `missingParam` 单独渲染专用面板；通用空态文案按场景传入，禁止默认「换个筛选条件」 |

### BUG-009 时间口径不一致：订单列表按 UTC 字面量显示，物流按本地时区显示，同一 App 差 8 小时

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 1.1 + 2.7）：四页统一走 `@minsheng/shared` 的 `formatDateTimeMinute`（按 `Asia/Shanghai` 输出 `YYYY-MM-DD HH:mm`），引用处 `item/detail.ts:18`、`logistics/logistics-data.ts:31`、`mine/mine-data.ts:15`、`order/confirm-logic.ts:17`、`order/list-data.ts:322`，旧的本地字面量截取已删；契约侧没有新增时间字段，故本缺陷按「展示口径统一」收口，不改契约。 |
| 严重度 | 中（用户看到的订单时间比实际早 8 小时；跨页对不上） |
| 页面 | P-13 我的订单（与 P-09 物流、P-06/P-10 同域） |
| 现象 | 库内 `created_at = 2026-11-30 07:11:28`（UTC），P-13 卡片显示「2026-11-30 07:11」；同一仓库的 P-09 物流把服务端时间转本地时区（+8）显示。 |
| 复现 | ① 查 `trade.order_202611.created_at`；② P-13 卡片「2026-11-30 07:11」；③ 对照 `logistics-data.ts` 的本地化实现。 |
| 期望 | 同一客户端对服务端时间用一个口径（要么全 UTC 并标 Z，要么全本地并标时区），跨页一致。 |
| 实际 | 订单/商品/我的按 UTC 字面量截取（注释明确「不擅自加 8 小时」），物流按本地时区。 |
| 证据 | SQL：`created_at=2026-11-30 07:11:28.285`；页面：`订单号 O-120783742582132736 ... 2026-11-30 07:11`；代码：`order/list-data.ts:278-286`、`item/detail.ts:94-105`、`mine/mine-data.ts:148-153` vs `logistics/logistics-data.ts:109-115`。 |
| 归属 | C（展示口径需裁决；若契约为 UTC 则应统一转本地或统一标 Z） |
| 建议 | 定一个 `formatDateTime` 口径并在四页复用；补一条跨页一致性用例 |

### BUG-010 一店一档缺参被当成「店不存在」：标题误导，只有小字提到缺编号

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.5）：缺 `merchantId` 走「缺少店铺编号」专用面板，与 3006「店不存在」互斥；12 条 `it.fails` 钉之一已转正（`shop/detail.spec.ts:679`「BUG-010:缺 merchantId 走「缺少店铺编号」专用面板,不显示「店不存在」」）。 |
| 严重度 | 低（desc 有兜底说明；用户仍会以为店铺下架） |
| 页面 | P-04 一店一档 |
| 现象 | 直开 `#/pages/shop/detail`（无 `merchantId`）时，整页标题「店不存在」，desc「该店铺可能已下架，或链接缺少有效的店铺编号。」；与真正的 404/3006 共用同一块面板。 |
| 复现 | ① 打开 `#/pages/shop/detail`；② 页面显示「店不存在」，未见「缺少店铺编号」专用态；③ 把 `merchantId=m_1` 打开，得到同样的「店不存在」。 |
| 期望 | 缺参与对象不存在分开：缺参给「链接缺少店铺编号，请从找好店重新进入」；只有 404/3006 才说「店不存在」。 |
| 实际 | 两者同态，标题一律「店不存在」。 |
| 证据 | 实测（2026-12-07）：页面文本「店不存在 / 该店铺可能已下架，或链接缺少有效的店铺编号。」+「返回找好店」；`shop/use-shop-detail.ts:110-114`、`shop/detail.ts:56-57`。 |
| 归属 | C（缺参/不存在口径未分） |
| 建议 | 参照 BUG-008 的做法：`missingParam` 走专用面板，不套「店不存在」 |

### BUG-011 首页红黑榜摘要空态借用「换个筛选条件」，首页并没有筛选

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.2）：首页空态改「暂无红榜数据」+ 去红黑榜入口；12 条 `it.fails` 钉之一已转正（`home/home-board.spec.ts:343`「BUG-011:首页红黑榜空态显示「暂无红榜数据」,不出现「换个筛选条件」」）。 |
| 严重度 | 低（文案误导，不影响操作） |
| 页面 | P-02 首页 |
| 现象 | 红榜为空时，首页红黑榜摘要卡显示「暂无内容 / 换个筛选条件或稍后再试 / 重新加载」；首页没有筛选控件。 |
| 复现 | ① 把红榜数据清空（或黑榜期）；② 首页红黑榜摘要卡为空态；③ 文案「换个筛选条件」在当前页无对应控件。 |
| 期望 | 首页无筛选，应显示「暂无红榜数据」并给「去红黑榜看看」；「换个筛选条件」只属于 P-05。 |
| 实际 | 通用空态文案直出。 |
| 证据 | 实测（2026-12-07，临时把 `redblack.list_type` 改为 `BLACK` 后首页复现，已还原）：页面文本如上；`home/HomeBoard.vue:41-47`。 |
| 归属 | F（空态文案未按场景传入） |
| 建议 | 空态文案参数化；首页传「暂无红榜数据」，P-05 传「换个筛选条件」 |

### BUG-012 评价提交成功页把「需真实后端，本期未联调」写给用户

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.8）：成功页删除该行，改为「评价已提交」；12 条 `it.fails` 钉之一已转正（`review/ReviewView.spec.ts:286`「BUG-012:提交成功页不出现「未联调」「需真实后端」内部话术」）。 |
| 严重度 | 中（用户看到开发内部话术，等于承认功能没做完） |
| 页面 | P-14 评价 |
| 现象 | 提交成功分支固定渲染一行「商品详情评价列表的刷新需真实后端，本期未联调」。 |
| 复现 | ① P-13 已完成订单点「去评价」；② 提交成功（线上当前被 405 阻塞，见 BUG-006）；③ 成功面板出现该行文案。 |
| 期望 | 成功页只说「评价已提交，可在商品详情查看」；未联调是内部状态，不应进入用户界面。 |
| 实际 | 内部话术直出。 |
| 证据 | `apps/miniprogram/src/pages/review/ReviewView.vue:84-86`（`submit-note` 固定文案）；单测 `ReviewView.spec.ts` 的「BUG-012」钉在成功分支渲染到「未联调」；运行时成功态被 405 阻塞（BUG-006）。 |
| 归属 | F（内部话术进页面） |
| 建议 | 删除该行；回显能力未就绪时用「评价已提交」+ 不承诺回显 |

### BUG-013 下单确认页常驻「同一笔提交重试会复用同一幂等键」开发说明

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.9）：就绪态删除「幂等键」技术说明（`confirm.vue` 现只在注释里出现过该词，页面不渲染）；12 条 `it.fails` 钉之一已转正（`order/confirm-page.spec.ts:553`「BUG-013:就绪态不向用户展示「幂等键」「口径」「Σ」等开发术语」）。P-12 复跑亦实测全文无「幂等键」字样（见覆盖表）。 |
| 严重度 | 低（不影响操作，但「幂等键」不是用户词汇） |
| 页面 | P-12 下单确认 |
| 现象 | 就绪态页面固定渲染「同一笔提交重试会复用同一幂等键；下单成功后新的一笔使用新键。」 |
| 复现 | ① 打开 P-12 就绪态；② 提交按钮下方常驻该文案。 |
| 期望 | 用户侧只需「重复点击不会重复下单」这类人话，或不展示；「幂等键」留在开发文档/日志。 |
| 实际 | 技术名词直出。 |
| 证据 | `apps/miniprogram/src/pages/order/confirm.vue:117-119`（`data-field="idempotency-hint"`）；`confirm-page.spec.ts` 的「BUG-013」钉渲染到「幂等键」。**注**：静态疑似 S-03 说「金额区渲染口径 P-02」不成立——`AMOUNT_CALIBER` 常量无任何引用（死代码），页面不渲染该句。 |
| 归属 | F |
| 建议 | 改为「重复点击不会重复下单」，或收进帮助说明 |

### BUG-014 验证码校验在途时连点「登录」会发两次 verify，第二张票据随即作废

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.1）：`submitting` 在校验开始即置位（`login/logic.ts:271` 注释段），在途第二次点击直接返回 `busy`；12 条 `it.fails` 钉之一已转正（`login/logic.spec.ts:504`「BUG-014:验证码校验在途时连点只发一次 verify」）。 |
| 严重度 | 中（弱网/紧张点击下常见；白白消耗一张票据，用户可能被提示验证失败） |
| 页面 | P-01 登录 |
| 现象 | `submitting` 直到 verify 成功后才置位；在校验请求在途时再点一次「登录」，会再发一次 `POST /acc/captcha/verify`。 |
| 复现 | ① 填手机号 + 验证码；② 连点两次「登录」（或弱网下第二次点击）；③ 控制器级实测 verify 调用 2 次（修复前）。 |
| 期望 | verify 在途即置 busy，第二次点击直接返回 `busy`，只发一次校验。 |
| 实际 | 两次校验；第二张 verifyToken 覆盖第一张，第一张作废。 |
| 证据 | `apps/miniprogram/src/pages/login/logic.ts:249-305`（`submitting` 在第 305 行才置 true）；`logic.spec.ts` 的「BUG-014」钉：并发两次 `submit()` 时 `verifyCaptcha` 期望 1 次（当前 2 次）。 |
| 归属 | F |
| 建议 | 在函数入口加 in-flight 标志（与 BUG-002 的取码单飞同一套），verify 与 login 两段都覆盖 |

### BUG-015 找好店「加载更多」失败把整页打回错误态，已加载列表被替换

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.3）：`loadMore` 失败只置增量错误、不动 `status`，重试仍请求第 2 页；12 条 `it.fails` 钉之一已转正（`shops/shops-page.spec.ts:268`「BUG-015:加载更多失败保留已加载列表,重试仍请求第 2 页」）。 |
| 严重度 | 中（翻页失败=已看的 20 条消失，重试还退回第 1 页） |
| 页面 | P-03 找好店 |
| 现象 | 第 1 页成功（20 条 / total 40）后点「加载更多」，第 2 页请求失败：`loadMore` 的 catch 调 `applyError`，`status` 从 `ready` 变 `error`，整页渲染错误面板；已加载的 `items` 虽然还在内存里，视图已被错误态替换。 |
| 复现 | ① 列表第 1 页成功；② 断网/停 CRED 后点「加载更多」；③ 整页「服务暂时不可用」，列表消失；④ 点重试回到第 1 页。 |
| 期望 | 翻页失败只影响增量：保留已加载列表，底部给「加载失败，点此重试」，重试仍请求第 2 页。 |
| 实际 | 整页错误态；重试 `retry()` 回第 1 页。 |
| 证据 | `apps/miniprogram/src/pages/shops/shops-page.ts:179-195`（catch → `applyError`）；`shops-page.spec.ts` 的「BUG-015」钉：`loadMore` 抛错后期望 `status === 'ready'` 且 20 条仍在（当前 `error`）。 |
| 归属 | F |
| 建议 | `loadMore` 失败单独置「增量错误」标志，不动 `status`；重试复用 `params.page + 1` |

### BUG-016 切订单状态时，旧状态的在途「下一页」会追加进新列表

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.7）：`loadMore` 与 `load` 共用 `requestSeq`，切筛选即作废在途翻页；12 条 `it.fails` 钉之一已转正（`order/list-controller.spec.ts:713`「BUG-016:切筛选时旧筛选的下一页不得追加进新列表」）。 |
| 严重度 | 中（列表混入不属于当前筛选的订单；分页与总数被旧响应污染） |
| 页面 | P-13 我的订单 |
| 现象 | 「全部」第 1 页后点「加载更多」（第 2 页在途），此时切到「已发货」，新列表加载完成后旧的第 2 页响应到达，被 `items = [...items, ...old]` 追加进「已发货」列表。 |
| 复现 | ① 全部列表加载；② 点加载更多并让请求挂起；③ 切「已发货」并等新列表就绪；④ 放行旧请求；⑤ 列表出现旧筛选的订单。 |
| 期望 | 切筛选即作废在途翻页：旧响应到达时丢弃，不追加、不改页码。 |
| 实际 | 旧响应追加；`page` 也被旧响应改回。 |
| 证据 | `apps/miniprogram/src/pages/order/list-controller.ts:334-354`（`loadMore` 无 `requestSeq` 校验）；`list-controller.spec.ts` 的「BUG-016」钉：切筛选后旧页到达，期望列表只剩新筛选的 1 条（当前 2 条）。 |
| 归属 | F |
| 建议 | 与 `load` 共用请求序号；`loadMore` 开始时快照 `status/page`，响应时比对，不一致即丢弃 |

### BUG-017 切月竞态：慢的旧月响应覆盖新月份列表

| 项 | 内容 |
|---|---|
| 状态 | **已修复并转绿**（`fix-miniprogram-page-defects` 任务 2.6）：`reloadFlows` 加月份序号、响应时比对当前 `month`，旧响应丢弃；12 条 `it.fails` 钉之一已转正（`mine/use-mine.spec.ts:394`「BUG-017:切月竞态下旧月响应不得覆盖新月份」）。 |
| 严重度 | 中（用户切到 1 月却看到 2 月数据，或反之；高亮与列表不一致） |
| 页面 | P-06 我的（钱包流水） |
| 现象 | 连续切月：先切「2026-01」（请求挂起），再切「2026-02」并完成；旧月响应到达后写入 `flows.items`，此时 `month` 已是 2026-02。 |
| 复现 | ① 钱包流水切到 1 月并让请求挂起；② 快速切到 2 月；③ 放行 1 月响应；④ 列表变成 1 月数据，月份 tab 仍高亮 2 月。 |
| 期望 | 只有最后一次切换的响应能写列表；旧响应丢弃。 |
| 实际 | 旧响应直接覆盖；无请求序号/月份比对。 |
| 证据 | `apps/miniprogram/src/pages/mine/use-mine.ts:273-305`（`reloadFlows`/`selectMonth` 无序号）；`use-mine.spec.ts` 的「BUG-017」钉：旧月响应到达后期望 `items` 长度仍为 1（当前 5）。 |
| 归属 | F |
| 建议 | `reloadFlows` 增加 `flowSeq`，响应时比对当前 `month` 与序号 |

### BUG-018 秒杀固定抢购条未避让底部安全区（真机项）

| 项 | 内容 |
|---|---|
| 状态 | **已修复但真机待验**（`fix-miniprogram-page-defects` 任务 2.10）：`.seckill-purchase` 补 `padding-bottom: calc(28rpx + env(safe-area-inset-bottom))`（保留 `bottom: 0`，`seckill-body.vue:461-468`），新增 4 条**静态样式断言**（`seckill/seckill-body.spec.ts:215-242`，`vitest run src/pages/seckill` 5 文件 / 42 用例通过）。**真机未验**：`env(safe-area-inset-bottom)` 只在真机 / 开发者工具 iPhone 机型生效，jsdom 无布局；任务 5.3 记 **BLOCKED**（本机无真机），用户裁定按「已修 + 待真机验」收口，不得写成已验证。 |
| 严重度 | 低（仅全面屏真机；H5 与 1280 宽桌面不复现） |
| 页面 | P-11 秒杀会场 |
| 现象 | 底部固定抢购条 `position: fixed; bottom: 0`，未使用 `env(safe-area-inset-bottom)`；iPhone 全面屏上会压住 home indicator 区域，按钮下半截可能难以点击。 |
| 复现 | 需真机/开发者工具 iPhone 机型：进入秒杀会场，观察抢购条与底部安全区重叠。本轮无真机，**未肉眼复现**。 |
| 期望 | 固定条 `padding-bottom: calc(24rpx + env(safe-area-inset-bottom))` 或等效避让。 |
| 实际 | 无任何 safe-area 处理（全仓搜索 `safe-area` 在秒杀页为 0 命中）。 |
| 证据 | 代码：`apps/miniprogram/src/pages/seckill/seckill-body.vue:454-456`（`position: fixed; bottom: 0`），无 `env(safe-area-inset-bottom)`；对比 `apps/miniprogram/index.html` 已声明 `viewport-fit=cover`（安全区会生效）。 |
| 归属 | F（样式，真机项） |
| 建议 | 补 safe-area 内边距；真机验收时与 S-14 一并确认 |

### BUG-019 P-04 一店一档：`data.commitment` 为 `null` 时 `toCommitmentText` 抛 `TypeError`，整页卡「加载中」

| 项 | 内容 |
|---|---|
| 严重度 | 高（三请求全 200 但整页不可用；错误被吞成「加载中」，用户无法自助恢复） |
| 页面 | P-04 一店一档 |
| 现象 | 红黑榜点商户进入 `#/pages/shop/detail?merchantId=m_90001`，三个请求全 `200`，但整页停在 `data-state__skeleton` + 「加载中」，店名 / 信用分 / 证照 / 抽检都不渲染，也没有「店不存在」。 |
| 复现 | ① 首页「红黑榜 · 验收测试餐饮店」行点进 P-04；② Network `GET /api/v1/cred/redblack`、`GET /api/v1/cred/merchants/m_90001`、`/price` 均 `200`；③ Console `TypeError: Cannot read properties of null (reading 'status') at toCommitmentText (apps/miniprogram/src/pages/shop/detail.ts:92)`；④ 骨架不退出。 |
| 期望 | 契约可空字段的 `null` 与 `undefined` 同为「无该字段」，其余档案段照常渲染（design 口径：标记缺省不臆断）。 |
| 实际 | 函数只判 `undefined`、未判 `null`，`commitment.status` 抛错中断渲染；异常发生在成功路径，没有分支再退出骨架。 |
| 证据 | `.tmp/fanout/fix-miniprogram-page-defects/4.2-evidence.md` P-04 节（Network + Console 原文 + 原 `shop/detail.ts:92`）；修复 `apps/miniprogram/src/pages/shop/detail.ts` + `shop/detail.spec.ts` 新增 **2 条**用例（「commitment=null 不抛错:退出加载骨架并渲染其余档案字段,不臆断成「未承诺」」等）；`.tmp/fanout/fix-miniprogram-page-defects/G25.log` §A。 |
| 归属 | **F 前端（已修，本变更 G25）** |
| 状态 | **已修复并转绿**：修复后 H5 复跑 P-04 正常渲染「餐饮 · 信用分 92.5」/ 证照 / 2.00% · 97.00% / 处罚与抽检 / 「未成年人禁购标记：未开启」，无骨架；`vitest run src/pages/{shop,logistics,order}` 17 文件 / 260 用例通过。**残留**：店名仍是 `k1:` 密文（环境偏差②，端侧不处理）。 |

### BUG-020 P-13 订单详情面板：`detail` 与 `events` 均 200，面板 loading 不退出

| 项 | 内容 |
|---|---|
| 严重度 | 高（详情面板与「物流」入口整块不可用；只能直开 URL 取证） |
| 页面 | P-13 我的订单（详情面板）→ P-09 物流入口 |
| 现象 | 「待收货」订单点「查看详情」，`GET /trade/orders/O-…` 与 `/events` 均 `200`，面板一直停在「加载中」骨架，「查看物流」点不到。 |
| 复现 | ① 我的订单筛「待收货」；② 点「查看详情」；③ Network 两个请求均 200；④ 骨架不退出，物流入口不可点。 |
| 期望 | 成功 / 失败 / 转换异常三条路径都退出 loading；`escrow` 等可空段为 `null` 时按「无该段」渲染，不展示该区块。 |
| 实际 | `trade` 详情 `escrow` 段显式 `null`，`order/list-data.ts` 的 `toEscrowView` 只判 `undefined` → 读 `null.status` 抛 `TypeError`；异常在 `loadDetail` 成功路径，无 `finally` 收口，`detailState` 永不离开 `loading`。 |
| 证据 | `.tmp/fanout/fix-miniprogram-page-defects/4.2-evidence.md` P-09 节（「入口侧：订单详情面板点「查看详情」后一直停在「加载中」骨架（detail/events 均 200）」）；修复 `order/list-data.ts`（`toEscrowView` / `toSplitView` / `toOrderDetailView` 的 `null` 与 `undefined` 同判）+ `order/list-controller.ts`（`loadDetail` 的 `try/catch/finally`）+ `order/list.vue`（详情空态显式文案），`list-controller.spec.ts` / `list-page.spec.ts` 新增 **6 条**用例；`.tmp/fanout/…/G25.log` §B。 |
| 归属 | **F 前端（已修，本变更 G25）** |
| 状态 | **已修复并转绿**：修复后 H5 复跑面板正常渲染商品 / 买方 / 卖方 / 数量 3 / 金额 ¥38.40 / 费率 1.00% / 状态 / 下单与发货时间 / 分账段 / 时间轴 3 条事件，「查看物流」可点；托管段因 `escrow: null` 不展示。 |

### BUG-021 P-09 物流：空轨迹与 `rider-location` 空数据被渲染成服务错误，无「暂无轨迹」空态

| 项 | 内容 |
|---|---|
| 严重度 | 中（合法空数据被说成故障，用户以为平台坏了且重试无意义） |
| 页面 | P-09 物流 |
| 现象 | 直开 `?orderId=D-123384775489617920`：`track` 200（`points: []`）、`rider-location` 200（`{"code":0,"message":"位置暂不可用","data":null}`），页面内容区却是「服务暂时不可用 / 服务开小差了，请稍后重试」+「请求失败，请稍后重试」，**未出现**「暂无轨迹」，也**未出现**越权文案。 |
| 复现 | ① 直开 `#/pages/logistics/index?orderId=<配送单号>`；② 两个 delivery 请求均 200；③ 页面落通用错误面板；④ 点「重新加载」结果不变。 |
| 期望 | 空轨迹 → 「暂无轨迹」空态；位置不可用 → 「位置暂不可用」（页头 / 地图位）且整页仍 `ready`、继续轮询；只有网络 / 超时 / 5xx 才走错误态 + 重试。 |
| 实际 | `toPositionView(null)` 抛 `TypeError` → `describeRequestError` 折成「请求失败，请稍后重试」→ 整页 error；空轨迹没有任何空态分支。 |
| 证据 | `.tmp/fanout/fix-miniprogram-page-defects/4.2-evidence.md` P-09 节（Network + 页面文案原文）；修复 `logistics/use-logistics.ts`（`markPositionUnavailable()`、`trackPointCount`）、`logistics/logistics-data.ts`（`TRAIL_EMPTY_TITLE = '暂无轨迹'` / 描述）、`logistics/LogisticsView.vue`（空态与位置空态分流），`use-logistics.spec.ts` / `LogisticsView.spec.ts` 新增 **5 条**用例；`.tmp/fanout/…/G25.log` §C。 |
| 归属 | **F 前端（已修，本变更 G25）** |
| 状态 | **已修复并转绿**：修复后 H5 复跑 P-09 为 `ready`：页头与地图位「位置暂不可用」、轨迹区「暂无轨迹 / 该订单暂无历史轨迹点…」+「重新加载」，无错误面板、无「换个筛选条件」。**未验**：有轨迹 / 骑手在途态本轮无真实配送单（只有 2026-12-05 的 fixture 证据）。 |

### BUG-022 P-11 秒杀会场：`GET /prod/seckill/activities` 恒 `504 + 5002`，根因是 PROD→CRED 的 `subjectId` 口径

| 项 | 内容 |
|---|---|
| 严重度 | 高（会场整页不可用；正常态、详情与两步抢购都无法验） |
| 页面 | P-11 秒杀会场 |
| 现象 | 首页「秒杀会场」进入，`GET /api/v1/prod/seckill/activities` 回 `504`（body `{"code":5002,"message":"依赖超时 / 熔断"}`）；等 12 秒点「重新加载」重试一次仍 `504`；「进行中与预告」「活动详情」两块均「服务暂时不可用 / 服务开小差了，请稍后重试」+ 红字「依赖超时 / 熔断」。 |
| 复现 | ① 首页点「秒杀会场」；② Network 该请求 `504`；③ 看 PROD 日志：`获取 CRED 信用分失败 subjectId=s_0001，400 参数格式错误`；④ 12 秒后重试仍 `504`。 |
| 期望 | 会场列表按契约回 `200 + code=0`（活动 + 商品 + 倒计时基准）；信用分读取失败不应把整页打成依赖熔断。 |
| 实际 | PROD 以**供应商号** `s_0001` 调 CRED 信用分，CRED 回 `400 参数格式错误` → PROD 折 `5002` → 网关折 `504`。与 **P-50**（身份头未转发，已落地）不是同一根因，是 `subjectId` 取值口径问题。 |
| 证据 | `.tmp/fanout/fix-miniprogram-page-defects/4.2-evidence.md` P-11 节（两次 `504` + PROD 日志原文）；口径登记 `docs/联调口径/pending.md` **P-65**（待裁决：供应商号是否映射为商户号，或 CRED 是否应接受供应商号）。 |
| 归属 | **B 后端**：原归「未修，另开变更」，现已由 `close-backlog-and-fix-cred-subject-id` 承接并落 fail-closed 降级（状态见下）。真正的权威映射（供应商号 → CRED `merchant_id`）仍需契约 / 数据裁决，另登记 **P-66**。 |
| 状态 | **降级、非修复（2026-12-14，`close-backlog-and-fix-cred-subject-id` 任务 3.2–3.8）**：**不是「已修复」**——真实信用分仍未取到。根因的**失败模式**已被消除：PROD 新增唯一解析点（`CredSubjectResolver` 三态 + `ResolvingCreditReadPort` 装饰器），`s_` 开头的供应商号一律按「未解析」fail-closed 降级为 `creditScore = 0` / `trusted = false` + 含供应商号的 WARN；`CredClient` 的 4xx 分流使 **`400 + 1002` 不再折成 `504 + 5002`**。故「会场整页 `504` 不可用」这一现象在代码层已不成立，页面从「不可用」变为「可用但无信用分」。**权威映射方案**登记为 `docs/联调口径/pending.md` **P-66**（待 CRED 定档）。**真实链路端到端未复验**（本机无 Redis，起不了 PROD 与网关），故 P-11 覆盖表**仍保持「部分」**、本行不写「已验」。 |

## 2. 观察（已确认现象，是否算缺陷待裁决）

### OBS-001 验证码图片不下发（P-40 已知缺口），页面只能占位
- 现象：`GET /acc/captcha?type=IMAGE` 响应只有 `captchaId/type/expireAt`，无 `image`；P-01 显示「验证码图片未随挑战下发，请点「换一张」重试」+「换一张」。
- 判断：**页面处理正确**（有占位、有重试），缺口在后端 P-40；但真实用户因此无法完成登录（本轮靠测试模式取答案）。
- 证据：实测响应键与页面文案；`apps/miniprogram/src/pages/login/index.vue:27-45`。

### OBS-002 网关熔断期的 504 通用态
- 现象：CRED/TRADE 刚起或负载异常时，网关回 `504 + 5002`，P-02 红黑榜卡、P-14 首屏显示「服务暂时不可用 / 依赖超时 / 熔断」；重试后恢复。
- 判断：页面错误态分级正确（区分网络/服务/依赖超时），但 `504` 与真实 5xx 共用一档，用户无法区分「等一会」和「找客服」。是否加一档待裁决。

### OBS-003 店铺名超长时卡片横向溢出（种子数据触发）
- 现象：把 `merchant.name` 写成密文（57 字符无空格）后，P-03 卡片店名宽度 1448px > 卡片 1144px，无截断/换行，出现横向溢出。
- 判断：数据异常触发，**不计入缺陷**；但真实长店名（≤128 字）同样可能撑破卡片，建议补单行省略。证据：`shops/ShopsList.vue`（店名无 `overflow` 约束）。

### OBS-004 同路由不同 query 直开时复用旧状态（未在真实入口复现）
- 现象：先直开 `#/pages/review/index?orderId=120...`（404 态），再直开 `?orderId=O-120...`，页面不重新请求、沿用旧错误态；从 P-13 点「去评价」（`navigateTo`）进入则正常请求 200。
- 判断：直开/同路由替换的框架行为，真实入口不受影响；若后续支持分享链接直达，需要按 query 重新初始化。**未复现为缺陷**。

### OBS-005 消费侧可直接打开经营端证照页（无前端角色守卫）
- 现象：CONSUMER 登录后直开 `#/pages/merchant/ocr/index`，页面完整渲染「证照类型 / 选择证照图片 / 提交 OCR 核验」，未出现无权限态；只有「我的」页入口按角色隐藏。
- 判断：入口 fail-closed 已做到；**页面级授权未做**。若服务端（AICORE）会拒绝消费侧提交，则最多是「看到不可用界面」；若服务端也放行，则是越权。本轮 AICORE 未起、无法验提交，先记观察。
- 证据：实测（2026-12-07）页面文本与控件；`pages/mine/merchant-entry.ts`（入口显隐）与 `pages/merchant/ocr/index.vue`（无角色守卫）。

## 3. 静态疑似（R1 只读对账，未运行时复现；禁止据此下结论）

> 来源：14 页装配层 + 状态机逐页对账（2026-12-07），每条都有 `文件:行`。已在运行时定性的：S-01→BUG-001、S-08→BUG-009、S-09→BUG-008、S-10→BUG-010、S-11→BUG-004、S-12→BUG-005、S-17→BUG-011、S-02→BUG-012、S-03→BUG-013（仅「幂等键」部分成立）、S-07→BUG-014、S-04→BUG-015、S-06→BUG-016、S-05→BUG-017、S-14→BUG-018；S-18 已排除（有筛选时的空态文案「暂无内容 / 换个筛选条件」实际成立，见下表后说明）。静态疑似已全部定性（14 条升级为缺陷、4 条排除），清单见表后说明。

**S-18 已排除（2026-12-07 实测）**：切到「待付款」（0 单）时，空态为「暂无内容 / 换个筛选条件或稍后再试 / 刷新订单」——当前页确实有筛选，文案成立；「暂无内容」偏泛但不误导。未验的是「全部」且 0 单的场景（本账户有 3 单，无法构造），不作为缺陷。

**S-13 不列为缺陷**：助手消息区是 `flex:1` 的普通块，页面本身可滚动；「没有自动滚到最新」是体验建议，spec 未要求自动滚动，且 P-57 未解无法做长对话实测。若要改进，按 UX 建议排期，不占缺陷号。

**S-14 → BUG-018**：固定抢购条缺 `env(safe-area-inset-bottom)`，代码证据确凿但需真机肉眼确认，按「真机项」登记。

**S-15 不列为缺陷**：售罄/关闭/成功路径都调了 `clearPoll()`，轮询确已停；`tickerTimer`（1s interval）只驱动倒计时重渲染，活动关闭后 UI 不再展示倒计时，属于资源清理不彻底而非用户可见缺陷。建议修复时顺手 `clearTicker()`，但不占缺陷号。

**S-16 已排除（按单位换算）**：评分 chip 的尺寸全部用 `rpx`，5 个 chip ≈ 534rpx（750rpx 设计宽的 71%），320px 视口按比例缩放后约 228px，不会溢出；截图里 94px 是 1280 宽下的换算值，不能当窄屏证据。

## 4. 巡页覆盖表（14 页，一页不省）

> 2026-12-07 回写（`fix-miniprogram-page-defects` 任务 4.3）：P-04/07/08/09/10/12 六行按 4.2 逐页复跑（H5 真实浏览器 + 真实网关）升为「已验」——P-08 只到「表单态」、P-04 标注店名密文环境偏差；P-11 保持「部分」并挂新缺陷 BUG-022。行数与列数不变（14 行 / 4 列）。

| 页面 | 本轮结论 | 已验动作 | 未验/原因 |
|---|---|---|---|
| P-01 登录 | **已验（含缺陷）** | 首屏、验证码缺图占位、换一张、错误态、提交成功回落首页、同页 3 次取码 | 软键盘、真机输入；登录失败后的重取（本轮未制造失败） |
| P-02 首页 | **已验（含缺陷）** | 4 快捷入口、商品与秒杀区、账户卡、红黑榜错误态与空态（BUG-011）、商品详情入口（BUG-001） | 断网、慢网 |
| P-03 找好店 | **已验（含缺陷）** | 首屏 1 条、筛选按钮、非法 minScore（BUG-005）、空态未制造 | 加载更多、分页、清空筛选、进店 |
| P-04 一店一档 | **已验（含店名密文环境偏差）** | 红黑榜「验收测试餐饮店 / 红榜 / 92.5 分」行点入 `m_90001`：`GET /cred/redblack` 200、`GET /cred/merchants/{merchantId}` 200、`/price` 200；页面「餐饮 · 信用分 92.5」、证照、投诉率 `2.00%` / 好评率 `97.00%`、处罚与抽检、`未成年人禁购标记：未开启` 全部渲染，无骨架、无承诺行（`commitment: null` 不再崩，BUG-019 已修） | 店名仍为 `k1:` 密文（环境偏差 7，CRED 未解密，端侧不处理）；`archive.inspections` 为 `[""]`；真机未验 |
| P-05 红黑榜 | **已验（含缺陷）** | 首屏 1 条渲染、品类超长（BUG-004）、回车重复请求（BUG-003） | 红/黑切换、主体类型切换、分页、空态 |
| P-06 我的 | **已验（含缺陷）** | 信用分 404 错误态（BUG-007）、记账汇总与「暂无分类合计」、钱包流水「暂无记录 / 2026-12 没有流水」、经营端入口对 CONSUMER 隐藏、月份切换条渲染 | 有数据的信用分/流水、跨月、翻页 |
| P-07 助手 | **已验** | 首页「助手」入口进入：`GET /assist/quick-actions` 200 → 4 张卡「帮我找附近的店 / 我要投诉 / 看看我的信用分 / 扫码验真」；`POST /assist/chat` 200（首条曾 405，同页重发即 200）；页面无「角色不在允许范围内」（P-57 已落地） | 一条 FALLBACK 应答 `reply` 为空、助手气泡无正文（ASSIST 生成侧，未判缺陷）；长对话滚动（S-13）未验 |
| P-08 证照上传 | **已验（表单态）** | 直开 `#/pages/merchant/ocr/index`：页面「证照上传」「AI 只标记，是否采纳由你确认（R-05 / C8）」，三个证照类型按钮（「营业执照」选中）、「选择证照图片」「提交 OCR 核验」、提示「先选择一张证照图片」；提交按钮 `:disabled="!canSubmit"` 初始不可点；无 `/aicore/...` 请求（未提交） | 真实提交受 **M1 图像源替身** 限制（`4003`）未做，「上传 → 轮询 → 采纳」SUCCEEDED 段为夹具验证（P-42 已落地但全链路未通）；端侧无页面级角色守卫（OBS-005）待裁决 |
| P-09 物流 | **已验** | 直开 `#/pages/logistics/index?orderId=D-123384775489617920`（`D-` 前缀配送单号）：`GET /delivery/orders/{orderId}/track` 200（`points: []`）、`/rider-location` 200（`data: null`，「位置暂不可用」）；页面「位置暂不可用」+「暂无轨迹 / 该订单暂无历史轨迹点…」+「重新加载」，无错误态（BUG-021 已修）；入口侧 P-13 详情面板可退出 loading 并按 `deliveryOrderId` 跳转（P-61 已落地） | 有轨迹 / 骑手在途态（3 点与三档 `distanceMeters`）仍只有 2026-12-05 的 fixture 证据，本轮无真实配送单；真机地图层级未验 |
| P-10 商品详情 | **已验** | 直开 `#/pages/item/detail?itemId=item_9001`：`GET /prod/items/{itemId}` 200、`/skus` 200（两张卡「10kg/袋 ¥12.80 库存 0 售罄」「50kg/袋 ¥15.00 库存 120 可售」）、`/reviews` 200（「100% 好评率 / 1 条评价」「用户***02 5 分」，对应 `trev_77001`）；页面「验收测试有机小米」「起售价 ¥12.80」，无「规格信息未就绪」 | 起点入口仍是「商品详情暂未开放」置灰（BUG-001 口径），本轮经直开 URL 取证；购买跳转 / 真机未验 |
| P-11 秒杀 | **部分（BUG-022 / 口径 P-65）** | 首页「秒杀会场」进入：`GET /prod/seckill/activities` 504（body `{"code":5002,"message":"依赖超时 / 熔断"}`），等 12 秒点「重新加载」仍 504；页面「进行中与预告」「活动详情」两块均「服务暂时不可用 / 服务开小差了，请稍后重试」+ 红字「依赖超时 / 熔断」，「收货信息（下单必填）」表单与「立即抢购」「倒计时待同步」可见 | **新缺陷 BUG-022**：PROD 以 `subjectId=s_0001`（供应商号）调 CRED 信用分回 `400 参数格式错误` → PROD 折 `5002` → 网关 `504`，属 PROD→CRED 口径问题（口径 P-65 待裁决，另开变更）。会场正常态 / 详情 / 两步抢购均未验；安全区真机项见 BUG-018 |
| P-12 下单确认 | **已验** | 直开 `#/pages/order/confirm?itemId=item_9001`：`GET /prod/items/{itemId}` 200、`/skus` 200；页面「确认订单」「商品 验收测试有机小米」「规格：50kg/袋」「单价：¥15.00」「计价单位：袋」，收货人 / 联系电话 / 收货地址三项输入齐全（占位「请填写收货人姓名」「请填写 11 位手机号」「请填写详细收货地址」），「金额：商品单价 ¥15.00 / 数量：1 / 订单金额：下单后以服务端订单金额为准」，「模拟支付」+「提交订单」；无「缺少商品参数」、全文无「幂等键」（BUG-008 / BUG-013 已修） | 未点「提交订单」：建单成功 / 支付模拟本轮未复跑（P-59 样本已落地）；真机未验 |
| P-13 我的订单 | **已验（含缺陷）** | 3 单渲染、状态/提示、SHIPPED 的「去评价」不可点、去评价进入 P-14、时间显示样本（07:11，BUG-009） | 状态筛选、分页、取消/确认收货（P-59）、查看详情/物流 |
| P-14 评价 | **已验（含缺陷）** | 表单渲染、评分/内容输入、提交 405（BUG-006）、页内文案 | 成功态（被 405 阻塞）、回显（P-53） |

统计：**已验 13 页**（P-01/02/03/04/05/06/07/08/09/10/12/13/14；其中 P-08 只到「表单态」、P-04 含店名密文环境偏差），**部分 1 页**（P-11，BUG-022），**未验 0 页**。7 行原「部分」中 6 行按 2026-12-07 的 4.2 复跑升为「已验」，P-11 因本轮新暴露的后端口径缺陷（BUG-022）留在「部分」；每行的「未验/原因」列写明仍未验到的那一段，不因升档而删。

## 5. 复跑方式（任何人可照着跑）

```bash
# 1) 依赖（MySQL 3307 / Redis 16379）
#    MySQL: mysqld --datadir=D:\minsheng\.tmp\mysql-data --port=3307
#    Redis: WSL 内 redis-server --port 6380 --bind 0.0.0.0，Windows 侧 node .tmp/mp-audit/redis-bridge.js（127.0.0.1:16379 -> WSL:6380）
node .tmp/mp-audit/redis-bridge.js            # 前台/后台常驻

# 2) 后端（ACC/CRED/PROD/DELIVERY/TRADE/GATEWAY）
bash .tmp/mp-audit/start-all-16379.sh

# 3) 前端（同源代理；.env.local 已指向 http://127.0.0.1:5190/api/v1）
cd apps/miniprogram && VITE_MP_AUDIT_PROXY=true pnpm exec uni --port 5190 --host 127.0.0.1

# 4) 登录（测试模式，token 落 .tmp/mp-audit/token.json）
node .tmp/mp-audit/login.mjs

# 5) 页面走查：浏览器打开 http://127.0.0.1:5190/ ，每页按「入口进入→首屏→主数据四态→主 CTA→边界输入→离开→刷新/深链→视觉」八动作
```

> 以上脚本都在 `.tmp/mp-audit/`（本地取证产物，不入库）。服务启动约 3–8 分钟/个（JVM 冷启动慢），网关熔断期内先等半开或重启网关。

## 6. 回归用例（已固化的部分）

本审计变更只允许加**预期失败**的钉（`it.fails`）：现在红、修复后自动转红提示摘钉，不破坏套件绿灯。已验证可跑：

> **2026-12-07 回写**：下表 12 条钉已由 `fix-miniprogram-page-defects` 任务 5.1 **全部转正**（`it.fails` → `it`）并实跑通过 —— `grep -rn "it.fails(" apps/miniprogram/src` = **0**，全套件 **68 文件 / 828 用例** 通过。表内「对应缺陷」列与用例名保留首轮登记时的原样（个别用例名在转正时补了断言措辞，以 spec 文件为准）。

| 用例 | 位置 | 对应缺陷 | 现状 |
|---|---|---|---|
| `BUG-007:404 + 3006 应落「暂无信用档案」而非服务错误态` | `apps/miniprogram/src/pages/mine/use-mine.spec.ts` | BUG-007 | 已转正为 `it`，通过 |
| `BUG-008:缺 itemId 不出现「换个筛选条件」这类无筛选场景的通用空态文案` | `apps/miniprogram/src/pages/order/confirm-page.spec.ts` | BUG-008 | 已转正为 `it`，通过 |
| `BUG-010:缺 merchantId 不应显示「店不存在」` | `apps/miniprogram/src/pages/shop/detail.spec.ts` | BUG-010 | 已转正为 `it`，通过 |
| `BUG-011:首页红黑榜空态不出现「换个筛选条件」` | `apps/miniprogram/src/pages/home/home-board.spec.ts` | BUG-011 | 已转正为 `it`，通过 |
| `BUG-012:提交成功页不出现「未联调」内部话术` | `apps/miniprogram/src/pages/review/ReviewView.spec.ts` | BUG-012 | 已转正为 `it`，通过 |
| `BUG-013:确认页不向用户展示「幂等键」技术说明` | `apps/miniprogram/src/pages/order/confirm-page.spec.ts` | BUG-013 | 已转正为 `it`，通过 |
| `BUG-014:验证码校验在途时连点只发一次 verify` | `apps/miniprogram/src/pages/login/logic.spec.ts` | BUG-014 | 已转正为 `it`，通过 |
| `BUG-015:加载更多失败保留已加载列表,不把整页置错误态` | `apps/miniprogram/src/pages/shops/shops-page.spec.ts` | BUG-015 | 已转正为 `it`，通过 |
| `BUG-016:切筛选时旧筛选的下一页不得追加进新列表` | `apps/miniprogram/src/pages/order/list-controller.spec.ts` | BUG-016 | 已转正为 `it`，通过 |
| `BUG-017:切月竞态下旧月响应不得覆盖新月份` | `apps/miniprogram/src/pages/mine/use-mine.spec.ts` | BUG-017 | 已转正为 `it`，通过 |
| `BUG-005:非法 minScore 必须就地提示,不能静默丢弃` | `apps/miniprogram/src/pages/shops/shops-page.spec.ts` | BUG-005 | 已转正为 `it`，通过 |
| `BUG-003:回车确认后失焦不得再发一次品类变更` | `apps/miniprogram/src/pages/rankings/RankingsFilters.spec.ts` | BUG-003 | 已转正为 `it`，通过 |

其余 F 类缺陷的钉点与原因：

| 缺陷 | 为什么还不能落钉 | 修复变更里怎么补 |
|---|---|---|
| BUG-002（登录页 3 次取码） | 单测里 `onLoad` 只手动触发一次；重复发生在运行时「守卫 + 页面」两处，组件/控制器层都不经过守卫，复现不了 | 修复后在 H5 手工回归（一次进入只 1 条 `/acc/captcha`），并补一条运行时时序用例。**2026-12-07 已收口**：控制器级单飞用例 `logic.spec.ts:557-559` 已补且通过，H5 手工回归也已完成（业务码 200、只 1 条）——本行不再是缺口 |
| BUG-018（安全区） | `env(safe-area-inset-bottom)` 只在真机/开发者工具 iPhone 机型生效，jsdom 无布局 | 真机验收按手册 §4.4 的手工步骤确认；修复只改 CSS |

## 7. 下一步（不在本文件处理）

> 2026-12-07 更新：下表 P0/P1 的页面项已由 `fix-miniprogram-page-defects` 修完并复跑（逐页结论见 §4，状态见 §1 各条）；**唯一未收口的是 P-11**——新缺陷 BUG-022（PROD→CRED `subjectId` 口径，口径 P-65 待裁决，另开变更）。下表保留首轮排期原样，只加此注。

| 优先级 | 动作 | 承接方式 |
|---|---|---|
| P0 | BUG-001 首页商品详情入口（C：spec 与 design D8 冲突） | 产品裁决：给可信 `itemId` / 入口置灰标注未开放 / 先补列表；再开修复变更 |
| P0 | BUG-006 评价 405 | 后端补 POST 端点；端侧补 405 文案；与 P-59 一起收 |
| P1 | BUG-002 / BUG-003 重复请求 | 前端单飞去重，按上表补钉 |
| P1 | BUG-004 / BUG-005 输入校验 | 端侧 maxlength + 就地提示；服务端补长度校验（契约） |
| P1 | BUG-007 / BUG-008 / BUG-010 / BUG-011 / BUG-012 / BUG-013 / BUG-014 / BUG-015 / BUG-016 / BUG-017 错误态、文案与竞态（均已钉） | 按 `it.fails` 钉转绿；修完去掉 `.fails` |
| P1 | BUG-009 时间口径 | 先裁决 UTC/本地，再抽 `formatDateTime` 统一四页 |
| P1 | P-04/P-09/P-10/P-11/P-12 部分页 | 先解 P-42/50/52/53/59/61/62 与 PROD/DELIVERY 数据，再按本手册复跑 |
| P2 | BUG-018（安全区） | 真机验收时确认并补 `env(safe-area-inset-bottom)` |
