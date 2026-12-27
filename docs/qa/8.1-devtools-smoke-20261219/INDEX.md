# 8.1 微信开发者工具冒烟 · 独立复跑证据（2026-12-19 凌晨场，目录 20261219）

- 执行人：软件公司-验收官（独立于研发线，不向研发经理汇报）
- 工单：#W121（总经理派单，在 W119/W120 收口后的最终实例上复跑）
- 起点：`2026-12-19 04:12:07 +0800`；HEAD `97898e3847866a02b0d3211f9ff63089e9fba41f`（`97898e3 2026-12-15 15:55:25 +0800 chore(openspec): 归档 setup-windows-dev-environment`）；`git status --short` 173 行（见 `env-20261219-0411.txt`）
- 范围：PRD34 / P0 变更 `fix-miniprogram-uni-runtime` 的 8.1 微信开发者工具冒烟四条路径
- **订正（2026-12-19，未重跑）**：本 INDEX 曾把若干时延数字写成「同一会话捕获」。经复核原始文件，`3125/2308/2516` 无任何原始文件或时刻支撑（**撤下**）；`4101/4088/3879/3610/2311/1694` 仅见于补充日志的累计网络末 6 条（**归属不可证**，仅旁证）。详见 **§九**。四路径判定不变。

## 一、结论

**总判定：不通过（1 条路径首次失败 + 1 条路径受 504 阻断）**

| 路径 | 判定 | 关键证据 |
| --- | --- | --- |
| ① 未登录点「我的」→ 登录页 + 返回来路 | **通过** | `route=pages/login/index`、`stack=["pages/login/index"]`、`options.redirect="%2Fpages%2Fmine%2Findex"`、页面文本「登录成功后将返回来路：/pages/mine/index」、输入框 2 个 |
| ② 测试号登录回「我的」 | **不通过（首次）** | 第 1 次：captcha 200/510ms、verify 200/514ms、**login 504/1311ms** → 30.4s 未落 `pages/mine/index`；第 2 次：captcha 200/505ms、verify 200/317ms、login 200/417ms → 落 `pages/mine/index`。按派单口径「两个 POST 均 200 且落 mine」，首次不成立 |
| ③ 首页 4 快捷入口逐项可跳 | **通过（4/4）** | shops→`pages/shops/index`(613ms)、rankings→`pages/rankings/index`(3014ms)、mine→`pages/mine/index`(692ms)、assistant→`pages/assistant/index`(2982ms) |
| ④ 首页商品卡进一店一档有数据 | **不通过** | 「找好店」三次进入均 `route=pages/shops/index`、`.shop-card` 计数 **0**、同一错误态文本「依赖超时 / 熔断 ! 服务暂时不可用…」；三次进入时间（开始→结束，+0800）：05:42:09.133→05:42:44.412、05:42:44.412→05:43:20.127、05:51:53.637→约 05:52:33。列表接口状态**未捕获**（v4 `net` 空数组；补充日志的 504 归属不可证，§九），故只以「0 卡片 + 错误态文本」判定。无法进入一店一档；`m_2001` 详情首屏与价目**缺证据**（被列表阻断，未执行） |

补充事实（**均不作判定依据**，供排期）：

- **时延数值的来源与归属（2026-12-19 订正，§九-1）**：`3125`、`2308`、`2516` 在本目录全部原始 `*.json/*.log/*.mjs/*.txt` 中检索不到，**无原始文件或时刻，已撤下**；`4101/4088/3879/3610/2311/1694` 仅出现在 `w121-path4-supplement.log:17` 的累计网络日志末 6 条（`total=20`、无逐条时间戳、含非本次流程请求），**归属不可证，不作为判定依据**。运行实例 cred 路由超时 3000ms（`/gateway/routes` 实测 + `services/gateway/src/main/resources/application.yml:162`）这一环境事实仍成立。
- 「我的」页（v4 轮 `mine`，`2026-12-18T21:41:47Z`）页面文本出现「记账汇总 ! 服务暂时不可用 服务开小差了，请稍后重试 重新加载 依赖超时 / 熔断」——错误态**文本可归属**；该轮 `net` 为空数组，具体接口状态与耗时**未捕获**。
- 捕获到的网络记录中未见 `405`/`429`（`/assist/recommend` 有一条 200，但归属不可证）；因网络日志覆盖不完整，仅作旁证。

## 二、环境与实例（本轮未重启任何后端）

9 端口/PID/进程启动时间（`netstat -ano` + 进程创建时间，详见 `env-20261219-0411.txt`）：

| 服务 | 端口 | PID | 进程启动 |
| --- | --- | --- | --- |
| gateway | 8081 | 1800 | 2026-12-19 01:05:36 |
| acc | 8080 | 8232 | 2026-12-18 17:47:17 |
| assist（父/监听子） | 8082 | 23748 / 10244 | 2026-12-19 03:14:29 / 03:14:30 |
| aicore（监听子） | 8083 | 21812 / 14244 | 12-18（父进程早于本轮） |
| delivery | 8084 | 3740 | 12-18 |
| cred | 8085 | 14216 | 12-18 |
| prod | 8086 | 20676 | 12-18 |
| trade | 8087 | 10580 | 12-18 |
| profile | 8088 | 20492 | 12-18 |

- `/health`：8080=500、8081=404（`/actuator/health`=200）、8082=404、8083=200、8084=200、8085=500、8086=200、8087=200、8088=200。
- 运行实例 `/gateway/routes`：acc 1000、assist 5000、aicore 5000、**cred 3000**、delivery 1000、prod 1000、trade 3000、profile 1000 —— 与工作区 `application.yml` 一致（`:108/:126/:141/:162/:180/:195/:212/:230`）。
- `application.yml:47-53` `resilience4j ... disable-time-limiter: true`（W119 注释：TimeLimiter 固定 1s 会先于 `metadata.timeout` 截断，cred 提到 3s 仍出现 1412ms 的 504）。**说明：本轮未取得 TimeLimiter 是否真关的直接实测证据**，仅有 `/gateway/routes` 的 cred=3000 与配置文件。
- 微信开发者工具：本轮因句柄/模拟器无响应重开 3 次，仅动开发者工具、未动后端（`devtools-cli-reload.log`）：
  1. 04:43:15 `cli.bat close --project`（CLOSE_EXIT=0）→ 04:43:29 `cli.bat auto --project ... --auto-port 9420`（AUTO_EXIT=0，AppID `wxf73b0025894fedb4`），旧 PID 16100 → 17852；
  2. 元素协议持续 `timeout waiting for automator response`（`mp.evaluate` 正常）→ 再 close/auto，PID → 23188；
  3. 05:20:37 模拟器弹窗「模拟器长时间没有响应，请确认你的业务逻辑中是否有复杂运算，或者死循环[2.02.2612010][win32-x64]」→ `cli.bat quit` + `cli.bat auto`，PID → **12176**，之后元素查询恢复（`.home-entry` 202ms、`.login__input`=2）。

## 三、构建与 P0 等价检查

构建（`build-mp-weixin.log`）：

- `build_start=2026-12-19 04:28:49 +0800`、`build_end=04:33:48`、**BUILD_EXIT=0**、`DONE Build complete.`
- 唯一 warning：`Generated an empty chunk: "demo/contract"`
- `apps/miniprogram/dist/build/mp-weixin/app.js` mtime **04:33:34**；dist 最新 mtime **04:33:37**；源码最新 mtime 12-18 21:19:27 → **产物新于源码**，未沿用旧 dist。
- 说明：该构建命令所在 bash 调用被 300s 上限截断（exit 124），但日志完整写出 `BUILD_EXIT=0` 与 `DONE Build complete.`，构建本身正常结束（耗时约 5 分钟）。

G1/G2 等价（`g1g2-checks.txt`）：

- `globalThis.uni`（fake-uni）读点计数 **0**；产物 `globalThis.uni` **0**；产物 `process.env` **0**；`data-offline` **0**；`disable-uni-shadow-preload` **0**。
- 产物 `URLSearchParams` **10 处**，仅出现在 `common/vendor.js` 与 `demo/routes.js`（demo 通道）。
- **运行时探针仍为 `undefined`**：`URLSearchParams` 在小程序运行时不可用，解码靠 `guard.ts` 的 fallback。**不得写作「已修复」**。
- 产物清单：js 101 个、全文件 194 个，含 `app.js`/`app.json`/`app.wxss`/`common`/`components`/`demo`/`pages`/`project.config.json`/`request`/`router`。

## 四、四条路径明细

### 路径① 未登录点「我的」→ 登录页 + 返回来路（通过）

证据：`w121-path123.json` → `paths.path1`；`w121-path1-login.png`。

- 起点：`wx.clearStorageSync()` → `reLaunch('/pages/home/index')`（守卫把 home 重定向到登录页，属「未登录访问任一 tab → 登录页」的既有语义）
- 结果第 1 次即命中：`route=pages/login/index`、`stack=["pages/login/index"]`、`options.redirect="%2Fpages%2Fmine%2Findex"`
- 页面文本：「登录 登录成功后将返回来路：/pages/mine/index 手机号 人机验证 验证码图片未随挑战下发，请点「换一张」重试 换一张 登录」→ `decodedShown=true`
- `.login__input` 计数 **2**
- 边界：登录页同时提示「验证码图片未随挑战下发，请点「换一张」重试」——测试模式（`ACC_CAPTCHA_TEST_MODE=true`）下图片不下发，属测试模式行为，本轮以 `captcha/test-answer` 取答案完成②；该提示按实际文本记录，不作通过/不通过依据。

### 路径② 测试号登录后回到「我的」（不通过·首次）

证据：`w121-path123.json` → `paths.path2.rounds`；`w121-path2-after-login.png`。

- 第 1 次（05:28:58–05:29:35）：`GET /acc/captcha?type=IMAGE` 200/510ms → `POST /acc/captcha/verify` 200/514ms → **`POST /acc/auth/miniprogram/login` 504/1311ms**；30.4s 内未落 `pages/mine/index`（仍停留登录页）。
- 第 2 次（05:29:40–05:29:47）：captcha 200/505ms → verify 200/317ms → **login 200/417ms** → 3.58s 内落 `pages/mine/index`。
- 登录后「我的」页文本（节选）：「我的订单 按状态筛选 · 取消订单 · 确认收货 · 查看物流 › 我的信用分 仅本人可见 记账汇总 钱包流水 按月查询 · 翻页加载 2026年12月 …」
- 「我的」页随后接口：**该轮未捕获**（`w121-path123.json` 的 `paths.path2.rounds[].net` 只含 captcha/verify/login 三条）。原写的 `score/mine 200/3125ms`、`wallet/summary 504/2308ms`、`wallet/flows 504/2516ms` 无原始文件或时刻支撑，**已撤下**（§九）；「我的」页钱包区错误态另有 v4 轮 `mine` 文本可归属（`21:41:47Z`）。
- 判定：按「两个 POST 均 200」口径，首次 login 504 即不成立；重试的成功**不计为首次通过**。

### 路径③ 首页 4 快捷入口（通过，4/4）

证据：`w121-path34-v4.json` → `paths.path3`；`w121-path3-{shops,rankings,mine,assistant}.png`。

| 入口 | 跳转结果 | 路由生效耗时 | 期间接口（`net` 记录，均无 status/ms 字段） |
| --- | --- | --- | --- |
| 找好店 | `pages/shops/index` | 613ms | **未捕获（`net` 为空数组）**；页面文本为错误态，接口状态未知 |
| 红黑榜 | `pages/rankings/index` | 3014ms | `GET /cred/redblack?page=1&pageSize=20&type=MERCHANT&listType=RED`（仅 URL，**无 status/ms**；原写 504/4088ms 归属不可证，§九） |
| 我的 | `pages/mine/index` | 692ms | **未捕获（`net` 为空数组）**；页面文本含「记账汇总 ! 服务暂时不可用…」错误态 |
| 助手 | `pages/assistant/index` | 2982ms | `GET /assist/quick-actions`（仅 URL，**无 status/ms**） |

- 判定口径：`route` 离开 `pages/home/index` 即「可跳」。
- 说明：找好店「可跳」成立，但列表数据首屏 504（见路径④），页面落错误态——**跳转可用 ≠ 数据可用**，两者分别判定。
- 复跑踩坑（记录以免误判）：自定义组件内的节点（`.home-entry`、`.shop-card`、`.data-state__retry`）在页面级 `page.$$()` 取不到，须先取组件宿主 `*[u-i]` 再查（W117 已记录该行为）。v3 用固定 3.2s 等跳转导致 shops 一度误记为未跳转（实际 3.2s 后已跳转），v4 改为轮询后 4/4 通过。

### 路径④ 首页商品卡 → 一店一档有数据（不通过）

证据：`w121-path34-v4.json` → `paths.path4`；`w121-path4-first-shops.png`、`w121-path4-second-supplement-shops.png`、`w121-path4-shops-first.png`；第三次进入见 `w121-path4-supplement.log`。

- 第 1 次进入：流程**开始** `2026-12-18T21:42:09.133Z`（本地 05:42:09.133）/ **结束** `21:42:44.412Z`（05:42:44.412）——`visits[0].at` 是开始，`run.log` 打印的是结束。结果 `route=pages/shops/index`；`.shop-card` 计数 **0**；页面文本「找好店 按信用分从高到低 筛选 依赖超时 / 熔断 ! 服务暂时不可用 服务开小差了，请稍后重试 重新加载」。
- 第 1 次进入的接口：**未捕获**（`visits[0].net` 为空数组）。原写「`GET /api/v1/cred/merchants?page=1&pageSize=20` → 504/4101ms（请求总数 18 时的末条）」无原始文件支撑，**已撤下**（§九）。
- 第 2 次进入：**开始** `21:42:44.412Z` / **结束** `21:43:20.127Z`，同样 `route=pages/shops/index`、卡片 0、同一错误态文本；`net` 为空数组。
- 第 3 次进入（补充观察，**不用于凑通过**，仅界定抖动还是持续）：本地 `05:51:45` 启动、`T0=21:51:53.637Z`（05:51:53.637），每 2.5s 采样共 10 次，`.shop-card` 始终 **0**；`route=pages/shops/index`、页面文本同上错误态。当次 `net` 为**累计日志**末 6 条（`total=20`、无逐条时间戳、含 `/assist/quick-actions` 这类本流程不会发起的请求），**归属不可证**：该次访问只保留「0 卡片 + 错误态文本、**接口状态未知**」，数值一律不作判定依据（§九-2）。
- 三次进入（第 1 次 05:42:09.133→05:42:44.412；第 2 次 05:42:44.412→05:43:20.127；第 3 次 05:51:53.637→约 05:52:33；均 +0800）均为错误态、0 卡片，跨约 9 分钟未自愈；**不是一次性抖动**。
- 重试按钮探测：`.data-state__retry` 在页面级选择器取不到（组件内节点），3 次探测**点击未真正触发**，因此**不能**据此断言「重试无效」；可断言的是上述三次进入均为错误态、0 卡片。
- 因列表未加载、无 `.shop-card[data-merchant-id]`，`m_2001` 详情首屏（`GET /cred/merchants/m_2001`）、价目 ¥28.00/¥18.00/¥12.00、栈 `[pages/shops/index, pages/shop/detail]`、`options.merchantId`、返回栈——**均缺证据（未执行）**。
- 判定：口径要求「首次进入即出数据」，本轮连列表首屏都未取到数据，**④ 不通过**。

## 五、504/超时阻断源（**订正后**：只列可归属证据，其余标注来源；供另单跟踪，不在本判定内加码）

| 请求 | 数值 | 网关超时 | 归属与本判定关系 |
| --- | --- | --- | --- |
| `POST /acc/auth/miniprogram/login` | **504 / 1311ms**（首次）、200 / 417ms（重试） | acc 1000ms | **可归属**：`w121-path123.json` `path2.rounds[0]`（21:29:01.635Z 起），路径② 失败点 |
| `GET /cred/merchants?page=1&pageSize=20` | 504 / 4101ms | cred 3000ms | 仅见 `w121-path4-supplement.log` 累计末条，**归属不可证**；不能作为路径④首次失败的直接接口证据 |
| `GET /cred/redblack?page=1&pageSize=20&type=MERCHANT&listType=RED` | 504 / 4088ms | cred 3000ms | 同上，**归属不可证**（旁证） |
| `GET /cred/redblack?page=1&pageSize=5&listType=RED&type=MERCHANT` | 200 / 3610ms | cred 3000ms | 同上，**归属不可证**（旁证） |
| `GET /cred/score/mine` | 200 / 3125ms | cred 3000ms | **无原始文件或时刻，已撤下，不作依据** |
| `GET /acc/me` | 200 / 2311ms | acc 1000ms | 仅见补充日志累计末条，**归属不可证** |
| `GET /acc/wallet/summary` | 504 / 2308ms | acc 1000ms | **无原始文件或时刻，已撤下**；「我的」页错误态另由 v4 `mine` 文本支撑 |
| `GET /acc/wallet/flows?...` | 504 / 2516ms | acc 1000ms | **无原始文件或时刻，已撤下** |
| `POST /assist/recommend` | 200 / 3879ms | assist 5000ms | 仅见补充日志累计末条，**归属不可证**；捕获记录未见 405 |
| `GET /assist/quick-actions` | 200 / 1694ms | assist 5000ms | 仅见补充日志累计末条，**归属不可证** |

说明：可归属的客户端 `ms` 计时仅来自 `w121-path123.json`（`ms` 为客户端侧，不是服务端 P99）；其余数值只出现在 `w121-path4-supplement.log:17` 的累计 `net.last`，该日志无逐条时间戳且混有其他访问的请求，**归属不可证**。TimeLimiter 是否真关本会话未取得直接实测证据。

## 六、边界声明（必须与结论同时阅读）

1. 这是**微信开发者工具**冒烟，不是真机冒烟；不写「真机通过」、不写「稳定通过」。
2. 截图仅作留存证据，**未目视核对**；判定依据是 JSON/文本断言（route / options / stack / 请求状态码与耗时 / 页面 outerWxml 文本）。
3. `URLSearchParams` 在小程序运行时仍为 `undefined`，解码依赖 `guard.ts` fallback；**不写「已修复」**。
4. 真机五项（软键盘、地图层级、tabBar、安全区、BUG-018）与网关路由级超时（1s/3s 阈值与 cred/acc 实际时延不匹配）另单跟踪，不在 8.1 判定范围内加码，但**路径②/④ 的失败点确实是这两类问题的外在表现**。
5. 本轮未重启任何后端；仅因开发者工具句柄/模拟器无响应重开 3 次（PID 16100→17852→23188→12176），全部留痕。
6. 验收官不改业务源码 / PRD / tasks / AC，不勾 `tasks.md:42`，不签归档；归档闸门由产品经理与用户走。
7. 旧目录 `docs/qa/8.1-devtools-smoke-20261218b/` 未被覆盖；本次另对其 §8 追加订正记录（只追加，不改历史原始记录）。

## 七、复跑命令

```bash
# 0) 工作目录
cd /c/soft/progrom/Livelihood-Platform

# 1) 环境取证（9 端口/PID/启动时间、HEAD、git status、/health、/gateway/routes）
#    见 env-20261219-0411.txt 内的原始命令与输出

# 2) 构建（必须用当前源码重建）
pnpm --filter @minsheng/miniprogram build:mp-weixin   # BUILD_EXIT=0

# 3) G1/G2 等价检查
#    见 g1g2-checks.txt

# 4) 微信开发者工具（中文路径必须 bash 直调）
/c/soft/微信web开发者工具/cli.bat close --project "C:\soft\progrom\Livelihood-Platform\apps\miniprogram\dist\build\mp-weixin"
/c/soft/微信web开发者工具/cli.bat auto  --project "C:\soft\progrom\Livelihood-Platform\apps\miniprogram\dist\build\mp-weixin" --auto-port 9420

# 5) 四路径（automator ws://127.0.0.1:9420）
node docs/qa/8.1-devtools-smoke-20261219/w121-path123.mjs     # 路径①②
node docs/qa/8.1-devtools-smoke-20261219/w121-path34-v4.mjs  # 路径③④
```

环境要点：前台 `win_bash` 上限 300s（长任务用后台 job）；bash 无 `tee`、无 `/tmp`；automator 位于 `.tmp/mp-audit/node_modules/miniprogram-automator`；API 基址 `http://127.0.0.1:8081/api/v1`（`apps/miniprogram/.env.local:3`）。

## 八、文件清单

| 文件 | 内容 |
| --- | --- |
| `INDEX.md` | 本索引与判定 |
| `env-20261219-0411.txt` | 起点时间、HEAD、`git status --short`（173 行）、9 端口/PID/启动时间、`/health`、`/gateway/routes` 实测 |
| `build-mp-weixin.log` | 构建日志（起止时间、`BUILD_EXIT=0`、`DONE Build complete.`、warning） |
| `g1g2-checks.txt` | G1/G2 等价检查（`globalThis.uni` 0、`process.env` 0、`URLSearchParams` 10 处仅 demo/vendor） |
| `devtools-cli-reload.log` | 开发者工具 3 次重开（PID 16100→17852→23188→12176）与模拟器无响应弹窗记录 |
| `w121-path123.mjs` / `w121-path123-run.log` / `w121-path123.json` | 路径①② 脚本与结果（含 round1 504 / round2 200） |
| `w121-path34.mjs` / `w121-path34-run.log` / `w121-path34.json` | 路径③④ v3（选择器与会话内的中间观察，保留踩坑轨迹） |
| `w121-path34-v4.mjs` / `w121-path34-v4-run.log` / `w121-path34-v4.json` | 路径③④ v4（③ 4/4 通过、④ 两次进入均错误态） |
| `w121-smoke.mjs` / `w121-smoke-run.log` / `w121-smoke.json` | 早期整体脚本与日志（口径未收紧前的探测，仅备查） |
| `w121-path1-login.png` / `w121-path2-after-login.png` | 路径①② 截图（未目视） |
| `w121-path3-{shops,rankings,mine,assistant}.png` | 路径③ 四入口截图（未目视） |
| `w121-path4-first-shops.png` / `w121-path4-second-supplement-shops.png` / `w121-path4-shops-first.png` / `w121-path4-detail.png` | 路径④ 列表错误态与详情页截图（未目视；`w121-path4-detail.png` 为 v3 轮次截图，对应详情页未取到价目的现场） |
| `w121-path4-supplement.log` | 路径④ 第三次进入的逐次采样（10×2.5s，卡片恒 0）、错误态文本、**累计**网络日志末 6 条（`total=20`、无逐条时间戳、归属不可证） |
| `w121-devtools-screen-1.png` | 模拟器无响应弹窗的屏幕截图（wpm 抓取，工具自动描述，未目视） |

## 九、订正记录（2026-12-19，**未重跑**；只订正本 INDEX 表述，原始 JSON/日志/截图未改动）

> 触发：总经理 W125 指出本 INDEX 把部分时延数字写成「同一会话捕获」。以下逐条核实并订正；**四路径判定（②④ 不通过、总判定不通过）不变**。

### 九-1 数值来源逐一核实

检索范围：本目录全部 `*.json/*.log/*.mjs/*.txt`（含 `w121-path123.json`、`w121-path34.json`、`w121-path34-v4.json`、`w121-smoke.json`、各 `*-run.log`、`w121-path4-supplement.log`）；命令 `grep -rn "<数值>" .`。

| 数值 | 原始文件中的出现位置 | 采集时刻 | 处置 |
| --- | --- | --- | --- |
| `3125`（score/mine） | **无**（仅命中本 INDEX 自身） | 无 | **撤下**：无原始文件或时刻，不作为判定依据 |
| `2308`（wallet/summary） | **无**（同上） | 无 | **撤下**：同上 |
| `2516`（wallet/flows） | **无**（同上） | 无 | **撤下**：同上 |
| `510 / 514 / 1311 / 30389`（路径② 首次） | `w121-path123.json` → `paths.path2.rounds[0].net`、`.loginMs` | `2026-12-18T21:29:01.635Z` 起 | **保留**（可归属，② 判定依据） |
| `505 / 317 / 417`（路径② 重试） | `w121-path123.json` → `rounds[1].net` | `2026-12-18T21:29:35.417Z` 起 | **保留**（仅作对照，不计首次通过） |
| `4101 / 4088 / 3879 / 3610 / 2311 / 1694` | 仅 `w121-path4-supplement.log:17` 的 `net.last`（`{"total":20,...,"patched":true}`） | 无逐条时间戳（仅知落在累计窗口内） | **撤销「同一会话/首次进入其后」的归属**；标注**归属不可证**，仅旁证 |

说明：`3125/2308/2516` 应为本轮临时探针的终端输出、未落盘到证据目录，**无法复核，按「缺证据」处理**；`4101/4088/3879/3610/2311/1694` 有文件但无逐条时刻，不能证明属于哪一次访问。除 `w121-path123.json` 可直接复核的六个数外，其余一律不得写成「实测归属」。

### 九-2 supplement 探针与末 6 条归属

- 探针的安装/清空发生在**更早的 v3 脚本**：`w121-path34.mjs:42-44` 执行 `if (globalThis.__w121Patched) return true; __w121Patched = true; __w121Log = []`（v3 于 `05:35:54` 启动，日志自此刻起累计）。
- v4（`w121-path34-v4.mjs`）顶部同一守卫 `if (globalThis.__w121Patched) return true` → **未重装、未清空**，沿用 v3 的累计数组。
- supplement（`w121-shops-supplement.mjs`，本地 `05:51:45` 启动）**只读取** `globalThis.__w121Log`（`tally()`），不安装、不清空；输出 `patched:true`、`total:20`；`tally()` 只打印 `m/u/s/ms`，**不打印每条记录的 `t`（起始时间戳）**。
- 末 6 条含 `GET /assist/quick-actions`：该请求只由**助手页 `onMounted`** 发起（`apps/miniprogram/src/pages/assistant/index.vue:160/211`），而补充流程是 `switchTab(home) → 点找好店`，**不会发起该请求**；它却排在末位，顺序也与「本次访问」不符。
- 结论：这 6 条来自跨多次访问的累计窗口，**无法确认属于 05:51:53 这次访问 → 归属不可证**。该次访问的判定只保留：`route=pages/shops/index`、`.shop-card=0`（10 次采样）、同一错误态文本、**接口状态未知**。
- **追加指引（2026-12-19，W126 只读时序复核，不改删上文）**：本条第一点「安装/清空发生在更早的 v3 脚本……日志自 `05:35:54` 起累计」**不严谨**——`w121-path123.mjs:29-31` 也有同一守卫，且 path123 于 `05:28:27.123Z` 启动时已执行过一次「安装 + 清空」；累计起点是否被 05:29–05:35 之间的 app service 重启重置，**无证据**，应改述为「累计起点不可证」。详见 **§十-6**。

### 九-3 时间口径统一（进入流程的「开始/结束」）

| 访问 | 开始 | 结束 | 依据 |
| --- | --- | --- | --- |
| 第 1 次 | `2026-12-18T21:42:09.133Z`（本地 05:42:09.133） | `21:42:44.412Z`（05:42:44.412） | `w121-path34-v4.json` `visits[0].at` / `w121-path34-v4-run.log` 首条 path4 日志 |
| 第 2 次 | `21:42:44.412Z` | `21:43:20.127Z` | `visits[1].at` / run.log 第 2 条 path4 日志 |
| 第 3 次 | `21:51:53.637Z`（05:51:53.637） | 约 `21:52:33Z`（05:52:33） | `w121-path4-supplement.log` `T0` 与 10×2.5s 采样 |

说明：`visits[].at` 是**进入流程的开始**（脚本构造 visit 记录时打点，早于 `switchTab`/点击），`run.log` 的时间戳是**该次评估完成**（结束）。原 INDEX 把「开始」与「结束」混用，已按上表统一。

### 九-4 结论边界（不因数值撤下而改变）

- **② 不通过**：由 `w121-path123.json` `paths.path2.rounds[0]` 直接支撑——`GET /acc/captcha` 200/510ms、`POST /acc/captcha/verify` 200/514ms、`POST /acc/auth/miniprogram/login` **504/1311ms、code 5002**、`loginMs=30389`、`route` 仍为 `pages/login/index`；第 2 次 200/417ms 才落 mine，**不计首次通过**。
- **④ 不通过**：由 v4 两次访问（`visits[0]`、`visits[1]`）+ supplement 一次访问共同支撑——三次均 `route=pages/shops/index`、`.shop-card=0`、同一错误态文本；列表接口状态**未捕获/归属不可证**，该点如实写「接口状态未知」，不补推测。
- 撤下的仅是无法归属的时延数字；0 卡片、错误态文本、route、`visits[].at`、路径② 网络记录均来自原始文件，未改。
- 仍不写「稳定通过/真机通过」；仍不勾 `tasks.md:42`、不签归档。

### 九-5 机制说明（供后人核对：**没有 WARN 不等于没有 504**）

- `services/gateway/src/main/java/com/msz/gateway/error/GatewayErrorWebExceptionHandler.java`：`isTimeout` 仅判 `TimeoutException`（`:52-53`），命中即映射 `504 / DEPENDENCY_TIMEOUT(5002)`（`:65-66`）；该文件**没有任何日志语句**（`grep -n "log\.\|Logger"` = 0 命中），异常直接冒泡到处理器时**不会打日志**。
- `services/gateway/src/main/java/com/msz/gateway/ops/GatewayFallbackController.java`：只有 `CircuitBreaker` 的 `fallbackUri` 捕获到超时才在 `:70` 打 `log.warn("网关路由超时…")`（`:68-71`）；熔断降级在 `:73` 打另一条 WARN。
- 因此 504+5002 有两条产生路径，其中「`TimeoutFilter` 的 `TimeoutException` 直接冒泡 → `GatewayErrorWebExceptionHandler`」一路**无任何日志**；**不得以「网关日志里没有超时 WARN」否定 504 的存在**。

### 九-6 原始证据完整性

- 本节只改 `INDEX.md`；原始 `*.json/*.log/*.mjs/*.txt/*.png` **未打开写入**。订正前后 sha256 抽样（前 16 位）如下，可复核未变动：

| 文件 | sha256(前16) |
| --- | --- |
| `w121-path123.json` | `5a28927548f171a1` |
| `w121-path34-v4.json` | `e75f2f6dbfb93667` |
| `w121-path34.json` | `47884b0c65f66381` |
| `w121-path4-supplement.log` | `24bc285bba40617b` |
| `w121-path34-v4-run.log` | `0d718a5da4b8f88a` |
| `w121-path123-run.log` | `30183fe53840bae5` |

（其余文件同一时点哈希见本轮 `node -e` 输出；截图未改动。）

## 十、订正记录（token 时序复核，2026-12-19，未重跑）

- 触发：W126（请求号 `w121-token-expiry-recheck-20261219`），对 W121 证据做**只读时序复核**。
- 范围与边界：只读核对 `w121-path123.json`、`w121-path34.json`、`w121-path34-v4.json`、`w121-path4-supplement.log`、`.tmp/handover-launch/logs/gateway.log` 与 acc/gateway 的 TTL 配置；**未重跑 8.1**、未改任何原始 `*.json/*.log/*.mjs/*.png`、未改 `tasks.md:42`、未签字、未 commit；**总判定「不通过」不变**（② 由 `w121-path123.json` round1 的 `login 504/1311ms/code 5002` 直接支撑）。
- 本节只追加；对 §九 的表述只在 §九-2 末尾加了一行指引（加行，未删改原段落）。

### 十-1 网关日志事实（原文行号，`gateway.log`，+08:00）

| 行号 | 时间 | 内容 |
| --- | --- | --- |
| 577 | 03:38:53.420 | `RateLimitFilter` 网关级限流拒绝（全文件仅此一条「限流」） |
| 614–616 | 05:24:22.327 / .321 / .420 | `JwtAuthFilter` 鉴权失败：`/acc/me`、`/assist/recommend`、`/cred/redblack`（缺 Bearer） |
| 617–619 | 05:28:31.311 / .315 / .319 | 同上三条 |
| 620 | 05:29:06.317 | fallback 网关路由超时 `504/5002` |
| 621 | 05:29:43.833 | 同 620 |
| 622 | 05:29:44.119 | 同 620 |
| 623 | 05:36:10.940 | 同 620 |
| 624 | 05:41:32.124 | 同 620 |
| 625 | 05:45:16.023 | `JwtAuthFilter` 鉴权失败 `uri=/api/v1/acc/me` `reason=验签失败或已过期` |
| 626–630 | 05:45:16.037 / .124 / .132 / .139 / .222 | 鉴权失败 `uri=/api/v1/cred/merchants`（同一原因） |

- **05:29–05:55 之间超时 WARN 共 5 条**（620–624，对应 05:29:06.317 / 05:29:43.833 / 05:29:44.119 / 05:36:10.940 / 05:41:32.124）。W126 文中写「七条」，与实际不符（其列举的也是 5 个时刻）；本节按 **5 条**记录。
- **05:41:32.124 之后到 05:45:16.023 之间无任何条目**；**第 630 行 `05:45:16.222` 之后到该文件当时的末尾无任何条目**——包括 05:51:53–05:52:33 那次补充访问期间。
- 全文件没有 429 类限流记录（「限流」仅 577 行一条）；`5002` 出现在 83 行，均为 fallback 超时 WARN 的文案内。

### 十-2 复核期间该日志被外部进程追加（非我方操作）

- 复核开始时：`gateway.log` = **630 行 / 98889 字节 / mtime `2026-12-19 05:45:16.222`**（末条即第 630 行）。
- 复核期间（09:38）有**外部进程**重启网关并**追加**写入：现 670 行 / 103844 字节 / mtime `09:39:38.647`；第 631 行起为 `--- 2026-12-19T01:38:04.441Z start gateway ---`、PID 9392 的启动 INFO，末行 `09:39:38.647 Started GatewayApplication in 83.423 seconds`。
- 该重启不属本轮操作，也不在 W121 证据窗口内；**历史 1–630 行未被改写**：按字节边界核对，前 630 行结束处正好 = **98889 字节**（等于复核开始时的文件大小），第 630 行仍为 `05:45:16.222` 的 `/cred/merchants` 鉴权失败条目。**前 630 行 sha256 前 16 = `6dd731f20bacfaac`**（供后人比对）。

### 十-3 access token 有效期（推算，不打印明文 token）

- `services/acc/src/main/java/com/msz/acc/config/AccProperties.java:196`：`accessTokenTtlSeconds = 900L`（15m 默认）；`services/gateway/src/main/resources/application.yml:312`：`access-token-max-ttl: ${GATEWAY_ACCESS_TOKEN_MAX_TTL:15m}`；`.tmp/handover-launch/*.env` 与 acc/gateway 的 yml 中**未见** TTL 覆盖。
- 签发时刻：`w121-path123.json` round2 `at=2026-12-18T21:29:35.417Z`、`loginMs=3584`，其 net 依次 captcha `505`、verify `317`、login `200/417` → login 完成约 `21:29:36.7Z`（05:29:36.7）→ 到期约 **05:44:36.7**。
- 交叉印证：05:45:16.023 首次出现「验签失败或已过期」，比推算到期晚约 39s，方向一致；此前 05:29:37–05:44:36 之间**没有任何鉴权失败条目**。

### 十-4 三次访问是否在 token 有效期内

| 访问 | 开始（`at`） | 结束（run.log / 末次采样） | 是否在有效期内 |
| --- | --- | --- | --- |
| 路径④ 第一次 | `05:42:09.133` | `05:42:44.412` | **在**（距到期约 2.5 min） |
| 路径④ 第二次 | `05:42:44.412` | `05:43:20.127` | **在**（距到期约 1.3 min） |
| 补充 第三次 | `05:51:53.637`（T0） | 约 `05:52:33` | **已过期约 7.3 min** |

- 因此：**第 3 次进入不再作为独立采样点**——token 已过期，且网关在 05:45:16.222 后无一字、`acc.log` 在 05:46:29.920 后无一字。该次只保留「页面处于错误态、`.shop-card=0`」的**旁证**地位（§九-2 结论不变）。

### 十-5 ④ 的证据强度（明确判断）

- 事实（可复核）：v4 两次访问 `cardCount=0`、`net=[]`、页面文本同为「…依赖超时 / 熔断 ! 服务暂时不可用…」、`route=pages/shops/index`、`detail=null`（未进详情）。
- `net=[]` 的机制含义：`w121-path34-v4.mjs:72/102` 先取 `from=(await getLogs()).length`，随后 `:84/112` 用 `netSlice(from)` 取**该次访问期间新增**的包装记录 → `net=[]` 意味着该次访问期间**累计日志未增长**，即**未观察到新的 `wx.request`**。同一轮 path3 的 rankings、assistant 各有 1 条新增记录（无 status/ms），说明包装器在该轮**是工作的**，`net=[]` **不是**「守卫跳过读取」造成的假空。
- 网关侧：`05:42:09–05:43:20` 期间**没有任何超时/504/鉴权 WARN**（最近一条为 `05:41:32.124`，其后到 `05:45:16` 无条目）→ **不能证明 05:42 发生了 504**；反向也不能仅凭「无 WARN」否认 504（`TimeoutException` 冒泡路径不打日志，见 §九-5）。
- 错误态文本来源：`依赖超时 / 熔断` 是 **acc 服务 5002 的服务端 message**（`services/acc/src/test/java/com/msz/acc/controller/ErrorMatrixTest.java:305` 断言 `$.message` 为该串；网关把 `TimeoutException` 映射为 `504 + 5002`），而 `apps/miniprogram/src` 内**没有**这串文案、也**没有**客户端断路器（`circuit|breaker` 无命中）→ 该文本**只能来自一次真实的 5002 响应体**。
- 但：v3（05:36–05:38）与 v4（05:41–05:43）的 shops 访问 `net` **均为空**，页面却都显示该 5002 文案；`w121-path34.json` 的 `shopsRoute.stack` 为单页 `["pages/shops/index"]`。按源码 `apps/miniprogram/src/pages/shops/index.vue:119-121` `onMounted(() => void load())` → `shops-page.ts` 的 `loadWith` 每次都会 `fetchPage`，**若页面是新实例就必然发请求**；未发请求与「新实例」不符，说明页面可能**未真正重建 / 未走 `onMounted`**（实例或状态被复用）。**未取得源码级状态管理依据**，故只能说：该错误态文本属**先前残留状态**，其原始 5002 响应的时刻**无法归属**。
- **判定**：④ **维持「不通过」**，依据为「三次进入均未出现任何商家卡片（`.shop-card=0`）+ 页面停在错误态」；但**接口层归因下调**：只写「页面处于错误态、无卡片、接口状态未捕获」，**不得写「504 导致 0 卡」**。第 3 次访问降为旁证。

### 十-6 对 §九-2 的指引（已加行，未删改原段落）

- §九-2 首条称「安装/清空发生在更早的 v3 脚本……日志自 `05:35:54` 起累计」，**不严谨**：`w121-path123.mjs:29-31` 也有同一守卫（`if (__w121Patched) return true; __w121Patched = true; __w121Log = []`），而 path123 于 `05:28:27.123Z` 启动 → 若期间 app service 未重启，累计起点应为 **05:29 左右**（path123 安装时清空），v3/v4 均因守卫跳过；`w121-path34-v4.mjs:50-56` 亦不清空（`__w121Log = __w121Log || []`）。
- 若 05:29–05:35 之间 app service 重启过，则起点回到 v3 的 `05:35:54`。`devtools-cli-reload.log` 仅记录 `04:43:15–05:22:56` 那次重启（`old_auto_pid=16100` → `new_auto_pid=12176`），**05:29 之后无重启记录**，但探针守卫无法证明未重启 → **累计起点「不可证」**。
- 结论不变：末 6 条**归属不可证**，不得作为判定依据。

### 十-7 与 W125 订正的冲突点（如实列出）

1. **超时 WARN 条数**：W126 写「七条」，日志实际 **5 条**（620–624）。
2. **§九-2 累计起点**：「v3 `05:35:54` 起累计」→ 改为「**不可证**」（见十-6）。
3. 其余 W125 结论**不受影响**：`3125/2308/2516` 仍撤下；`4101/4088/3879/3610/2311/1694` 仍为归属不可证；② 不通过仍由 `w121-path123.json` round1 的 `login 504/1311ms/code 5002 + loginMs 30389` 支撑；④ 不通过不变但归因下调。

### 十-8 原始证据未改（sha256 前 16 / 大小 / mtime）

| 文件 | sha256(前16) | 大小(字节) | mtime(UTC) |
| --- | --- | --- | --- |
| `w121-path123.json` | `5a28927548f171a1` | 6400 | `2026-12-18T21:31:01.721Z` |
| `w121-path34.json` | `47884b0c65f66381` | 2533 | `2026-12-18T21:38:02.636Z` |
| `w121-path34-v4.json` | `e75f2f6dbfb93667` | 4651 | `2026-12-18T21:43:20.129Z` |
| `w121-path4-supplement.log` | `24bc285bba40617b` | 1229 | `2026-12-18T21:52:33.518Z` |
| `w121-path34-v4-run.log` | `0d718a5da4b8f88a` | 1647 | `2026-12-18T21:43:21.120Z` |
| `w121-path123-run.log` | `30183fe53840bae5` | 1996 | `2026-12-18T21:31:02.234Z` |
| `gateway.log`（前 630 行） | `6dd731f20bacfaac` | 98889 | 末条 `2026-12-19 05:45:16.222` |

（`gateway.log` 全文在复核期间被外部进程追加至 103844 字节，见十-2；**我方未写入**。上表哈希与 W125 一致，可证明原始 JSON/日志未被本轮改动。）

### 十-9 本轮未做与待办

- 未重跑 8.1、未新建证据目录、未改 `tasks.md:42`、未签字、未 commit、未写「通过/稳定通过/真机通过」。
- 待性能根因修复后，由总经理另行派单按同一口径**独立复跑 8.1**（新建证据目录）；届时 ④ 需以「页面新实例 + 有接口记录」为前提重测。
