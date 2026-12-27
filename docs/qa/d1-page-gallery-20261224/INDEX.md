# D1 H5 页面图册取证（2026-12-24）

- 任务：W216（P1 H5 页面图册）。
- 口径：`apps/miniprogram/src/pages.json` 的 14 个业务页；`pages/dev/states/index` 不计入。
- 视口：375×812。
- 截图手段：既有 headless Chrome（`--remote-debugging-port=14615`）经 CDP，`Page.captureScreenshot`；每页 `Page.navigate` 后再 `Page.reload`，网络记录取 reload 后的 `/api/v1/` 请求。
- H5 产物：`成果/06-启动包/h5/index.html`；578,523 B；mtime 2026-12-23 22:26；SHA-256 `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9`。本次未重新构建，只复用已在跑的 5173 与既有 headless Chrome。
- 订单详情：`pages.json` 未注册独立「订单详情」页；按 `/pages/order/list` 内展开详情态取证（首单 `O-190000000000000002`，`detailExpanded=true`），未另造页面名。
- 状态口径：`normal`=页面加载并渲染预期主内容；`degraded`=页面可达但关键数据接口错误/降级。本次未使用 `empty` / `unreachable`。

| 序号 | 页面 | 路由 | 态 | 图文件名 | JSON 断言文件名 | 产物 SHA-256 |
|---|---|---|---|---|---|---|
| 01 | 首页（home） | `/pages/home/index` | normal（正常） | [D1-h5-01-home-normal.png](h5/D1-h5-01-home-normal.png) | [D1-h5-01-home-normal.json](h5/D1-h5-01-home-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 02 | 找好店（shops） | `/pages/shops/index` | normal（正常） | [D1-h5-02-shops-normal.png](h5/D1-h5-02-shops-normal.png) | [D1-h5-02-shops-normal.json](h5/D1-h5-02-shops-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 03 | 红黑榜（rankings） | `/pages/rankings/index` | normal（正常） | [D1-h5-03-rankings-normal.png](h5/D1-h5-03-rankings-normal.png) | [D1-h5-03-rankings-normal.json](h5/D1-h5-03-rankings-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 04 | 我的（mine） | `/pages/mine/index` | normal（正常） | [D1-h5-04-mine-normal.png](h5/D1-h5-04-mine-normal.png) | [D1-h5-04-mine-normal.json](h5/D1-h5-04-mine-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 05 | 登录（login） | `/pages/login/index` | normal（正常） | [D1-h5-05-login-normal.png](h5/D1-h5-05-login-normal.png) | [D1-h5-05-login-normal.json](h5/D1-h5-05-login-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 06 | 一店一档（shop-detail） | `/pages/shop/detail?merchantId=m_2001` | normal（正常） | [D1-h5-06-shop-detail-normal.png](h5/D1-h5-06-shop-detail-normal.png) | [D1-h5-06-shop-detail-normal.json](h5/D1-h5-06-shop-detail-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 07 | AI 助手（assistant） | `/pages/assistant/index` | normal（正常） | [D1-h5-07-assistant-normal.png](h5/D1-h5-07-assistant-normal.png) | [D1-h5-07-assistant-normal.json](h5/D1-h5-07-assistant-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 08 | 证照上传（merchant-ocr） | `/pages/merchant/ocr/index` | normal（正常） | [D1-h5-08-merchant-ocr-normal.png](h5/D1-h5-08-merchant-ocr-normal.png) | [D1-h5-08-merchant-ocr-normal.json](h5/D1-h5-08-merchant-ocr-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 09 | 实时物流（logistics） | `/pages/logistics/index?orderId=O-190000000000000003` | degraded（降级） | [D1-h5-09-logistics-degraded.png](h5/D1-h5-09-logistics-degraded.png) | [D1-h5-09-logistics-degraded.json](h5/D1-h5-09-logistics-degraded.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 10 | 商品详情（item-detail） | `/pages/item/detail?itemId=item_9001` | normal（正常） | [D1-h5-10-item-detail-normal.png](h5/D1-h5-10-item-detail-normal.png) | [D1-h5-10-item-detail-normal.json](h5/D1-h5-10-item-detail-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 11 | 秒杀会场（seckill） | `/pages/seckill/index` | normal（正常） | [D1-h5-11-seckill-normal.png](h5/D1-h5-11-seckill-normal.png) | [D1-h5-11-seckill-normal.json](h5/D1-h5-11-seckill-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 12 | 下单确认（order-confirm） | `/pages/order/confirm?itemId=item_9001` | normal（正常） | [D1-h5-12-order-confirm-normal.png](h5/D1-h5-12-order-confirm-normal.png) | [D1-h5-12-order-confirm-normal.json](h5/D1-h5-12-order-confirm-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 13 | 我的订单（order-list） | `/pages/order/list` | normal（正常） | [D1-h5-13-order-list-normal.png](h5/D1-h5-13-order-list-normal.png) | [D1-h5-13-order-list-normal.json](h5/D1-h5-13-order-list-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |
| 14 | 评价（review） | `/pages/review/index?orderId=O-190000000000000004` | normal（正常） | [D1-h5-14-review-normal.png](h5/D1-h5-14-review-normal.png) | [D1-h5-14-review-normal.json](h5/D1-h5-14-review-normal.json) | `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9` |

## 缺项 / 降级与未执行动作

- **09 实时物流（degraded）**：对状态为 `SHIPPED` 的订单 `O-190000000000000003`，`GET /api/v1/delivery/orders/{id}/track` 与 `GET /api/v1/delivery/orders/{id}/rider-location` 均返回 404，业务码 3006（对象不存在）；页面显示「服务暂时不可用」。因此未取得物流轨迹，已保留降级页截图与断言（`state=degraded`）。
- **13 我的订单**：`pages.json` 无独立订单详情页；已在 `/pages/order/list` 内点击首单「查看详情」并展开 `[data-region="detail-body"]`，实际请求 `GET /api/v1/trade/orders`、`GET /api/v1/trade/orders/O-190000000000000002`、`.../events` 均 200。
- **08 证照上传**：已取证上传表单初始态；未选择图片、未提交 OCR，页面加载阶段没有 `/api/v1` 请求。
- **14 评价**：使用状态为 `COMPLETED` 的订单 `O-190000000000000004`，`GET /api/v1/trade/orders/O-190000000000000004` 返回 200，页面渲染评价表单；未提交评价。
- **12 下单确认 / 11 秒杀会场**：仅取证页面态，未提交订单。
- **05 登录**：已有会话下页面仍停留 `/pages/login/index`，`GET /api/v1/acc/captcha?type=IMAGE` 200；未提交登录表单。
- **07 AI 助手**：页面加载 `GET /api/v1/assist/quick-actions` 200；未发起对话。

## 产物与引用

- 本目录 `h5/` 共 14 张 PNG + 14 个同名 JSON；PNG 与 JSON 的 `screenshot` / `screenshotBytes` / `screenshotSha256` 字段在生成时已逐页核对。
- 图册入口：`index.html`（离线打开；点击截图查看该页断言）。
- 未复制、未引用 `成果/03-测试截图/` 下的旧截图。
- 离线图册自检：既有 headless Chrome 以 `file://` 打开 `index.html`，14/14 张图片加载成功（naturalWidth=375）；点击首图后弹窗可见且断言文本含 `route` / `httpStatus` / `textDigest`；外部 http(s) 请求 0、外链脚本 0、外链样式 0。
- PNG 尺寸自检：14/14 张 PNG 的 IHDR 为 375×812；JSON 字段完整性脚本输出 `json_ok 14 bad []`（`?` 请求行已剔除）。

