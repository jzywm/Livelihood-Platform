# 全接口冒烟覆盖表（perf/COVERAGE.md）

> 产物：`node perf/scripts/generate-smoke.mjs` 生成；口径：design D10 / tasks 4.4。
> 断言口径：严格项断言 **非 5xx 且非 404**；需 fixture 项仍各发 1 次，404 记为「未覆盖」不记为通过。
> 生成时间：2026-12-05T01:52:09.476Z；解析器：yaml@1.10.3。

## 1. 总数与差异说明（142 → 144）

- 实时解析 operation 总数：**144**；已覆盖（严格）：**83**；未覆盖（缺 fixture）：**61**。
- 任务原文 142 = 8 个业务服务之和（不含 gateway 运维接口）：142。
- 当前实测 144 = 142（8 业务服务） + 2（gateway 运维接口）= 142 + 2。
- 多出的 2 个 operation（gateway，均为运维接口，非业务契约）：
  - `GET /gateway/health`（operationId: `gatewayHealth`）
  - `GET /gateway/routes`（operationId: `gatewayRoutes`）
- 差异原因：任务原文的「9 个服务共 142」把 gateway 计入了服务数，但 142 实际是 8 个业务服务的 operation 之和；
  gateway 的 2 个运维 operation（health / routes）应显式补入，故为 144。不硬编码 142，以脚本实时解析为准。

## 2. 按服务统计

| 服务 | operation 数 | 已覆盖（严格） | 未覆盖（fixture） |
|---|---:|---:|---:|
| acc（ACC 账户） | 21 | 18 | 3 |
| aicore（AICORE AI 核心） | 13 | 8 | 5 |
| assist（ASSIST 助手） | 8 | 8 | 0 |
| cred（CRED 信用） | 14 | 6 | 8 |
| delivery（DELIVERY 配送） | 38 | 16 | 22 |
| gateway（GATEWAY 网关） | 2 | 2 | 0 |
| prod（PROD 商品） | 18 | 10 | 8 |
| profile（PROFILE 画像） | 11 | 10 | 1 |
| trade（TRADE 交易） | 19 | 5 | 14 |
| **合计** | **144** | **83** | **61** |

## 3. 逐 operation 覆盖明细

| # | 服务 | 方法 | 路径 | operationId | 分类 | 覆盖状态 | 原因 / 断言 |
|---:|---|---|---|---|---|---|---|
| 1 | acc | GET | `/acc/captcha` | `get__acc_captcha` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 2 | acc | POST | `/acc/captcha/verify` | `post__acc_captcha_verify` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 3 | acc | POST | `/acc/register` | `post__acc_register` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 4 | acc | GET | `/acc/realname/status` | `get__acc_realname_status` | 需 fixture | **未覆盖** | 必填查询参数 bizId；已发 1 次，404 记未覆盖 |
| 5 | acc | POST | `/acc/realname/nfc` | `post__acc_realname_nfc` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 6 | acc | POST | `/acc/auth/login` | `post__acc_auth_login` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 7 | acc | POST | `/acc/auth/refresh` | `post__acc_auth_refresh` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 8 | acc | POST | `/acc/auth/logout` | `post__acc_auth_logout` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 9 | acc | POST | `/acc/auth/miniprogram/login` | `post__acc_auth_miniprogram_login` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 10 | acc | POST | `/acc/auth/miniprogram/refresh` | `post__acc_auth_miniprogram_refresh` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 11 | acc | GET | `/acc/me` | `get__acc_me` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 12 | acc | GET | `/acc/wallet/flows` | `get__acc_wallet_flows` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 13 | acc | GET | `/acc/wallet/summary` | `get__acc_wallet_summary` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 14 | acc | GET | `/acc/wallet/flows/export` | `get__acc_wallet_flows_export` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 15 | acc | POST | `/acc/wallet/bind` | `post__acc_wallet_bind` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 16 | acc | GET | `/acc/wallet/bindings` | `get__acc_wallet_bindings` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 17 | acc | PUT | `/acc/wallet/bindings/{bindingId}` | `put__acc_wallet_bindings_bindingId_` | 需 fixture | **未覆盖** | 路径参数 {bindingId}；已发 1 次，404 记未覆盖 |
| 18 | acc | DELETE | `/acc/wallet/bindings/{bindingId}` | `delete__acc_wallet_bindings_bindingId_` | 需 fixture | **未覆盖** | 路径参数 {bindingId}；已发 1 次，404 记未覆盖 |
| 19 | acc | GET | `/acc/funds/audit` | `get__acc_funds_audit` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 20 | acc | POST | `/acc/funds/reconcile` | `post__acc_funds_reconcile` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 21 | acc | POST | `/acc/account/close` | `post__acc_account_close` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 22 | aicore | POST | `/aicore/ocr` | `post__aicore_ocr` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 23 | aicore | POST | `/aicore/ocr/uploads` | `post__aicore_ocr_uploads` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 24 | aicore | POST | `/aicore/ocr/tasks/{taskId}/corrections` | `post__aicore_ocr_tasks_taskId_corrections` | 需 fixture | **未覆盖** | 路径参数 {taskId}；已发 1 次，404 记未覆盖 |
| 25 | aicore | POST | `/aicore/ocr/tasks/{taskId}/adopt` | `post__aicore_ocr_tasks_taskId_adopt` | 需 fixture | **未覆盖** | 路径参数 {taskId}；已发 1 次，404 记未覆盖 |
| 26 | aicore | GET | `/aicore/tasks/{taskId}` | `get__aicore_tasks_taskId_` | 需 fixture | **未覆盖** | 路径参数 {taskId}；已发 1 次，404 记未覆盖 |
| 27 | aicore | GET | `/aicore/vision/reviews` | `get__aicore_vision_reviews` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 28 | aicore | POST | `/aicore/vision/reviews` | `post__aicore_vision_reviews` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 29 | aicore | GET | `/aicore/vision/reviews/{reviewId}` | `get__aicore_vision_reviews_reviewId_` | 需 fixture | **未覆盖** | 路径参数 {reviewId}；已发 1 次，404 记未覆盖 |
| 30 | aicore | POST | `/aicore/vision/reviews/{reviewId}/verdict` | `post__aicore_vision_reviews_reviewId_verdict` | 需 fixture | **未覆盖** | 路径参数 {reviewId}；已发 1 次，404 记未覆盖 |
| 31 | aicore | POST | `/aicore/vision/qa` | `post__aicore_vision_qa` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 32 | aicore | GET | `/aicore/kitchen/anomalies` | `get__aicore_kitchen_anomalies` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 33 | aicore | GET | `/aicore/risk/merchants` | `get__aicore_risk_merchants` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 34 | aicore | POST | `/aicore/risk/predict` | `post__aicore_risk_predict` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 35 | assist | POST | `/assist/chat` | `post__assist_chat` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 36 | assist | DELETE | `/assist/session` | `delete__assist_session` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 37 | assist | POST | `/assist/navigate` | `post__assist_navigate` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 38 | assist | POST | `/assist/recommend` | `post__assist_recommend` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 39 | assist | POST | `/assist/guide` | `post__assist_guide` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 40 | assist | POST | `/assist/operate` | `post__assist_operate` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 41 | assist | GET | `/assist/quick-actions` | `get__assist_quick_actions` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 42 | assist | POST | `/assist/feedback` | `post__assist_feedback` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 43 | cred | POST | `/cred/merchant` | `post__cred_merchant` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 44 | cred | GET | `/cred/merchants` | `get__cred_merchants` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 45 | cred | GET | `/cred/merchants/audit` | `get__cred_merchants_audit` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 46 | cred | GET | `/cred/merchants/{merchantId}` | `get__cred_merchants_merchantId_` | 需 fixture | **未覆盖** | 路径参数 {merchantId}；已发 1 次，404 记未覆盖 |
| 47 | cred | PUT | `/cred/merchants/{merchantId}` | `put__cred_merchants_merchantId_` | 需 fixture | **未覆盖** | 路径参数 {merchantId}；已发 1 次，404 记未覆盖 |
| 48 | cred | GET | `/cred/merchants/{merchantId}/price` | `get__cred_merchants_merchantId_price` | 需 fixture | **未覆盖** | 路径参数 {merchantId}；已发 1 次，404 记未覆盖 |
| 49 | cred | PUT | `/cred/merchants/{merchantId}/price` | `put__cred_merchants_merchantId_price` | 需 fixture | **未覆盖** | 路径参数 {merchantId}；已发 1 次，404 记未覆盖 |
| 50 | cred | PUT | `/cred/merchants/{merchantId}/commitment` | `put__cred_merchants_merchantId_commitment` | 需 fixture | **未覆盖** | 路径参数 {merchantId}；已发 1 次，404 记未覆盖 |
| 51 | cred | PUT | `/cred/merchants/{merchantId}/age-gate` | `put__cred_merchants_merchantId_age_gate` | 需 fixture | **未覆盖** | 路径参数 {merchantId}；已发 1 次，404 记未覆盖 |
| 52 | cred | POST | `/cred/persons` | `post__cred_persons` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 53 | cred | GET | `/cred/persons/{personId}` | `get__cred_persons_personId_` | 需 fixture | **未覆盖** | 路径参数 {personId}；已发 1 次，404 记未覆盖 |
| 54 | cred | GET | `/cred/scores/{subjectId}` | `get__cred_scores_subjectId_` | 需 fixture | **未覆盖** | 路径参数 {subjectId}；已发 1 次，404 记未覆盖 |
| 55 | cred | GET | `/cred/score/mine` | `get__cred_score_mine` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 56 | cred | GET | `/cred/redblack` | `get__cred_redblack` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 57 | delivery | POST | `/delivery/quote` | `post__delivery_quote` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 58 | delivery | GET | `/delivery/orders` | `get__delivery_orders` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 59 | delivery | POST | `/delivery/orders` | `post__delivery_orders` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 60 | delivery | GET | `/delivery/orders/{orderId}` | `get__delivery_orders_orderId_` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 61 | delivery | GET | `/delivery/orders/{orderId}/track` | `get__delivery_orders_orderId_track` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 62 | delivery | GET | `/delivery/orders/{orderId}/rider-location` | `get__delivery_orders_orderId_rider_location` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 63 | delivery | POST | `/delivery/orders/{orderId}/urge` | `post__delivery_orders_orderId_urge` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 64 | delivery | POST | `/delivery/orders/{orderId}/confirm` | `post__delivery_orders_orderId_confirm` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 65 | delivery | GET | `/delivery/orders/{orderId}/refund` | `get__delivery_orders_orderId_refund` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 66 | delivery | GET | `/delivery/orders/merchant` | `get__delivery_orders_merchant` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 67 | delivery | POST | `/delivery/orders/{orderId}/accept` | `post__delivery_orders_orderId_accept` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 68 | delivery | POST | `/delivery/orders/{orderId}/reject` | `post__delivery_orders_orderId_reject` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 69 | delivery | POST | `/delivery/orders/{orderId}/progress` | `post__delivery_orders_orderId_progress` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 70 | delivery | POST | `/delivery/orders/{orderId}/transfer` | `post__delivery_orders_orderId_transfer` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 71 | delivery | GET | `/delivery/rider/tasks` | `get__delivery_rider_tasks` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 72 | delivery | POST | `/delivery/rider/tasks/{orderId}/accept` | `post__delivery_rider_tasks_orderId_accept` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 73 | delivery | GET | `/delivery/rider/orders/{orderId}` | `get__delivery_rider_orders_orderId_` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 74 | delivery | POST | `/delivery/rider/orders/{orderId}/status` | `post__delivery_rider_orders_orderId_status` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 75 | delivery | POST | `/delivery/rider/location` | `post__delivery_rider_location` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 76 | delivery | PUT | `/delivery/rider/online-status` | `put__delivery_rider_online_status` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 77 | delivery | GET | `/delivery/rider/profile` | `get__delivery_rider_profile` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 78 | delivery | PUT | `/delivery/rider/profile` | `put__delivery_rider_profile` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 79 | delivery | GET | `/delivery/ops/overview` | `get__delivery_ops_overview` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 80 | delivery | GET | `/delivery/ops/orders` | `get__delivery_ops_orders` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 81 | delivery | POST | `/delivery/ops/orders/{orderId}/assign` | `post__delivery_ops_orders_orderId_assign` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 82 | delivery | POST | `/delivery/ops/orders/{orderId}/reassign` | `post__delivery_ops_orders_orderId_reassign` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 83 | delivery | POST | `/delivery/ops/orders/{orderId}/cancel` | `post__delivery_ops_orders_orderId_cancel` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 84 | delivery | POST | `/delivery/ops/orders/{orderId}/restore` | `post__delivery_ops_orders_orderId_restore` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 85 | delivery | GET | `/delivery/ops/alerts` | `get__delivery_ops_alerts` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 86 | delivery | POST | `/delivery/ops/alerts/{alertId}/resolve` | `post__delivery_ops_alerts_alertId_resolve` | 需 fixture | **未覆盖** | 路径参数 {alertId}；已发 1 次，404 记未覆盖 |
| 87 | delivery | GET | `/delivery/ops/riders` | `get__delivery_ops_riders` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 88 | delivery | POST | `/delivery/ops/riders` | `post__delivery_ops_riders` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 89 | delivery | GET | `/delivery/ops/riders/candidates` | `get__delivery_ops_riders_candidates` | 需 fixture | **未覆盖** | 必填查询参数 orderId；已发 1 次，404 记未覆盖 |
| 90 | delivery | GET | `/delivery/ops/riders/{riderId}` | `get__delivery_ops_riders_riderId_` | 需 fixture | **未覆盖** | 路径参数 {riderId}；已发 1 次，404 记未覆盖 |
| 91 | delivery | PUT | `/delivery/ops/riders/{riderId}` | `put__delivery_ops_riders_riderId_` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 92 | delivery | POST | `/delivery/ops/riders/{riderId}/status` | `post__delivery_ops_riders_riderId_status` | 需 fixture | **未覆盖** | 路径参数 {riderId}；已发 1 次，404 记未覆盖 |
| 93 | delivery | POST | `/delivery/ops/riders/{riderId}/verify` | `post__delivery_ops_riders_riderId_verify` | 需 fixture | **未覆盖** | 路径参数 {riderId}；已发 1 次，404 记未覆盖 |
| 94 | delivery | GET | `/delivery/ops/riders/locations` | `get__delivery_ops_riders_locations` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 95 | gateway | GET | `/gateway/health` | `gatewayHealth` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 96 | gateway | GET | `/gateway/routes` | `gatewayRoutes` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 97 | prod | GET | `/prod/items` | `get__prod_items` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 98 | prod | POST | `/prod/items` | `post__prod_items` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 99 | prod | GET | `/prod/items/mine` | `get__prod_items_mine` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 100 | prod | GET | `/prod/items/{itemId}` | `get__prod_items_itemId_` | 需 fixture | **未覆盖** | 路径参数 {itemId}；已发 1 次，404 记未覆盖 |
| 101 | prod | GET | `/prod/items/{itemId}/skus` | `get__prod_items_itemId_skus` | 需 fixture | **未覆盖** | 路径参数 {itemId}；已发 1 次，404 记未覆盖 |
| 102 | prod | GET | `/prod/items/{itemId}/reviews` | `get__prod_items_itemId_reviews` | 需 fixture | **未覆盖** | 路径参数 {itemId}；已发 1 次，404 记未覆盖 |
| 103 | prod | POST | `/prod/items/{itemId}/delist` | `post__prod_items_itemId_delist` | 需 fixture | **未覆盖** | 路径参数 {itemId}；已发 1 次，404 记未覆盖 |
| 104 | prod | POST | `/prod/items/{itemId}/review` | `post__prod_items_itemId_review` | 需 fixture | **未覆盖** | 路径参数 {itemId}；已发 1 次，404 记未覆盖 |
| 105 | prod | GET | `/prod/suppliers/{supplierId}` | `get__prod_suppliers_supplierId_` | 需 fixture | **未覆盖** | 路径参数 {supplierId}；已发 1 次，404 记未覆盖 |
| 106 | prod | POST | `/prod/assist` | `post__prod_assist` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 107 | prod | GET | `/prod/favorites` | `get__prod_favorites` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 108 | prod | POST | `/prod/favorites` | `post__prod_favorites` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 109 | prod | GET | `/prod/inquiries` | `get__prod_inquiries` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 110 | prod | POST | `/prod/inquiries` | `post__prod_inquiries` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 111 | prod | GET | `/prod/items/recommended` | `get__prod_items_recommended` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 112 | prod | GET | `/prod/seckill/activities` | `get__prod_seckill_activities` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 113 | prod | GET | `/prod/seckill/activities/{actId}` | `get__prod_seckill_activities_actId_` | 需 fixture | **未覆盖** | 路径参数 {actId}；已发 1 次，404 记未覆盖 |
| 114 | prod | POST | `/prod/seckill/activities/{actId}/order` | `post__prod_seckill_activities_actId_order` | 需 fixture | **未覆盖** | 路径参数 {actId}；已发 1 次，404 记未覆盖 |
| 115 | profile | GET | `/profile/me` | `get__profile_me` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 116 | profile | PUT | `/profile/me` | `put__profile_me` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 117 | profile | DELETE | `/profile/me` | `delete__profile_me` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 118 | profile | POST | `/profile/me/opt-out` | `post__profile_me_opt_out` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 119 | profile | PUT | `/profile/auth` | `put__profile_auth` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 120 | profile | GET | `/profile/audit` | `get__profile_audit` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 121 | profile | GET | `/profile/feeds` | `get__profile_feeds` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 122 | profile | GET | `/profile/guidance` | `get__profile_guidance` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 123 | profile | GET | `/profile/me/habits` | `get__profile_me_habits` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 124 | profile | DELETE | `/profile/me/habits` | `delete__profile_me_habits` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 125 | profile | GET | `/profile/merchants/{merchantId}` | `get__profile_merchants_merchantId_` | 需 fixture | **未覆盖** | 路径参数 {merchantId}；已发 1 次，404 记未覆盖 |
| 126 | trade | GET | `/trade/orders` | `get__trade_orders` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 127 | trade | POST | `/trade/orders` | `post__trade_orders` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 128 | trade | GET | `/trade/orders/{orderId}` | `get__trade_orders_orderId_` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 129 | trade | POST | `/trade/orders/{orderId}/pay` | `post__trade_orders_orderId_pay` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 130 | trade | POST | `/trade/orders/{orderId}/cancel` | `post__trade_orders_orderId_cancel` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 131 | trade | GET | `/trade/orders/{orderId}/events` | `get__trade_orders_orderId_events` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 132 | trade | POST | `/trade/orders/{orderId}/ship` | `post__trade_orders_orderId_ship` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 133 | trade | POST | `/trade/orders/{orderId}/accept` | `post__trade_orders_orderId_accept` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 134 | trade | POST | `/trade/orders/{orderId}/refund` | `post__trade_orders_orderId_refund` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 135 | trade | POST | `/trade/orders/{orderId}/dispute` | `post__trade_orders_orderId_dispute` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 136 | trade | GET | `/trade/disputes/{disputeId}` | `get__trade_disputes_disputeId_` | 需 fixture | **未覆盖** | 路径参数 {disputeId}；已发 1 次，404 记未覆盖 |
| 137 | trade | POST | `/trade/orders/{orderId}/return` | `post__trade_orders_orderId_return` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 138 | trade | POST | `/trade/returns/{returnId}/review` | `post__trade_returns_returnId_review` | 需 fixture | **未覆盖** | 路径参数 {returnId}；已发 1 次，404 记未覆盖 |
| 139 | trade | POST | `/trade/returns/{returnId}/ship-back` | `post__trade_returns_returnId_ship_back` | 需 fixture | **未覆盖** | 路径参数 {returnId}；已发 1 次，404 记未覆盖 |
| 140 | trade | POST | `/trade/orders/{orderId}/review` | `post__trade_orders_orderId_review` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 141 | trade | POST | `/trade/home-service` | `post__trade_home_service` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 142 | trade | GET | `/trade/home-services` | `get__trade_home_services` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |
| 143 | trade | POST | `/trade/home-services/{orderId}/accept` | `post__trade_home_services_orderId_accept` | 需 fixture | **未覆盖** | 路径参数 {orderId}；已发 1 次，404 记未覆盖 |
| 144 | trade | POST | `/trade/order/age-check` | `post__trade_order_age_check` | 严格 | **已覆盖** | 已发 1 次；断言非 5xx 且非 404 |

## 4. 未覆盖清单（显式列 operationId）

- `get__acc_realname_status` — GET `/acc/realname/status` — 必填查询参数 bizId
- `put__acc_wallet_bindings_bindingId_` — PUT `/acc/wallet/bindings/{bindingId}` — 路径参数 {bindingId}
- `delete__acc_wallet_bindings_bindingId_` — DELETE `/acc/wallet/bindings/{bindingId}` — 路径参数 {bindingId}
- `post__aicore_ocr_tasks_taskId_corrections` — POST `/aicore/ocr/tasks/{taskId}/corrections` — 路径参数 {taskId}
- `post__aicore_ocr_tasks_taskId_adopt` — POST `/aicore/ocr/tasks/{taskId}/adopt` — 路径参数 {taskId}
- `get__aicore_tasks_taskId_` — GET `/aicore/tasks/{taskId}` — 路径参数 {taskId}
- `get__aicore_vision_reviews_reviewId_` — GET `/aicore/vision/reviews/{reviewId}` — 路径参数 {reviewId}
- `post__aicore_vision_reviews_reviewId_verdict` — POST `/aicore/vision/reviews/{reviewId}/verdict` — 路径参数 {reviewId}
- `get__cred_merchants_merchantId_` — GET `/cred/merchants/{merchantId}` — 路径参数 {merchantId}
- `put__cred_merchants_merchantId_` — PUT `/cred/merchants/{merchantId}` — 路径参数 {merchantId}
- `get__cred_merchants_merchantId_price` — GET `/cred/merchants/{merchantId}/price` — 路径参数 {merchantId}
- `put__cred_merchants_merchantId_price` — PUT `/cred/merchants/{merchantId}/price` — 路径参数 {merchantId}
- `put__cred_merchants_merchantId_commitment` — PUT `/cred/merchants/{merchantId}/commitment` — 路径参数 {merchantId}
- `put__cred_merchants_merchantId_age_gate` — PUT `/cred/merchants/{merchantId}/age-gate` — 路径参数 {merchantId}
- `get__cred_persons_personId_` — GET `/cred/persons/{personId}` — 路径参数 {personId}
- `get__cred_scores_subjectId_` — GET `/cred/scores/{subjectId}` — 路径参数 {subjectId}
- `get__delivery_orders_orderId_` — GET `/delivery/orders/{orderId}` — 路径参数 {orderId}
- `get__delivery_orders_orderId_track` — GET `/delivery/orders/{orderId}/track` — 路径参数 {orderId}
- `get__delivery_orders_orderId_rider_location` — GET `/delivery/orders/{orderId}/rider-location` — 路径参数 {orderId}
- `post__delivery_orders_orderId_urge` — POST `/delivery/orders/{orderId}/urge` — 路径参数 {orderId}
- `post__delivery_orders_orderId_confirm` — POST `/delivery/orders/{orderId}/confirm` — 路径参数 {orderId}
- `get__delivery_orders_orderId_refund` — GET `/delivery/orders/{orderId}/refund` — 路径参数 {orderId}
- `post__delivery_orders_orderId_accept` — POST `/delivery/orders/{orderId}/accept` — 路径参数 {orderId}
- `post__delivery_orders_orderId_reject` — POST `/delivery/orders/{orderId}/reject` — 路径参数 {orderId}
- `post__delivery_orders_orderId_progress` — POST `/delivery/orders/{orderId}/progress` — 路径参数 {orderId}
- `post__delivery_orders_orderId_transfer` — POST `/delivery/orders/{orderId}/transfer` — 路径参数 {orderId}
- `post__delivery_rider_tasks_orderId_accept` — POST `/delivery/rider/tasks/{orderId}/accept` — 路径参数 {orderId}
- `get__delivery_rider_orders_orderId_` — GET `/delivery/rider/orders/{orderId}` — 路径参数 {orderId}
- `post__delivery_rider_orders_orderId_status` — POST `/delivery/rider/orders/{orderId}/status` — 路径参数 {orderId}
- `post__delivery_ops_orders_orderId_assign` — POST `/delivery/ops/orders/{orderId}/assign` — 路径参数 {orderId}
- `post__delivery_ops_orders_orderId_reassign` — POST `/delivery/ops/orders/{orderId}/reassign` — 路径参数 {orderId}
- `post__delivery_ops_orders_orderId_cancel` — POST `/delivery/ops/orders/{orderId}/cancel` — 路径参数 {orderId}
- `post__delivery_ops_orders_orderId_restore` — POST `/delivery/ops/orders/{orderId}/restore` — 路径参数 {orderId}
- `post__delivery_ops_alerts_alertId_resolve` — POST `/delivery/ops/alerts/{alertId}/resolve` — 路径参数 {alertId}
- `get__delivery_ops_riders_candidates` — GET `/delivery/ops/riders/candidates` — 必填查询参数 orderId
- `get__delivery_ops_riders_riderId_` — GET `/delivery/ops/riders/{riderId}` — 路径参数 {riderId}
- `post__delivery_ops_riders_riderId_status` — POST `/delivery/ops/riders/{riderId}/status` — 路径参数 {riderId}
- `post__delivery_ops_riders_riderId_verify` — POST `/delivery/ops/riders/{riderId}/verify` — 路径参数 {riderId}
- `get__prod_items_itemId_` — GET `/prod/items/{itemId}` — 路径参数 {itemId}
- `get__prod_items_itemId_skus` — GET `/prod/items/{itemId}/skus` — 路径参数 {itemId}
- `get__prod_items_itemId_reviews` — GET `/prod/items/{itemId}/reviews` — 路径参数 {itemId}
- `post__prod_items_itemId_delist` — POST `/prod/items/{itemId}/delist` — 路径参数 {itemId}
- `post__prod_items_itemId_review` — POST `/prod/items/{itemId}/review` — 路径参数 {itemId}
- `get__prod_suppliers_supplierId_` — GET `/prod/suppliers/{supplierId}` — 路径参数 {supplierId}
- `get__prod_seckill_activities_actId_` — GET `/prod/seckill/activities/{actId}` — 路径参数 {actId}
- `post__prod_seckill_activities_actId_order` — POST `/prod/seckill/activities/{actId}/order` — 路径参数 {actId}
- `get__profile_merchants_merchantId_` — GET `/profile/merchants/{merchantId}` — 路径参数 {merchantId}
- `get__trade_orders_orderId_` — GET `/trade/orders/{orderId}` — 路径参数 {orderId}
- `post__trade_orders_orderId_pay` — POST `/trade/orders/{orderId}/pay` — 路径参数 {orderId}
- `post__trade_orders_orderId_cancel` — POST `/trade/orders/{orderId}/cancel` — 路径参数 {orderId}
- `get__trade_orders_orderId_events` — GET `/trade/orders/{orderId}/events` — 路径参数 {orderId}
- `post__trade_orders_orderId_ship` — POST `/trade/orders/{orderId}/ship` — 路径参数 {orderId}
- `post__trade_orders_orderId_accept` — POST `/trade/orders/{orderId}/accept` — 路径参数 {orderId}
- `post__trade_orders_orderId_refund` — POST `/trade/orders/{orderId}/refund` — 路径参数 {orderId}
- `post__trade_orders_orderId_dispute` — POST `/trade/orders/{orderId}/dispute` — 路径参数 {orderId}
- `get__trade_disputes_disputeId_` — GET `/trade/disputes/{disputeId}` — 路径参数 {disputeId}
- `post__trade_orders_orderId_return` — POST `/trade/orders/{orderId}/return` — 路径参数 {orderId}
- `post__trade_returns_returnId_review` — POST `/trade/returns/{returnId}/review` — 路径参数 {returnId}
- `post__trade_returns_returnId_ship_back` — POST `/trade/returns/{returnId}/ship-back` — 路径参数 {returnId}
- `post__trade_orders_orderId_review` — POST `/trade/orders/{orderId}/review` — 路径参数 {orderId}
- `post__trade_home_services_orderId_accept` — POST `/trade/home-services/{orderId}/accept` — 路径参数 {orderId}

## 5. 口径说明

- 冒烟组只断言传输层/路由层，不断言业务码；401/403/400/415 等非 5xx、非 404 响应均视为「路由可达」。
- 需 fixture 的 operation 统一使用占位符发 1 次（path 参数用 `1`），响应 404 说明资源不存在，
  无法与「路由未装配」的 404 区分，因此记为「未覆盖」而不是「通过」。
- 结果单独成表，不进入压测旅程的 P95 统计（JMeter 中为独立线程组，label 前缀 `SMOKE-`）。

