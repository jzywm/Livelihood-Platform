# W136 客户端关闭记录（微信开发者工具 + miniprogram-automator）

- 时间：2026-12-20 12:31–12:34（+08:00）
- 目的：按总经理 W136 要求，关闭验收官本轮启动的微信开发者工具（主进程 PID 12780 / 端口 18888）与 miniprogram-automator（端口 9420 / PID 2568）；只操作客户端，不重启、不关闭任何后端服务、数据库、容器；`docs/qa/8.1-devtools-smoke-20261220-final/` 全部文件保持原样。
- 执行人：软件公司-验收官

## 一、结论

| 对象 | 关闭前 | 关闭后 | 判定 |
|---|---|---|---|
| 微信开发者工具进程 | 21 个（含 12780 主进程、2568） | 0 个 | 已全部退出 |
| 端口 18888（IDE 主进程） | LISTENING / 12780 | 无监听 | 已释放 |
| 端口 9420（automator） | LISTENING / 2568 | 无监听、无任何连接 | 已释放 |
| node 进程 | 1436（h5）+ 可能的脚本 | 仅 1436（h5） | 无 automator 脚本残留 |
| 后端 acc 8812 / 8080 | 11:57:21 | 11:57:21 | 未变 |
| 后端 gateway 11220 / 8081 | 11:42:01 | 11:42:01 | 未变 |
| 后端 cred 6700 / 8085 | 11:06:28 | 11:06:28 | 未变 |
| h5 node 1436 / 5173 | 11:56:45 | 11:56:45 | 未变 |
| 其余 5 个服务（prod/profile/aicore/assist/trade/delivery） | — | PID 全在、启动时间一致 | 未变（见 `backend-compare.json`） |
| `docs/qa/8.1-devtools-smoke-20261220-final/` | 26 条 sha256 | 26/26 全部一致、mtime 未变 | 未改动 |

## 二、时间线与命令

| 时刻 | 动作 | 证据文件 |
|---|---|---|
| 12:31:04 | 记录关闭前快照（后端 PID/StartTime、9420/18888 监听归属、开发者工具 21 个进程 PID） | `before-close.txt` |
| 12:31:20 | `cli.bat close --project "…\apps\miniprogram\dist\build\mp-weixin"` → `√ close`，exit 0 | `cli-close.log` |
| 12:31:30 | 关闭项目后复查：9420 释放、进程 21→5（12780+4 子进程）；后端 4 个 PID 未变 | `after-close.txt` |
| 12:31:55 | `cli.bat quit` → `√ quit`，exit 0 | `cli-quit.log` |
| 12:32:26 | 终态：微信开发者工具进程 0 个、9420/18888 无监听；8080/8081/8085/5173 监听归属与关闭前一致 | `after-final.txt` |
| 12:33:25 | 校验 W135 证据目录：26/26 sha256 与 `sha256sums.txt` 一致、mtime 未变 | `verify-w135-untouched.mjs` / `.json` |
| 12:33:55 | 9 个后端服务 PID/启动时间与会话内 `final-instance.json` 逐一对照，全部在位 | `backend-compare.json`、`backend-expected.tsv`、`backend-now.json` |
| 12:34:04 | node 进程清单仅剩 1436（h5）；9420 无任何连接 | `node-and-9420-after.txt` |

## 三、后端未受影响的证据

1. **PID 与启动时间未变**：acc 8812（11:57:21）、gateway 11220（11:42:01）、cred 6700（11:06:28）、h5 1436（11:56:45）与关闭前快照逐秒一致；另 5 个服务 PID 全在（`backend-compare.json`，`allPresent=true`、`changedServices=[]`）。
2. **端口归属未变**：`netstat -ano` 显示 8080→8812、8081→11220、8085→6700、5173→1436（`after-final.txt`）。
3. **无新日志、无重启痕迹**：`acc.log` 最后一条带时间戳的记录仍为 12:11:10.038（第 15764 行，我 12:11 的 `/health` 探针触发）；`cred.log` 最后一条为 12:11:10.306（第 1724 行）；12:25–12:39 区间两文件新增时间戳行数均为 0 —— 关闭客户端期间未产生任何后端请求/重启。
4. **只执行了客户端命令**：本轮全部动作仅为 `cli.bat close`、`cli.bat quit`、只读查询（`Get-Process` / `netstat` / `Get-NetTCPConnection` / `tail` / sha256 校验）。未对任何 java/python/node(1436) 进程发送过终止信号，未操作数据库，未启停容器。
5. **grep 佐证**：`verify-w135-untouched.json` 的 `verdict=UNCHANGED_ALL_MATCH`，即总经理已收口的 W135 目录 26 个文件 sha256 与 12:21:58 生成的 `sha256sums.txt` 完全一致。

## 四、边界

- 本记录只证明「客户端已退出、后端实例未变」，不构成任何验收结论；W135 的四路径结论仍以 `docs/qa/8.1-devtools-smoke-20261220-final/INDEX.md` 为准。
- 未勾选 `tasks.md:42`、未签字、未 commit、未改 PRD/tasks；未改 `docs/qa/8.1-devtools-smoke-20261220-final/` 内任何文件。
- `backend-expected.tsv` 中 `startedAtLocal` 与 PowerShell `StartTime` 存在 1 秒差（例：acc 记 `11:57:22`、进程 `11:57:21`），系 state.json 记录口径（`startedAt` 毫秒值取整/稍晚写入）造成，W135 复核时已是同一差值，不是本轮变化。
