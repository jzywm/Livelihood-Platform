# W304 聚焦复验报告：N-01 冷启动推荐预热 / N-02 供应商编号只读灰底

- 仓库：`C:\soft\progrom\Livelihood-Platform`
- 基线：`64dfc21`（`git log -1 --oneline` 见 `build-and-artifacts.txt`；`165d1a6` 之上）
- 复验日期：2027-01-03（Asia/Shanghai）
- 范围：仅复验 W304 指定的 N-01、N-02；不做微信开发者工具/AC-33（PM 明确留待下次内存窗口）；不做浏览器抓取以外的额外重作业。
- 纪律：未 commit / 未 push；未勾 `tasks.md`；未改任何业务代码；`.tmp/` 被 `.gitignore` 忽略，未入库。

## 0. 结论摘要

| 项 | 判定 | 关键实测 | 证据 |
|---|---|---|---|
| N-01 冷启动首个推荐请求 | **不达标（部分满足）** | 首个经网关请求 **HTTP 200、608 ms、0 条**（`data.list=[]`、`total=0`）；没有 504；预热确在端口接受请求前完成（02:17:48.324 完成，Tomcat 02:18:01.218 才监听），但预热在启动线程调 CRED 得到 **401**，生成并写入**空快照** `{"version":"20270103","items":[]}`（33 字节），断言「返回 ≥1 条」不成立 | `requests/n01-first-request.json/.log`、`logs/prod-warmup-excerpt.log`、`n01-redis-snapshot.txt`、`n01-cred-identity-rootcause.txt` |
| N-01 随后的 H5 列表页 | **不达标（与 N-01 同源）** | H5 列表页请求推荐接口 **HTTP 200、197 ms**，`list=[]`、`total=0`，页面渲染 **0 张卡片**，显示「空 / 该品类暂无商品 / 换个品类后再试 / 刷新看看」；无法点击详情（`AC-05_default_skipped`） | `h5-rewalk-result.json`、`requests/h5-rewalk-net.json`、`screenshots/H5-02-商品列表-默认数据.png` |
| N-02 PC 供应商编号只读灰底 | **达标** | 1002：`value=s_0001`、`readOnly=true`、`backgroundColor=rgb(245, 246, 248)`、`color=rgb(75, 85, 99)`；1005：`suppliers/mine` 403+2002、上架按钮 `disabled=true`、页面可见「当前账号未绑定供应商」 | `ui-pc-products-rewalk-result.json`、`requests/pc-products-rewalk-net.json`、`screenshots/PC-06-*.png`、`screenshots/PC-07-*.png` |
| AC-33 微信开发者工具 | **本轮未执行** | PM 明确留待下次内存窗口；本轮未启动开发者工具、未走 AC-33 | — |
| 收口校验 `openspec validate --all --strict`、`check-doc-consistency` | 见 `validation-results.txt`（命令与真实输出） | — | `openspec-validate.log`、`doc-consistency.log` |

所有截图均为脚本抓取，**未经人工目视核对**；本报告的 UI 结论以 DOM/网络实测与截图为证，不依赖人工看图。

## 1. 内存时间线与资源纪律

完整逐条读数见 `mem-timeline.txt`（`mem.ps1`：TOTAL_GiB=16，下列均为 FREE_GiB 实测值）。

- **开工前**：01:50:35 测得 `3.86`、随后 `3.83`，低于 4 GiB 起栈线，**未起栈**，继续复测；01:56:29 起复测得 `4.19 → 4.48 → 4.55 → 4.55`，达到 ≥4 GiB 后才开始构建/起栈。
- **构建期**：构建前 `4.47`（`mem-build-start.txt`）；prod Maven 构建后 `4.39`；PC 构建后 `4.43`。
- **起栈期**：容器 02:06:23/27 启动；acc/cred 起后 `3.63 → 3.31 → 3.30 → 3.43`；起 prod 前 02:16:40 `3.42`；prod 健康 `3.14`；gateway 健康 `2.91`；1001 登录后 `2.66`；**02:31:04 `2.51`（作业期最低）**。此后 `2.74`，启动前端静态服务后再次 `2.51`。
- **为保内存余量的操作**：约 02:34 主动 `Stop-Process -Id 15680` 停 cred（释放约 0.35 GiB，FREE 回升 `2.86`），之后 H5 列表与 N-02 只依赖 acc/gateway/prod，不需要 cred。cred 的冷启动参与与 N-01 证据在此之前已全部采集完毕。
- **最低值**：`2.51 GiB`（两次：02:31:04、约 02:33），**未跌破 2.5 GiB 停止线**；未出现 OOM、未出现探活连续失败 2 次；作业期间未触发停止条件。
- **峰值**：`4.55 GiB`（开工前复测）；作业期间最高 `4.47`（构建前）。
- **收尾**：02:45:59 开始收尾，02:46 实测 `4.00 GiB`；02:55 复核 `4.23–4.33 GiB`（`cleanup-and-final-state.txt`、`validation-results.txt`）。
- 重作业串行执行：未启动 aicore/trade；构建（Maven/pnpm）→ 起后端 → 首个请求 → H5 走查 → PC 走查 → 收口，无并行重作业。

## 2. 构建与制品（必须来自 64dfc21，未用旧 prod jar / 旧 PC dist）

命令、真实输出与制品时间戳见 `build-and-artifacts.txt`，摘要：

- 后端：`mvn -f services/prod/pom.xml -DskipTests package > .tmp/w304/build-prod.log 2>&1`
  - `BUILD SUCCESS`；`Total time: 33.164 s`；`Finished at: 2027-01-03T02:01:46+08:00`；`MVN_EXIT=0`
  - `services/prod/target/prod-0.1.0-SNAPSHOT.jar` 35,622,865 bytes，mtime **2027-01-03 02:01**
  - `jar tf` 命中 `BOOT-INF/classes/com/msz/prod/application/recommend/RecommendStartupWarmup.class`
- PC：`pnpm run build:pc > .tmp/w304/build-pc.log 2>&1`
  - `✓ built in 39.89s`；`PC_BUILD_EXIT=0`
  - `apps/pc/dist/index.html` 2,272 bytes、主包 `assets/index-BGZvkdGE.js` 745,448 bytes，mtime **2027-01-03 02:04**
  - 主包内 `bgPage:"#F5F6F8"`，`grep -c '#F5F6F8'` = 1
- 未重建的制品：`64dfc21` 未改 `apps/miniprogram`（`git show --name-only` 中 miniprogram 文件数 0），因此 H5 dist（`apps/miniprogram/dist/build/h5/index.html`，2027-01-01 17:32）沿用现状；`acc/cred/gateway` 的 jar 本轮未改（64dfc21 只改 prod 与 PC），沿用各自现有 target。prod 与 PC 均按 64dfc21 重建，未使用旧 jar/dist。

## 3. 实际启动顺序与 Redis 冷启动

启动脚本：`.tmp/w304/start-backend.mjs`（由 W301 脚本复制，仅改路径与默认顺序 `acc, cred, prod, gateway`）；前端 `.tmp/w304/serve-frontends.mjs`（H5 5173、PC 5174）。证据服务日志在 `logs/`。

| 顺序 | 组件/端口 | 启动时刻（start 头） | 就绪时刻（日志） |
|---|---|---|---|
| 0 | MySQL（minsheng-mysql / 宿主 3307）、Redis（w297-redis / 宿主 16379） | docker started 02:06:23 / 02:06:27 | 健康后继续 |
| 1 | acc / 8080 | 02:11:06.644 | 02:11:56.331 `Started AccApplication in 44.614 seconds` |
| 2 | cred / 8085 | 02:12:00.213 | 02:12:48.025 `Started CredApplication in 42.089 seconds`；env `SPRING_PROFILES_ACTIVE=dev` |
| 3 | prod / 18086 | 02:16:59.755（JVM 启动）；02:17:11.643 `Starting ProdApplication` | 预热 02:17:42.735–02:17:48.324；02:18:01.218 Tomcat 监听；02:18:01.516 `Started ProdApplication in 56.581 seconds` |
| 4 | gateway / 8081 | 02:22:47.624 | 02:23:46.935 Netty on 8081；02:23:48.536 `Started GatewayApplication in 54.698 seconds` |
| 5 | 前端静态服务 H5 5173、PC 5174 | 约 02:33（首请求之后，H5/PC 走查之前） | `frontend-pids.json` = `{"frontends":6864,"ports":[5173,5174]}`，两端口 LISTENING |

实际顺序为 acc → cred → prod → gateway；**prod 启动前 cred 已就绪（02:12:48）**，acc 也已就绪（02:11:56）。

**Redis 冷启动操作**（`redis-coldstart-pre.txt`，操作时间 2027-01-03T02:09:42+08:00）：

```
docker exec w297-redis redis-cli -n 0 FLUSHDB
BEFORE DBSIZE = 88（含 W301 遗留 acc session/refresh、prod:evidence:tail 等；无 prod:recommend:snapshot:20270103）
-> OK, FLUSHDB_EXIT=0
AFTER DBSIZE = 0；AFTER KEYS 为空；prod:recommend:snapshot:* 为空
```

说明：`w297-redis` 是测试专用容器，清空同时移除了 W301 遗留 session 等键，仅影响该测试栈；清空后、prod 启动前不存在今日/昨日推荐快照键。prod 启动后 Redis 仅多出预热生成的 `prod:recommend:snapshot:20270103`（`n01-redis-snapshot.txt`，采集时 DBSIZE=11，其中含 acc/cred 运行期键）。

## 4. N-01 冷启动首请求实测

### 4.1 预热日志时间线（`logs/prod-warmup-excerpt.log`，均来自 prod PID 5032 主线程 `main`）

```
02:16:59.755Z  --- start prod (脚本写入头)
02:17:42.735  RecommendStartupWarmup: 启动预热今日推荐快照开始（两版皆缺，冷启动）key=prod:recommend:snapshot:20270103
02:17:47.721  WARN CredClient: CRED 拒绝了主体号（视为未解析，按无信用分降级）：subjectId=m_2004 status=401 reason=
02:17:47.721  WARN CredSubjectResolver: CRED 无该主体的信用分记录：supplierId=s_0001，按无信用分降级
02:17:47.728  RecommendSnapshotBuilder: 生成推荐快照 version=20270103 候选行=13 入选=0（非竞价、信用加权；无行为画像）
02:17:48.323  RecommendSnapshotTask: 今日推荐快照已生成 version=20270103 key=prod:recommend:snapshot:20270103 ttl=172800s
02:17:48.324  RecommendStartupWarmup: 启动预热今日推荐快照完成 key=prod:recommend:snapshot:20270103；首个推荐请求将直接命中快照
02:18:01.218  TomcatWebServer: Tomcat started on port 18086 (http) with context path '/'
02:18:01.516  ProdApplication: Started ProdApplication in 56.581 seconds
```

- 预热耗时 5.589 s（02:17:42.735 → 02:17:48.324）；**预热完成比 Tomcat 端口开始监听早 12.894 s**，满足「在端口接受请求前完成」。
- 但预热产物为**空快照**：候选行 13、**入选 0**；代码把「完成」当成功，未因入选 0 而阻断或告警失败。

### 4.2 预热写入 Redis 的证据（`n01-redis-snapshot.txt`，2027-01-03T02:43:54+08:00 采集）

```
-- EXISTS --        1
-- STRLEN --        33
-- GET (first 700) -- {"version":"20270103","items":[]}
-- KEYS snapshot:* -- prod:recommend:snapshot:20270103
```

### 4.3 登录与首个经网关推荐请求

- 1001 真实验证码登录（无测答案 API、无 demo 登录）：`node .tmp/w304/login-api.mjs 1001 13800001111`
  - `GET /acc/captcha?type=IMAGE` HTTP 200 / 1759 ms → 离线模板识别出验证码（图像 sha256 `36410065c1ab9a2911424ba836af1ee01fa297a05d70caec24104ca83131b19b`，图存 `captcha/captcha-1001.png`；token 只落 `.tmp/w304/tokens/1001.json`，不入证据目录）
  - `POST /acc/captcha/verify` HTTP 200 success=true；`POST /acc/auth/login` HTTP 200 code=0 accountId=acc_1001 role=CONSUMER；`GET /acc/me` HTTP 200 code=0 realNameStatus=REALNAMED
  - 真实输出：`requests/login-1001.log`
- 首个经网关请求（prod 已健康、网关已健康、今日快照由预热写入且无其它推荐请求）：
  - 命令/时间：`GET http://127.0.0.1:8081/api/v1/prod/items/recommended?page=1&pageSize=10`，Bearer（1001）
  - `startedAt=2027-01-02T18:30:45.814Z`（= 2027-01-03 02:30:45.814+08:00），`finishedAt=2027-01-02T18:30:46.424Z`，**`durationMs=608`**，**HTTP 200**
  - body：`{"code":0,"message":"成功","data":{"list":[],"total":0,"page":1,"pageSize":10},"traceId":"ae87f5c1-95d6-49f1-a40a-e839559765e0","timestamp":"2027-01-02T18:30:46.326851200Z"}`
  - **`itemCount=0`、`total=0`**；证据：`requests/n01-first-request.json`、`requests/n01-first-request.log`
- 首请求没有 504（网关 prod 路由 1 s 超时未触发）。prod 日志在 02:30 无新生成快照记录（快照命中路径静默），gateway 日志无该成功请求的 access 记录（该网关无成功请求日志）；Redis 快照即上面 33 字节空快照，首请求直接读取了它。

**N-01 判定：不达标。** 状态码/耗时维度满足（200、608 ms），但「返回 ≥1 条」不满足（0 条）；且该空快照会持续服务后续请求，不是偶发抖动。

### 4.4 根因（源码 + 直接实测）

1. `services/prod/src/main/java/com/msz/prod/infrastructure/client/ClientHeaders.java`
   - L72-82 `applyInboundIdentity(HttpHeaders)`：`currentRequest()` 为 `null` 时直接 `return`，不向 CRED 转发 `X-User-Id` / `X-User-Role`；
   - L89-95 `currentRequest()` 从 `RequestContextHolder` 取当前 Servlet 请求，无请求上下文（启动线程/定时任务/单测直调）返回 `null`。
2. `RecommendStartupWarmup` 在 `@PostConstruct`（L57）中调用 `task.generateFor(today)`（L75），运行在 Spring 启动的 `main` 线程，**没有入向 HTTP 请求上下文**，因此对 CRED 的信用分查询没有身份头。
3. cred 本地标准栈以 `SPRING_PROFILES_ACTIVE=dev` 启动（`.tmp/w304/start-backend.mjs` 的 cred env；证据 `logs/cred.log`）。`services/cred/src/main/java/com/msz/cred/infrastructure/auth/TrustedHeaderAuthFilter.java` L43-58：受保护路径缺 `X-User-Id` → **401 + 业务码 2001**；`INTERNAL_PATHS` 仅 `/cred/score/events`、`/cred/score/supplier`（L36），不含 `/cred/scores/{subjectId}`，因此该查询走身份头校验。
4. 直接调用 CRED（当时 cred 运行中，直连 8085，无网关；`n01-cred-identity-rootcause.txt`）：
   - 不带身份头：`no_identity=401`，body `{"code":2001,"message":"未登录 / Token 失效",...}`
   - 带 `X-User-Id: 1001`、`X-User-Role: CONSUMER`：`with_identity=200`，body `{"code":0,...,"data":{"subjectId":"m_2004","subjectType":"MERCHANT","score":90.50,...}}`
   - 与 prod 预热日志的 `status=401` 完全一致。
5. 与 W301 的差异：W301 的 `07-rewalk` 中冷启动快照是**首个用户请求触发懒生成**，生成发生在用户 HTTP 请求线程内，`ClientHeaders` 能转发身份头，CRED 返回了信用分，W301 记录为「候选行=13、入选=13」；64dfc21 改为启动线程预热后，同样的生成路径拿不到身份头，`入选=0`，且正常写入空快照。W304 逐项复现后确认这是**新缺陷/行为回退**（在 dev-profile 本地标准栈；是否仅 dev profile 存在需研发确认，但本轮标准栈实测失败）。

**建议（交 PM/研发，不在本次修改）**：预热调用 CRED 时提供可校验的服务身份（内部 Token/内部端点）或显式传递服务身份头；并对「信用分全部解析失败 → 入选 0」增加保护（不写入空快照或预热失败告警并按原懒加载路径降级），避免空快照掩盖问题。具体方案由研发评估。

### 4.5 H5 列表页复查（同一缺陷的端到端表现）

- 走查脚本 `.tmp/w304/h5-rewalk.mjs`（真实 UI 验证码登录 1001，无 shim）；结果 `h5-rewalk-result.json`（worktree 副本 `.tmp/w304/h5-rewalk-result.json`），命令输出 `error none; steps=h5_login,home,AC-01,AC-02,AC-05_default_skipped`。
- 登录：页面渲染验证码图（`captchaImageRendered=true`），验证码图 sha256 `8a5a2379faa5d4440d96116f897e3f22d47b6c78eb7cbcbc775fcd4d3bb48d90`，离线识别 `S6LA`，登录后 hash `#/`（`captcha/ui-h5-1001-captcha.png`、`requests/ui-h5-rewalk.log`）。
- 首页：hash `#/`，有「商品详情」入口；首页文本出现「为你推荐 推荐加载失败依赖超时 / 熔断」「红黑榜摘要 … 服务暂时不可用」——这是 aicore 未启动、cred 被停（且登录前 redblack 401）导致的依赖块背景，**不属于 N-01 列表请求**；本轮按 PM 指示未启动 aicore。
- 点击「商品详情」→ hash `#/pages/item/list`；列表请求 `GET http://127.0.0.1:8081/api/v1/prod/items/recommended?page=1&pageSize=10`：**HTTP 200，197 ms**，响应体 `{"code":0,"message":"成功","data":{"list":[],"total":0,"page":1,"pageSize":10},...}`（`requests/h5-rewalk-net.json`，GET 项 startedAt 2027-01-02T18:38:03.318Z）。
- 页面渲染 **0 张 `.item-card`**；页面文本：`商品列表 / 商品列表起售价为最便宜规格价格 / 全部 / 农资 / 食材 / 空 / 该品类暂无商品 / 换个品类后再试 / 刷新看看`（`AC-01`、`AC-02`）。
  说明：`h5-rewalk-result.json` 的 `AC-02.listLen` 为 `null` 是抓取时 `responseBody` 尚未回填所致；原始网络记录 `requests/h5-rewalk-net.json` 明确记录 HTTP 200 与 `list=[]`，两者不矛盾。`AC-02.cardCount=0`。
- 无卡片可点，按 W304「不得用夹具充数」原则未伪造详情，记录 `AC-05_default_skipped: {reason:"no .item-card rendered on /pages/item/list (listLen=0); detail click not possible", cardCount:0}`。
- 截图：`screenshots/H5-01-首页-登录后.png`（82,616 bytes）、`screenshots/H5-02-商品列表-默认数据.png`（41,719 bytes），均未经人工目视核对；`consoleErrors` 仅 2 条 vue-router 弃用警告。
- **结论：列表 HTTP 200 但 0 条/0 卡，默认数据路径的「≥1 张卡片」不达标（AC-02 仍不满足），与 N-01 空快照一致。**

## 5. N-02 PC 供应商编号只读灰底实测

脚本：`.tmp/w304/pc-products-rewalk-n02.mjs`（从 W301 复制，仅改临时目录、标签后缀；无验证码 shim、无 CSP 绕过、无 Fetch 拦截，`shim:"none"`）；结果 `ui-pc-products-rewalk-result.json`；网络 `requests/pc-products-rewalk-net.json`。

- 1002 真实 UI 验证码登录成功（页面渲染验证码图；`captcha/ui-1002-w304-captcha.png`，登录后 `/workspace`）。
- 进入「商品上架管理」→ `/manage/products`，进页后返回的请求（before 打开抽屉）：
  - `GET http://127.0.0.1:5174/api/v1/prod/items/mine?page=1&pageSize=10` → **HTTP 200**（504 ms）
  - `GET http://127.0.0.1:5174/api/v1/prod/suppliers/mine` → **HTTP 200**（398 ms，startedAt 18:41:44.921Z），body `{"code":0,"message":"成功","data":{"supplierId":"s_0001"},...}`
  - 打开抽屉前「上架商品」按钮 `disabled=false`；`suppliersMineBeforeDrawerOpened=true`
- 打开「上架商品」抽屉，读取 `#create-supplier-id` 的 computed style（`AC-17_1002.supplierField`）：

| 属性 | 实测值 | 期望 | 结果 |
|---|---|---|---|
| `value` | `s_0001` | `s_0001` | 符合 |
| `readOnly` | `true` | `true` | 符合 |
| `backgroundColor` | `rgb(245, 246, 248)` | `rgb(245, 246, 248)`（#F5F6F8） | 符合 |
| `color` | `rgb(75, 85, 99)` | `rgb(75, 85, 99)`（#4B5563） | 符合 |
| `aria-label` | `供应商编号` | — | — |
| `cursor` / `disabled` | `text` / `false` | — | — |

- 1005（未绑定供应商）顺带复核，真实 UI 验证码登录（`captcha/ui-1005b-w304-captcha.png`）→ `/manage/products`：
  - `GET /api/v1/prod/suppliers/mine` → **HTTP 403**，body `{"code":2002,"message":"无权限 / 越权",...}`
  - `[data-testid="open-create-product"]` `disabled=true`；`pageHasUnboundPrompt=true`（页面包含「当前账号未绑定供应商」）
- 截图：`screenshots/PC-06-1002-商品页-进页即取供应商-抽屉只读灰底.png`（76,959 bytes）、`screenshots/PC-07-1005-未绑定供应商-禁用与提示.png`（38,730 bytes），均未经人工目视核对。`consoleErrors` 为空。
- **N-02 判定：达标**（1002 只读灰底三项实测值全部命中；1005 禁用与提示同时符合）。

## 6. 收口校验

命令（在全部报告/证据写入后执行一次，真实输出见对应日志）：

```
npx --no-install openspec validate --all --strict > docs/qa/merchant-item-chain-20270101/09-rewalk2/openspec-validate.log 2>&1
node scripts/check-doc-consistency.mjs > docs/qa/merchant-item-chain-20270101/09-rewalk2/doc-consistency.log 2>&1
```

结果摘录与退出码见 `validation-results.txt`（与 `openspec-validate.log`、`doc-consistency.log` 一致）。

## 7. 清理与最终状态（`cleanup-and-final-state.txt`）

- 02:45:59 收尾：停止 prod 5032、gateway 8804、acc 14924；执行 `docker stop w297-redis minsheng-mysql`；前端 node 6864 在收尾时已不在（`Stop-Process` 报找不到进程，停止前 5173/5174 已无监听）。
- 校验：`docker ps` 为空；`java` 进程数 0；`node` 进程数 0；3307/16379/8080/8081/8085/18086/5173/5174 无 LISTENING（收尾脚本对上述 8 个端口逐一检查均无监听）。
- R8：`node scripts/cleanup-dsh-browser-workers.mjs` 演练（**未加 --apply**）→ `cast worker 在位 0 个 / 0.0 MiB；其中 ≥60 分钟 0 个 / 0.0 MiB`；`清理前 freemem = 3.9762 GiB`；退出码 0。未达阈值，无需清理。
- 内存：02:46 收尾后实测 `FREE=4.00 GiB`；02:55 复核 `4.23–4.33 GiB`。
- 浏览器：走查脚本 `cdp.close()` 后 CDP `/json/list` 仅余 about:blank 与 chrome 内部页，本轮标签已关闭；未杀共享 Chrome。
- Git：`git status --short` 仅 `?? docs/qa/merchant-item-chain-20270101/09-rewalk2/`；`HEAD=64dfc21`；未 commit / 未 push / 未勾 `tasks.md` / 未改业务代码；`.tmp/` 被 `.gitignore:75` 忽略，临时脚本与 token 不入库。

## 8. 遗留项与观察

1. **N-01 仍不达标（阻断）**：冷启动首请求虽已消除 504（200 / 608 ms），但返回 0 条。根因是启动线程预热调用 CRED 无身份头 → dev 栈 `TrustedHeaderAuthFilter` 401 → 全部无信用分 → `入选=0` → 写入空快照（`{"version":"20270103","items":[]}`）。首个及后续请求均命中空快照，H5 列表 0 卡（AC-02 默认路径不达标）。需研发修复后重新按 W304 口径冷启动复验；修复方案（服务身份头/内部端点/入选 0 的保护）交 PM 与研发决定。
2. **残留测试数据**：`w297-redis` 测试容器 DB 0 中仍存有今日空快照 `prod:recommend:snapshot:20270103`（以及 acc/cred 运行期键），容器现已停止。下次复验前需清理该 key 或再次冷启动 Redis，避免旧空快照掩盖预热行为（是否清除/何时清除随下次窗口决定）。
3. **AC-33 未做**：按 W304 指示留待下次内存窗口；本轮未启动微信开发者工具，未产生 AC-33 证据。
4. **环境背景（非本轮 N-01/N-02 判定项）**：按 PM 指示未启动 aicore，H5 首页的「为你推荐」（`/assist/recommend`）与 cred 红黑榜块显示依赖不可用；cred 在 N-01 证据采集后被主动停止以保内存余量，H5 首页红黑榜随之为不可用。N-02/H5 列表所用路径不受影响（PC 1002/1005 与 H5 列表实测见上）。
5. **观察（未纳入本轮判定）**：`logs/acc.log` 02:11:52 有 `WARN AccWarmup: ACC 启动预热失败（不阻断启动…）`，根因日志为 `Table 'acc.wallet_flow_202701' doesn't exist`；acc 仍正常就绪，登录/me 正常。该告警为既有测试库表缺失，是否需处理交 PM 参考。
6. **截图**：4 张截图均未经人工目视核对；DOM/网络/Redis 实测已足以支撑上述判定，截图仅作为留档。
7. 证据目录的 `n01-cred-identity-rootcause.txt` 中两条 curl 为 02:33:03/02:33:04 直连实测输出原文记录（cred 随后于约 02:34 停止）。

## 9. 证据清单

- 本报告 `REPORT.md`、校验结果 `validation-results.txt`、校验日志 `openspec-validate.log` / `doc-consistency.log`
- `build-and-artifacts.txt`、`mem-timeline.txt`、`cleanup-and-final-state.txt`
- `redis-coldstart-pre.txt`、`n01-redis-snapshot.txt`、`n01-cred-identity-rootcause.txt`
- `requests/n01-first-request.json`、`requests/n01-first-request.log`、`requests/login-1001.log`、`requests/h5-rewalk-net.json`、`requests/ui-h5-rewalk.log`、`requests/pc-products-rewalk-net.json`、`requests/ui-pc-products-rewalk.log`
- `h5-rewalk-result.json`、`ui-pc-products-rewalk-result.json`
- `logs/acc.log`、`logs/cred.log`、`logs/prod.log`、`logs/gateway.log`、`logs/prod-warmup-excerpt.log`、`logs/build-prod.log`、`logs/build-pc.log`
- `captcha/` 验证码图片与登录 JSON（不含 token）；`screenshots/` 4 张 PNG（未经人工目视核对）
- `SHA256SUMS`（由本目录最终文件生成，排除 `SHA256SUMS` 自身与复算日志 `SHA256SUMS.verify.txt`）；复算结果见 `SHA256SUMS.verify.txt`
