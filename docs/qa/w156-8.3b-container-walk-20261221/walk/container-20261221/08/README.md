# 08 商户 OCR — 容器内 mock 链路证据

- 本级目录：`docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/08/`（下称 `08/`）
- 任务：W156 / W160 的 08 部分；走查窗口 `2026-12-21T09:03:07Z` 起，容器栈已于 `10:00:41Z` down。
- 本文件只整理 08 的实测证据与边界。**不判定 08 或 8.3 是否通过，不勾选 `tasks.md`，不写“OCR 通过”。**
- 08 只能支撑的 M1 口径文字：**mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）**。
- 四条边界必须同时携带：① 真实 OSS 未接入（F4/G-1 仍开）；② 真实视觉检测未接入；③ 识别字段与置信度为 mock 哈希模拟值；④ 仅容器内 mock 口径，非真机。

## 1. 结论边界与两端结果

| 端 | 实际结果 | 证据 |
|---|---|---|
| H5（15173） | 页面级 mock 链路走通：登录 → 我的页 `merchant-ocr` → 选带声明测试图 → uploads 200 → 同源 mock-oss POST 200 → `POST /aicore/ocr` 恰好 1 次 202 → tasks 200、`SUCCEEDED`、5 字段 → 结果页“需确认” | §2、§3 |
| MP（automator） | **未走通**。08 三次尝试均停在登录/取图阶段，无 08 成功轮；按产品经理裁决不再重跑 MP 08 | §4 |

- H5 本轮为真实页面验证码登录后的**复用登录态**续轮，未重复登录循环、未调用 `test-answer`、未关闭验证码。登录轮见 `h5/a-real-login/`（最终 `login-result.json`，`finishedAt=2026-12-21T09:26:12.028Z`），08 上传轮的会话与页面记录见 `h5/login-ok/`（`result.json`、`summary.json`、`requests.json` 等）。
- 页面 URL：`http://127.0.0.1:15173/?w160=08&...#/pages/merchant/ocr/index`；`targetId=9846E8499F413F9BC8BD45852D9392A2`。
- 该结论不含 01–07 的通过，也不把 01–07 的通过混入 08。

## 2. H5 实际请求链（先 uploads，再 mock-oss，再 OCR）

窗口内关键请求（均为容器 H5 页面发出）：

1. **uploads 200**：`POST /aicore/ocr/uploads`，`08/h5/requests.json` seq 11（`POST`）与 seq 12（`OPTIONS`）；`08/h5/summary.json` 记 `uploadsCalls=2`（含预检）。
   响应 `imageKey=cert/oss/2026/12/general/b281bc2c616c/ed196d8748314f4f.png`，`uploadUrl=http://127.0.0.1:15173/aicore/mock-oss/...`。
2. **mock-oss 200**：`POST http://127.0.0.1:15173/aicore/mock-oss/cert/oss/2026/12/general/b281bc2c616c/ed196d8748314f4f.png?...`，`08/h5/requests.json` seq 13（`09:31:48.459Z`）。
   这是页面**同源**请求（15173），由窗口期 nginx `location /aicore/mock-oss/` 代理到容器 `aicore:8083`；该 URL 在 `h5/requests.json` 中无对应 OPTIONS，`h5/console.json` 无 CORS 报错。
3. **OCR 202（窗口内恰好 1 次）**：`POST http://127.0.0.1:18081/api/v1/aicore/ocr`，`08/h5/submit-round/requests.json` seq 1（`09:37:42.021Z`）。请求体 `{"imageKey":"cert/oss/2026/12/general/b281bc2c616c/ed196d8748314f4f.png","docType":"BUSINESS_LICENSE","scene":"MERCHANT_ONBOARDING"}`；响应 `code=0`、`traceId=55c471b2-4ebf-44b3-bea1-a98da96a95d1`、`taskId=task_202612a4ae44f3b3e54797bbc49`、`status=PROCESSING`。
4. **tasks 轮询 200**：`GET http://127.0.0.1:18081/api/v1/aicore/tasks/task_202612a4ae44f3b3e54797bbc49`，`08/h5/submit-round/requests.json` seq 3（`09:37:44.330Z`）。
5. **终态**：`08/h5/ocr-task-9846.json`（`09:45:47.719Z`）`code=0`、`data.status=SUCCEEDED`、`progress=100`、`needsManualReview=true`、`finishedAt=2026-12-21T09:37:43.395Z`。
   `08/h5/ocr-result-9846.json` / `.html` 回读 5 个字段：统一社会信用代码 `33010632******9571`（0.8216）、名称 `示例市示例食品有限公司`（0.787）、法定代表人 `王**`（0.7316）、有效期至 `2028-05-16`（0.8216）、经营范围 `食品销售；食品销售（依法须经批准的项目除外）`（0.787）；`matchResult.validity=VALID`、`categoryMatch=false`、`suggestions=["缺少申报类目，类目比对已转人工"]`。
6. 结果页 `08/h5/ocr-result-9846.html` 显示“需确认”“最低置信度 73.2%”“证照在有效期内”“缺少申报类目，类目比对已转人工”“AI 只标记，不自动采纳、不替你提交”；截图 `h5/ocr-result-9846.png` / `shots/W160-08-H5-08-ocr-result.png`，**未经人工目视核对**。

### 2.1 两处口径修正（以请求文件为准）

- `08/h5/submit-round/summary.json` 的 `polls: []` **漏计** seq 3 的 GET tasks；`postOcrCount=1`、`requestCount=4` 正确（1 POST OCR + 2 OPTIONS + 1 GET tasks）。轮询事实以 `08/h5/submit-round/requests.json` seq 3 及 `08/h5/ocr-task-9846.json` 为准。
- `08/h5/summary.json` 记 `exactOcrPostCalls=0` 是因为 uploads 轮与 OCR 提交轮分开进行；OCR POST 以 `08/h5/submit-round/` 为准，窗口内合计恰 1 次。
- `08/h5/result.json` 与 `08/h5/login-ok/result.json` 的 `env.mockObjectStore` 仍写有 A 案落地前的“18083”历史文字，属该旧快照的元数据未刷新；实际 A 案落地值是 `AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:15173`（`08/container-inspect.json`），请求 URL 亦为 15173（`h5/requests.json` seq 13），以这两项与容器日志为准。

## 3. 判别证据：图片确实进了容器内 mock 存储

| 侧 | 实测 | 文件 |
|---|---|---|
| 容器 aicore | `POST /aicore/ocr/uploads` 200 在 line 819（`09:31:48.441Z`，来源 `172.19.0.12` 网关）；`POST /aicore/mock-oss/...` 200 在 line 820（`09:31:48.477Z`，来源 `172.19.0.13` 即 h5 nginx）；`POST /aicore/ocr` 202 在 line 854（`09:37:42.289Z`）；`GET /aicore/tasks/...` 200 在 line 855（`09:37:44.405Z`）与 line 900（`09:45:47.697Z`） | `08/aicore-container.log`、`08/aicore-container-requests-08.txt` |
| 宿主 aicore | 窗口开始至终扫 `09:03Z`–`10:23:30Z` 新增行 **0**，新增 mock-oss **0**，新增 OCR **0**；总数 1560 行、`postMockOss=3`、`postOcrExact=2`、`uploads=7` 与 04:19Z 基线相同 | `08/host-aicore-window-20261221.json`、`08/host-aicore-final-check-20261221.json` |
| 容器拓扑 | aicore `172.19.0.5`、gateway `172.19.0.12`、h5 `172.19.0.13`；aicore 容器 env `AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:15173`；无 8083 宿主发布、无 18083 | `08/container-inspect.json` |

- 结论：窗口内 uploads、mock-oss、OCR、tasks 均由容器 aicore 处理，宿主 aicore 对该窗口新增请求为 0；不存在“宿主 8083 顶替容器”的证据。
- 判别边界：容器内 mock 对象存储是进程内替身，重启即丢；本次未接真实 OSS。
- 窗口前 `08:01:32Z` 的 OCR 500 是总经理的选项 A 上传探针（非本单页面证据），日志在 `08/aicore-container.log` line 63/64/66/67；本单 08 页面窗口内 OCR 恰 1 次且为 202。

## 4. MP 08：未走通（三次失败，不重跑）

| 轮次 | 时间（UTC） | 结果原文/关键事实 | 证据 |
|---|---|---|---|
| attempt1 | 09:43:50–09:46:06Z | `Error: timeout: mine after login`；captchaId `cap_128432278442348544`；页面“验证码不正确或已过期，请重新获取”；consoleErrors=[] | `mp/attempt1-fail/walk-failure.json` |
| attempt2 | 09:49:00–09:51:56Z | 同为 `Error: timeout: mine after login`；captchaId `cap_128433575124013056` | `mp/attempt2-fail/walk-failure.json` |
| 取图 | 10:09:18Z 起 | 栈已 down，`网络连接失败`，未取得 08 页面 | `mp/01-capture-failure.json`、`shots/W160-MP-90-capture-failed.png` |

- 两次失败轮 `testAnswerCalls=0`；失败页 DOM 出现“验证码不正确或已过期”，此处只记现象，不断言根因。
- 按产品经理裁决，MP 08 不再重跑；MP 的 01–07 结论见上一级 `README.md`，不得用来替代 08。
- 无 MP 08 的上传/OCR/tasks 成功证据；08 结论只来自 H5 页面轮，且仅在本节声明的 M1 口径内成立。

## 5. 迁移与交付缺陷（必须随 08 一起上报）

- 容器库三张月度分片表由**窗口期手工执行既有迁移**创建（产品经理 16:30 裁决，仅这一次），不是容器开箱自建。
- 命令原文：`docker exec minsheng-handover-aicore-1 sh -c 'cd /app && python -m alembic -c alembic.ini -x shard_month=202612 upgrade head'`；`RUN_AT_UTC: 2026-12-21T08:49:47Z`、`EXIT_CODE: 0`；stdout 见 `impl/migration-20261221/upgrade.stdout.txt`。
- 执行前 7 张表：`alembic_version`、`kitchen_anomaly`、`review_verdict`、`risk_predict_result`、`vision_marker`、`vision_qa_log`、`vision_review`；执行后 10 张，新增 `ai_task_202612`、`ocr_correction_202612`、`ocr_result_202612`，三表行数均为 0；`alembic_version=b7d1e4c9a2f3`。DDL 见 `impl/migration-20261221/show-create-*.txt`。
- **交付缺陷 T-8.3-分片建表**：交付镜像 `Dockerfile:36` 的 CMD 与 `scripts/handover/start-demo.mjs:490` 均未带 `-x shard_month`；容器开箱只建 6 张固定表。复现：`docker compose up` 后 `SHOW TABLES` 无 `ai_task%`。负责人：后端工程师修镜像/启动脚本，架构师复核；该缺陷不因本次 08 手工建表后走通而关闭。
- 容器库与宿主库独立：宿主 3307 的 `ai_task_202612` 两行数据未迁移、未复制（`impl/container-db-and-image-check.txt` 等）。

## 6. 证据地图（08/，125 文件、31 PNG）

| 组 | 文件/目录 |
|---|---|
| H5 登录与上传 | `h5/a-real-login/`（登录 3 次未通过 + 最终成功）、`h5/login-ok/`（08 上传轮会话记录：`result.json`、`summary.json`、`requests.json`、页面 DOM 等）、`h5/requests.json`、`h5/summary.json`、`h5/console.json`、`h5/me.json` |
| H5 提交与结果 | `h5/submit-round/`（4 请求、summary、DOM）、`h5/ocr-task-9846.json`、`h5/ocr-result-9846.json` / `.html` / `.png` |
| H5 失败轮 | `h5/attempt1-token-inject-role-missing/`、`h5/attempt2-wrong-captcha/` |
| MP 08 | `mp/attempt1-fail/`、`mp/attempt2-fail/`、`mp/01-capture-failure.json` / `.txt` |
| 判别与容器 | `aicore-container.log`、`aicore-container-requests-08.txt`、`container-inspect.json`、`host-aicore-window-20261221.json`、`host-aicore-final-check-20261221.json` |
| 迁移与镜像 | `impl/migration-20261221/`、`impl/container-db-and-image-check.txt`、`impl/image-verify.txt`、`impl/build-aicore.log`、`impl/images-after-down.txt` |
| 窗口期手段 | `impl/docker-compose.w156-override.yml`、`impl/h5-window-nginx.conf`、`impl/compose-config.final-redacted.yml`、`impl/container-inspect.json` |
| 截图 | `shots/W160-08-H5-*.png`、`h5/*.png`、`mp/*.png`，均标注未经人工目视核对 |

- 根目录汇总见 `../README.md`、`../INDEX.md`、`../SELF-CHECK.md`、`../SUMMARY.json`、`../FAILED-ATTEMPTS.md`、`../SECRET-SCAN.txt`、`../SHA256SUMS.txt`。
- 本目录不自行判定 8.3；`8.3` 在 `tasks.md` 仍为 `[ ]`，是否勾选由软件公司-产品经理按证据判定。
