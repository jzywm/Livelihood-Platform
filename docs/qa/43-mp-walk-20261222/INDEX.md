# W183 · 4.3 清单 MP 端 44 条补走 — 硬停止报告

- 任务：W183（W182 小程序端 4.3 清单 44 条补走）
- 日期：2026-12-22（UTC）
- 状态：**硬停止（R7）**。开发者工具已启动但未连接 automator，**0/44 条执行**，无走查请求、无验证码、无截图。
- 本报告不判定 4.3 是否通过；不以任何方式替代产品经理的验收结论。未勾选 `openspec/changes/*/tasks.md` 的任何复选框，未 commit。

## 0. 结论摘要

| 项目 | 实测 |
|---|---:|
| 清单计划条数 | 44 |
| 实际执行 | 0 |
| 三档结论：通过 / 未通过 / 受限 | 0 / 0 / 0（三档均未形成） |
| 未执行（R7 硬停止） | 44 |
| 走查轮次 | 0 |
| 走查请求数 | 0 |
| 验证码触发 / 提交答案 | 0 / 0 |
| 登录会话（消费者 / 商户） | 0 / 0 |
| demo-login 探针 | 6 次，全部失败，0 会话 |
| automator 连接 | 0 |
| 截图 | 0 |
| 开发者工具 | 已启动，已执行 `close` 与 `quit`，收尾 9420/18888 无监听 |
| 触发硬停止的首次采样 | 2026-12-22T03:53:30.225Z，freemem 0.8340 GiB（< 0.85 GiB） |
| 硬停止执行时间 | 2026-12-22T03:57:32Z |

> 结论口径：44 条全部是「未执行（R7）」，不是「通过」，也不是「受限（缺数据）」。三档结论没有形成。不得把本报告写成 4.3 通过或 MP 端通过。

## 1. 授权例外与前提（原样披露）

1. W181 因内存未达 2.5 GiB 只读闸门，已按阻塞关闭，未走查任何一条。
2. 2026-12-22 用户私聊卡片明确选择「就在 2.1 GB 下直接开，风险我担」，原话为：**「就在 2.1 GB 下直接开，风险我担」**。本单是在低于 R3 只读线（2.5 GiB）条件下启动微信开发者工具的**用户本人承担风险的书面例外**，不是我们放宽规矩。
3. W183 载明：PM 放行前实测 **2.4122 GiB**；总内存 16.00 GiB。本单开工前我实测的 `os.freemem()` 为 **1.5771 GiB**（2026-12-22T03:12:22Z）；W181 期间记录为 1.8118 / 2.3533 / 0.9409 GiB，45 秒内出现过 2.66→2.17 GiB 抖动。开工前快照（03:41:03Z）为 2.7014 GiB。
4. 本单遵守的硬停止线：任一次采样 **freemem < 0.85 GiB 即停止走查、关闭开发者工具、回执现状，不得重试、不得杀进程腾内存**。本单没有结束 DSH / java / docker / wechat 等任何进程，没有重启、没有停宿主服务、没有起容器、没有构建镜像、没有压测。
5. 2026-12-22 总经理对 ask_back 的答复：**批准 A，不选用 B**（不改配置、不重启 acc）。A 为消费者与商户各一次真实图形验证码登录（Bot 位图转写，非真人），登录后复用会话；此系对 W182 登录手段的偏离，已获批准并在此披露。**A 未实际执行，实际验证码次数为 0**。
6. 本单只走宿主栈；未启动、未向容器端口 18081/15173 发送任何请求。

## 2. 内存时间线与硬停止

内存证据：`env/memory-samples.csv`（每 2 秒采样，共 **601** 条；首条 03:48:18.742Z = 1.8735 GiB，末条 04:08:53.420Z = 3.1651 GiB）；汇总见 `env/03-threshold-summary.json`，收尾快照见 `env/02-after.json`。

| UTC 时间 | 事件 | freemem (GiB) |
|---|---|---:|
| 03:12:22 | W183 基线（PM 实测） | 1.5771 |
| 03:41:03.028 | 开工环境快照 `env/01-before.json` | 2.7014 |
| 03:48:17 | PRE_START | 1.8756 |
| 03:49:27 | 执行 `cli.bat auto` 启动开发者工具 | 2.3283 |
| 03:52:23.017 | `devtools-start.log` mtime（`AUTO_EXIT=0`） | 1.4602 |
| **03:53:30.225** | **首次低于 0.85 GiB（硬停止线）** | **0.8340** |
| **03:54:56.214** | **采样最低点** | **0.0466** |
| 03:56:58.040 | 轮询重新看到并决定停止 | 0.5643 |
| 03:57:32 | 触发停止，开始 `cli.bat close` | 0.8431 |
| 03:57:50 | `close` / `quit` 完成（退出码均 0） | 2.2347 |
| 04:07:50.625 | close 后 10 分钟（偏移 10.01 min） | 2.5380 |
| 04:11:10.618 | 收尾快照 `env/02-after.json` | 3.3934 |

- 系统口径峰值占用：**15.9529 GiB**（总内存 16.00 GiB，最低剩余 50,008,064 B = 0.0466 GiB）。freemem 与系统标称总内存的舍入关系见 03 文件。
- 低于 0.85 GiB 的采样共 **116 条**，窗口为 **03:53:30.225Z–03:57:41.931Z**。期间未恢复；首次跌破后直到 03:56:58Z 才被交互轮询重新看到。
- close 后 10 分钟回落值为 **2.5380 GiB**，**未达到 R4 期望的 ≥6 GiB**，如实记录。04:11:10Z 快照也仅 3.3934 GiB，说明宿主 66 个以上 DSH 进程本身就占用大量内存。
- DSH NEXT 进程数：开工 **66**；收尾过程中 03:59:48Z 观察到 **71**；04:11:10Z 快照为 **70**。本单未结束任何 DSH、java、docker 或 wechat 进程；该变化原因尚未查明。

### 监测缺口与执行延迟（必须披露）

- 首次跌破硬停止线是 **03:53:30.225Z**，但我直到 **03:56:58.040Z** 才在轮询中看到（0.5643 GiB），**03:57:32Z** 才触发停止。观察延迟约 **3 分 28 秒**，停止延迟约 **4 分 02 秒**。
- 原因：约 03:52:09Z 起的交互轮询命令超时、shell 被停止；03:56:18Z 下一次 win_bash 握手失败；03:56:58Z 才恢复控制。
- 缺口期间（03:53:30Z–03:56:58Z）**没有 automator 连接、没有登录、没有取验证码、没有发出任何走查请求**；但开发者工具仍处于开启状态，内存确实已低于硬停止线。这一点属于硬停止执行时效上的偏差，不能隐去。
- 恢复控制后（03:56:58Z）也没有立即触发关闭：从看到到开始 `close`（03:57:32Z）另有约 34 秒，同样属于硬停止执行迟延，一并披露。
- 该缺口与时间已写入 `env/03-threshold-summary.json` 的 `monitoringGap`。本单未重试、未续跑。

## 3. 开发者工具启停与端口证据

- 工具：`/c/soft/微信web开发者工具/cli.bat`；项目：`apps/miniprogram/dist/build/mp-weixin`（只使用旧 dist，未做临时构建、未覆盖旧 dist）。命令：
  `cli.bat auto --project C:/soft/progrom/Livelihood-Platform/apps/miniprogram/dist/build/mp-weixin --auto-port 9420`
- 启动日志 `env/devtools-start.log`：`START_UTC=2026-12-22T03:49:27Z`；日志显示 IDE server 监听 18888，`autoPort` 为 9420，AppID 为 `wxf73b0025894fedb4`，`AUTO_EXIT=0`；日志 mtime 为 03:52:23.017Z。
- 未连接 automator；未进行任何页面操作。03:56:58Z 观察到 9420（pid 20664）与 18888（pid 20796）在监听。
- 停止日志 `env/devtools-stop.log`：`STOP_TRIGGER_UTC=2026-12-22T03:57:32Z`，原因 `freemem below 0.85 GiB hard stop line`；`cli.bat close` 与 `cli.bat quit` 退出码均为 0；`STOP_DONE_UTC=2026-12-22T03:57:50Z`。
- 收尾快照 `env/02-after.json`（04:11:10.618Z）：**9420/15173/18081/18888 均无监听（`portsListening` 全部 false）**；**devtools 进程 0、wechat 进程 0**；容器仍为开工时的 2 个（`minsheng-redis`、`minsheng-mysql`，healthy）。开工前 9420/18888 也均未监听。

## 4. 44 条逐条结果与三档分布

三档结论直方图：**通过 0 / 未通过 0 / 受限 0 / 未执行（R7）44**。三档未形成。下表 44 条均为「未执行（R7）」，证据文件无（0 请求 / 0 DOM / 0 截图）。MP 序号为本报告对清单 44 条的连续编号，清单页/页内序号可与 `成果/03-测试截图/inventory.md` 对照。

| MP序号 | 清单页 | 页内序号 | 方法 | 接口 | MP端本轮结论 | 证据文件 | 一句话依据 |
|---:|---|---:|---|---|---|---|---|
| MP-01 | 首页 | 1 | GET | `/acc/me` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-02 | 首页 | 2 | GET | `/cred/redblack` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-03 | 首页 | 3 | POST | `/assist/recommend` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-04 | 找好店 | 1 | GET | `/cred/merchants` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-05 | 红黑榜 | 1 | GET | `/cred/redblack` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-06 | 我的 | 1 | GET | `/cred/score/mine` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-07 | 我的 | 2 | GET | `/acc/wallet/summary` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-08 | 我的 | 3 | GET | `/acc/wallet/flows` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-09 | 登录 | 1 | GET | `/acc/captcha` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-10 | 登录 | 2 | POST | `/acc/captcha/verify` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-11 | 登录 | 3 | POST | `/acc/auth/miniprogram/login` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-12 | 一店一档 | 1 | GET | `/cred/merchants/{merchantId}` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-13 | 一店一档 | 2 | GET | `/cred/merchants/{merchantId}/price` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-14 | 助手 | 1 | POST | `/assist/chat` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-15 | 助手 | 2 | POST | `/assist/navigate` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-16 | 助手 | 3 | GET | `/assist/quick-actions` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-17 | 助手 | 4 | POST | `/assist/recommend` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-18 | 证照上传 | 1 | POST | `/aicore/ocr/uploads` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-19 | 证照上传 | 2 | POST | `/aicore/ocr/tasks/{taskId}/adopt` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-20 | 证照上传 | 3 | POST | `/aicore/ocr` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-21 | 证照上传 | 4 | GET | `/aicore/tasks/{taskId}` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-22 | 证照上传 | 5 | POST | `/aicore/ocr/tasks/{taskId}/corrections` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-23 | 实时物流 | 1 | GET | `/delivery/orders/{orderId}/rider-location` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-24 | 实时物流 | 2 | GET | `/delivery/orders/{orderId}/track` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-25 | 商品详情 | 1 | GET | `/prod/items/{itemId}` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-26 | 商品详情 | 2 | GET | `/prod/items/{itemId}/skus` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-27 | 商品详情 | 3 | GET | `/prod/items/{itemId}/reviews` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-28 | 秒杀会场 | 1 | GET | `/prod/seckill/activities` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-29 | 秒杀会场 | 2 | GET | `/prod/seckill/activities/{actId}` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-30 | 秒杀会场 | 3 | POST | `/prod/seckill/activities/{actId}/order` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-31 | 秒杀会场 | 4 | POST | `/trade/orders` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-32 | 下单确认 | 1 | GET | `/prod/items/{itemId}` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-33 | 下单确认 | 2 | GET | `/prod/items/{itemId}/skus` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-34 | 下单确认 | 3 | POST | `/trade/orders` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-35 | 下单确认 | 4 | GET | `/trade/orders/{orderId}` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-36 | 下单确认 | 5 | POST | `/trade/orders/{orderId}/pay` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-37 | 我的订单 | 1 | GET | `/trade/orders` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-38 | 我的订单 | 2 | GET | `/trade/orders/{orderId}` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-39 | 我的订单 | 3 | GET | `/trade/orders/{orderId}/events` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-40 | 我的订单 | 4 | POST | `/trade/orders/{orderId}/cancel` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-41 | 我的订单 | 5 | POST | `/trade/orders/{orderId}/accept` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-42 | 评价 | 1 | GET | `/trade/orders/{orderId}` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-43 | 评价 | 2 | POST | `/trade/orders/{orderId}/review` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |
| MP-44 | 全局/会话层 | 1 | POST | `/acc/auth/miniprogram/refresh` | 未执行（R7） | 无（0 请求 / 0 DOM / 0 截图） | 开发者工具启动后 freemem 越过 <0.85 GiB 硬停止线，未进入任何走查轮 |

补充事实：

- 以上 44 条包含 W165 已指出的 9 条原未覆盖项（实时物流 2、秒杀会场 4、评价 2、全局/会话层 1）以及全部已覆盖条目的次级交互；本轮没有执行任何一条。
- W182 点名的 15、23/24、30/31、40/41、43 均未触发；MP 端 15 未复现、未排除。**没有取得 15 的 `action.route` 实际响应体，也没有做运行态 Nacos 白名单核验**（原因：未进入任何交互，0 请求）。
- 没有「两端对比」结论；本单只有 MP 端准备与硬停止证据。未把 H5 结果复制到 MP。

## 5. 请求计数、失败轮与 demo-login 探针

### 5.1 官方计数

`mp/02-walk-not-executed.json`：`automatorConnected=false`、`consumerLogin=false`、`merchantLogin=false`、`captchaTriggers=0`、`captchaAnswersSubmitted=0`、`walkRequests=0`、`itemsPlanned=44`、`itemsExecuted=0`、`screenshots=0`，且 `demoLoginProbes.total=6`、`sessionsCreated=0`。本单没有成功的走查轮，也没有失败轮；**失败的是进入走查前的 demo-login 探针，6 次全部原样保留**。

### 5.2 demo-login 6 次探针（全部失败，无会话）

| UTC 时间 | 目标 | HTTP | 业务码 | 耗时 | 结果 |
|---|---|---:|---:|---:|---|
| 03:30:55.630 | POST `http://127.0.0.1:8081/api/v1/acc/auth/demo-login` | 404 | 3006 | — | 对象不存在；无会话 |
| 03:35:08.828 | POST `http://127.0.0.1:8080/acc/auth/demo-login` | 404 | 3006 | — | 直连 ACC、无前缀；对象不存在；无会话 |
| 03:35:10.420 | POST `http://127.0.0.1:8080/api/v1/acc/auth/demo-login` | 500 | 5000 | — | 直连 ACC、带前缀；内部错误；无会话 |
| 03:41:44.251 | 网关 `/api/v1`，掩码 138****1111 | 404 | 3006 | 431 ms | 无 token、无 role、无 accountId |
| 03:41:44.418 | 网关 `/api/v1`，掩码 138****2222 | 404 | 3006 | 166 ms | 无 token、无 role、无 accountId |
| 03:41:44.530 | 网关 `/api/v1`，掩码 138****3333 | 404 | 3006 | 112 ms | 无 token、无 role、无 accountId |

- 汇总：网关 404/3006 **4** 次；直连 acc 404/3006 **1** 次；直连 acc 500/5000 **1** 次；总计 **6** 次；**0 个会话**。详情与原始响应见 `mp/01-demo-login-host-probe.json`（`attempts` 3 条 + `diagnosticProbes` 3 条，`totalDemoLoginRequests=6`）。
- 判断依据：宿主网关白名单包含该路径、直连 8080 也无该接口；`DemoLoginFlow.java:55-60` 默认 `DEMO_LOGIN_ENABLED=false`；宿主未按 demo profile 启动。本轮未启用 demo-login，**也没有修改配置或重启 acc 去启用它**。
- 改道披露（按批准措辞）：**宿主 demo-login 关闭（POST /api/v1/acc/auth/demo-login → 404/3006），本轮未启用 demo-login；改走一次真实图形验证码登录（Bot 位图转写，非真人），登录后会话复用共 0 次验证码。** 该「一次真实图形验证码登录」的方案已获总经理批准（A），但因硬停止先于执行，**实际未执行，本轮验证码总次数为 0、会话为 0**。这是对 W182 接口级 demo-login 登录手段的偏离，特此披露给 PM；B（改配置/重启 acc）明确未做。
- 本单没有调用测试答案接口，没有关闭/绕过验证码与鉴权，也没有把验证码答案写进证据。证据中手机号仅以掩码出现。

### 5.3 请求 host:port 统计

- 走查请求 **0**，因此不存在走查的 host:port 分布，也不存在「走查请求全部打宿主栈」的结论可报。
- 6 次 demo-login 探针只到 **8081**（4 次）与 **8080**（2 次）；对 8083、18081、15173 的请求均为 **0**。未使用宿主服务顶替容器，也未使用容器端口。
- 15173/18081 全程未监听、未访问。没有 MP 端请求、DOM 或截图证据。

## 6. 环境与未改动核验

- 宿主 9 服务 PID 开工（`env/01-before.json`）与收尾（`env/02-after.json`）一致：5173=3456（H5）、8080=22880、8081=25484、8082=14184、8083=22516、8084=5296、8085=21396、8086=23064、8087=12784、8088=22288。未重启、未停止。
- 容器：开工与收尾均为 2 个（`minsheng-redis`、`minsheng-mysql`，healthy）；未起新容器。
- 小程序旧 dist：开工/收尾均 **194 个文件、总大小 436,853 B**；`app.js` sha256 `0a04826c2f98f84a60ed9102bf36748fd48c29852011965324e31556e74e58e3`（583 B）；`project.config.json` sha256 `7e727733b28d4fe959b9ddb429ccd9f6d5b4515ed9cef6d106e868da2ff73af4`（640 B）。**本轮没有做 MP 临时构建，也没有覆盖旧 dist。**
- `成果/03-测试截图/inventory.md` 与 `inventory-results.json` 未修改：inventory 29,377 B、sha256 `ef66f19cc2d80a98f9f944057926b782eea959dfde1b73874a42e6612563aefa`；inventory-results 56,006 B、sha256 `476f277f86b9c3f449a967e84ea6d12ad19b3448fa280c7ced9b15af8c1d8aa7`。
- 冻结旧证据未改动：`docs/qa/w152-07-mp-assistant-walk-20261220/` 85 个文件；`docs/qa/w157-4.3-inventory-walk-20261221/` 99 个文件；`docs/qa/w175-*`、`docs/qa/w180-*` 不存在（仍不存在）。
- Git：HEAD `97898e3847866a02b0d3211f9ff63089e9fba41f`；开工 `git status --porcelain` 273 行，收尾 274 行（273 + 本单新增的未跟踪证据目录）；`git diff --name-only` 167 行（与开工相同）。**未 commit，未改业务代码、配置、镜像、compose，未勾任何 tasks 复选框**。
- `openspec/changes/*/tasks.md` 的 4.3 条目（`tasks.md:63`）仍为 `- [ ]`；本单未勾。

## 7. 收尾校验（真实命令与输出）

证据：`env/04-final-checks.log`。收尾实际执行：

```text
npx --no-install openspec validate --all --strict
  Totals: 34 passed, 0 failed (34 items)
  OPENSPEC_EXIT=0

node scripts/check-doc-consistency.mjs
  PASS 19 / FAIL 0 / SKIP 3
  DOC_CONSISTENCY_EXIT=0
```

同一日志还记录了：HEAD = `97898e3847866a02b0d3211f9ff63089e9fba41f`；`git status --porcelain | wc -l` = 274；`git diff --name-only | wc -l` = 167；`tasks.md:63` 仍为 `- [ ]`；收尾 freemem 3.2339 GiB（04:16:34.922Z）。本次校验发生在证据封存前，结果已如实写入日志；未将校验日志放入 SHA 清单。

本报告写入后、封条前又追加了一次「SEAL-TIME RECHECK」（04:33:21Z）：openspec 仍为 `Totals: 34 passed, 0 failed (34 items)`、`OPENSPEC_EXIT=0`；doc 一致性仍为 `PASS 19 / FAIL 0 / SKIP 3`、`DOC_CONSISTENCY_EXIT=0`；HEAD/status/diff/tasks 数值未变；当时 freemem 2.7929 GiB。两次输出都在同一日志中。校验日志不进入 SHA 清单。

## 8. 证据文件与封条

证据目录 `docs/qa/43-mp-walk-20261222/`：

| 文件 | 说明 |
|---|---|
| `INDEX.md` | 本报告（含 44 条逐条表） |
| `env/01-before.json` | 开工快照：03:41:03.028Z，freemem 2.7014 GiB，进程/端口/容器信息 |
| `env/memory-samples.csv` | 连续内存采样 601 条（2 秒间隔），含硬停止窗口 |
| `env/devtools-start.log` | `cli.bat auto` 启动日志，`AUTO_EXIT=0`、autoPort 9420 |
| `env/devtools-stop.log` | 03:57:32Z 触发关闭、`close`/`quit` 退出码 0 |
| `env/02-after.json` | 收尾快照：04:11:10.618Z，3.3934 GiB，端口/进程/服务 PID |
| `env/03-threshold-summary.json` | 授权、时间线、硬停止统计、监测缺口、10 分钟值 |
| `env/04-final-checks.log` | openspec / doc 一致性 / git / tasks 校验原始输出 |
| `mp/01-demo-login-host-probe.json` | demo-login 6 次探针（3+3）与失败响应 |
| `mp/02-walk-not-executed.json` | 44 条未执行的原因与计数 |
| `SECRET-SCAN.txt` | 密钥扫描结果（目标 0 命中） |
| `SHA256SUMS.txt` | Node crypto 生成的 SHA-256 清单（覆盖除本清单和校验日志外的 11 个证据文件） |
| `SHA256SUMS.verify.log` | 清单外校验日志（TOTAL / VERIFIED / ALL_OK） |

- **没有截图**。0 张，因此不存在「未经人工目视核对」的截图标注对象；截图相关证据为空，不能补造。
- 封条顺序：先完成全部证据与 `SECRET-SCAN.txt`，再生成 `SHA256SUMS.txt`，最后在清单外写 `SHA256SUMS.verify.log`。封条后不再改动任何被校验证据文件。
- SHA 清单覆盖：`INDEX.md` + `SECRET-SCAN.txt` + `env/` 7 个 + `mp/` 2 个 = **11** 个文件。`SHA256SUMS.txt` 自身与 `SHA256SUMS.verify.log` 不在清单内。

## 9. 未执行项与边界声明

- 未执行：44/44 条 MP 走查、任何页面交互、任何 DOM/截图、任何登录、任何验证码、15 的 `action.route` 响应与 Nacos 白名单核验、23/24/30/31/40/41/43 的 MP 复核、H5 对照、08/容器、任何压测或构建。
- 原因：**R7 硬停止**——freemem 在 03:53:30.225Z 首次低于 0.85 GiB，03:57:32Z 触发关闭；开发者工具已启动，但 automator 尚未连接。按 W183 不得重试。
- 遵守边界：不改业务代码/配置/镜像/compose，不改 inventory 与 inventory-results，不改 tasks，不写旧证据目录，不重启/停止宿主服务，不起容器，不使用容器端口，不结束其他进程，不替产品经理判定 4.3，不声称 MP 端通过或两端通过。
