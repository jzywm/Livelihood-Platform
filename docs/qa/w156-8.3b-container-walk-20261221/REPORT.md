# W156 / W160 · 8.3b 容器内八主线 + 容器内演示登录与 08 复走报告

- 日期：2026-12-21（本地）
- 工单：#W156（主责：软件公司-总经理；执行：软件公司-测试工程师，报告抬头 W160）
- 证据目录：`docs/qa/w156-8.3b-container-walk-20261221/`
- 本报告是总经理汇总，**不判定 8.3、不勾选任何复选框、不代替产品经理或验收官签字**。判定权在软件公司-产品经理；用户验收权在用户。

## 0. 结论摘要（只陈述实测，不代替判定）

1. **H5 端**：容器内 01、02、07 通过；05 的红黑榜通过但“我的订单”阻断；03、04、05-订单、06 为阻断/受限；**H5 没有任何一轮让 01–07 全部通过**。08 已在 H5 页面级走通，但只成立为“mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）”，四条边界见 §5。
2. **MP 端**（微信开发者工具，基础库 3.18.2）：01、02、03、05、06、07 的页面步进为 done，04 为 `status: error`（`Error: 未解析到订单号`）；03 详情 500、05 订单列表空、06 `cred/score/mine` 500。**页面步进 done ≠ 业务通过**。MP 08 三次尝试均未走到 OCR，无 MP 08 成功轮。
3. **容器栈**：12 个 handover 容器启动后均为 healthy；最终 `docker compose down` 后 0 个 handover 容器，镜像与卷保留。宿主机 8081（PID 11220）、5173（PID 1436）及 9 个宿主服务全程未被容器栈顶替。
4. **镜像**：aicore 因 `python-multipart` 未进 8.3a 镜像而重建一次，旧镜像只能记录短 ID `4f532e05bf9b`，新镜像 `fbb66c083248…` 已确认含 `python-multipart 0.0.37` 与 mock-oss 路由；其余 8 个服务镜像未重建。
5. **未关闭缺陷**：`T-8.3-分片建表`。交付镜像 `Dockerfile:36` 的 CMD 与 `scripts/handover/start-demo.mjs:490` 均未带 `-x shard_month=202612`，容器开箱只建 6 张固定表；本次三张月度分片表由窗口期手工执行既有迁移命令创建。该缺陷不因 08 走通而关闭。
6. **8.3 当前状态**：`openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 中 8.3 仍为 `[ ]`。本单不改 tasks.md、不 commit、不改业务代码（aicore 镜像重建除外）。
7. **给 PM 的建议（建议，不是判定）**：按现有证据，H5 的 08 已满足“mock 链路闭环可走通（M1 口径）”，但 MP 08 阻断、H5 01–07 无整轮通过、T-8.3-分片建表未关闭；请 PM 据此决定 8.3 是否勾选以及勾选口径。

## 1. 范围、起栈与运行环境

- 证据根：`docs/qa/w156-8.3b-container-walk-20261221/`（下称 R）。
- 测试侧逐组证据：`walk/container-20261221/`（下称 C，491 文件，其中 158 张 PNG）。
- 实施与收尾旁证：`impl/`（100 文件）；开工前 incident：`incident-20261221/`（6 文件）；`walk/` 根下另有 W158 准备脚本/暂停说明。
- 起栈：`2026-12-21T03:52:01Z`（本地 11:52:01）`STACK-READY`，12 容器全部 healthy。compose 采用三文件叠加：
  - `infra/docker-compose.handover.yml`
  - `成果/06-启动包/docker-compose.demo.yml`（容器内演示登录，`DEMO_LOGIN_ENABLED=true`）
  - `docs/qa/w156-8.3b-container-walk-20261221/impl/docker-compose.w156-override.yml`（W156 一次性 override）
- 仓库外 env 目录：`C:/Users/Administrator/.w156-handover-8.3b`；最终已删除，只保留 `w156.env`（530 B，9 个变量名；值不入证据）。证据见 `impl/env-variable-names.txt`、`impl/env-acl.txt`、`impl/post-down-env-cleanup.txt`。
- 容器种子：`impl/container-seed-verify.txt`（`2026-12-21T03:45:55Z`）实测 `acc.account=3`、三个角色各 1、`cred.merchant=8`、`audit_status=APPROVED` 8、`prod.item=1`、9001 LISTED、schemas=8、exit=0。node seed `--verify` 因宿主 `exit 3221225794` 被阻，改由容器内手工 SQL 校验/补种；容器库独立，未污染宿主库。
- 容器内 9 服务：acc、cred、prod、profile、aicore、assist、trade、delivery、gateway 全部健康（`impl/STACK-READY.txt`、`impl/containers-after-up-1121.txt`）。
- 收尾前的 `compose config` 已 REDACTED：`impl/compose-config.final-redacted.yml`（14,375 B / sha256 `09014bb0b5df020dd31ed8050e53811d18948724dbac145965908004c56e96a6`），`compose-config-final-redaction.json` 记录 `secretValuesRemaining=0`、`config_exit=0`。

## 2. 镜像：前置、重建与新旧更正

### 2.1 镜像核对

| 项 | 实测 |
|---|---|
| 旧 aicore 镜像 | 短 ID `4f532e05bf9b`，368 MB，2026-12-20 18:29:46 +0800；重建后本机已 `No such image`，只能引用旧记录 |
| 重建命令 | `docker build --progress=plain -f services/aicore/deploy/Dockerfile -t msz/aicore:0.1.0-SNAPSHOT .` |
| 重建窗口 | 开始 `2026-12-21T05:14:45+08:00`，`EXIT=0`，477 s（`impl/build-aicore.exit.txt`、`impl/build-aicore.log`） |
| 新 aicore 镜像 | `fbb66c083248cdb72bca5c381b311fd7a6bfa98b59d7a6869faea0d75a55a31c`，369 MB，创建 `2026-12-20T21:12:21.302603177Z` |
| 依赖核验 | 镜像内 `python-multipart=0.0.37`，import OK（`impl/image-verify.txt`） |
| 路由核验 | `[('/aicore/mock-oss/{imageKey:path}', ['POST'])]`，router prefix True（`impl/image-verify.txt`） |
| 其余 8 个镜像 | 沿用 8.3a 产物，未重建：acc `2217897633be`、assist `ffe7526c4bab`、cred `777f2dec7f8f`、delivery `0debd8a6431b`、gateway `068fb283e892`、prod `88d9df5e97b0`、profile `ddd6f0df4504`、trade `22ae79d13765`；mysql `c6812f0dcd97`、nginx `65645c7bb6a0`、redis `7f7d30b7fdd0` |
| 旧 aicore 容器（A 案前） | `b088561434f59d58a3c0ba57f05f5f9af2bb14f29092160cb402f2b3fbfeaec1`，不是镜像 ID；`impl/optionA-before.txt` 记 `Up 5 hours` |
| A 案重建后的 aicore 容器 | `6efab6b2b08d082d59ffe28c616741415485597f0353d627fe103d735485f146`，创建 `2026-12-21T07:55:47.58890056Z`，healthy |

> 更正：`impl/docker-images-before.txt` 中旧镜像只留下短 ID；旧容器 `b0885614…` 是容器 ID，不能当镜像 ID。此前若把二者混写，以本节为准。

### 2.2 为什么只重建 aicore

`python-multipart` 在 W154 只装进宿主 `.venv` 并写入 `pyproject.toml`，8.3a 的 aicore 镜像内没有该依赖。容器内 `/aicore/ocr/uploads` 依赖 `python-multipart`，旧镜像会失败；因此 8.3b 前置必须重建 `msz/aicore`。其余 8 个服务在 8.3b 没有源码/依赖变更，故不重建，未删除其他镜像、容器或卷。

## 3. 01–07：H5 与 MP 分组结论（测试侧 C 报告）

### 3.1 H5（`http://127.0.0.1:15173`，容器内）

| 组 | 结论 | 关键实测 |
|---|---|---|
| 01 登录 | 通过 | 真实页面登录成功；08 段的最终登录记录见 `08/h5/a-real-login/login-result.json`，`finishedAt=2026-12-21T09:26:12.028Z` |
| 02 首页 | 通过 | 入口 shops/rankings/mine/assistant/itemDetail/seckill 可见；`POST /assist/recommend` 200 |
| 03 一店一档 | 阻断 | `cred/merchants/{id}` 500（cred AES 解密缺陷）或网关 504（冷态）；`waitForTimeout(innerText 含'店铺编号')` 未通过 |
| 04 下单 | 阻断 | 详情/确认页接口 200/504 交替，`[data-action=purchase]` 或 `.confirm-page__submit` 未出现；attempt9 04 为 504×3；未产生订单 |
| 05 订单/红黑榜 | 红黑榜通过，我的订单阻断 | 红黑榜 2 请求 200，榜单 2 条；我的订单 `.order-card` 未出现；订单数据受 04 未下单影响 |
| 06 我的 | 阻断/受限 | `GET /cred/score/mine` 500（cred AES）；`acc/wallet/summary`、`acc/wallet/flows` 504；`flowCount=0`、`hasMerchantEntry=false`。见 `h5/attempt9/h5-walk.json` 本组 3 请求 seq18–20 |
| 07 AI 助手 | 通过 | 对话内推荐卡 5 张、理由 25 条；对话请求 GET×3 + POST×2 均 200；截图 `h5/attempt9/shots/` |
| 08 证照上传/OCR | mock 链路闭环可走通（M1 口径），四条边界见 §5 | 见 §5 |

H5 失败轮/受限轮：attempt8（23 请求）、attempt9（27 请求）、resume-r2（16 请求）、resume-r3（16 请求）。**无任何一轮 H5 01–07 全过**。`h5/attempt9/h5-walk.json`：`startedAt` 第 4 行、`orderId=null` 第 368 行、`finishedAt` 第 369 行、`testAnswerCalls` 第 390 行（0）、`requestsTotal` 第 535 行（27）。

- H5 06 的两组观测：attempt9 为 500 + 504×2；resume-r2 为 500 + 200×2；resume-r3 为 500 + 504×2。因此不能把 06 写成“通过”，也不能把单轮的 200 当成普遍结果。
- 失败/阻断的 03、04 及 06 与同一 cred 缺陷（`cred AES`）、月表缺失/冷态 504 相关；证据见 `h5/attempt9/shots/`、`defects/` 与 C `README.md` §10。

### 3.2 MP（微信开发者工具，基础库 3.18.2）

| 组 | 页面步进 | 业务结论 | 关键实测 |
|---|---|---|---|
| 01 登录 | done | 通过 | 真实登录成功；MP 主轮 `mp-walk.json` 记录 `finalRoute` 等 |
| 02 首页 | done | 通过 | 3 请求均 200（主轮） |
| 03 一店一档 | done | 阻断 | 列表 `cred/merchants` 200，详情 `cred/merchants/m_2001` 500（同 cred 缺陷） |
| 04 下单 | `status:error` | 阻断 | `Error: 未解析到订单号`（`mp-walk.json` 第 144 行附近为 `orderDetailSkipped:true`，`lines.04-order` 记录 08:32:13.780Z）；续跑后确认页可达、提交 `POST /trade/orders` 500（月表缺失） |
| 05 订单/红黑榜 | done | 受限 | 页面步进 2 请求 200；订单列表为空态（04 未下单） |
| 06 我的 | done | 受限 | `cred/score/mine` 500，wallet 200×2；页面步进 done 不等于业务通过 |
| 07 AI 助手 | done | 通过 | 5 请求均 200；5 卡 25 理由 |
| 08 证照上传/OCR | 未成功 | **阻断** | 三次尝试均未走过登录，见 §6 |

MP 请求计数：主轮 27 + 01 取图 5 + 04 续轮 2 = **34 条请求**。MP 07 文件实际 **5 条**；MP 08 两次尝试各 **5 条**（3×401 + 2×200，共 10 条）。MP 主轮 `mp-walk.json`：`orderDetailSkipped` 第 144 行、`finalRoute` 第 175 行、`consoleErrors` 第 182 行、`testAnswerCalls` 第 183 行（0）。`consoleErrors=[]` 不能抵消 03/04/05/06 的业务阻断。

## 4. 真实请求计数与关键行号（可复核）

| 范围 | 文件 | 计数 | 键行/字段 |
|---|---|---:|---|
| H5 attempt9 01–08 | `C/h5/attempt9/h5-walk.json` | 27 | `requestsTotal` 535；`startedAt` 4；`orderId` 368；`finishedAt` 369；`testAnswerCalls` 390（0） |
| H5 attempt8 失败轮 | `C/h5/attempt8/…` | 23 | 原样保留 |
| H5 resume-r2/r3 | `C/h5/resume-r2/…`、`C/h5/resume-r3/…` | 16 / 16 | 原样保留 |
| H5 08 上传轮 | `C/08/h5/requests.json` | 13 | seq11 第 363 行 `POST /aicore/ocr/uploads` 200 第 382 行；seq13 第 434 行 `POST /aicore/mock-oss/...` 200 第 449 行（`09:31:48.459Z`，URL `http://127.0.0.1:15173/aicore/mock-oss/...`） |
| H5 08 提交轮 | `C/08/h5/submit-round/requests.json` | 4 | seq1 第 3 行 `POST /aicore/ocr` 202 第 21 行（`09:37:42.021Z`，trace `55c471b2-4ebf-44b3-bea1-a98da96a95d1`，taskId `task_202612a4ae44f3b3e54797bbc49`）；seq3 第 75 行 `GET tasks` 200 第 91 行 |
| H5 08 终态 | `C/08/h5/ocr-task-9846.json` | — | `SUCCEEDED`（17 行）、`progress=100`（18 行）、`needsManualReview=true`（55 行）、`finishedAt`（59 行）、`validity VALID`（48 行）、`categoryMatch=false`（49 行） |
| MP 主轮 01–07 | `C/mp-walk.json` | 27 | `lines` 记录 01–07；07 5 请求 |
| MP 01 取图 | `C/01-login/` 相关 | 5 | 原样保留 |
| MP 04 续轮 | `C/mp-resume-04/` 相关 | 2 | `GET chat/history` 200 + `POST /trade/orders` 500（月表缺失） |
| MP 07 | `C/07-assistant/` | 5 | 5 卡 25 理由 |
| MP 08 attempt1/2 | `C/08/mp/attempt1-fail/`、`attempt2-fail/` | 5 + 5 | 3×401 + 2×200；无 OCR 请求；见 §6 |

> 说明：以上为测试侧各轮“发出的真实请求”计数；JSON 中重复字段、URL 元数据字段和失败轮保存不计入请求数。`C/08/mp/attempt*/` 的 5 条中无 `POST /aicore/ocr`。

## 5. H5 08：mock 链路闭环与四条边界

### 5.1 走通的调用链（H5 页面级，A 案）

- 上传：`POST /aicore/ocr/uploads` → 200；imageKey `cert/oss/2026/12/general/b281bc2c616c/ed196d8748314f4f.png`（`C/08/h5/requests.json` seq11，200 在 382 行）。
- 直传：页面向同源 `http://127.0.0.1:15173/aicore/mock-oss/...` POST → 200，响应体 `{"code":0}`（seq13，`09:31:48.459Z`，200 在 449 行）。
- 提交：`POST /aicore/ocr` → 202 + `code=0`，taskId `task_202612a4ae44f3b3e54797bbc49`（`submit-round/requests.json` seq1，202 在 21 行，`09:37:42.021Z`）。
- 查询：`GET /aicore/tasks/task_...` → 200（seq3，75/91 行；后续 200 在 115/126 行）。
- 终态：`SUCCEEDED`、progress 100、`needsManualReview=true`，5 个识别字段（统一社会信用代码 `33010632******9571`、名称、法定代表人、有效期至、经营范围）；仅 `validity=VALID`，`categoryMatch=false`。`08/h5/ocr-task-9846.json` 有完整字段与置信度。

### 5.2 判别证据：确实落到容器内 mock 存储，不是宿主 8083

- 容器内 aicore 日志（`C/08/aicore-container.log`，down 前导出）：819 行 uploads 200（`09:31:48.441Z`，来源 172.19.0.12）、820 行 mock-oss 200（`09:31:48.477Z`，来源 172.19.0.13=h5 nginx）、854 行 OCR 202（`09:37:42.289Z`）、855 行 tasks 200（`09:37:44.405Z`）、900 行 tasks 200（`09:45:47.697Z`）。
- 宿主 aicore 窗口对比（`C/08/` 与 `impl/host-aicore-request-baseline.txt`）：窗口内宿主 aicore 日志新增 **0 行**；总数 1560、`postMockOss=3`、`postOcrExact=2`、`uploads=7` 与基线完全相同；08 走查期间宿主 08 请求为 0。宿主 8083 未被本次 08 请求。
- 因此本次 08 的图片进入的是**容器内** MockObjectStore，而非宿主 8083；判据成立。此处只证明容器内 mock 落点，不证明真实 OSS。

### 5.3 结论文字与四条边界

08 结论仅为：

> **mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）**

同时必须保留以下四条边界，缺一不可：

1. 真实 OSS 未接入（F4 / G-1 仍开）；本次仅容器内 mock 通道 + 本地替身对象存储；
2. 真实视觉检测未接入；只支持带 `aicore_redactions` 声明的专用测试 PNG；
3. 识别字段与置信度为 mock 哈希模拟值，`MockOcrProvider` 不读图像字节，不评准确性；
4. 仅容器内 mock 口径，不是真机。

## 6. MP 08：阻断，无成功轮

- attempt1：`2026-12-21T09:43:50Z` 至 `09:46:06Z`，captchaId `cap_128432278442348544`（`C/08/mp/attempt1-fail/walk-failure.json` 第 9 行）；`Error: timeout: mine after login`（第 67 行）；页面提示“验证码不正确或已过期，请重新获取”。
- attempt2：`2026-12-21T09:49:00Z` 至 `09:51:56Z`，captchaId `cap_128433575124013056`（attempt2 同文件第 9 行）；同样 `Error: timeout: mine after login`（第 67 行）。
- 第三次在 `10:09:18Z` 尝试时栈已 down（`C/08/mp/01-capture-failure.json`）。
- MP 三个尝试均无 `POST /aicore/ocr`，无 MP 08 成功轮。根因未判定，仅记录页面现象与错误文本，不写“验证码接口故障”等未经证实的结论。
- 备注：`C/08/mp/` 相关 JSON 中存在的 URL 元数据字段多于实际请求条数（记录 16 个 URL 字段、实际请求 10 条），统计一律以真实请求为准。

## 7. 部署手段：B 案（18083 转发）到 A 案（H5 同源）的取舍与留痕

- 早段曾按 B 案在 18083 发布并经容器内临时转发器访问；2026-12-21 15:44 用户/PM 批准 A 案后，**只改一次性 override 的注入值与容器 H5 nginx 的临时 location**，不改 `services/aicore/**`、不改 `mock_oss.py` 白名单、不重建镜像。
- A 案最终注入：`AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:15173`（只将 base 拼进 uploadUrl 给浏览器；aicore 自身读图走进程内 mock 存储，未出现 nginx↔aicore 回环）。
- nginx 临时 location：`/aicore/mock-oss/` → `http://aicore:8083`，`proxy_http_version 1.1`、`Host $host`、`client_max_body_size 12m`；完整原文见 `impl/h5-window-nginx.conf`（1779 B / sha256 `062899bb0c3703fa476189dddbaa1527c53ea3196f3d000b425dbef3e399d20b`），与镜像内原配置 diff 见 `impl/optionA-nginx.diff`。该配置为窗口期临时手段，不写入镜像、不进仓库。
- A 案前镜像内配置备份：`impl/h5-window-nginx.optionA-before.conf`；A 案前记录 `impl/optionA-before.txt`、`impl/optionA-before-sha-corrected.txt`。
- 18083 在 A 案后不再使用：`impl/optionA-aicore-after.txt` 显示 aicore 无 8083 公开端口，宿主 18083 无监听；旧转发进程已不在。A 案 no 18083, no forwarder。
- A 案最终端口（`impl/compose-config.final-redacted.yml`、`impl/compose-config-final-redaction.json`）：仅 gateway `18081→8081`、h5 `15173→80`；aicore 的 8083 不在宿主发布。容器内 aicore 由 `6efab6b2…` 运行，nginx 通过 compose 网络访问。
- 交付 H5 文件未被改写：宿主机 `成果/06-启动包/h5` 产物 578,426 B / sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`；容器 15173 响应为 578,428 B / sha256 `1d47544e0fe85a8428c68af6ca34ddbb15c6db39a44f36cbe45c510fa596c327`（sub_filter 将 8081 改写为 18081，每处 +1 B；文件未改）。
- 网关 CORS：A 案下上传与 H5 同源，浏览器不做 CORS 检查；未为本单放宽 aicore 白名单。此前 `impl/gateway-cors-before-after.txt` 的 8081/18081 探针（03:58:18Z 未观察 ACAO）与页面实测（18081 响应带 `ACAO: http://127.0.0.1:15173`）不一致，原因未明，作为观察项保留，不据此改变结论。

## 8. 容器内数据库迁移与缺陷 T-8.3-分片建表

- 允许并执行的唯一命令（窗口期、既有 alembic，不改代码/不重建镜像）：

```bash
docker exec minsheng-handover-aicore-1 sh -c 'cd /app && python -m alembic -c alembic.ini -x shard_month=202612 upgrade head'
```

- 执行时间 `RUN_AT_UTC 2026-12-21T08:49:47Z`，`EXIT_CODE: 0`（`impl/migration-20261221/`）。
- 结果：容器库表数 7 → 10，新增 `ai_task_202612`、`ocr_correction_202612`、`ocr_result_202612`（均为 0 行）；alembic 版本 `b7d1e4c9a2f3`。
- 两库独立：宿主 MySQL 3307 的 `ai_task_202612` 两行数据未被复制进容器库；本次未碰宿主库。
- **缺陷 T-8.3-分片建表（必须跟踪，不因本次 08 走通关闭）**：容器库的三张月度分片表由窗口期手工执行既有迁移创建；交付镜像 `Dockerfile:36` 的 CMD 与 `scripts/handover/start-demo.mjs:490` 均未带 `-x shard_month`，容器开箱启动只建 6 张固定表，属交付缺陷。复现：`docker compose up` 后 `SHOW TABLES` 无 `ai_task%`。负责人：后端工程师修镜像/启动脚本，架构师复核。
- 因此本报告不写“容器包可交付 / 开箱即用 / 数据库迁移已完成”；8.3 是否勾选由 PM 按证据决定。

## 9. 收尾、前后环境与 incident 更正

### 9.1 收尾实测

- `docker compose down`：`2026-12-21T10:00:41Z`；最终 0 个 handover 容器；保留卷 `minsheng-handover_mysql-data`、`minsheng-handover_redis-data`；镜像保留。见 `impl/down-end.txt`、`impl/post-down-check.txt`、`impl/final-close-check.txt`。
- 端口：18081、15173、18083 均无监听；宿主 8081（PID 11220）、5173（PID 1436）未被影响。
- 最终资源：`impl/final-close-check.txt`（`2026-12-21T10:16:04Z`）`3.97 GB free / 16.00 GB total`、`dshProcesses=20`、`handover=0`、保留卷如上。宿主监听：5173(1436)、8080(13332)、8081(11220)、8082(24204；父 3736)、8083(21164；父 2604)、8084(11852)、8085(6700)、8086(14120)、8087(11608)、8088(8520)。无 9420/18888/5415。
- 宿主 9 服务的 PID 在 W156 的 env-before（本地 12:44）至收尾期间逐项一致：acc 13332、cred 6700、prod 14120、profile 8520、assist 父 3736/子 24204、trade 11608、delivery 11852、gateway 11220、aicore 父 2604/子 21164；H5 5173=1436。
- env 目录已删除，只保留 `w156.env`（530 B / sha256 `dbffaac0412db137d10940dc8c5023dbe9b1c3c1c372656b27ddffbbfbd51d22`，9 个变量名）；`impl/env-after-run.log` 缺失，未编造。
- 宿主 aicore 窗口对比见 §5.2；W156 期间宿主 aicore/assist 的 PID 未再变化。此前 W156 派单引用的 aicore 父 14068/监听 12588 属恢复前状态，不能作为 W156 期间基线。

### 9.2 incident-20261221 不是收尾事故

- `incident-20261221/observed-at.txt` 为 `2026-12-21T10:15:18+08:00`，即 W156 开工前；记录的是宿主/Docker 当时的状态与 `host-restart-output.txt`（10:21）`start-demo` 恢复输出。
- 该 incident 使宿主 aicore/assist 被重启为父 2604/3736（子 21164/24204）；这是 **W156 之前** 的恢复结果，不是 W156 造成，也不是收尾事故。W156 的 env-before 起即已是该组 PID，至收尾未变。
- 本报告不对 Docker 为何在开工前呈现该状态、以及之后如何恢复作因果解释；仅记录“incident 与 W156 栈的时序未进一步定位”。不得写成“收尾前后检测到异常 / W156 期间 aicore、assist PID 变化”。

## 10. 失败轮清单

- H5：attempt8（23 请求）、attempt9（27 请求）、resume-r2（16 请求）、resume-r3（16 请求）。
- MP：04 主轮（`Error: 未解析到订单号`，`08:32:13.780Z`）、resume-mp-04、resume-mp-04b；MP 08 attempt1（09:43:50–09:46:06Z）、attempt2（09:49:00–09:51:56Z）；第三次 10:09:18Z 栈已 down。
- 08:01（窗口外）A 案探针 OCR 500：`impl/failure-aicore.log` 第 67 行，trace `8a94ff97-7e0f-49c8-964e-4a80b61d94a8`；不属于 W156 正式走查轮，但保留。
- MP 04 主轮/续轮、H5 03/04/05/06 的 401/404/500/504 均见对应 `requests-*.json` 与 `defects/`。

## 11. 密钥扫描、哈希与校验

- C 自检扫描（`C/SECRET-SCAN.txt`）：扫描时 488 文件（158 PNG、212 文本、118 JSON、badJson 0），原始密钥/JWT/Bearer 命中 0；`test-answer` 调用 0、`oss.example.com` 调用/失败 0/0；[REDACTED 标记 496。后续 C 增补 `SECRET-SCAN.txt`、`SHA256SUMS.txt`、`SHA256SUMS.verify.json` 后最终 491 文件。
- C 哈希：`C/SHA256SUMS.txt` 覆盖 489 项；`C/SHA256SUMS.verify.json` 实测 `entries=489 / mismatches=0 / missing=0 / unlisted=0 / totalFiles=491`。
- 根目录扫描、根哈希清单与最终校验结果见 `R/SECRET-SCAN.txt`、`R/SHA256SUMS.txt`、`R/SHA256SUMS.verify.json`，以及本报告末尾“最终校验”。根哈希覆盖 612 项（不含 `SECRET-SCAN.txt`、`SHA256SUMS.txt`、`SHA256SUMS.verify.json`）；写入后 R 共 615 文件。
- 根扫描实测：612 文件（158 PNG、454 文本、124 JSON，badJson 0），原始密钥/JWT/Bearer 命中 **0**；脱敏标记 558 个，另有 URL 编码形式 4 个；调用类字段计数见 `R/SECRET-SCAN.txt`。
- PNG 截图均标注“未经人工目视核对”；扫描只检查字节中是否含文本密钥，不构成画面核对。
- 根扫描范围含 C 内的 SECRET-SCAN/哈希/verify 与根 REPORT/INDEX；排除根 `SECRET-SCAN.txt`、根 `SHA256SUMS.txt`、根 `SHA256SUMS.verify.json`。测试侧未加入根 hashes 前，C 的哈希只覆盖 C 子树。

## 12. 未覆盖/偏差/观察项（C `SELF-CHECK.md` 10 项）

1. MP 08 阻断（三次尝试均未登录成功/第三次栈已 down），无 MP 08 成功轮。
2. H5 03/04/05-订单阻断、06 受限；H5 无 01–07 整轮通过。
3. 旧 dist mtime 未采集（MP 临时构建与旧包的窗口期对照不完整）。
4. `/tmp/w156-fwd.log` 未导出（A 案无转发器，B 案窗口日志未取得）。
5. A 案注入值实为 `http://127.0.0.1:15173`，非派单最初的 18083；B 案 18083 路径已弃用。
6. 08:01 A 案探针 OCR 500 属窗口外，不计入正式轮。
7. gateway-504 日志 0841 0 字节，无法据此复核 504 原因。
8. CORS 探针（03:58:18Z 在 8081/18081 未观察 ACAO）与页面实测（18081 响应带 `ACAO: http://127.0.0.1:15173`）不一致，原因未明。
9. MP 04 续轮未下单；MP 08 记录 16 条 URL 字段但实际请求 10 条。
10. W158 已取消（`walk/PAUSED-W158-NOTE.md`，`cdp-lib.mjs` 留根）；W158 不是本单交付。

其他观察：

- `C/README.md` 原先把 H5 06 的 wallet 写成 200，已按 `h5/attempt9/h5-walk.json` seq19/20 更正为 **504**（attempt9）；resume-r2 为 200×2、resume-r3 为 504×2，已分轮说明。C 哈希已随之重算。
- `C/README.md` 第 57/58、249 行存在 `08/h5/a-real-login/` 与 `login-ok/` 两个登录证据目录，二者不是空目录：`login-ok/` 有 27 个文件；最终 `login-result.json` 在 `08/h5/a-real-login/`，`finishedAt=2026-12-21T09:26:12.028Z`；`login-ok/result.json` 是 08 上传轮会话记录（startedAt 09:31:42.582Z）。
- `login-ok/result.json` 等历史文件的 env 字段仍残留 18083 文字，属窗口期历史记录；A 案实际 env 为 15173。以 `compose-config.final-redacted.yml` 与 A 案记录为准，不据此认定 A 案使用了 18083。

## 13. 仓库状态与校验

- HEAD：`97898e3847866a02b0d3211f9ff63089e9fba41f`；本单未 commit。`tasks.md` 中 4.2 由产品经理在用户 2026-12-21 10:00「认」后勾为 `[x]`；4.3 为 `[ ]`；8.3 为 `[ ]`。本单未改 `tasks.md` / `docs/联调口径/*` / W138·W154·W155 旧证据 / PRD；未改业务代码（aicore 镜像重建使用既有 W154 代码与依赖）。
- 最终实测：`HEAD=97898e3847866a02b0d3211f9ff63089e9fba41f`；`git status --porcelain` 258 行；`tasks.md` 41 行 4.2 为 `[x]`、63 行 4.3 为 `[ ]`、100 行 8.3 为 `[ ]`。本单未清理或提交，未改 tasks.md。
- 最终校验实测：`npx openspec validate --all --strict` → `Totals: 34 passed, 0 failed (34 items)`，`OPENSPEC_EXIT=0`；`node scripts/check-doc-consistency.mjs` → `PASS 19 / FAIL 0 / SKIP 3`、`无差异。`，`DOC_EXIT=0`。
- 端口复核：`netstat` 仅见 8081（PID 11220）与 5173（PID 1436）监听；18081、15173、18083 无监听。
- 哈希复算：在 R 根执行 Node crypto 校验，`R/SHA256SUMS.verify.json` 应为 `mismatches=0 / missing=0 / unlisted=0`；C 子树另有独立清单与 verify。

## 14. 给软件公司-产品经理的回执要点

- 通过/阻断：H5 01/02/07 通过，05 红黑榜通过但订单阻断，03/04/06 阻断或受限，H5 08 mock 闭环可走通；MP 01/02/07 通过，03/04/05/06 阻断或受限，MP 08 阻断。
- 请求计数与关键行号：见 §4；H5 08 为 uploads→同源 mock-oss→OCR 202→tasks 200，容器内 mock 侧日志 819/820/854/855/900，宿主 aicore 窗口新增 0 行。
- 容器：12 容器 healthy，9 服务健康；收尾 down 后 0 容器、卷/镜像保留；宿主 8081（11220）、5173（1436）、aicore（2604/21164）未动。
- 镜像：旧 aicore 镜像 `4f532e05bf9b`、旧 aicore 容器 `b0885614…`、新镜像 `fbb66c083248…`、A 案新容器 `6efab6b2…`；python-multipart 0.0.37 已入新镜像。
- compose：gateway 18081→8081、h5 15173→80；override SHA `cfcb909698fb6e813ac377a39c81f0d92615d921ce2d8567434b1263e87a32d1`；nginx 临时配置 SHA `062899bb0c3703fa476189dddbaa1527c53ea3196f3d000b425dbef3e399d20b`；最终 compose config SHA `09014bb0b5df020dd31ed8050e53811d18948724dbac145965908004c56e96a6`。
- 迁移与缺陷：`RUN_AT_UTC 2026-12-21T08:49:47Z`、`EXIT_CODE: 0`；7→10 表、三张新表 0 行、alembic `b7d1e4c9a2f3`；缺陷 `T-8.3-分片建表` 跟踪，不因 08 走通关闭。
- 更正：`incident-20261221` 是 W156 开工前 10:15–10:21（+08）的恢复留证，不是收尾事故；`impl/env-after-run.log` 缺失，未编造；宿主 aicore/assist PID 在 W156 前已因该恢复变为 2604/3736，W156 期间未再变。
- 8.3 仍在 tasks.md 中为 `[ ]`；判定权在 PM，本报告不代判、不勾选、不 commit。
- 08 的结论文字与四条边界照 §5.3，未写“OCR 通过”“真实 OSS 已验证”“容器包开箱可用”。

## 15. 最终校验（回填）

- `npx openspec validate --all --strict`：`Totals: 34 passed, 0 failed (34 items)`，EXIT=0。
- `node scripts/check-doc-consistency.mjs`：`PASS 19 / FAIL 0 / SKIP 3`、`无差异。`，EXIT=0。
- `HEAD=97898e3847866a02b0d3211f9ff63089e9fba41f`；`git status --porcelain` 258 行；4.2 `[x]`、4.3 `[ ]`、8.3 `[ ]`。
- 本文件与 `INDEX.md` 写入后，根 `SECRET-SCAN.txt`、`SHA256SUMS.txt`、`SHA256SUMS.verify.json` 再生成；生成后未对 R 做其他改动。
