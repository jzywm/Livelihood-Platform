# 推荐读路径配额 · 真实链路执行证据（登记目录）

- 登记人：产品经理
- 登记时间：2026-12-20 12:40 +08:00
- 登记依据：总经理 #W130 第 6 项（12-19 19:5x 已请）
- 源 runId：`20261218193228-5329`
- 源目录（gitignore，本次已复制留档）：`.tmp/assist-recommend-quota-fix/`
- 关联任务：`openspec/changes/add-personalized-recommendation/tasks.md` 6.2

## 1. 为什么要登记

`add-personalized-recommendation` 6.2（单账号连续 300 次推荐无 429）原先只有 2026-12-17 的**本地 ASSIST 桩**证据（`gateway.store=memory`，响应含 `"stub":"m1-quota-load"`），桩不等同真实服务，属证据缺口。2026-12-18 架构师在**真实服务链路**上跑过一轮，产出 `real-chain-summary.json` / `real-requests.jsonl`，但一直留在被 gitignore 的 `.tmp` 下，无法在 `docs/qa` 引用。本目录把该轮原始数据复制进仓库并如实登记，供 6.2 重判。

## 2. 编号冲突（必须一并读）

- 该修复在**平台统一工单编号**中是 **W118**（网关 README 已由 #W122 改回 W118）。
- 架构师在其报告里自题为 **W119**，与平台 W119（网关超时与 fallback 另一单）**编号相同、事项不同**。
- 本目录文件名保留架构师自题标题以便追溯，并在文件名上直接标注 `架构师自题W119-平台W118`；引用时请以「平台 W118」为准。

## 3. 执行环境与方法

| 项 | 事实 |
| --- | --- |
| 时间 | 2026-12-18T19:32:28.916Z — 19:38:53.328Z（UTC）＝本地 12-19 03:32–03:39 +08 |
| 网关 | 真实运行中的 `http://127.0.0.1:8081`（非临时网关） |
| 下游 | 真实运行中的 assist `http://127.0.0.1:8082`（**未使用 ASSIST 桩**） |
| 身份 | 本地 HS256 自签 JWT，密钥未输出、未落盘；账号 `w119-quota-20261218193228-5329` |
| 脚本 | `real-chain-quota-check.mjs`（发请求）、`summarize-real-chain.mjs`（重建 summary） |
| 采信边界 | 单机、单账号、高竞争环境；非清场、非正式压测报告；只证明「配额档在真实链路上按设计生效」 |

## 4. 结果（原始数据见 `real-chain-summary.json`、`real-requests.jsonl`）

| 阶段 | 请求数 | HTTP 200 | HTTP 429 | code 0 | code 2004 |
| --- | --- | --- | --- | --- | --- |
| recommend 串行 10 | 10 | 10 | 0 | 10 | 0 |
| recommend 并发 4 | 4 | 4 | 0 | 4 | 0 |
| recommend 串行 300 | 300 | 300 | 0 | 300 | 0 |
| **recommend 合计** | **314** | **314** | **0** | **314** | **0** |
| chat 串行 11 | 11 | 10 | 1（第 11 次） | 10 | 1（第 11 次） |

- 300 次段首次 `2026-12-18T19:33:30.922Z`、末次 `19:38:44.923Z`，**跨度 314.001s（约 5.23 分钟）**，平均 **57.32 次/分钟**，平均间隔约 1.05s。
- 60 秒分桶计数 `[58, 57, 57, 57, 57, 14]`，**每个桶 429 均为 0**。
- 同账号第 11 次 `/api/v1/assist/chat` → HTTP **429** / code **2004**（响应 traceId `w119-real-20261218193228-5329-chat-10`），拒绝层为**网关 `tier=ai`**；网关日志该账号限流拒绝 **1 条**（`gateway-rate-limit-main-account.txt`），**recommend 拒绝行 0 条**（`gateway-recommend-reject-main-account.txt` 为空文件）。
- assist 访问日志窗口 `2026-12-18T19:32:27.916Z..19:38:55.328Z`：`recommend_access=314`、`chat_access=10`、`chat_200=10`、`chat_429=0`、`service_rate_limit_main=0`（`assist-access-counts.txt`）。即 chat 第 11 次被网关提前拒绝，只有 10 次进入 assist。

## 5. 机制（不得简化引用）

- 该修复的内容是给**推荐读路径新增独立配额**：`services/assist/src/assist/core/config.py:358-360` 新增 `recommend_rate_limit_max=60`、`recommend_rate_limit_window_seconds=60`；`:390-411` 新增 `resolve_recommend_rate_limit()`（缺失/非法逐项回落 60/60）；`:450-451` 在 `Settings` 增加两个字段。推荐路径不再与 `/assist/chat`、`/assist/guide` 共用 10 次/60 秒通用桶。
- **通用 `rate_limit_max` 未被调高**：`config.py:355` 仍为 `10`、窗口 `60`；直连 assist 时 chat 第 11 次仍由服务层返回 429/2004（`direct-assist-chat-summary.json`，本轮一并留档于源目录）。
- 因此本轮「314 次全 200、429=0」成立的前提是：① 网关 recommend 档与 AI 档已解耦（60/min）；② 服务层推荐独立桶 60/60 生效；③ 实测 **57.32 次/分钟 < 60 次/分钟**，未触及阈值。

## 6. 能证明 / 不能证明

**能证明（可作为 6.2 证据）**

1. 推荐读路径在**真实** gateway + assist 链路上，单账号 314 次 `POST /api/v1/assist/recommend` 全部 HTTP 200 / code 0，429 = 0、2004 = 0。
2. 推荐档与 AI 档**互不影响**：同账号第 11 次 chat 仍被网关 `tier=ai` 拒绝（429/2004），同期推荐 300 次无一被拒。
3. 服务层未触发通用 10/60 桶（`service_rate_limit_main=0`），说明推荐请求走的是新增独立桶，而不是「把通用限流调高」。

**不能证明（不得据此引申）**

1. **不能**证明「推荐路径无限流」或「任意速率无 429」——限流阈值是 60 次/分钟，本轮平均 57.32 次/分钟，本质是**在阈值下方跑完**。
2. **不能**证明高并发容量：并发仅 4，且为单机高竞争环境（非清场），无 P99/吞吐结论。
3. **不能**替代正式压测报告：无清场窗口、无门禁通过记录；`runs-index.jsonl` 无本轮正式 run。
4. **不能**写成「NFR 达标」「性能已修复」——NFR「API P99≤1s」由 L2 单独跟踪。
5. 与 8.1 无关，**不混入** 8.1 冒烟结论。

## 7. 文件清单与 sha256

| 文件 | 字节 | sha256 |
| --- | --- | --- |
| `real-requests.jsonl` | 1,814,974 | `32848b65053cd79c7d7c72f46e29753f5af28ca7c97b870d1dc03634b8ea0e50` |
| `real-chain-summary.json` | 6,626 | `f9f613acd45bafd052f1b5e398661ebff8def96db8453b1d777af5998cb66fa4` |
| `REPORT-架构师自题W119-平台W118.md` | 14,735 | `ba9cce7ccfdcda3348c90d8eefe1bcb62d9b7c5533fa403d01d63dca2f295cff` |
| `assist-access-counts.txt` | 143 | `d82bcdfd80b402b35b53a76000f840bc21d173727d966ef56d358d031d2bcd2f` |
| `gateway-rate-limit-main-account.txt` | 219 | `e1380d4ad5a52a1284c4c29b99d03c8f817fa109c5e3c2aba1da3aa536d44a76` |
| `gateway-recommend-reject-main-account.txt` | 0（空文件＝0 条拒绝） | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |

同目录 `sha256sums.txt` 为上述 6 行的机读副本。

## 8. 脱敏与完整性

- `real-requests.jsonl` 全文检索 `eyJ`（JWT 前缀）计数 **0**，无 `Authorization` 头、无 token、无密码；每行字段为 `seq, phase, index, requestId, startedAt, epochMs, elapsedMs, status, code, raw`（`raw` 为业务响应体）。
- JWT 为脚本内自签，密钥未输出、未落盘（见源报告 `note` 字段）。
- 本轮为**只读复制**：未修改源目录任何文件，未重跑请求，未改任何服务端代码或配置。

## 9. 对 6.2 的结论

证据缺口**按本节关闭**：6.2 的 `[x]` 现在有 `docs/qa` 内可引用的真实链路证据支撑，口径为「网关 recommend 60/min 档解耦 + 服务层推荐独立 60/60 档在真实链路上可用，314 次全 200 / 429=0，实测 57.32 次/分钟」；**不改变**「不得据此写推荐配额容量达标 / 无限制」的边界。
