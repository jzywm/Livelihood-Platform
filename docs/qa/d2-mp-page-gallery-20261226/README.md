# D2 MP 页面图册：执行说明（W236）

本目录只在内存与运行窗口允许时准备「MP 页面图册」的拍摄方案和采集脚本。本轮（2026-12-26）**没有运行采集**：没有启动微信开发者工具、没有起后端栈、没有构建、没有真实 MP 截图。当前真实 MP 截图与 PNG/JSON 产物均为 **0**；`docs/qa/d2-mp-page-gallery-20261226/mp/` 尚未创建。

## 1. 文件

| 文件 | 用途 |
|---|---|
| `PLAN.md` | 口径、14 页路由/query/期望态、断言清单、失败降级与当前未取得项 |
| `capture.mjs` | Node ESM 采集脚本，只连已打开的开发者工具，逐页采集并写 JSON/PNG |
| `assertion-template.json` | 页级 JSON 字段模板；`_template: true`，**不是任何页面的采集结果** |
| `README.md` | 本文件：执行步骤、参数、产物、退出码、INDEX 回填与 D1 差异 |

采集时产物默认写到 `docs/qa/d2-mp-page-gallery-20261226/mp/`。每个页面一对文件：

- `D2-mp-<两位序号>-<page>-<实际state>.png`
- `D2-mp-<两位序号>-<page>-<实际state>.json`（同名）

`state` 只允许 `normal`、`degraded`、`failed`。文件名中的 `state` 是**实际**结果，不是 `PLAN.md` 里的期望态。

## 2. 前置条件（操作者先完成）

1. **内存硬闸门**：先运行原版 `.tmp/memprobe/mem.ps1`，解析 `FREE_GiB`。**低于 4.00 GiB 不启动任何重作业**，也不要打开开发者工具。脚本启动时会再运行一次原版 mem.ps1；不满足立即退出（退出码 2）。
2. **后端栈**：本机 `8080`–`8088` 九个端口均在监听（acc 8080、gateway 8081、assist 8082、aicore 8083、delivery 8084、cred 8085、prod 8086、trade 8087、profile 8088）。脚本只探测，不启动服务；任缺一个退出码 2。
3. **构建产物**：`apps/miniprogram/dist/build/mp-weixin/project.config.json` 必须存在。脚本读取该路径做存在性自检，**不构建**、不改 `urlCheck`。
4. **automator**：已安装 `.tmp/mp-audit/node_modules/miniprogram-automator`（既有实测版本 **0.13.0**）。脚本只用这个既有包，不安装依赖；目录不存在或包信息读不到时退出码 2。
5. **开发者工具已由操作者手动打开，并且 automator 端口在监听**。脚本不启动、不关闭开发者工具，不调用 `cli.bat`。示例（在确认内存 ≥ 4.00 GiB 后，由操作者执行）：

   ```bat
   "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat" auto --project "C:\soft\progrom\Livelihood-Platform\apps\miniprogram\dist\build\mp-weixin" --auto-port 9420
   ```

   脚本默认连接 `ws://127.0.0.1:9420`，可用 `--auto-port` 或 `--ws-endpoint` 覆盖。历史上 18888、9222、14615 是其它用途端口，本方案不把它们作为 automator 端口。
6. **登录态与种子**：采集前须有有效的小程序登录会话；`m_2001`、`item_9001`、`act9001`、`O-190000000000000003`、`O-190000000000000004`、榜单 21 条、订单 24 条等数据与 D1 同份前提。脚本不登录、不处理验证码、不提交表单、不提交订单/评价/OCR、不展开订单详情、不重灌种子。
7. **设备与缩放**：在开发者工具中选 iPhone X 模拟器并尽量把模拟器缩放到 100%。脚本不能控制窗口缩放；若 automator 返回的 PNG 不是 375×812，脚本按 `failed` 记录并保留原图，不缩放、不裁剪、不伪造。

## 3. 先看计划，再实际采集

```powershell
# 只打印 14 页计划；不运行 mem.ps1、不探端口、不连 automator、不写文件、不创建输出目录
node docs/qa/d2-mp-page-gallery-20261226/capture.mjs --dry-run

# 手动跑原版内存采样（操作者）
powershell -NoProfile -ExecutionPolicy Bypass -File .tmp/memprobe/mem.ps1

# 打开后端栈、开发者工具、登录与准备种子（均由操作者执行；本脚本不负责）
# ...

# 先小范围试采一页
node docs/qa/d2-mp-page-gallery-20261226/capture.mjs --only 01

# 或按页面短名
node docs/qa/d2-mp-page-gallery-20261226/capture.mjs --only shop-detail,logistics

# 全量 14 页
node docs/qa/d2-mp-page-gallery-20261226/capture.mjs
```

`--only` 支持两位数序号、`home` 这类 page 短名，也兼容 `shop/detail`、`merchant/ocr`、`order/confirm`、`order/list` 这类带 `/` 的写法。脚本按 `PLAN.md` 的 01–14 页序执行。

## 4. 参数与退出码

| 参数 | 说明 |
|---|---|
| `--out <dir>` | 输出目录，默认 `docs/qa/d2-mp-page-gallery-20261226/mp` |
| `--only <list>` | 只采集指定页面，逗号分隔；未知页面为参数错误 |
| `--dry-run` | 只列计划，不测内存、不探端口、不连 automator、不截图、不写文件 |
| `--auto-port <port>` | automator 端口，默认 9420 |
| `--ws-endpoint <url>` | 完整 automator 地址；只接受 `ws://` |
| `--help` | 显示用法 |

| 退出码 | 含义 |
|---|---|
| `0` | 本次选中的页面没有 `failed`；`degraded` 不算脚本错误 |
| `1` | 至少一页 `failed` |
| `2` | 内存门槛、端口、文件、automator 连接/通道等前置或采集通道失败 |
| `64` | 参数错误（未知参数、缺值、`--only` 未知页面、端口非法等） |
| `0` | `--dry-run` 自身（不启动采集） |

## 5. 执行流程与产物口径

1. 运行原版 mem.ps1，打印整份输出并解析 `FREE_GiB`；低于 4.00 立即退出。
2. 检查构建产物、automator 目录/版本；探测 8080–8088 与 automator 端口的 TCP 监听；任一不满足退出码 2。
3. 连接 automator，安装一次 `wx.request` 补丁，只把 `/api/v1` 请求记入内存日志（不落盘、不改变请求本身）。
4. 逐页：清空内存日志 → 统一用 `reLaunch(routeWithQuery)` 打开目标页（含 tabBar 页，强制重新触发页面加载；不用 `switchTab`/`navigateTo`）→ 在 15 秒窗口内轮询路由、页面文本、DOM 标记与网络记录 → 截图并校验 PNG 签名与 IHDR → 判定实际 `state` → 写同名 PNG/JSON。
5. 每页单独 `try/catch`；单页抛错后写该页 `-failed.json`（通常无图），继续下一页。
6. 脚本不点击登录、提交订单、评价、OCR 或展开订单详情；只在页面上做导航、读取与截图。
7. 脚本使用 `os.tmpdir()` 下的系统临时目录存放待写 PNG，结束后删除；**不写仓库 `.tmp`**，不删 `.tmp/mp-audit`、`.tmp/memprobe` 或既有历史目录。
8. 每次采集某页前，脚本只删除输出目录中本页旧的 `D2-mp-<seq>-<page>-*.png` / `*.json`，不会删除其它文件或目录。避免旧状态与本次状态同时留在 `mp/`。若需保留历史版本，请先复制到输出目录外再重跑。

### 状态判定

- `normal`：期望态为 `normal`；实际路由与必需 query 对得上；截图成功且 IHDR 为 375×812；文本、DOM、网络断言全部成立。
- `degraded`：路由到达、截图合规，但至少一项文本/DOM/网络断言未成立；或该页期望态本来就是 `degraded`（09 物流页）。
- `failed`：导航抛错、实际路由/必需 query 不符、截图未取得、截图 IHDR 不是 375×812，或该页采集过程抛出未捕获异常。若取得有效 PNG 但尺寸不合规，保留原图为失败证据；完全取不到有效 PNG 时只写 JSON，不生成 PNG。
- 09 物流页期望态为 `degraded`：两个接口 404/业务 code 3006 与 `对象不存在` 都按实际记录；若接口后来返回别的状态，断言按实际失败，状态仍不写成 `normal`。

### JSON 字段

`assertion-template.json` 是字段模板；实际 JSON 由脚本写出，主要字段包括：

- `seq`、`page`、`route`、`query`、`routeWithQuery`、`actualRoute`、`actualQuery`
- `state`、`expectedState`、`capturedAt`
- `viewport`：`width`/`height`/`device` 加 `screenshotWidth`/`screenshotHeight`/`matchesScreenshot`
- `apiRequests`：实际 `/api/v1` 请求，字段为 `method`、`url`、`status`，实际出现时含 `code`、`ms`、`fail`
- `textDigest`（可见文本前 800 字符）、`textLength`（截断前长度）、`expectedText`
- `assertions.route` / `.expectedText` / `.dom` / `.network` / `.screenshot` 的逐项 `pass` 与原始计数/匹配结果
- `screenshot`（文件名或 `null`）、`notes`、`captureTool`

`route` 是不带 query 的路径；`query` 单列；`routeWithQuery` 是实际导航目标；`actualRoute`/`actualQuery` 来自 `getCurrentPages()`。`url` 是相对主机的 `pathname+search`；`status` 为 `null` 表示请求未收到 HTTP 响应（此时通常还有 `fail`）。

## 6. 如何回填 INDEX

采集结束后再在 `docs/qa/d2-mp-page-gallery-20261226/INDEX.md` 建一张表，一行对应一个**实际存在的** PNG/JSON 对；没有取得的页面用占位行或「未取得（原因）」，不得拿旧图、H5 图、其他目录的图顶替。建议列：

| 序号 | 页面 | 路由（query） | 期望态 | 实际 state | 图文件名 | JSON 文件名 | 截图 IHDR | 断言摘要 |
|---|---|---|---|---|---|---|---|---|

回填规则：

- 路由以该页 JSON 的 `route` + `query`（完整目标看 `routeWithQuery`；实际到达看 `actualRoute` + `actualQuery`）为准，不按记忆填写。
- `实际 state` 照抄 JSON 的 `state`；`图文件名`/`JSON 文件名` 照抄目录中的实际文件名，缺失写「未取得」及原因。
- 截图 IHDR 照抄 JSON 的 `viewport.screenshotWidth` × `screenshotHeight`，并说明是否等于 375×812；不等于时照实写。
- 断言摘要只写实际失配项或实际命中的接口/文本/DOM 计数；不写「页面级通过」「整页全绿」「人工核对」「已验收」。
- 若某页 `state=failed` 且没有 PNG，图册中不要放别的图片顶位；INDEX 的图文件名写「未取得（原因）」。

本目录当前**没有** `INDEX.md` / 图册 HTML：真实 MP 产物尚未取得，不能先造空行或占位结论。

## 7. 与 D1（H5 图册）的差异

- D1 是 H5，经浏览器链路采集；D2 是微信小程序，经受控的 `miniprogram-automator` 连接开发者工具采集。两条链路的证据不能互换，D1 的 PNG 不能当 MP 图。
- D1 以 `httpStatus` 记录浏览器侧关键请求；D2 用 `apiRequests` 记录 `wx.request` 实际发出的 `/api/v1` 请求，除 `method/url/status` 外，实际出现时带业务 `code`、`ms`、`fail`。
- D1 的 `viewport` 是字符串（如 `375x812`）；D2 的 `viewport` 是对象，并单列截图 IHDR 的实际宽高与 `matchesScreenshot`。
- D1 的 `state` 包含 `empty` / `unreachable` 等口径；D2 只允许 `normal` / `degraded` / `failed`，不可达与错误态记 `degraded`，截图/导航/路由失败记 `failed`。
- D2 新增 `expectedText`、`assertions`（逐项 `pass` 与原始计数/匹配结果）、`captureTool`，便于审稿人复核，不替代验收判断。
- D1 的 H5 首屏证据里出现过 OPTIONS 预检、订单展开后的详情 GET 等；D2 的 `wx.request` 日志没有浏览器预检，脚本也不点击展开，不把这些额外请求列为首屏断言。实际发生的请求仍原样记入 `apiRequests`。
- D2 的截图必须是现场采集并校验 375×812；历史 `w121-path1-login.png`（149×321）和 `W188-MP15-01-assistant-welcome.png`（306×660）只作为尺寸反例记录在 `PLAN.md`，不能复制进本目录。

## 8. 本轮未执行与残留

- 真实 MP 截图：**0 张**；真实 MP JSON：未产生。
- 本轮没有打开微信开发者工具、没有起容器栈、没有构建、没有压测、没有改 07/08/H5 图册或业务代码、没有 commit、没有勾 tasks。
- 仓库 `.tmp` 中本单新增残留：0；脚本只使用系统临时目录。
- `capture.mjs` 只做了 `node --check` 语法检查，未运行 `--dry-run` 或实际采集；实际采集须等操作者满足内存、端口、工具窗口与登录态。
