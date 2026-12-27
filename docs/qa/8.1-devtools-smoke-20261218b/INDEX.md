# 8.1 微信开发者工具冒烟 · 独立复跑证据（2026-12-18 夜场，目录 b）

- 变更：`openspec/changes/fix-miniprogram-uni-runtime`（P0）
- 验收人：软件公司-验收官（独立于研发线）
- 取证窗口：**2026-12-18 21:46:13 +0800 ~ 23:01:39 +0800**
- 工作区 HEAD：`97898e3847866a02b0d3211f9ff63089e9fba41f`（`97898e3 chore(openspec): 归档 setup-windows-dev-environment`，2026-12-15 15:55:25 +0800）
- 起点 `git status --short`：**159 行**（详见 `env-20261218-2146.txt`）
- 旧目录 `docs/qa/8.1-devtools-smoke-20261218/` 仅备查（顶部已标作废），本轮**未**沿用其任何证据。

## 一、结论

**四条路径验收点全部达成 → 建议可签（附一条须另单跟踪的阻断源说明）。**

| 路径 | 验收点 | 判定 | 关键证据 |
| --- | --- | --- | --- |
| ① 未登录点「我的」→ 登录页 + 返回来路正确 | 落 `pages/login/index`、栈 1 层、redirect=`/pages/mine/index` | **通过** | `w117-smoke.json`、`w117-path1-login.png` |
| ② 测试号登录后回到「我的」 | captcha 200 / login 200、落 `pages/mine/index` | **通过** | `w117-smoke.json`、`w117-path2-after-login.png` |
| ③ 首页 4 快捷入口逐项可跳 | 找好店/红黑榜/我的/助手 4/4 | **通过** | `w117-smoke.json`、`w117-path3-{shops,rankings,mine,assistant}.png` |
| ④ 一店一档有数据 + 出栈栈层正确 | 价目 `¥28.00/¥18.00/¥12.00` 齐全、detail 栈 2 层、返回后栈 1 层 | **通过（第 2 轮）** | `w117-path4-final1.json`、`w117-path4-{shops,detail,back}-final1.png` |

**必须同时写明的条件（不隐藏）：** 路径④ 第 1 轮进入详情时，`GET /api/v1/cred/merchants/m_2001` 经网关返回 **504 / code 5002「依赖超时 / 熔断」1482ms**，页面落错误态、无价目；返回找好店后第 2 轮重进，同一接口 **200 / 922ms**，价目接口 **200 / 1197ms**，数据齐全。即「一店一档有数据」在**一次重进后**成立，**不是首次进页即出数**。

据此：

- 按 8.1 现有文字（一店一档有数据、出栈栈层正确）→ **通过，建议可签**。
- 若验收口径要求**首次进页即出数据**，则路径④ 应按**不通过**处理并打回研发经理；阻断源见 §五（网关路由级 1s 超时 + 首调 1.1–2.1s），**与本 P0 改动无关**（运行探针见 §三，`globalThis.uni` 读写计数 0）。
- 该口径选择属产品/用户拍板事项，验收官不代替决定；本条已连同证据一并回执总经理。

## 二、环境与实例（非本轮重启；仅重启微信开发者工具，见 §六）

- 9 后端 PID/端口与 `/health` 实测：`env-20261218-2146.txt`（8080 acc=8232、8081 gateway=11672、8084 delivery=3740、8085 cred=14216、8086 prod=20676、8087 trade=10580、8088 profile=20492、127.0.0.1:8082 uvicorn assist 父 19104、127.0.0.1:8083 uvicorn aicore 父 21812）——与 #W107 重建重启后的实例一致，本轮**未重启任何后端**。
- `/health`：8080 acc 500 `{"code":5000,"message":"内部错误"}`、8081 gateway 404（`/actuator/health` 200 `{"status":"UP"}`）、8082 assist 404、8083 aicore 200、8084/8086/8087/8088 200、8085 cred 500（原因为只有 delivery/prod/profile/trade 暴露 `@GetMapping("/health")`，属已知口径，非本轮范围）。
- 网关无 token 探针：acc/me、cred/redblack、prod/shops、profile/me、trade/orders/mine、delivery/fee、assist/recommend 均 **401**；captcha **200**（鉴权拦截面正常）。
- API 基址：`apps/miniprogram/.env.local:3` `VITE_API_BASE_URL=http://127.0.0.1:8081/api/v1`。

## 三、构建与 P0 等价检查

- 构建命令：`pnpm --filter @minsheng/miniprogram build:mp-weixin`
- 结果：**BUILD_EXIT=0**，`build_run_2_start=2026-12-18 21:50:25 +0800` / `end=21:50:44 +0800`，日志含 `DONE  Build complete.`；唯一 warning 为 `Generated an empty chunk: "demo/contract"`。日志：`build-mp-weixin.log`。
  - 说明：首次 21:49:42 因本会话 shell 无 `tee` 丢失 exit code，故**整段重跑**并如实记录两次时间。
- 产物新鲜度：`apps/miniprogram/dist/build/mp-weixin` 最新 mtime **2026-12-18 21:50:43.9003405000**（`pages/assistant/assistant-chat.js`）；`app.js` mtime **21:50:43.733822900**、583B。源码最新 mtime：`apps/miniprogram/src` 17:45:36、`packages` 12-17 22:42:51 → **产物不陈旧，基于当前源码**。
- G1/G2 等价（`g1g2-checks.txt`，21:51:08）：
  - `apps/miniprogram/src` 中 `fake-uni.ts` 的 `globalThis` 引用 = **0**
  - 产物中 `globalThis.uni` 读写 = **0**
  - 产物中 `process.env` = **0**
- `URLSearchParams` 运行时探针（`w117-smoke.json` 运行时实测，非静态推断）：`typeof globalThis.URLSearchParams` 三次 = `["undefined","undefined","undefined"]`，登录后再取仍 `"undefined"`；`uniRuntime={"typeofGlobalThisUni":"undefined","hasOwn":false,"uniKeys":0}`。
  - **如实记录：旧缺陷的运行时条件仍然存在（URLSearchParams 未由运行时提供），功能可用依赖 `guard.ts` 的 fallback 解码路径。不得写成「已修复」。**
  - 产物中 `URLSearchParams` 静态出现 2 处：`common/vendor.js` 中 axios 的 `Dc=yc("URLSearchParams")`（kindOfTest，安全）；`demo/routes.js` 的 `matchDemoRoute` 内 `new URLSearchParams`，而 `demo/index.js` 对 `matchDemoRoute` 命中 0 次 → 仅 require、不执行，且仅 demo 模式可达（**残余风险，非正式包路径**）。
- W113 构建插件未回退 P0 / 未污染小程序产物：`dist/build/mp-weixin` 无 `index.html`/`assets`，有 `app.json`/`app.wxss`，js 101 个、全文件 194 个；`data-offline` = 0、`disable-uni-shadow-preload` = 0（插件内 `isH5Build = process.env.UNI_PLATFORM === 'h5'`，非 H5 直接 return）。

## 四、四条路径明细

运行时统一口径：`wx.request` 打桩记录每次调用的 url/status/耗时/业务 code，逐条落 JSON（脚本 `w117-smoke.mjs`、`w117-path4-final.mjs`）。

### 路径① 未登录点「我的」→ 登录页 + 返回来路（通过）

- 22:12 首轮（`w117-smoke.json`）：`clearStorage` → `reLaunch home` → `switchTab mine`，第 2 次尝试落 `pages/login/index`；`options.redirect="%2Fpages%2Fmine%2Findex"`，栈长 1，页面文本含「登录成功后将返回来路：/pages/mine/index」，输入框 2 个。
  - 第 1 次尝试 redirect 为 `%2Fpages%2Fhome%2Findex`（守卫记的是上一次来路），按验收点不计入，已留痕。
- 截图：`w117-path1-login.png`。
- 复核（22:48–23:01 间多次）：登录页 `data` 中 `a:"登录成功后将返回来路：/pages/home/index"`（此时来路为 home），`.login__input` = 2、`.login__submit` = 1，与①口径一致。

### 路径② 测试号登录后回到「我的」（通过）

- 22:12（`w117-smoke.json`）：测试号 `13800001111` + `ACC_CAPTCHA_TEST_MODE=true` 取答案，1 轮成功。
  - `POST /api/v1/acc/captcha/verify` → **200 / 413ms**
  - `POST /api/v1/acc/auth/miniprogram/login` → **200 / 685ms**
  - 落 `pages/mine/index`，页面文本含「我的订单 按状态筛选 · 取消订单 · 确认收货 · 查看物流 › 我的信用分 仅本人可见 记账汇总 钱包流水 按月查询 · 翻页加载 2026年12月…2026年7月」。
- 截图：`w117-path2-after-login.png`。
- 补充实测：登录后 `wx.getStorageInfoSync().keys` = `msz.miniprogram.session.access-token` / `-refresh-token` / `-access-expires-at` / `-refresh-expires-at`，`currentSize=1`；access-token 长度 **324**，`access-expires-at=1797603974327`；同步/异步 `evaluate` 均可读出（324 字符）。

### 路径③ 首页 4 快捷入口（通过，4/4）

- 22:12（`w117-smoke.json`）：
  - 找好店 → `pages/shops/index`
  - 红黑榜 → `pages/rankings/index`
  - 我的 → `pages/mine/index`
  - 助手 → `pages/assistant/index`
- 截图：`w117-path3-shops.png`、`w117-path3-rankings.png`、`w117-path3-mine.png`、`w117-path3-assistant.png`。
- 复核：首页 6 个 `.home-entry`，`data-entry` = `shops,rankings,mine,assistant` + 2 个占位（商品详情/秒杀会场，`暂未开放`）。

### 路径④ 一店一档有数据 + 出栈栈层（通过，final1 第 2 轮）

**通过轮 `w117-path4-final1.json`（23:01:01–23:01:39）：**

- 找好店卡片 8 个：`m_2007,m_2001,m_2004,m_2002,m_2005,m_2006,m_2008,m_2003`
- round 1：点 `m_2001` → `GET /api/v1/cred/merchants/m_2001 -> 504 / 1482ms / code 5002`，详情页错误态（「! 服务暂时不可用 服务开小差了，请稍后重试 重新加载 依赖超时 / 熔断」），价目 0 条
- 返回找好店 → round 2 重进：
  - `GET /api/v1/cred/merchants/m_2001 -> 200 / 922ms`
  - `GET /api/v1/cred/merchants/m_2001/price -> 200 / 1197ms`
- 详情页实际文本（节选）：`店 演示·安康面馆 餐饮 · 信用分 92.5 店铺编号 m_2001 … 50.00% 投诉率 98.00% 好评率 92.5 信用分 … 价目表 演示招牌牛肉面 大碗 ¥28.00 演示番茄鸡蛋面 小碗 ¥18.00 演示凉拌黄瓜 常规 ¥12.00 版本 v1 · 更新于 2026-12-17`
- 栈层：detail `route=pages/shop/detail`、`options={"merchantId":"m_2001"}`、`stack=["pages/shops/index","pages/shop/detail"]`；返回后 `route=pages/shops/index`、`stack=["pages/shops/index"]`（长度 **1**），列表恢复 8 张卡。
- 截图：`w117-path4-shops-final1.png`、`w117-path4-detail-final1.png`、`w117-path4-back-final1.png`（**未目视核对**，见 §七）。

**失败/受阻轮次全部留证（不隐藏）：**

| 轮次 | 时间 | 现象 | 证据 |
| --- | --- | --- | --- |
| attempt1 | 22:20:09–22:20:55 | 卡片 8 张；详情错误态「! 服务暂时不可用…依赖超时 / 熔断」，`priceTokens=[]` | `w117-path4-attempt1.json`、`*-attempt1.png` |
| attempt2 | 22:24:55–22:26:14 | 详情连续 3 轮错误态；网络仅 `cred/merchants/m_2001 -> 504 / 1391ms / 5002` | `w117-path4-attempt2.json`、`*-attempt2.png` |
| attempt3 | 22:34–22:35:11 | `page is not on top of page stack`（自动化句柄失效，PATH4_EXIT=1） | `w117-path4-attempt3-run.log` |
| attempt4 | 22:37:26–22:37:52 | 登录页输入框未就绪 | `w117-path4-attempt4.json` |
| attempt5 | 22:48:18–22:49:15 | 卡片 0；`cred/merchants -> 504/1388ms`、`acc/me 200/1814ms`、`redblack 504/1612,1389ms`、`assist/recommend 405/1294ms→200/1192ms` | `w117-path4-attempt5.json` |
| attempt6 | 22:50:56–22:51:14 | `page is not on top of page stack` | `w117-path4-attempt6.json` |
| attempt7 | 22:52:25–22:52:46 | 同上 | `w117-path4-attempt7.json` |
| attempt8 | 22:56:12–22:57:00 | 卡片 0：`cred/merchants 504/1474ms`、`acc/me 504/1415,2014ms`、`redblack 504/1601,1999ms`、`assist/recommend 405/1297,1909ms` | `w117-path4-attempt8.json` |

**首个可复现结论（临时脚本实测，不写入证据目录）：** 找好店列表首拉 504 后，点页面「筛选」（`.shops-page__apply`）重拉 → `GET /api/v1/cred/merchants?page=1&pageSize=20 -> 200 / 590ms`，8 张卡全部出现。即**首次拉取失败、同一用户动作重试即成功**。

## 五、504 阻断源（证据支撑，供另单跟踪）

- 网关路由级超时配置（`services/gateway/src/main/resources/application.yml`）：acc `:100` 1000ms、assist `:118` 5000ms、aicore `:150` 5000ms、cred `:167` 1000ms、delivery `:182` 1000ms、prod `:199` 1000ms、trade `:217` 3000ms、profile 1000ms；超时/熔断落 `GatewayFallbackController` → **504 + code 5002「依赖超时 / 熔断」**。
- 直连对照（Node，串行，22:27 与 22:52 两轮）：captcha p50 103ms / max 194ms、cred list p50 319ms / max 486ms、cred detail p50 503ms / max 819ms、price ~500–700ms，**0 条 504**（`w117-latency.json`、临时预热脚本两轮 18 次调用）。
- 同 token 对照组（`w117-latency-same-token.json`）：
  - devtools 侧 10 次 detail：`504:1491` 后连续 `200:625/577/604/702/507/492/499/512/594`
  - node 侧 10 次 detail：`504:1101` 后连续 `200:1189/511/593/409/404/481/413/589/595`
  - 结论：**首个（冷）调用即 504，warm 后 200–700ms**；devtools 单次额外开销约 100ms，不是主因。
- 小程序首屏并发放大：首页/找好店一次触发 4–5 个并发请求时，实测单请求 1.4–2.1s（attempt5/8），全部越过 1s 路由超时 → 504。这也是「同一端点既有 200@1814ms、又有 504@1415ms」的原因（网关计时点与 wx.request 端到端耗时不严格对应，按实测原样记录）。
- 归属判断：阻断发生在**网关路由超时与后端首调延迟**，不在 P0 改动面（§三 运行探针：`globalThis.uni` 读写 0、`process.env` 0，功能由 `guard.ts` fallback 支撑）。**网关 1s 超时属另单跟踪项，不能据此判 P0 回归。**

## 六、复跑命令（可原样重放）

```bash
# 0) 工作目录
cd /c/soft/progrom/Livelihood-Platform
EV=docs/qa/8.1-devtools-smoke-20261218b

# 1) 构建（必须用当前源码重建，不沿用旧 dist）
pnpm --filter @minsheng/miniprogram build:mp-weixin 2>&1 | tail -20   # 期望 DONE Build complete.
ls -l --time-style=full-iso apps/miniprogram/dist/build/mp-weixin/app.js

# 2) 九后端实例 + /health 记录
netstat -ano | grep -E "LISTENING" | grep -E ":(8080|8081|8082|8083|8084|8085|8086|8087|8088) "
for p in 8083 8084 8086 8087 8088; do curl -s -o /dev/null -w "$p %{http_code}\n" http://127.0.0.1:$p/health; done

# 3) 微信开发者工具自动化（本机 CLI 在中文路径，必须走 bash 直调；cmd //c 会因编码失败）
CLI="/c/soft/微信web开发者工具/cli.bat"
PROJ="C:\soft\progrom\Livelihood-Platform\apps\miniprogram\dist\build\mp-weixin"
"$CLI" quit                                   # 自动化句柄卡死时先退出
"$CLI" auto --project "$PROJ" --auto-port 9420 # 期望 {"autoPort":9420,...}
netstat -ano | grep :9420                     # 确认 LISTENING

# 4) 四路径
node "$EV/w117-smoke.mjs"                     # 路径①②③ → w117-smoke.json
node "$EV/w117-path4-final.mjs" final1        # 路径④ → w117-path4-final1.json
```

- 自动化模块：`C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator`，连接 `ws://127.0.0.1:9420`。
- 本轮因 `automator` 句柄失效两次重启自动化：`cli.bat quit` → `cli.bat auto --project ... --auto-port 9420`（PID 5044 → 16100），日志 `devtools-cli-quit2.log`、`devtools-cli-auto3.log`；更早一次见 `devtools-cli-auto.log`/`-open.log`/`-quit.log`/`-auto2.log`。**全程只重启微信开发者工具，未重启任何后端。**
- 环境注意（本会话实测）：bash **无 `tee`**；Windows 自带 `timeout` 是 `timeout.exe`（不能当 coreutils 用）；`cmd //c` 调中文路径 `cli.bat` 不可用。

## 七、边界声明（必须与结论同时阅读）

1. 本轮是**微信开发者工具模拟器**冒烟，**不等于真机**。真机五项（软键盘遮挡、地图层级、tabBar 表现、安全区适配、BUG-018）**未覆盖**，另单跟踪。
2. 网关路由级 1s 超时（§五）另单跟踪；本轮不据此判 P0 回归，也不把「首次进页 504」计为 P0 缺陷。
3. 截图仅作留存证据，**未目视核对**（团队模型不接受图像输入）；结论的判定依据是 JSON/文本断言（route / options / stack / 请求状态码与耗时 / 页面 outerWxml 文本）。
4. 本目录不写「稳定通过」、不写「真机通过」。
5. 验收官不改业务源码 / PRD / tasks / AC，不勾选 `tasks.md:42` 的 8.1，不签归档；归档闸门由产品经理与用户走。
6. 旧目录 `docs/qa/8.1-devtools-smoke-20261218/` 未改动，仅备查。

## 八、其余实测与残余风险（非 8.1 判定依据，供排期）

- `GET /api/v1/prod/shops?page=1&pageSize=20` → **500 `{"code":5000,"message":"内部错误"}`**（多轮复现 387ms / 204ms）——首页「商品与秒杀」区块因此落错误态。
- `POST /api/v1/assist/recommend` → **405 code 5000**（方法不允许，2 次复现 1294/1909ms，一次 200/1192ms）——首页「为你推荐」显示「推荐加载失败 内部错误」。
- `GET /api/v1/acc/wallet/summary` → 200 但 **889–1004ms**，贴近 1s 阈值，并发下易 504。
- `GET /api/v1/trade/orders/mine` → 先 504 / 1189ms，再 404。
- 首页并发首屏 4–5 个请求 → 1.4–2.1s（见 §五）。
- 详情页展示「契约未返回实名状态与脱敏标记，脱敏状态未经判定；以下字段按服务端返回值原样展示」——契约缺字段的提示按原样展示，属服务端契约问题，非本轮 P0 面。
- `demo/routes.js` 的 `new URLSearchParams` 仅 demo 模式可达（正式入口不可达）。
- 本会话 shell 无 `tee`、`cmd //c` 中文路径失败等环境约束已写入 §六，避免复跑踩坑。

## 八·订正记录（2026-12-19，W121 独立复跑时核对；只追加订正，上方原始记录不改写）

1. **`GET /api/v1/prod/shops?page=1&pageSize=20` → 500/5000 属探针直调，不是页面缺陷。** 核对 `apps/miniprogram/src` 全量检索：`prod/shops` 在 4.1 清单内**无任何页面/请求层调用点**；小程序端商品链路走 demo 契约与一店一档 `GET /cred/merchants/{merchantId}`。该 500 不应按「页面缺陷」排期。
2. **`GET /api/v1/trade/orders/mine` 先 504 后 404 属探针/旧路径。** `trade/orders` 仅出现在 `apps/miniprogram/src/demo/contract.ts:34-35`（类型）与 `demo/contract.spec.ts:82-89`（演示契约清单），无页面调用点；订单页真实调用是 `ORDER_LIST_PATH`（`pages/order/list-controller.ts:114`）。不按页面缺陷排期。
3. **更正旧归因「`/prod/shops` 500 → 首页『商品与秒杀』区块因此落错误态」**：该区块是**纯导航区块、不读任何接口**（`pages/home/HomeBoard.vue` 模板注释「与快捷入口同一套纯导航,不读接口」；商品详情入口按任务 4.4 在商品列表交付前置灰「暂未开放」）。首页真正的数据区只有三处：`GET /acc/me`、`GET /cred/redblack`、`POST /assist/recommend`（`pages/home/home-data.ts:6-7`、`:123`/`:126`/`:141`）。旧归因不成立，特此更正。
4. **`POST /api/v1/assist/recommend` → 405 是真实链路缺陷**（首页「为你推荐」的真实调用点，`pages/home/home-data.ts:141`），W118 B 已修。W121 复跑实测：`POST /api/v1/assist/recommend` **200 / 3879ms**，已无 405（2026-12-19 05:29 前后，见 `docs/qa/8.1-devtools-smoke-20261219/w121-path123.json`）。
5. 其余条目（`/acc/wallet/summary` 889–1004ms 贴近 1s、首页并发首屏 1.4–2.1s、详情页契约缺字段提示、`demo/routes.js` 的 `URLSearchParams` 仅 demo 可达）保持不变。补充同源观测（W121）：`GET /cred/score/mine` 200/3125ms、`GET /cred/redblack?...` 200/3610ms、`GET /cred/merchants?page=1&pageSize=20` **504/4101ms**，运行实例 cred 路由超时 3000ms —— 属同一类时延/超时问题，证据见 `docs/qa/8.1-devtools-smoke-20261219/`。

## 九、文件清单

| 文件 | 内容 |
| --- | --- |
| `INDEX.md` | 本索引与结论 |
| `env-20261218-2146.txt` | 起点时间、HEAD、`git status --short`（159 行）、9 端口/PID、`/health`、无 token 探针 |
| `build-mp-weixin.log` | 构建日志（含 `DONE Build complete.`） |
| `g1g2-checks.txt` | G1/G2 等价检查（`globalThis.uni` 读写 0、`process.env` 0） |
| `devtools-cli-auto.log` / `-open.log` / `-quit.log` / `-auto2.log` / `-quit2.log` / `-auto3.log` | 微信开发者工具自动化启动/退出日志（含两次卡死恢复） |
| `w117-smoke.mjs` / `w117-smoke-run.log` / `w117-smoke.json` | 路径①②③ 脚本、运行日志、结果 |
| `w117-path1-login.png` / `w117-path2-after-login.png` | 路径①② 截图 |
| `w117-path3-{shops,rankings,mine,assistant}.png` | 路径③ 四入口截图 |
| `w117-path4-run.mjs` / `w117-path4-retry.mjs` / `w117-path4-final.mjs` | 路径④ 脚本（含失败轮次与最终轮） |
| `w117-path4-attempt{1,2,4,5,6,7,8}.json` / `-run.log` | 路径④ 失败/受阻轮次证据 |
| `w117-path4-final1.json` / `w117-path4-final1-run.log` | 路径④ 通过轮结果 |
| `w117-path4-{shops,detail,back}-final1.png` / `-attempt{1,2}.png` / `-attempt{5,8}.png` | 路径④ 各轮截图 |
| `w117-latency.mjs` / `w117-latency.json` / `w117-latency-v1-notoken.json` / `w117-latency-same-token.json` / `*-run.log` | 时延对照（devtools vs node、同 token 对照） |
| `w117-login-state.png` | 登录页状态截图 |
