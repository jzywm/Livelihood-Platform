# 小程序端「页面 × 交互项 × 接口」静态清单（PRD34 R3 / 任务 4.1）

> 本文件由 `node scripts/extract-miniprogram-inventory.mjs` 根据当前源码自动生成，**请勿手工修改**。
> 口径：路由取自 `apps/miniprogram/src/pages.json`；接口取自页面源码对 `src/request` 统一出口的实际调用点与 `@minsheng/api-client` 端点函数调用点；
> 交互项取自 Vue 模板事件、小程序/组件生命周期与组件回调的静态调用图。调用图无法归属时如实列为「模块函数 …（未匹配到模板/生命周期入口）」。
> 实测结果列留待全流程验收填写；「预期业务分支」列只标注页面源码显式处理的预期 4xx 业务分支。

## 一、计数总览（脚本终端计数与本表一致）

- 路由：**15** 条（`pages.json` 的 `pages` 数组）
- 页面调用点条目：**43**
- 全局/会话层调用点条目：**1**
- **合计：44**

| 页面 | 标题 | 路由 | 调用点条目 | 交互项入口数 |
|---|---|---|---:|---:|
| 首页 | 首页 | `pages/home/index` | 3 | 17 |
| 找好店 | 找好店 | `pages/shops/index` | 1 | 12 |
| 红黑榜 | 红黑榜 | `pages/rankings/index` | 1 | 15 |
| 我的 | 我的 | `pages/mine/index` | 3 | 9 |
| 登录 | 登录 | `pages/login/index` | 3 | 5 |
| 一店一档 | 一店一档 | `pages/shop/detail` | 2 | 10 |
| 助手 | 助手 | `pages/assistant/index` | 4 | 8 |
| 证照上传 | 证照上传 | `pages/merchant/ocr/index` | 5 | 13 |
| 实时物流 | 实时物流 | `pages/logistics/index` | 2 | 8 |
| 商品详情 | 商品详情 | `pages/item/detail` | 3 | 16 |
| 秒杀会场 | 秒杀会场 | `pages/seckill/index` | 4 | 16 |
| 下单确认 | 下单确认 | `pages/order/confirm` | 5 | 11 |
| 我的订单 | 我的订单 | `pages/order/list` | 5 | 12 |
| 评价 | 评价 | `pages/review/index` | 2 | 7 |
| 数据区四态示例 | 数据区四态示例 | `pages/dev/states/index` | 0 | 6 |
| 全局/会话层 | 会话令牌换发 | （非页面） | 1 | 1 |
| **合计** |  |  | **44** |  |

## 二、逐页清单（页面 × 交互项 × 接口）

### 1. 首页（`/pages/home/index`）

- 条目数：**3**；交互入口：**17**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 模块函数 fetchAccountSummary（未匹配到模板/生命周期入口） | GET | `/acc/me` | `apps/miniprogram/src/pages/home/home-data.ts:207` · `request(ACCOUNT_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 2 | 模块函数 fetchRedBlackSummary（未匹配到模板/生命周期入口） | GET | `/cred/redblack` | `apps/miniprogram/src/pages/home/home-data.ts:217` · `request(RED_BLACK_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 3 | 模块函数 fetchRecommendResult（未匹配到模板/生命周期入口） | POST | `/assist/recommend` | `apps/miniprogram/src/pages/home/home-data.ts:264` · `request(RECOMMEND_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |

### 2. 找好店（`/pages/shops/index`）

- 条目数：**1**；交互入口：**12**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 按钮「筛选」 @click→handleApply；组件回调 on-empty-action（<ShopsList>）→handleClearFilters；组件回调 on-retry（<ShopsList>）→retry；组件回调 on-load-more（<ShopsList>）→loadMore；组件回调 on-retry-load-more（<ShopsList>）→retryLoadMore；页面挂载（onMounted） | GET | `/cred/merchants` | `apps/miniprogram/src/pages/shops/merchants.ts:35` · `request('/cred/merchants')` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |

### 3. 红黑榜（`/pages/rankings/index`）

- 条目数：**1**；交互入口：**15**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 按钮「{{option.label}}」 @click→selectSubjectType；组件<RankingsFilters> @select-list-type→onSelectListType；组件<RankingsFilters> @select-type→onSelectType；组件<RankingsFilters> @change-category→onChangeCategory；组件回调 on-empty-action（<DataState>）→emptyAction；组件回调 on-retry（<DataState>）→retry；按钮「上一页」 @click→goToPage；按钮「下一页」 @click→goToPage；页面加载（onLoad） | GET | `/cred/redblack` | `apps/miniprogram/src/pages/rankings/data.ts:28` · `request('/cred/redblack')` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |

### 4. 我的（`/pages/mine/index`）

- 条目数：**3**；交互入口：**9**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 组件回调 on-retry（<DataState>）→reloadScore；页面挂载（onMounted） | GET | `/cred/score/mine` | `apps/miniprogram/src/pages/mine/mine-data.ts:302` · `resolveRequest(deps)(SCORE_MINE_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败）；404 + 3006：账户尚无信用档案（use-mine.ts 合法空态） | 受限 |
| 2 | 组件回调 on-retry（<DataState>）→reloadSummary；页面挂载（onMounted） | GET | `/acc/wallet/summary` | `apps/miniprogram/src/pages/mine/mine-data.ts:308` · `resolveRequest(deps)(WALLET_SUMMARY_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 3 | 元素<view>「{{option.label}}」 @click→selectMonth；组件回调 on-empty-action（<DataState>）→reloadFlows；组件回调 on-retry（<DataState>）→reloadFlows；按钮「{{controller.flows.loadingMore ? '加载中…' 」 @click→loadMore；页面挂载（onMounted） | GET | `/acc/wallet/flows` | `apps/miniprogram/src/pages/mine/mine-data.ts:324` · `resolveRequest(deps)(WALLET_FLOWS_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |

### 5. 登录（`/pages/login/index`）

- 条目数：**3**；交互入口：**5**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 组件回调 on-retry（<DataState>）→onRefresh；按钮「换一张」 @click→onRefresh；按钮「{{primaryText}}」 @click→onPrimary；页面加载（onLoad） | GET | `/acc/captcha` | `apps/miniprogram/src/pages/login/logic.ts:165` · `request(CAPTCHA_PATH)` | — | 通过 |
| 2 | 按钮「{{primaryText}}」 @click→onPrimary | POST | `/acc/captcha/verify` | `apps/miniprogram/src/pages/login/logic.ts:167` · `request(CAPTCHA_VERIFY_PATH)` | — | 通过 |
| 3 | 按钮「{{primaryText}}」 @click→onPrimary | POST | `/acc/auth/miniprogram/login` | `apps/miniprogram/src/pages/login/logic.ts:169` · `request(LOGIN_PATH)` | 401 + 2001：票据无效/已消费（login/logic.ts 显式处理，回退重新取码） | 受限 |

### 6. 一店一档（`/pages/shop/detail`）

- 条目数：**2**；交互入口：**10**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 组件<ShopDetailBody> @retry-main→retryMain | GET | `/cred/merchants/{merchantId}` | `apps/miniprogram/src/pages/shop/detail.ts:175` · `cred.getMerchants` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败）；404 + 3006：店铺不存在/无公示档案（shop/detail.ts 专用「店不存在」态） | 通过 |
| 2 | 组件<ShopDetailBody> @retry-main→retryMain；组件<ShopDetailBody> @retry-price→retryPrice | GET | `/cred/merchants/{merchantId}/price` | `apps/miniprogram/src/pages/shop/detail.ts:179` · `cred.getMerchantsPrice` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |

### 7. 助手（`/pages/assistant/index`）

- 条目数：**4**；交互入口：**8**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 模块函数 requestChat（未匹配到模板/生命周期入口） | POST | `/assist/chat` | `apps/miniprogram/src/pages/assistant/assistant-chat.ts:74` · `request('/assist/chat')` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 2 | 按钮「{{action.title}}」 @click→handleAction | POST | `/assist/navigate` | `apps/miniprogram/src/pages/assistant/navigation-deps.ts:19` · `request('/assist/navigate')` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 未通过 |
| 3 | 模块函数 requestQuickActions（未匹配到模板/生命周期入口） | GET | `/assist/quick-actions` | `apps/miniprogram/src/pages/assistant/quick-actions.ts:43` · `request(QUICK_ACTIONS_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 4 | 模块函数 requestRecommend（未匹配到模板/生命周期入口） | POST | `/assist/recommend` | `apps/miniprogram/src/pages/assistant/recommend.ts:52` · `request(RECOMMEND_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |

### 8. 证照上传（`/pages/merchant/ocr/index`）

- 条目数：**5**；交互入口：**13**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 按钮「{{imageName === '' ? '选择证照图片' : imageNam」 @click→chooseImage | POST | `/aicore/ocr/uploads` | `apps/miniprogram/src/pages/merchant/ocr/ocr-data.ts:224` · `resolveRequest(deps)(OCR_UPLOAD_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 2 | 组件<OcrResultView> @adopt→adopt；组件<OcrResultView> @confirm→confirm | POST | `/aicore/ocr/tasks/{taskId}/adopt` | `apps/miniprogram/src/pages/merchant/ocr/ocr-data.ts:247` · `resolveRequest(deps)(ocrAdoptPath(taskId))` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 3 | 按钮「提交 OCR 核验」 @click→submit；组件回调 on-retry（<DataState>）→retry | POST | `/aicore/ocr` | `apps/miniprogram/src/pages/merchant/ocr/ocr-data.ts:301` · `resolveRequest(deps)(OCR_SUBMIT_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 4 | 按钮「提交 OCR 核验」 @click→submit；组件回调 on-retry（<DataState>）→retry；页面加载（onLoad） | GET | `/aicore/tasks/{taskId}` | `apps/miniprogram/src/pages/merchant/ocr/ocr-data.ts:307` · `resolveRequest(deps)(ocrTaskPath(taskId))` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 5 | 组件<OcrResultView> @submit-corrections→submitCorrections | POST | `/aicore/ocr/tasks/{taskId}/corrections` | `apps/miniprogram/src/pages/merchant/ocr/ocr-data.ts:322` · `resolveRequest(deps)(ocrCorrectionsPath(taskId))` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |

### 9. 实时物流（`/pages/logistics/index`）

- 条目数：**2**；交互入口：**8**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 组件回调 on-retry（<DataState>）→retry；组件回调 on-empty-action（<DataState>）→retry；页面加载（onLoad） | GET | `/delivery/orders/{orderId}/rider-location` | `apps/miniprogram/src/pages/logistics/logistics-data.ts:307` · `delivery.getOrdersRiderLocation` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败）；422 + 3007：非配送中位置不可见（use-logistics.ts 终止轮询） | 受限 |
| 2 | 组件回调 on-retry（<DataState>）→retry；组件回调 on-empty-action（<DataState>）→retry；页面加载（onLoad） | GET | `/delivery/orders/{orderId}/track` | `apps/miniprogram/src/pages/logistics/logistics-data.ts:318` · `delivery.getOrdersTrack` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |

### 10. 商品详情（`/pages/item/detail`）

- 条目数：**3**；交互入口：**16**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 组件<DetailBody> @retry-main→retryMain；页面加载（onLoad） | GET | `/prod/items/{itemId}` | `apps/miniprogram/src/pages/item/data.ts:45` · `prod.getItems` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 2 | 组件<DetailBody> @retry-sku→retrySku；页面加载（onLoad） | GET | `/prod/items/{itemId}/skus` | `apps/miniprogram/src/pages/item/data.ts:49` · `prod.getItemsSkus` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 3 | 组件<DetailBody> @retry-reviews→retryReviews；页面加载（onLoad） | GET | `/prod/items/{itemId}/reviews` | `apps/miniprogram/src/pages/item/data.ts:53` · `prod.getItemsReviews` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |

### 11. 秒杀会场（`/pages/seckill/index`）

- 条目数：**4**；交互入口：**16**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 组件<SeckillBody> @retry-list→retryList；页面加载（onLoad）；组件回调 on-empty-action（<DataState>）→retryList；组件回调 on-retry（<DataState>）→retryList | GET | `/prod/seckill/activities` | `apps/miniprogram/src/pages/seckill/data.ts:74` · `prod.listSeckillActivities` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 2 | 组件<SeckillBody> @retry-list→retryList；组件<SeckillBody> @retry-detail→retryDetail；组件<SeckillBody> @select-activity→selectActivity；页面加载（onLoad）；组件回调 on-empty-action（<DataState>）→retryList；组件回调 on-retry（<DataState>）→retryList；按钮「{{card.name}} {{card.statusText}} {{card」 @click→selectActivity；组件回调 on-empty-action（<DataState>）→retryDetail；组件回调 on-retry（<DataState>）→retryDetail | GET | `/prod/seckill/activities/{actId}` | `apps/miniprogram/src/pages/seckill/data.ts:78` · `prod.getSeckillActivities` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 3 | 组件<SeckillBody> @purchase→purchase | POST | `/prod/seckill/activities/{actId}/order` | `apps/miniprogram/src/pages/seckill/data.ts:82` · `prod.createSeckillActivitiesOrder` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败）；业务码 3007：售罄/未开始/超限购（use-seckill.ts 落「不可再抢」） | 受限 |
| 4 | 组件<SeckillBody> @purchase→purchase | POST | `/trade/orders` | `apps/miniprogram/src/pages/seckill/data.ts:86` · `trade.createOrders` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |

### 12. 下单确认（`/pages/order/confirm`）

- 条目数：**5**；交互入口：**11**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 组件回调 on-retry（<DataState>）→reload；页面加载（onLoad） | GET | `/prod/items/{itemId}` | `apps/miniprogram/src/pages/order/confirm-data.ts:57` · `prod.getItems` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 2 | 组件回调 on-retry（<DataState>）→reload；页面加载（onLoad） | GET | `/prod/items/{itemId}/skus` | `apps/miniprogram/src/pages/order/confirm-data.ts:61` · `prod.getItemsSkus` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 3 | 按钮「{{model.submittingLabel}}」 @click→submit | POST | `/trade/orders` | `apps/miniprogram/src/pages/order/confirm-data.ts:71` · `trade.createOrders` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 4 | 按钮「重新读取订单金额」 @click→retryOrder；按钮「{{model.submittingLabel}}」 @click→submit | GET | `/trade/orders/{orderId}` | `apps/miniprogram/src/pages/order/confirm-data.ts:75` · `trade.getOrders` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 5 | 按钮「{{model.payLabel}}」 @click→pay | POST | `/trade/orders/{orderId}/pay` | `apps/miniprogram/src/pages/order/confirm-data.ts:79` · `trade.createOrdersPay` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |

### 13. 我的订单（`/pages/order/list`）

- 条目数：**5**；交互入口：**12**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 元素<view>「{{filter.label}}」 @click→onSelectStatus；组件回调 on-empty-action（<DataState>）→onReload；组件回调 on-retry（<DataState>）→onReload；按钮「{{loadingMore ? '加载中…' : '加载更多'}}」 @click→onLoadMore；页面加载（onLoad） | GET | `/trade/orders` | `apps/miniprogram/src/pages/order/list-controller.ts:114` · `requestImpl(ORDER_LIST_PATH)` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 2 | 按钮「{{detailOrderId === row.orderId ? '收起详情'」 @click→onToggleDetail；组件回调 on-empty-action（<DataState>）→onRetryDetail；组件回调 on-retry（<DataState>）→onRetryDetail；按钮「{{detail.actions.logistics.label}}」 @click→onOpenLogistics | GET | `/trade/orders/{orderId}` | `apps/miniprogram/src/pages/order/list-controller.ts:116` · `requestImpl(orderDetailPath(orderId))` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 3 | 按钮「{{row.actions.cancel.label}}」 @click→onCancel；按钮「{{row.actions.accept.label}}」 @click→onAccept；按钮「{{detailOrderId === row.orderId ? '收起详情'」 @click→onToggleDetail；组件回调 on-empty-action（<DataState>）→onRetryDetail；组件回调 on-retry（<DataState>）→onRetryDetail | GET | `/trade/orders/{orderId}/events` | `apps/miniprogram/src/pages/order/list-controller.ts:118` · `requestImpl(orderEventsPath(orderId))` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 4 | 按钮「{{row.actions.cancel.label}}」 @click→onCancel | POST | `/trade/orders/{orderId}/cancel` | `apps/miniprogram/src/pages/order/list-controller.ts:120` · `requestImpl(orderCancelPath(orderId))` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |
| 5 | 按钮「{{row.actions.accept.label}}」 @click→onAccept | POST | `/trade/orders/{orderId}/accept` | `apps/miniprogram/src/pages/order/list-controller.ts:122` · `requestImpl(orderAcceptPath(orderId))` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败）；业务码 3007：非待验收状态（list-data.ts 引契约默认口径） | 受限 |

### 14. 评价（`/pages/review/index`）

- 条目数：**2**；交互入口：**7**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 组件回调 on-retry（<DataState>）→retry；页面加载（onLoad） | GET | `/trade/orders/{orderId}` | `apps/miniprogram/src/pages/review/use-review.ts:269` · `resolveRequest(buildOrderDetailPath(orderId))` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 通过 |
| 2 | 按钮「提交评价」 @click→onSubmit | POST | `/trade/orders/{orderId}/review` | `apps/miniprogram/src/pages/review/use-review.ts:377` · `resolveRequest(buildReviewSubmitPath(orderId))` | 401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败） | 受限 |

### 15. 数据区四态示例（`/pages/dev/states/index`）

- 条目数：**0**；交互入口：**6**
- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。

本页无 `src/request` / `@minsheng/api-client` 调用点（纯本地交互或仅导航）。

## 三、全局/会话层调用点（非页面交互，单列）

| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |
|---:|---|---|---|---|---|---|
| 1 | 全局/会话层（模块函数 createRefreshAccessToken，非页面模板交互） | POST | `/acc/auth/miniprogram/refresh` | `apps/miniprogram/src/session/index.ts:270` · `options.request(MINIPROGRAM_REFRESH_PATH)` | — | 通过 |

## 四、`perf/COVERAGE.md` 中 aicore 5 条未覆盖接口对照

> 只读对照，不修改 `perf/COVERAGE.md` 与任何测试夹具。

| # | 方法 | 接口 | COVERAGE 状态 | 是否进入本清单 | 说明 |
|---:|---|---|---|---|---|
| 24 | POST | `/aicore/ocr/tasks/{taskId}/corrections` | **未覆盖**（路径参数 {taskId}；已发 1 次，404 记未覆盖） | 是（1 条：pages/merchant/ocr/index） | 小程序页面实际调用点已列入本清单；压测覆盖状态仍以 `perf/COVERAGE.md` 为准。 |
| 25 | POST | `/aicore/ocr/tasks/{taskId}/adopt` | **未覆盖**（路径参数 {taskId}；已发 1 次，404 记未覆盖） | 是（1 条：pages/merchant/ocr/index） | 小程序页面实际调用点已列入本清单；压测覆盖状态仍以 `perf/COVERAGE.md` 为准。 |
| 26 | GET | `/aicore/tasks/{taskId}` | **未覆盖**（路径参数 {taskId}；已发 1 次，404 记未覆盖） | 是（1 条：pages/merchant/ocr/index） | 小程序页面实际调用点已列入本清单；压测覆盖状态仍以 `perf/COVERAGE.md` 为准。 |
| 29 | GET | `/aicore/vision/reviews/{reviewId}` | **未覆盖**（路径参数 {reviewId}；已发 1 次，404 记未覆盖） | 否 | 小程序页面无调用点（视觉审核工作台等非小程序端功能），不在本清单范围。 |
| 30 | POST | `/aicore/vision/reviews/{reviewId}/verdict` | **未覆盖**（路径参数 {reviewId}；已发 1 次，404 记未覆盖） | 否 | 小程序页面无调用点（视觉审核工作台等非小程序端功能），不在本清单范围。 |

## 五、未纳入项及原因

1. **未注册页面**：`apps/miniprogram/src/pages/index/index.vue` 不在 `pages.json` 的 15 条路由中，未计入清单。
2. **测试文件**：`*.spec.ts`、`*.test.ts`、`test-fixtures.ts` 为单测/夹具文件，不是运行期调用点，已排除。
3. **文件直传与本地选图**：`apps/miniprogram/src/pages/merchant/ocr/ocr-data.ts:181` 使用 `uni.uploadFile` 直传签发上传地址（动态 URL，不是 `src/request` 调用点）；`apps/miniprogram/src/pages/merchant/ocr/ocr-data.ts:153` 使用 `uni.chooseImage`（本地能力，无接口）。
4. **请求层内部实现**：`apps/miniprogram/src/request/index.ts` 对 `apiRequest` 的包装、`src/request/transport.ts` 对 `uni.request` 的适配是统一出口自身实现，不是页面调用点，未计入。
5. **未调用端点**：`@minsheng/api-client` 中未被小程序页面调用的端点（如 `aicore` 视觉审核工作台相关接口）不是实际调用点，未计入；`perf/COVERAGE.md` 中的 5 条 aicore 未覆盖接口对照见第四节。
6. **组件内部 emit**：仅触发页面跳转/本地状态、不调用接口的 `emit` 不计为接口条目；其对应的父组件事件若触发接口，已按父组件交互项列出。

## 六、生成与校验命令

```bash
node scripts/extract-miniprogram-inventory.mjs
npx --no-install openspec validate add-handover-package-and-perf-dashboard --strict
```

> 生成脚本自检：路由 15 / 页面条目 43 / 全局条目 1 / 合计 44；脚本终端计数与本文件数据行数一致。
