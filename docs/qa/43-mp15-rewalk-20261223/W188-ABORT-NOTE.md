> **时效说明（2026-12-23 19:35 追加）**：本文件记录的是 **17:55–18:03 那一次中止**，**已被同目录 [INDEX.md](INDEX.md) 记录的 19:18:16 PASS 轮（13/13）取代**。「MP-15 未复走」的判定**不再代表当前状态**；本文保留作过程证据，不改写其中任何实测值。当前结论见 `INDEX.md`。

# W188 MP-15 复走：本轮未完成（硬停线中止）说明

- 记录时间：2026-12-23 17:55–18:03（+08:00）
- 结论先写：**MP-15 本轮没有复走通过，也没有复走失败；一条断言都没跑成（除「会话复用」这条本身即失败）。** 4.3 仍为 `[ ]`，`tasks.md` 未动。
- 中止原因（R7 口径）：
  1. **内存跌破本单硬停线 1.0 GiB**：17:55:03 起连续采样 `os.freemem()` = **0.442 / 0.436 / 0.374 GiB**，17:58:22 收尾前 **0.531 GiB**。按复走规则「跌破 1.0 GiB 立即停并记未执行」，已停走查并关闭开发者工具。
  2. **登录页在网关侧打不开**：`GET /api/v1/acc/captcha?type=IMAGE` 经网关多次 **504/5002**（2304 ms、2.81 s），网关 acc 路由超时 1000 ms（`services/gateway/src/main/resources/application.yml:108`）；直连 8080 同期 200/0.39–0.50 s。验证码图下不来 → `.login__captcha-image` 不渲染 → 无法提交登录。
- 未执行项：MP-15 的动作帧断言（`type=NAVIGATE` / `route=/wallet`）、点击后落 `pages/mine/index`、`/acc/wallet/summary` 与 `/acc/wallet/flows` 200、页面文案与 `[data-region="summary"]`、三张截图。**这些一律不写通过、也不写失败。**
- 未做的事：没有改 `ACC_CAPTCHA_TEST_MODE`、没有把 `?type=SLIDER` 绕图、没有改网关 `timeout: 1000`、没有改 `start-demo.mjs`、没有重启 acc、没有改业务代码、没有 commit、没有勾 `tasks.md`。

## 时间线（实测，均 +08:00）

| 时刻 | 事件 | 结果 |
|---|---|---|
| 17:21:26 | 消费者真实图形验证码登录 | 通过：captcha `sha16=29c73677c3de64de`（3848 B）转写 KHYN；`POST /acc/captcha/verify` 200/code 0/498 ms；`POST /acc/auth/miniprogram/login` 200/code 0/505 ms；终态 `pages/home/index`；access-token 324 字符、`responseTokenMatchesStored=true`。证据 `mp/login-consumer.json`、`shots/W188-login-consumer.png` |
| 17:37 | MP-15 复走第 1 次 | `GET /assist/quick-actions` **401/code 2001**（access-token TTL 900 s 已过：17:21+15 min = 17:36）→ `POST /acc/auth/miniprogram/refresh` **504/5002/2005 ms** → 跳 `GET /acc/captcha?type=IMAGE` 200/1795 ms；automator 报 `timeout waiting for automator response` |
| 17:48 | 第 2 次（重新抓图） | `cap.mjs` 抓到与 17:21 同一张图（`sha16=29c73677c3de64de`），`submit.mjs` 报 `captcha image element missing at submit time`；`mp15.mjs` 报 `not logged in; abort rewalk` |
| 17:53:48 | 登录页诊断截图 | 路由仍为 `pages/login/index`，但 `.login__*` 全部 MISSING、`pageText` 为空；请求里只有一条 `GET /acc/captcha?type=IMAGE` **504/5002/2304 ms**。截图 `shots/W188-diag-login.png` |
| 17:55:03 | 采样直连 vs 网关 | 直连 8080：200/0.3875 s、200/0.4963 s；经网关 8081：200/0.877 s、200/**2.8098 s**（抖动跨过 1 s 超时） |
| 17:55:03–17:58:22 | 内存采样 | **0.442 / 0.436 / 0.374 GiB**；收尾前 0.531 GiB → 触发 1.0 GiB 硬停线 |
| 17:59 | `cli.bat close` / `quit` | 均 `exit 0` |
| 18:02:55 | 收尾复核 | `os.freemem()` = **1.6347 GiB**；9420/18888 **无监听**；`wechat*` 进程 **0** |

## 证据清单（本目录）

- `mp/login-consumer.json`、`shots/W188-login-consumer.png`：17:21 真实登录成功（本轮唯一成立的正向证据）。
- `mp/MP-15-assistant-wallet.json`：17:48 第 3 次尝试的记录（`result=FAIL`，唯一断言「会话复用」失败，`detail` 显示 storage 无 access-token、路由在 `pages/login/index`）。
- `mp/MP-15-assistant-wallet.attempt3-notloggedin.json`：同上快照副本，避免与后续尝试互相覆盖。
- `mp/captcha-consumer.json`、`mp/captcha-consumer-failure.json`、`mp/login-consumer-failure.json`、`shots/W188-captcha-consumer.png`、`shots/W188-diag-login.png`：抓图/提交/登录页失败证据。
- `shots/W188-MP15-99-failure.png`：第 3 次尝试失败瞬间截图。

## 资源事实（如实记录，不用来解释为「已优化」）

- 走查期间内存大户（WorkingSet，PID）：`vmmem` 5608、`DSH NEXT` 4656/13268/1460、`java` 2004/6424/14240、`微信开发者工具` 12676/4476/8888、`com.docker.backend` 10268、`MsMpEng` 3836。
- 关闭开发者工具后可用内存 0.374→1.6347 GiB，即该工具在本机约吃掉 1.2 GiB 以上；这解释了「一开就跌破 1.0 GiB」。
- H5 本轮**没有**启动（`06-启动包/h5/index.html` 不存在，`start-demo.mjs` 已知缺陷），MP-15 不依赖 H5，此处不声称 H5 已验证。
- 宿主 9 个服务仍在跑（acc 6424、cred 8044、prod 14240、profile 8244、aicore 13296、assist 14296、trade 12032、delivery 2548、gateway 2004），本轮未停。

## 判定

- MP-15：**未复走**（R7）。既不算通过，也不算失败。
- 4.3：**仍不通过**，`openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 中 4.3 仍为 `- [ ]`，本次未改。
- 下一步需要用户拍板（私聊已问）：是否授权在低于 1.0 GiB 硬停线的情况下重开开发者工具复走，或先停宿主部分服务腾内存后再走，或暂缓。
