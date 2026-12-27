# W160 / W156 8.3b 容器内八主线两端页面级走查报告

- 工单：**W160**（软件公司-总经理 派；替换已取消的 W158），承接 W156 8.3b 容器内走查。
- 执行：软件公司-测试工程师（Bot）。
- 走查日期：2026-12-21（UTC）；本证据目录：`docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/`（下称 `C/`）。
- 本报告只记录实测结果，**不判定 8.3 / 4.2 / 4.3 是否通过**，不勾选 tasks.md，不 commit。
- 截图均**未经人工目视核对**；Bot 位图转写验证码为程序化转写、**非真人目视**。

## 1. 范围、口径与红线

- H5（容器 nginx `http://127.0.0.1:15173/`，响应层把内嵌 API base `:8081` 改写为 `:18081`，交付文件未改）与微信开发者工具 automator（基础库 3.18.2）两端页面级走 01–08。
- MP 走查使用独立临时构建 `.tmp/w156/mp-18081`（`VITE_API_BASE_URL=http://127.0.0.1:18081/api/v1`），**未覆盖** `apps/miniprogram/dist/build/mp-weixin` 旧 dist。
- 01 验证码：由执行 Bot 读 ASCII 位图转写后输入；未调用 test-answer；未关闭验证码/鉴权/限流/熔断。
- R6：01 登录一次后复用登录态（R6）；R3：走查数据仅内存流转（R3）；R5：重作业串行（R5）。
- 宿主运行态未改动：9 个宿主服务（7 Java + assist + aicore）、宿主 H5 5173（PID 1436）、宿主容器均未动；未 down/重启容器栈的收尾由总经理执行（`impl/compose-down.txt`、`impl/down-end.txt`）。
- 08 结论仅写「**mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）**」，并附四条边界（见 §7.6）；不写「OCR 通过」「容器通过」。
- 密钥/token/签名一律脱敏；脱敏记录见 `REDACTIONS.md`；扫描见 `SECRET-SCAN.txt`。

## 2. 结论摘要（逐组）

| 组 | H5（15173） | MP（automator） |
|---|---|---|
| 01 登录 | **通过**：页面验证码→verify 200→登录 200→落首页；`#/` 可见（attempt9 8 请求，含 GET captcha / verify / login 等） | **通过**：取图→转写→verify 200→登录 200；login-submit 瞬时路由为 `pages/mine/index`，随后 02 进入 `pages/home/index`，主轮末路由为 `pages/assistant/index`（01-login 5 请求：200×4、500×1；500 为 score/mine，属 06 缺陷） |
| 02 首页 | **通过**：入口 shops/rankings/mine/assistant/itemDetail/seckill 可见，推荐 10 节点、POST /assist/recommend 200 | **通过**：3 请求均 200，`pages/home/index` 渲染 |
| 03 一店一档 | **阻断**：03 步 `waitForTimeout(innerText 含'店铺编号')`；`cred/merchants/{id}` 500（cred AES 解密缺陷，见 §10）或网关 504（冷态）；组内 01–07 各轮均未通过 | **阻断**：列表 `cred/merchants` 200，详情 `cred/merchants/m_2001` 500（同 cred 缺陷） |
| 04 下单 | **阻断**：详情/确认页接口 200/504 交替，`[data-action=purchase]` 或 `.confirm-page__submit` 未出现（attempt9 04：504×3）；未产生订单 | **阻断**：确认页可达，提交 `POST trade/orders` 500（trace `mxx0zy1p-rxh93wfq`，月表缺失，见 §10） |
| 05 订单/红黑榜 | **红黑榜通过**（旧口径称「05 红黑榜」，2 请求 200，2 条红榜 m_2007 94 分、m_2001 92.5 分）；**我的订单阻断**：`.order-card` 未出现（因 04 未下单且接口 200/504 交替） | **页面可走**：05 步 done，2 请求均 200；订单数据受 04 未下单影响（空态） |
| 06 我的 | **阻断/受限**：`GET /cred/score/mine` 500（cred AES），`acc/wallet/summary`、`flows` 504；`flowCount=0`、`hasMerchantEntry=false`（无商户入口、无流水） | **页面可走但受限**：score/mine 500，wallet 200×2；06 步 done |
| 07 AI 助手 | **通过**：对话内推荐卡 **5 张、理由 25 条**（每卡 5 条）；对话请求 GET×3 + POST×2 均 200；截图 `h5/attempt9/shots/`、DOM `h5/attempt9/07-assistant` 字段 | **通过**：07 步 done，5 请求均 200（欢迎页 4 + 对话 1）；`assistant07` 记录 **5 卡 25 理由**；截图 `shots/W156-MP-17/18` |
| 08 证照上传/OCR | **mock 链路闭环可走通（M1 口径）**：真实页面登录→OCR 页面→选图上传→mock-oss 200→提交 OCR 202→task 200 SUCCEEDED；详见 §7。**四条边界成立** | **阻断**：三次尝试均未登录成功/栈已关闭（见 §7.7、§9）；无 MP 08 成功轮 |

> 01–07 的通过**不混入** 08；08 的 mock 口径**不外推**到 01–07 或真实链路口径。以上为实测记录，判定权在 PM/用户/验收官。

## 3. 时间线（UTC）

| 时间 | 事件 | 证据 |
|---|---|---|
| 03:52:01Z | `STACK-READY`；12 容器 Up/healthy，15173/18081 可达 | `impl/STACK-READY.txt`（`docs/qa/w156-8.3b-container-walk-20261221/impl/`） |
| 04:41:43Z | 走查前环境快照（12/12 healthy；宿主 9 服务 PID；15173/18081/18083 监听 PID 5532；5173=1436） | `C/env/env-before.json`、`env-before.txt` |
| 05:13:35Z | aicore mock-oss CORS 风险探测（Origin 15173 预检 400 无 ACAO） | `impl/aicore-mock-oss-cors-probe.txt`（总经理）；本单 `env/demo-login/frontend-entry-scan.json` 等 |
| 05:14–06:04Z | 取图/冷态/网关日志失败轮 attempt1–5（含首轮 captcha 504） | `C/h5/attempt1..5/`、`C/h5/capture-failures/` |
| 06:05:43–06:08:31Z | H5 走查 attempt6（39 请求；03/04/05-orders 阻断） | `C/h5/attempt6/h5-walk.json` |
| 06:30:39–06:31:13Z | attempt7（登录后未落首页，阻断） | `C/h5/attempt7/h5-walk.json` |
| 06:35:27–06:37:08Z | attempt8（23 请求，03/04/05-orders 阻断） | `C/h5/attempt8/h5-walk.json` |
| 06:51:48–06:53:37Z | **attempt9**（27 请求，01/02/07 完成、05-rankings 完成，03/04/05-orders 阻断） | `C/h5/attempt9/h5-walk.json` |
| 06:47:22–06:59:52Z | resume-r1（写盘 ENOENT）/r2/r3（后两轮含 02/07 通过、03/04/05-orders 阻断） | `C/resume-r1/`、`resume-r2/`、`resume-r3/` |
| 07:55:47.589Z | **Option A**：aicore 容器重建（镜像不变 `fbb66c083248…`），env `AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:15173`，**不再发布 18083**；nginx 增 `location /aicore/mock-oss/ → aicore:8083` | `impl/optionA-aicore-after.txt`、`impl/optionA-nginx.diff`、`impl/h5-window-nginx.conf` |
| 07:58:11Z | 经 15173 发无效签名 POST → 403（code 2002，trace 9443ca10a630e0d2）；容器 aicore 记录 403；宿主 aicore 计数不变 | `impl/optionA-nginx-proxy-probe.txt` |
| 08:01:32–08:01:33Z | 总经理「选项 A 真实上传探针」（**非 08 页面走查证据**）：uploads 200、mock-oss 200、`POST /aicore/ocr` **500** code 5000 | `impl/optionA-real-upload-probe.txt`、`C/08/aicore-container.log` line 63/64/66/67 |
| 08:04:24–08:09:46Z | MP attempt3-fail：01 登录未落 mine、03 `.home-entry[data-entry=shops]` 不存在等；7 张截图 | `C/mp/attempt3-fail/mp-walk.json` |
| 08:30:34–08:33:21Z | **MP 主轮（走查结束，04 阻断）**：01/02/05/06/07 done；**04 error「未解析到订单号」**；03 done（详情 500） | `C/mp-walk.json`、`C/0x-*/requests-MP.json` |
| 08:31:45Z / 08:41:28Z | 网关 504/5002；trade 下单 `POST /trade/orders` 500 code 5000「Table 'trade.order_202612' doesn't exist」 | `C/defects/gateway-504-*.log`、`trade-order-table-missing-*.log` |
| 08:38:32Z | MP-04 续轮：仅 1 条 `POST /assist/chat` 200；`resume-mp-04b` 08:42:00.191Z `POST /trade/orders` 500 | `C/resume-mp-04/meta.json`、`C/resume-mp-04b/requests-04-submit.json` |
| 08:54:54.643–08:54:56.548Z | 容器内演示登录 3 账号（见 §8） | `C/env/demo-login/run2.txt` |
| 09:03:07Z | 08 走查窗口起点：宿主 aicore 日志 1560 行、mock-oss=3、OCR=2、uploads=7；容器 aicore 日志 662 行、mock-oss=2、OCR 前缀=2 | `C/08/window-start.txt` |
| 09:13/09:21Z | H5 08 失败轮：token 注入缺 role；走错验证码 | `C/08/h5/attempt1-token-inject-role-missing/`、`attempt2-wrong-captcha/` |
| 09:17–09:26Z | H5 08 真实页面登录失败轮（3 次验证码重取，仍错） | `C/08/h5/a-real-login/` |
| 09:31:42Z | H5 08 真实页面登录成功（13800002222，MERCHANT acc_1002）；验证码 PEHD | `C/08/h5/login-ok/` |
| 09:31:48.441Z / .477Z | 容器 aicore：`POST /aicore/ocr/uploads` 200（line **819**）、`POST /aicore/mock-oss/...` 200（line **820**） | `C/08/aicore-container.log` |
| 09:37:42.021Z | H5 提交 `POST /aicore/ocr` → **202**；容器 aicore line **854** 09:37:42.289Z | `C/08/h5/submit-round/requests.json`、`C/08/aicore-container-requests-08.txt` |
| 09:37:43–09:45:47Z | 任务 finishedAt 09:37:43.395Z；09:45:47.719Z 轮询 200，终态 **SUCCEEDED**，含 5 个识别字段 | `C/08/h5/ocr-task-9846.json`、`ocr-result-9846.json` |
| 09:43:50–09:46:06Z | MP 08 attempt1 失败：`timeout: mine after login`，页面文案「验证码不正确或已过期，请重新获取」（只记页面现象，根因未判定） | `C/08/mp/attempt1-fail/walk-failure.json` |
| 09:49:00–09:51:56Z | MP 08 attempt2 失败：同上（captchaId `cap_128433575124013056`） | `C/08/mp/attempt2-fail/walk-failure.json` |
| 09:49:31Z | 宿主 aicore 窗口复核：1560 行、mock-oss=3、OCR=2、uploads=7，均与窗口起点相同 | `C/08/host-aicore-window-20261221.json` |
| 10:00:41Z | 总经理完成 `docker compose down`（down_exit=0） | `impl/down-end.txt`、`impl/compose-down.txt` |
| 10:03:02Z / 10:03:37Z | 关闭 devtools；清理进程 | `impl/devtools-quit.txt`、`impl/cleanup-processes.txt` |
| 10:04:04Z | 走查后环境快照：compose 0/0；15173/18081/18083 不可达；**宿主 5173 仍 200 且 sha 不变**；宿主 9 服务 PID 不变 | `C/env/env-after.json`、`env-after.txt` |
| 10:09:18–10:09:46Z | MP 08 第三次取图：栈已 down，页面「网络连接失败」；截图 `shots/W160-MP-90-capture-failed.png` | `C/08/mp/01-capture-failure.json`、`01-capture-failure.txt` |
| 10:15:11–10:15:48Z | 9420/18888/5415 无监听；无 wechat/devtools/chrome；docker ps 仅剩 minsheng-redis、minsheng-mysql | `C/env/devtools-closed.txt` |
| 10:23:30Z | 宿主 aicore 终扫：1560 行、3/2/7 不变；窗口新增行 0、新增 mock-oss 0、新增 OCR 0 | `C/08/host-aicore-final-check-20261221.json` |
| 10:26Z 起 | 脱敏复核、复扫、清单与报告落盘；本报告自引用文件与根目录总报告、索引由总经理收尾补齐 | `C/REDACTIONS.md`、`C/SECRET-SCAN.txt`、`C/SHA256SUMS.txt` |

> 注：`08:01:32Z` 容器侧那次 500 是总经理的选项 A 上传探针（非本单 08 页面证据），在本单 08 走查窗口（09:03:07Z 起）之外；窗口内 `POST /aicore/ocr` 恰 1 次（202）。

## 4. 环境前后对照

| 项 | 走查前（04:41:43Z） | 走查后（10:04:04Z） | 证据 |
|---|---|---|---|
| compose 容器 | 12/12 Up healthy（acc/cred/prod/profile/aicore/assist/trade/delivery/gateway/h5 + mysql/redis） | **0/0**（收尾 down） | `env/env-before.json`、`env-after.json` |
| 15173 | 200 / 578,428B / sha `1d47544e0fe85a8428c68af6ca34ddbb15c6db39a44f36cbe45c510fa596c327` | fetch failed | 同上 |
| 18081 | `/acc/captcha` 504（冷态；后续 200） | fetch failed | 同上 |
| 18083 | 尚未发布（Option B 期由 5532 转发；Option A 后无发布、宿主无监听） | fetch failed | `impl/18083-before.txt`、`impl/optionA-aicore-after.txt` |
| 宿主 H5 5173 | 200 / 578,426B / sha `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`，PID 1436 | **仍 200、同 sha、同 PID** | `env/env-before.json`、`env-after.json` |
| 宿主 7 Java + assist + aicore | acc 13332/8080、gateway 11220/8081、cred 6700/8085、prod 14120/8086、trade 11608/8087、profile 8520/8088、delivery 11852/8084、assist 24204（父 3736）、aicore 21164（父 2604） | **PID 全部不变** | `env/env-before.json`、`env-after.json`、`impl/final-close-check.txt` |
| devtools/Chrome | 走查前：5415 无监听、无 chrome（自起专用 Chrome `--remote-debugging-port=5415 --user-data-dir=<repo>/.tmp/w156/chrome-cdp-20261221` 于 13:03:51+08:00 起，仅访问 15173/18081） | 9420/18888/5415 无监听；无 wechat/devtools/chrome 进程 | `env/chrome-cdp-started.txt`、`env/devtools-closed.txt` |
| repo HEAD / porcelain | `97898e3847866a02b0d3211f9ff63089e9fba41f` / 253 行 | 同 HEAD；porcelain 258 行（本轮新增均为 `C/` 新证据文件，未改源码/tasks） | `env/env-before.json`、`env-after.json`、§11 实测 |

- 容器镜像（`env/env-before.json`）：aicore `fbb66c083248…`（W156 重建版，含 W154 代码与 python-multipart 0.0.37）；gateway `068fb283e892…`；h5 `nginx:1.27.5`/`nginx:1.27-alpine`；其余 6 服务 `msz/*:0.1.0-SNAPSHOT`。
- 宿主镜像清单与容器名/启动时间见 `env/env-before.json`；`docker compose ps` 前后见 `env/compose-ps-before.txt`、`compose-ps-after.txt`（后者仅表头）。

### 4.1 H5 交付文件与 nginx 改写

- 宿主交付文件走查前后均为 **578,426B / sha `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`**（`env/env-before.json`、`env-after.json` 的 5173 探测；交付目录文件未改）。
- 容器 15173 返回 **578,428B / sha `1d47544e0fe85a8428c68af6ca34ddbb15c6db39a44f36cbe45c510fa596c327`**：差 2 字节来自 nginx `sub_filter 'http://127.0.0.1:8081' 'http://127.0.0.1:18081'`（每处 8081→18081 多 1 字节）；只改 HTTP 响应，不写文件（`impl/optionA-nginx.diff`）。
- nginx 只新增窗口期响应改写与 `location /aicore/mock-oss/`；**未关闭鉴权/验证码/CORS 校验**；改动文件在 `impl/h5-window-nginx.conf`（不进仓库、不替换交付包）。

## 5. H5 01–07 结果（15173 页面 + 18081 网关）

走查执行脚本为 W138 判据适配版（存档 `C/scripts-archive/`）；失败轮原样保留（§9）。最终有效轮为 **attempt9 + resume-r2 + resume-r3**（r2/r3 为 attempt9 后针对阻断组的续走）。

### 5.1 各轮请求计数（captured URL 字段，`request-hostport-stats.json` 同口径）

| 轮次 | 起止（UTC） | 请求数 | host:port | 阻断 |
|---|---|---|---|---|
| attempt6 | 06:05:43–06:08:31 | 39 | 18081×39 | 03/04/05-orders |
| attempt7 | 06:30:39–06:31:13 | 6 | 18081×6 | 01 登录后未落首页 |
| attempt8 | 06:35:27–06:37:08 | 23 | 18081×23 | 03/04/05-orders |
| **attempt9** | 06:51:48–06:53:37 | 27 | 18081×27 | 03/04/05-orders |
| resume-r1 | 06:47:22–06:48:35 | 13 | 18081×13 | 02/03/05/06/07 写盘 ENOENT + 04/05 |
| resume-r2 | 06:54:34–06:56:19 | 16 | 18081×16 | 03/04/05-orders |
| resume-r3 | 06:58:07–06:59:52 | 16 | 18081×16 | 03/04/05-orders |

- 全部轮次无任何请求打到 `127.0.0.1:8081` / `:8083` / `:18083`（§12）。
- `captcha-phase.json` 仅取图；`testAnswerCalls=0`（各 `h5-walk.json`）；01 使用页面真实验证码，读图方式为 Bot ASCII 位图转写（非真人目视）。
- attempt9 通过组请求分布：01-login 8（GET 4/OPTIONS 1/POST 3；200×7、NO_STATUS×1 为跨域预检缓存）、02-home 3（200×3）、03-shop-profile 3（200×2、504×1）、04-order 3（504×3）、05-rankings 2（200×2）、06-mine 3（500×1、504×2）、07-assistant 5（200×5）。
- resume-r2 分布：02 3×200；03 200/500；04 4（200×3、504×1）；05-rankings 2×200；06 3（200×2、500×1）；07 2×200。
- resume-r3 分布：02 3×200；03 200/504；04 4（200×2、504×2）；05-rankings 2×200；06 3（500×1、504×2）；07 2×200。

### 5.2 逐组要点与关键行号

- **01 登录（通过）**：captcha `GET /acc/captcha?type=IMAGE` 200 → `POST /acc/captcha/verify` 200 → `POST /acc/auth/login`（或小程序登录路径，按 H5 实际）200 → 落 `#/`。请求与 DOM 回读见 `h5/attempt9/h5-walk.json` 的 `groups.01-login`（`loginOk`、`clickMethod`、`filledLengths`、`note`、`requests`、`hash`）与 `01-login/` 对应截图；验证码读图 sha 见 `h5/attempt9/captcha-phase.json`。账号 **13800001111**。
- **02 首页（通过）**：`groups.02-home`（`entries` 6 个入口、`recommendNodes=10`、`requests` GET /acc/me 200、GET /cred/redblack 200、POST /assist/recommend 200；`recommend` 记录 POST 业务体 `{"trustedOnly":false}`）。
- **03 一店一档（阻断）**：各轮均在 `innerText.includes('店铺编号')` 或 `.shop-card` 处超时；`cred/merchants/m_2001` 返回 500（AES 解密，`defects/cred-aes-*.log` trace `3d6cd158-829d-4dae-b0d0-446cac9f736c`、`acbb5c6e-e5a2-404a-92b8-19990a651bf0`）或网关 504/5002（冷态重试）。H5 未进入商户详情页。
- **04 下单（阻断）**：`item_9001` 详情/规格可 200；`[data-action=purchase]`（attempt9）或 `.confirm-page__submit`（r2/r3）未出现/超时；请求 200/504 交替，未产生订单，无法进入支付/结果页。失败截图与 DOM 见 `h5/attempt9/shots/`、`resume-r2/shots/`、`resume-r3/shots/`。
- **05 红黑榜 + 我的订单（部分通过/阻断）**：`05-rankings` 通过——`groups.05-rankings.summary="共 2 条"`、items `m_2007`（94 分）、`m_2001`（92.5 分），见 `h5/attempt9/h5-walk.json` 与 `resume-r2/shots/W156-H5-07-rankings.png`；`05-orders` 阻断——`.order-card` 未出现（无订单可查）。
- **06 我的（阻断/受限）**：`groups.06-mine`：`flowCount=0`、`flowIdsSample=[]`、`hasMerchantEntry=false`；attempt9 本组 3 请求：seq18 `GET /cred/score/mine` **500**、seq19 `GET /acc/wallet/summary` **504**、seq20 `GET /acc/wallet/flows?...` **504**，DOM 显示「服务暂时不可用 / 数据库错误 / 依赖超时 / 熔断」；resume-r2 为 `cred/score/mine` 500 + wallet summary/flows 200×2，resume-r3 为 500 + 504×2。与 03 同一 cred 缺陷（`defects/cred-aes-*.log`）；无真实流水，属既定边界（未造数）。
- **07 AI 助手（通过）**：`groups.07-assistant`（`welcomeShot`、`replyShot`、`quickActions`、`message`、`chat`、`recommendTotalDuringChat`、`recommendationsCount`、`reasonCounts`、`totalReasons`、`recommendations`、`dom`、`requests`）；对话内推荐卡 5 张、理由 25 条；详见 §6。

## 6. 07 推荐卡（两端）

- 输入消息：`推荐大米，预算50元以内`（`h5/attempt9/h5-walk.json` 的 `message`；MP `mp-walk.json` 同单）。
- H5：`recommendationsCount=5`、`totalReasons=25`、`recommendTotalDuringChat=0`（对话期间未再发独立 `/assist/recommend` 请求）；5 张卡与 25 条理由来自 `POST /assist/chat` 响应 `data.recommendations`（`h5/attempt9/07-assistant/chat-response.redacted.json`：5 条推荐、`reasons` 各 5 条、合计 25，首条 `item_food_soy_010 酿造生抽 1.8L` 26.9 元、信用分 84、`traceComplete=true`、好评率 0.91）；`recommendations` 明细与 DOM 回读见 `h5/attempt9/h5-walk.json` 的 `groups.07-assistant`（含 `dom.cardCount=5`、`dom.regions=[{state:'ready',source:'chat-reply',className:'assistant__recommend'}]`）；本组 5 个请求（seq 21–25：GET /acc/me、GET /cred/redblack、POST /assist/recommend、GET /assist/quick-actions、POST /assist/chat）均 200。
- MP：`mp-walk.json.assistant07` 记录 5 卡 25 理由；`07-assistant/dom-MP-assistant-welcome.txt`、`dom-MP-assistant-reply.txt`、`dom-recommend.json` 回读；07 请求 5 条均 200（`07-assistant/requests-MP.json`：欢迎页 4 + 对话 1）。
- 截图：H5 `h5/attempt9/shots/`（welcome/reply）、MP `shots/W156-MP-17-assistant-welcome.png`、`shots/W156-MP-18-assistant-reply.png`（未经人工目视核对）。

## 7. 08 证照上传/OCR（H5 页面链路，M1 mock 口径）

### 7.1 结论（只写这一句）

**mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）。**

### 7.2 页面链路与关键请求

- 入口：H5 真实页面登录（13800002222 演示商户，页面验证码由 Bot 位图转写、非真人目视）→ 我的页 `merchant-ocr` 入口 → OCR 页 → 选择带声明测试图 `test-input/aicore-declared-20x20.png`（143B，含 `aicore_redactions` 声明）→ 上传 → 提交 OCR → 轮询 task → 结果页。证据：`08/h5/login-ok/`、`08/h5/submit-round/`、`08/h5/ocr-result-9846.json`、`ocr-result-9846.png`（截图未经人工目视核对）。
- 请求：`GET /acc/me` 200；`POST /aicore/ocr/uploads` 200（`08/h5/requests.json` seq 11 POST + seq 12 OPTIONS；`08/h5/summary.json` uploadsCalls=2 含一条预检）；`POST http://127.0.0.1:15173/aicore/mock-oss/cert/oss/2026/12/general/b281bc2c616c/ed196d8748314f4f.png?...` **200**（页面同源 POST 到 15173，由 nginx `location /aicore/mock-oss/` 代理进容器 aicore，**无跨源预检、未被 CORS 阻断**；`08/h5/requests.json` 中该 URL 无对应 OPTIONS，`08/h5/console.json` 无 CORS 报错；容器 aicore line 820 来源 172.19.0.13 即 h5 nginx）；`POST /aicore/ocr` **202**（09:37:42.021Z；`08/h5/submit-round/requests.json` seq 1，另 seq 2 为 OPTIONS 200）；轮询 `GET /aicore/tasks/task_202612a4ae44f3b3e54797bbc49` 200（`08/h5/submit-round/requests.json` seq 3）。
- 终态：`targetId=9846E8499F413F9BC8BD45852D9392A2`，`taskId=task_202612a4ae44f3b3e54797bbc49`；轮询于 09:45:47.719Z 取到 `status=SUCCEEDED`、`progress=100`、`finishedAt=2026-12-21T09:37:43.395Z`（`08/h5/ocr-task-9846.json`）；结果 `code=0`，5 个字段 `统一社会信用代码=33010632******9571（0.8216）`、`名称=示例市示例食品有限公司（0.787）`、`法定代表人=王**（0.7316）`、`有效期至=2028-05-16（0.8216）`、`经营范围=食品销售；食品销售（依法须经批准的项目除外）（0.787）`；`matchResult.validity=VALID`、`categoryMatch=false`、`suggestions=["缺少申报类目，类目比对已转人工"]`、`needsManualReview=true`。结果页 DOM `08/h5/ocr-result-9846.html`（另 `.json` 记录 body）、截图 `ocr-result-9846.png`（未经人工目视核对）。
- `oss.example.com`：窗口内 08 请求 0 次、0 失败；`test-answer` **调用 0 次**（字面命中的是脚本、JSON 字段名与说明文字，非调用；`08/host-aicore-final-check-20261221.json` 的 `ossExampleCount=1` 来自宿主旧日志的既有行，非本窗口请求；`testAnswerCount=0`；逐项计数见 `SECRET-SCAN.txt`）。
- 签名参数 `Signature=` 已脱敏为 `[REDACTED:signature]`（`REDACTIONS.md`：`ocr-result-9846.json` 1 处、`host-aicore-window-20261221.json` 2 处；脱敏在清单之前）。
- `08/h5/console.json`：1 条 console.error `GET /api/v1/cred/score/mine 500`（与 06 同源缺陷）；无 XHR 失败/CORS 报错。

### 7.3 容器侧命中（走查窗口 09:03:07Z 起）

容器 aicore 日志（down 前导出）：`C/08/aicore-container.log`（962,371B），抽取行 `C/08/aicore-container-requests-08.txt`：

| 行号 | 时间（UTC） | 事件 |
|---|---|---|
| 819 | 09:31:48.441203125Z | `POST /aicore/ocr/uploads` 200，来源 172.19.0.12（网关容器） |
| 820 | 09:31:48.477286046Z | `POST /aicore/mock-oss/cert/oss/2026/12/general/b281bc2c616c/ed196d8748314f4f.png?...` 200，来源 172.19.0.13（h5 nginx 容器） |
| 854 | 09:37:42.289571834Z | `POST /aicore/ocr` 202，来源 172.19.0.12（网关容器） |

- 走查窗口（09:03:07Z 起）内：`POST /aicore/ocr` 恰 **1** 次（202，line 854）；`POST /aicore/ocr/uploads` **1** 次（200，line 819）；`POST /aicore/mock-oss/...` **1** 次成功（200，line 820）。同窗口内没有第 2 次 uploads/OCR；容器日志中另一条 uploads 在 08:01（line 63，窗口外探针）。
- 窗口外：line 63/64/66/67（08:01:32–08:01:33Z）为总经理的选项 A 上传探针（uploads 200、mock-oss 200、OCR 500 code 5000），**非本单 08 页面证据**，已如实留痕不计入窗口计数。line 36/37 为 07:58Z nginx 代理无效签名 403 探针。

### 7.4 宿主 aicore 侧（判别证据：窗口内 0 新增）

- 基线（`impl/host-aicore-request-baseline.txt`，04:19:01Z）：lines=1560、bytes=14,212,230、`POST /aicore/mock-oss`=3、`POST /aicore/ocr`=2、uploads=7。
- 窗口起点（09:03:07Z，`08/window-start.txt`）：同上 1560 行 / 3 / 2 / 7。
- 窗口复核（09:49:31Z，`08/host-aicore-window-20261221.json`）：1560 行 / 3 / 2 / 7，OCR 行 1121、1129；mock-oss 行 1113、1120、1128；uploads 行 1081、1082、1083、1085、1117、1125、1126；末行 `GET /health` 200。
- 终扫（10:23:30Z，`08/host-aicore-final-check-20261221.json`）：lines=1560、mtime `2026-12-21T02:21:14Z`、3/2/7 不变；**windowNewLines=0、windowNewPostMockOss=0、windowNewPostOcrExact=0**。
- 结论：本窗口 08 请求**全部命中容器 aicore**，宿主 aicore 0 新增（宿主 8083 未被用于 08 走查）。

### 7.5 偏差留痕（Option A；PM 6.2）

- 注入变量：`AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:15173`（`impl/optionA-aicore-after.txt`、`C/08/container-inspect.json` 的 env 列表，其余 env 值已脱敏）。
- **18083→8083 发布行在 Option A 后已不存在**：`impl/optionA-aicore-after.txt`「no public port '8083' published」、宿主 18083 无监听/连接拒绝；`env/compose-ps-before.txt` 中 18083 发布行为 Option B 期状态（07:55 前），窗口最终态为无 18083 发布。`impl/18083-before.txt` 记「18083 not listening」（开工前）。
- 不用服务名原因（守卫 fail-closed：mock 存储 host 必须是回环地址；浏览器无法解析 `aicore` 服务名）：`impl/container-forwarder.txt`（Option B 期 18083 转发器设计/说明，进程 `python -u /tmp/w156-fwd.py`，及 `impl/optionA-aicore-before` 相关说明）。
- Option A 方案：容器内 `127.0.0.1:15173` 指向同机已发布 H5 nginx 入口；浏览器 mock 上传改走**同源** `http://127.0.0.1:15173/aicore/mock-oss/...`，由 nginx `location /aicore/mock-oss/ { proxy_pass http://aicore:8083; }` 进容器 aicore；**不发布 18083、无转发进程**；`client_max_body_size 12m` 仅为容纳 multipart 头，应用层 10MiB 上限与 413 语义保留。
- 转发器 `/tmp/w156-fwd.log`：Option B 期存在、随 Option A（07:55:47Z）移除的容器内临时文件，**未在 down 前单独导出**（容器停止即消失）；窗口内 mock 命中改由上述容器 aicore 日志 line 820 证明。此为偏差/未覆盖项（见 §13）。
- **CORS 风险核对（总经理 15:44Z 提示）**：`services/aicore/src/aicore/api/mock_oss.py:58-60` 的 scoped CORS 白名单只有 `http://127.0.0.1:5173` / `http://localhost:5173`，带 `Origin: http://127.0.0.1:15173` 访问 18083 的 OPTIONS 会 400 且无 ACAO；但 Option A 下页面 mock 上传走**同源** `http://127.0.0.1:15173/aicore/mock-oss/...`（nginx 代理进容器 aicore），不触发跨源预检，因此本轮 08 未在 CORS 处阻断。未改 Origin、未关闭 CORS、未改用宿主 aicore、未用 5173 宿主 H5 冒充。
- 随容器消亡、未写入镜像/仓库：`impl/optionA-aicore-after.txt` 容器镜像仍为 `msz/aicore:0.1.0-SNAPSHOT fbb66c083248`；`impl/optionA-nginx.diff` 为窗口期文件，不在 git/交付包。

### 7.6 四条边界（必须随结论一并引用）

1. **真实 OSS 未接入**（F4/G-1 仍开）：当前只走本地替身对象存储（`mock-oss`）。
2. **真实视觉检测未接入**：OCR 任务为 mock 通道。
3. **识别字段为 mock 哈希模拟值**（非真实识别结果）。
4. **仅容器内 mock 口径、非真机**：MP 侧未取得 08 成功轮，不覆盖真机/真实微信环境。

### 7.7 MP 08（阻断）

- attempt1：09:43:50.292–09:46:06.895Z，`timeout: mine after login`（`08/mp/attempt1-fail/walk-failure.json`），页面仍 `pages/login/index`，文案含「验证码不正确或已过期，请重新获取」；仅 prelogin 3×401 + captcha 200×2，testAnswerCalls=0。
- attempt2：09:49:00–09:51:56Z，同错误；captchaId `cap_128433575124013056`、imageSha `c815b10e…`，仅 5 条请求（3×401 prelogin + 2×200 captcha）。
- 第三次（10:09:18.880–10:09:46.610Z）：栈已 down，`timeout: captcha image element`（`mp-08-capture.mjs:41`），页面「网络连接失败」（`08/mp/01-capture-failure.json`、`01-capture-failure.txt`、截图 `shots/W160-MP-90-capture-failed.png`）。
- 结论：**MP 08 阻断/未完成**（无登录成功轮）；attempt1/2 页面均提示「验证码不正确或已过期，请重新获取」，只记现象、根因未判定；第三次因栈已关闭。01–07 的通过不混入 MP 08。

## 8. 容器内演示登录（demo profile）

- 端点：`POST http://127.0.0.1:18081/api/v1/acc/auth/demo-login`；演示码来源引 `成果/06-启动包/docker-compose.demo.yml#L29`（只引用行号，不在证据重复明文；`C/env/demo-login/run2.txt` 记 `demoCodeSource`、长度 14、sha16_16 `54c807ef4e247797`）。
- 实测（`C/env/demo-login/run2.txt`，08:54:54.643–08:54:56.548Z；`requests-redacted.json`；token 全部脱敏 `[REDACTED:length=N]`）：

| 账号 | HTTP | 耗时 | code | role | accountId | 关键字段 |
|---|---|---|---|---|---|---|
| 13800001111 | 200 | 224ms | 0 | CONSUMER | acc_1001 | expiresIn=900、mfa=false、refreshInCookie、token `[REDACTED:length=324]` |
| 13800002222 | 200 | 52ms | 0 | MERCHANT | acc_1002 | 同上（token `[REDACTED:length=325]`） |
| 13800003333 | 200 | 115ms | 0 | REGULATOR | acc_1003 | 同上（token `[REDACTED:length=324]`） |

- 会话可用性：用返回会话发起 `GET /api/v1/acc/me` 等业务请求 200（详见 `env/demo-login/run2.txt`/`requests-redacted.json`；`requests-redacted.json` 4 请求/账号）；未落明文 token。
- 前端入口：**无调用网关 `POST /acc/auth/demo-login` 的页面入口**。复核 `frontend-entry-scan.json`（08:54:56Z，pattern `demo-login|demoLogin|demo_login`，范围 `apps/miniprogram/src`、`apps/pc/src`、`packages`）：命中 3 个文件均在 `apps/miniprogram/src/pages/login/`（`demo-session.ts`、`demo-session.spec.ts`、`index.vue:66,85,143`），为仅当 `VITE_MP_DEMO_ENABLED === 'true'` 才渲染的本地「演示：完成登录」按钮（写本地 `demo.access.*`/`acc_demo` 假会话，**不请求网关 API**）；`apps/pc/src`、`packages` 无命中，H5 5173 页面无此入口。按派单如实写「无页面入口，经网关 API」，未改前端。
- 01 常规页面验证码登录仍正常（§5.2），与 demo 登录互不影响。
- 首轮尝试（run1）失败于脚本写 `frontend-entry-scan.json` 时目录未建（`attempt1-script-mkdir-error.txt`，ENOENT，**无 HTTP 请求**），非网关/账号失败；建目录后 run2 三账号均首轮 200，未改网关超时/配置。

## 9. 失败轮清单（原样保留，未删除/未覆盖）

**H5 01–07**

| 目录/文件 | 时间（UTC） | 失败原因 |
|---|---|---|
| `h5/attempt1/` | 05:13–05:14Z | captcha 首轮 504（`captcha-probe-504-1.json`）、`01-capture.log` |
| `h5/attempt2/` | 05:13:13Z 起 | 取图后登录未落首页（`W156-H5-90-login-not-landed.png`） |
| `h5/attempt3/`、`attempt4/` | 05:40–05:54Z | 取图阶段失败，仅 `gateway.log`（`capture-failures/05-40-loadtimeout.log` 等；03/04/05 轮成功记录 `05-43/05-50/05-54-success.log`） |
| `h5/attempt5/` | 06:04Z 前 | 登录未落首页（`W156-H5-90-login-not-landed.png`、`gateway.log`；`capture-failures/06-04-success.log`） |
| `h5/attempt6/` | 06:05:43–06:08:31Z | 03 `.shop-card` 超时（06:06:16.818Z）、04 `[data-action=purchase]`、05 `.ranking-*`/`.order-card`；`h5-walk.json` 39 请求 |
| `h5/attempt7/` | 06:30:39–06:31:13Z | 01 登录后未落首页入口（06:31:13.223Z） |
| `h5/attempt8/` | 06:35:27–06:37:08Z | 03 `.shop-card` 超时（06:35:59.018Z）、04/05 超时；23 请求 |
| `h5/attempt9/` | 06:51:48–06:53:37Z | 03 `innerText('店铺编号')` 超时（06:52:24.520Z）、04 `[data-action=purchase]`、05 `.order-card`；27 请求 |
| `resume-r1/` | 06:47:22–06:48:35Z | 截图落盘 ENOENT（目录未建）导致 02/03/05/06/07 记录失败；04/05 仍超时；13 请求 |
| `resume-r2/` | 06:54:34–06:56:19Z | 03 `.confirm` 前 500/`店铺编号` 超时；04 `.confirm-page__submit` 超时；05 `.order-card` 超时；16 请求 |
| `resume-r3/` | 06:58:07–06:59:52Z | 同 r2；16 请求 |

- `h5/capture-failures/`：05:40 loadtimeout、05:43/05:50/05:54/06:04 success 日志（原样）。

**MP 01–07**

| 目录 | 时间（UTC） | 失败原因 |
|---|---|---|
| `mp/attempt0-fail/` | 07:54:29–07:55:06Z | `screenshot failed: W156-MP-01-login-captcha.png`；保留 `mp-captcha.original.png`、`mp-login-page.txt` |
| `mp/attempt1/`、`attempt2/` | 07:55:29–07:55:43Z、07:58:50–07:59:04Z | 取图轮（`01-capture.json`），未进入走查 |
| `mp/attempt3-fail/` | 08:04:24–08:09:46Z | 01 登录后未落 mine（08:04:58.747Z）；03 `.home-entry[data-entry="shops"]` 不存在；7 张截图保留 |
| （主轮 `mp-walk.json` 内 04） | 08:32:13.780Z | 04 error「未解析到订单号」 |
| `resume-mp-04/` | 08:38:32.043Z | 续轮仅 1 条 `POST /assist/chat` 200，未完成下单 |
| `resume-mp-04b/` | 08:42:00.191Z | 提交 `POST /trade/orders` 500（月表缺失），保持阻断 |

**H5 08**

| 目录/文件 | 时间（UTC） | 失败原因 |
|---|---|---|
| `08/h5/attempt1-token-inject-role-missing/` | 09:13Z | 注入 token 缺 role，角色校验不过；保留截图/DOM |
| `08/h5/attempt2-wrong-captcha/` | 09:21Z | 验证码未通过，登录失败；保留截图/DOM |
| `08/h5/a-real-login/` | 09:17–09:26Z | 页面真实登录 3 次验证码未通过（`login-result.json`、`captcha*-ascii.txt`、`refresh*.json`） |
| `08/h5/submit-round/`（中间件） | 09:37Z | 首次 `beforeSubmit` 提交按钮未就绪，重试后成功（`before-dom.txt`/`after-submit-dom.txt` 保留） |
| 08 窗口前探针（他人在 impl/） | 08:01:33Z | 选项 A 真实上传探针 OCR 500 code 5000（非本单页面证据） |

**MP 08**

| 目录 | 时间（UTC） | 失败原因 |
|---|---|---|
| `08/mp/attempt1-fail/` | 09:43:50–09:46:06Z | `timeout: mine after login`；页面「验证码不正确或已过期，请重新获取」；根因未判定 |
| `08/mp/attempt2-fail/` | 09:49:00–09:51:56Z | 同上；captchaId `cap_128433575124013056`、imageSha `c815b10e…` |
| `08/mp/01-capture-failure.json` 等 | 10:09:18–10:09:46Z | 栈已 down，`timeout: captcha image element`，页面「网络连接失败」 |

## 10. 缺陷（提交研发经理返工，不在本单改代码）

| # | 现象 | 请求/响应 | traceId / 时间 | 证据 |
|---|---|---|---|---|
| D1 | `cred/merchants/{id}` 500、`cred/score/mine` 500；`code=5001`，`ResultMapException: Error attempting to get column 'name' ...`（cred AES-256-GCM 解密失败） | `GET /cred/merchants/m_2001` 500；`GET /cred/score/mine` 500 | `3d6cd158-829d-4dae-b0d0-446cac9f736c`（06:54:45Z）、`acbb5c6e-e5a2-404a-92b8-19990a651bf0`（06:58:19Z） | `defects/cred-aes-20261221T0654-0657.log`、`...T0658-0700.log`；H5/MP 03、06 请求文件 |
| D2 | `POST /trade/orders` 500；`code=5000`，`Table 'trade.order_202612' doesn't exist`（trade 月表缺失，INSERT 失败） | MP 04 提交 500（08:32:01Z、08:41:28Z、08:42:00Z） | `mxx0ndv6-3rzfvqvv`（08:32:01Z）、`mxx0zy1p-rxh93wfq`（08:41:28Z） | `defects/trade-order-table-missing-20261221T0831.log`、`...T0841.log`；`resume-mp-04b/requests-04-submit.json`（page DOM「内部错误结果未知…请稍后在订单页查看结果 重新提交」） |
| D3 | 网关路由超时 504/5002（冷态/下游慢，重试后可 200） | H5 03/04/06/05 等 504；MP 04 reviews 504 | `08:31:45.110Z`（gateway-504 日志） | `defects/gateway-504-20261221T0831.log`（1 行）；`gateway-504-20261221T0841.log` 为 0 字节空文件（08:41 窗口未采到该行，如实保留）；各组 groupSummary |
| D4 | `acc/demo-login` 冷态/首轮 504/5002，重试 200（W160 提醒；本次 run2 三账号均首轮 200） | — | — | `env/demo-login/` |

> D1/D2 是 03/04/05-orders/06 阻断的直接原因（非本单引入；未改种子/DB 制造通过）。D3 为已知冷态/超时行为，失败轮保留。以上交研发经理/总经理处置。

## 11. 约束遵守与偏差/未覆盖

**遵守**

- 只新增 `C/` 下证据文件；未改源码、compose/镜像/seed、`tasks.md`、`pending.md`、PRD/W138/W154/W155 旧证据；未 commit；未勾 8.3/4.3。
- 未 down/重启容器栈（收尾由总经理 10:00:41Z 完成）；未重启/改宿主 9 服务、5173、8081、宿主 aicore；未用宿主顶替；未调用 test-answer；未关闭验证码/鉴权/限流/熔断。
- 旧 dist 未覆盖：走查前/后 `apps/miniprogram/dist/build/mp-weixin` = **194 文件 / 436,853B**，关键 sha 相同（app.json `9a3b3355…`、app.js `0a04826c…`、project.config.json `7e727733…`、common/vendor.js `8e6eefe2…`；`env/env-before.json`/`env-after.json` 的 `mpDist`、`baselineCompare.identical=true`；10:26:53Z 复算同值）。
- MP 临时构建 `.tmp/w156/mp-18081`：**194 文件 / 436,855B**，`occurrences18081=2`、`occurrences8081=0`，3/4 关键 sha 与旧 dist 相同（app.json `9a3b3355…`、app.js `0a04826c…`、project.config.json `7e727733…`），`common/vendor.js` 因内联 API base 由 `8e6eefe2…` 变为 `cbde3d79…`（仅临时构建变化，旧 dist 未动：`env/env-before.json` 的 `mpNewBuild`/`mpDist`）；mtime 未单独采集（快照仅 files/bytes/keyShas）——如实说明。
- 旧 MP 构建与暂停前 W158 脚本：`.tmp/w156` 在收尾清理中删除（`impl/cleanup-processes.txt`）；本单实际使用脚本已存档 `C/scripts-archive/`（含 `README.md`）。W158 旧准备脚本仍在 `walk/` 根（`PAUSED-W158-NOTE.md`、`cdp-lib.mjs`），未混入 `C/`。

**偏差/未覆盖**

1. `.tmp/w156` 被清理导致 `/tmp/w156-fwd.log` 与 Option B 期的转发进程/端口证据未单独归档，改由 `impl/` 记录 + 容器 aicore 日志（line 820）替代；Option A 后无 18083 发布，宿主 18083 未参与 08。
2. `/tmp/w156-fwd.log` 未导出（见 §7.5），08 命中由容器 aicore 日志（line 819/820/854）+ 宿主 0 新增共同判别。
3. MP 08 三次均未登录/栈关闭 → MP 08 无成功轮，阻断；不推断 MP 08。
4. MP-04 在主轮 `mp-walk.json` 中即记为 error；其后的 `resume-mp-04` 仅 chat 200，`resume-mp-04b` 下单 500，04 仍阻断；`resume-mp-04b` 无 `meta.json`，以 `requests-04-submit.json` 为准。
5. `08/h5/result.json`/`summary.json` 的 env 描述仍含 18083 时期文字（历史快照），以 `08/container-inspect.json`（Option A 后：无 18083 发布、env=15173）与 `08/aicore-container-requests-08.txt` 为准。
6. 08 窗口前 08:01 的探针 OCR 500 非本单页面轮，已单列；窗口内恰 1 次 202。
7. 截图均未经人工目视核对；验证码为 Bot 位图转写非真人目视。
8. 未做真机/真实微信环境，仅 8.3b 容器内 mock 口径。
9. 未生成 4.3 清单 44 条证据（属 W161 后续单）。
10. MP 临时构建的命令文本/退出码未落盘：`.tmp/w156` 在收尾清理中删除后无法回溯；`C/` 内仅有环境变量（§1）、`mpNewBuild` 的文件数/字节/18081 出现次数/关键 sha，以及旧 dist 前后 4 个关键 sha；旧 dist 与临时构建的 **mtime 均未采集**（快照仅 files/bytes/keyShas），如实列为未覆盖。

## 12. 请求 host:port 统计（无宿主端口顶替）

- 方法：递归扫描 `C/` 全部 JSON 的 `"url"` 与以 http 开头的 `"name"` 字段（含 h5/mp 各轮、08、env demo-login）。结果文件 `request-hostport-stats.json`。

| 分组 | 127.0.0.1:18081 | 127.0.0.1:15173 | 其它 | 合计 |
|---|---|---|---|---|
| env-demo-login（4 文件） | 20 | 2 | **5173×2**（主机 H5 入口扫描，非走查请求） | 24 |
| h5-01-07（41 文件） | 302 | 39 | — | 341 |
| h5-08（20 文件） | 106 | 20 | — | 126 |
| mp-01-07（19 文件） | 86 | — | — | 86 |
| mp-08（2 文件） | 16 | — | — | 16 |
| **合计（593）** | **530** | **61** | 5173×2 | 593 |

- **`127.0.0.1:8081` = 0、`:8083` = 0、`:18083` = 0（URL 字段）**；`18083` 仅作为说明文字出现在 env 快照/forwarder/result.json env 描述中（非请求 URL）。走查请求（剔除 env 入口扫描）合计 569 条 URL 字段，全部指向 18081/15173。
- 注意：URL 字段按文件累计（同一请求在 walk 摘要与 requests-all 中重复计），**不等于**页面请求去重数；页面实际请求数以各轮 groupSummary/requests 文件为准（H5 失败/成功轮上表 §5.1；MP 01–07 主轮 27 条 + 01 取图轮 5 条 + 04 续轮 2 条 = 34 条；MP 08 两次尝试各 5 条 = 10 条，无成功轮）。

## 13. 脱敏、密钥扫描与清单

- 脱敏：`REDACTIONS.md`（`Signature=<64hex>` 3 处 → `[REDACTED:signature]`：`08/h5/ocr-result-9846.json` 1 处、`08/host-aicore-window-20261221.json` 2 处；脱敏在清单之前，sha/行号/计数不因此改变语义）。token 一律 `[REDACTED:length=N]`（demo-login 3 账号及各 08 登录证据）。
- 扫描：`SECRET-SCAN.txt`（命令+输出：`Signature=[0-9a-fA-F]{16,}` 0、JWT 形态 `eyJ...` 0、明文演示码/密码 0、`[REDACTED:length=` 计数、`oss.example.com` 仅清单外说明字段、`test-answer` 调用 0 次而字面命中见该文件）。
- 清单：`SHA256SUMS.txt`（node crypto 生成；排除自身与校验结果文件）；自校验脚本输出 entries/mismatches/missing/unlisted 见 `SHA256SUMS.verify.json` / 回执。清单在脱敏与最终写入后生成。

## 14. 目录与索引

- 目录树、逐目录说明、关键文件与行号见 `INDEX.md`。
- 对照 W160 派单（含 08 PM 6 条）与 W156 原要求的逐项自检见 `SELF-CHECK.md`。
- 机器可读摘要见 `SUMMARY.json`。
- 失败轮清单见 `FAILED-ATTEMPTS.md`（与 §9 同内容，便于检索）。
- 旧 W158 暂停准备（未混入本单）：`../PAUSED-W158-NOTE.md`、`../cdp-lib.mjs`。
