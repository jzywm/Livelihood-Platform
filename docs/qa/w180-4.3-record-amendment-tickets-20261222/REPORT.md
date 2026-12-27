# W180：4.3 记录修正、三张票登记与回执

- 来源：软件公司-产品经理 W180（2026-12-22）
- 执行：软件公司-总经理
- 性质：只读核对 + 文档轻作业；**未起栈、未构建、未开微信开发者工具、未重启宿主服务、未改 `tasks.md`、未 commit**。
- 本单结论：按 PM W180 裁决完成 4.3 记录修正、W178 报告追加裁决段、三张票登记。修正后 4.3 记录为 **通过 18 / 受限 25 / 未通过 1（仅 15）**；**4.3 仍不通过、`tasks.md` 仍为 `[ ]`**。

## 1. 裁决与执行范围

依据产品经理 W180 第一、二项：

1. **15**：维持「未通过」，属产品缺陷，不接受改记「受限」；单立缺陷票；最小补证为抓一次实际 `action.route` 响应体、核对运行态 Nacos 白名单；不得为了变绿放宽 `isNavigableRoute` 白名单而不修后端路径。
2. **23**：改记「受限（缺 D- 配送单样本）」；分诊报告显式标注「每 2 秒轮询已推翻，原记录保留不改写」；需 D- 有效样本重验缺参页请求来源。
3. **30 / 31**：改记「受限（路径阻塞）」；空收货信息点击「立即抢购」先扣库存 / 额度且无释放入口，属数据一致性缺陷，**P1 立票**；不得以 spec 未明说为由不立票。
4. **40 / 41**：按 P-59 改记「受限（样本阻塞）」；41 另立 ACC MFA 能力缺口票，不算本里程碑阻断项，单独跟踪。
5. **43**：按 P-59 改记「受限（缺 COMPLETED 样本）」；「返回无反应」为页面栈为空的已知边界，不列缺陷。

本单未改业务代码、测试、compose、OpenAPI、PRD、specs、历史台账；未改 W157 的 `INDEX.md` 与 97 个原始证据文件；未改 `tasks.md`，未 commit。

## 2. 记录修正

### 2.1 计数前后对照

| 口径 | 通过 | 受限 | 未通过 |
|---|---:|---:|---:|
| 修正前（W157 / W165） | 18 | 19 | 7 |
| 修正后（PM W180 裁决） | **18** | **25** | **1（仅 15）** |

未通过由 7 条变为 1 条：23、30、31、40、41、43 改记受限；15 维持未通过。修正后 4.3 仍不通过，原因不变：① 15 是真缺陷且未修；② MP 端 44 条本轮一条未走。

### 2.2 逐条修订

| 序号 | 修正前 | 修正后 | 写入的结论原因（摘要） | 票 |
|---:|---|---|---|---|
| 15 | 未通过 | **未通过（维持）** | 产品缺陷，非样本问题；后端给 MP 的 wallet route 是 PC 路径 `/wallet`，MP `isNavigableRoute` 只认 `/pages/`，route 非空跳过 `/assist/navigate`；最小补证见 §4；不得仅为变绿放宽白名单 | W180-T1 |
| 23 | 未通过 | **受限（缺 D- 配送单样本）** | 原「每 2 秒轮询」结论已推翻，原记录保留不改写；404+3006 对 `O-` 单号为接口正确行为；日志仅 3 组请求，源码 404+3006 后进入 error 并清定时器；需 D- 有效样本重验缺参页请求来源（原 L368 / L370） | 无 |
| 30 | 未通过 | **受限（路径阻塞）** | 未点击、无扣减请求；`use-seckill.ts:548-593` 先扣库存再校验收货信息；空表单扣减且无释放入口属数据一致性缺陷；3007 / 401 未验 | W180-T2（P1） |
| 31 | 未通过 | **受限（路径阻塞）** | 与 30 同步未触发购买，无真实 voucher，`POST /trade/orders` 未发出；W157 日志 L298 的 401 属序号 34 | W180-T2 |
| 40 | 未通过 | **受限（样本阻塞）** | 按 P-59；两单均 PAID、取消按钮禁用；原「PAID 取消会不可逆改状态」推断已推翻，原记录保留不改写；需 `PENDING_PAYMENT` 样本；401 / 200 未验 | 无 |
| 41 | 未通过 | **受限（样本阻塞）** | 按 P-59；两单均 PAID；需 `SHIPPED / PENDING_ACCEPTANCE` 且已完成 MFA 样本；ACC 无完成 / 校验 MFA 端点、普通用户恒 403+2003，另立能力缺口票，非本里程碑阻断项 | W180-T3 |
| 43 | 未通过 | **受限（缺 COMPLETED 样本）** | 按 P-59；无 COMPLETED 订单，评价页不渲染表单；「返回」无反应为页面栈为空已知边界，不列缺陷 | 无 |

### 2.3 写入的文件

- `成果/03-测试截图/inventory-results.json`：逐条结论、原因、`summary.byConclusion`、`conclusionsNote`、`amendedAt`、`amendments` 已按 PM 裁决修订。
- `成果/03-测试截图/inventory.md`：由 `scripts/fill-inventory-results.mjs` 回写，**未手改**；第二次运行实际改动 0 行（幂等）。

| 文件 | 指标 | 修正前 | 修正后 |
|---|---|---|---|
| `inventory-results.json` | 字节 | 51170 | 56006 |
| | sha256 | `c13ca54498cdbd7ffbdf0fb8c84da1244d5b7224b6fa59f4853620adcfece3ef` | `476f277f86b9c3f449a967e84ea6d12ad19b3448fa280c7ced9b15af8c1d8aa7` |
| `inventory.md` | 字节 / 行数 | 29395 / 233 | 29377 / 233 |
| | sha256 | `3bac49a5749fe15c51ea27e9716d7cf11cc7c71e2edd05054bc22ea191f9d6f5` | `ef66f19cc2d80a98f9f944057926b782eea959dfde1b73874a42e6612563aefa` |

`inventory.md` 第 7 列实际改动 6 行（序号 23、30、31、40、41、43），与预期一致；15 维持「未通过」。修正前备份保留在 `.tmp/w180-inventory-results.before.json`、`.tmp/w180-inventory.before.md`，未进交付证据目录。

## 3. W178 报告追加裁决段

[W178 报告](C:/soft/progrom/Livelihood-Platform/docs/qa/w175-4.3-failure-triage-20261221/REPORT.md) 仅做两处增量修改：

1. 文首增加 W180 标注：指向 §11，写明 **条目 23 的「每 2 秒轮询」结论已推翻，原记录保留不改写**；23 / 30 / 31 / 40 / 41 / 43 改记受限，15 维持未通过，§1–§10 为 W178 原文。
2. 文末追加 **§11「W180 产品经理裁决与记录修正」**：逐条裁决、计数、23 推翻与 D- 补证、15 最小补证与禁止事项、三票指向、4.3 结论、文件与校验口径。

- 报告指标：修正前 380 行 / 60306 字节 / sha256 `a351855290fecda01f6f3fd4ac15c58e80f482eea674da5ac766e00b0b433822`；修正后 **431 行 / 66200 字节 / sha256 `2a628ee5205f7ec978397d8a8327369c13e85bd280eb3be6a32ad01b0de3dc19`**。
- §1–§10 原文未改写；W157 `INDEX.md` 与原始证据未改。

## 4. 15 的最小补证与修复边界

- 最小补证：抓一次实际 `action.route` 响应体（`/assist/chat` 响应或 SSE action 帧），并核对运行态 Nacos 的 wallet 白名单；将实际返回、配置与 MP 判定逐项对照。
- 裁决：15 是产品缺陷，不是样本问题，**15 仍为「未通过」**；立缺陷票 W180-T1。
- 边界：修复方向由研发决定；**不得为了让 15 变绿去放宽 `isNavigableRoute` 白名单而不修后端路径**；本单不修代码、不派单、不改白名单。
- 23 补证：取得 D- 有效配送单样本后，重验缺参页请求来源（原 L368 / L370）；W157 原文与 INDEX 保留不改。

## 5. 三张票

三张票登记在 [W180 TICKETS.md](C:/soft/progrom/Livelihood-Platform/docs/qa/w180-4.3-record-amendment-tickets-20261222/TICKETS.md)，均为 **Open（待受理，只建票不实施）**：

| 编号 | 标题 | 优先级 | 4.3 阻断项 | 归属初判 |
|---|---|---|---|---|
| W180-T1 | MP 助手「我的钱包」路由口径不一致导致跳转失败（15） | 待 PM 指派 | 是（15 未通过） | 研发经理分派；assist 动作路由 + MP 导航处理 |
| W180-T2 | 秒杀空收货信息点击「立即抢购」先扣库存 / 额度且无释放入口 | **P1**（PM 明确） | 未由 PM 指定为本轮阻断项；30 / 31 记录为受限，缺陷未消 | 研发经理分派；秒杀前端 + 交易 / 库存 / 额度链路 |
| W180-T3 | ACC 无完成 / 校验 MFA 端点，普通用户验收恒 403+2003 | 待 PM 指派 | **否**（PM 明确非本里程碑阻断项） | ACC + 产品 |

- 当前仓库无统一缺陷 / 工单编号系统；W180-T1～T3 为 W180 票据册内编号，正式编号与承载系统待 PM 确认。未改 `MP-缺陷台账.md`、`PC-缺陷台账.md`、`pending.md`。
- 票据册 sha256 `c86002bd8a23290e0097393b57c89b8806e6dd4c5f1471b1c7e8de20016fc99c`，8998 字节 / 75 行。

## 6. 校验原始输出与退出码

```text
$ npx --no-install openspec validate --all --strict
✓ spec/acc-session
✓ change/add-frontend-test-gates
✓ change/add-handover-package-and-perf-dashboard
✓ change/add-load-test-harness
✓ change/add-merchant-item-chain
✓ change/add-peak-hour-simulation
  ℹ [INFO] file: skip_specs is set in .openspec.yaml: change declares no spec-level behavior changes, zero deltas accepted
✓ change/add-personalized-recommendation
✓ change/align-delivery-docs-and-add-distance
✓ change/audit-miniprogram-pages
  ℹ [INFO] file: skip_specs is set in .openspec.yaml: change declares no spec-level behavior changes, zero deltas accepted
✓ spec/consumer-home
✓ spec/consumer-login
✓ spec/contract-conformance
✓ spec/delivery-baseline
✓ spec/delivery-service
✓ change/detect-frontend-page-bugs
✓ change/fix-miniprogram-page-defects
✓ spec/manage-backoffice
✓ spec/miniprogram-consumer
✓ spec/miniprogram-runtime
✓ spec/platform-frontend-assistant
✓ spec/platform-frontend-backoffice-shell
✓ spec/platform-frontend-data-table
✓ spec/platform-frontend-desktop-shell
✓ spec/platform-frontend-profile
✓ spec/platform-frontend-routing
✓ spec/platform-frontend-session-bootstrap
✓ spec/platform-gateway
✓ spec/prod-service
✓ spec/service-tech-docs
✓ spec/smart-assistant
✓ spec/supervise-console
✓ spec/supervise-workbench
✓ spec/trade-service
✓ change/verify-frontend-e2e-acceptance
  ℹ [INFO] file: skip_specs is set in .openspec.yaml: change declares no spec-level behavior changes, zero deltas accepted
Totals: 34 passed, 0 failed (34 items)
EXIT=0
```

```text
$ node scripts/check-doc-consistency.mjs
文档一致性检查:services/*/docs/README.md ↔ docs/openapi.yaml + docs/接口文档汇总.md + 登记表 {env.md, pending.md, contract.md}
服务 10 个:_common、acc、aicore、assist、cred、delivery、gateway、prod、profile、trade

SKIP _common: 无 docs/README.md 与 docs/openapi.yaml(不是带契约的业务服务,①②③ 跳过)
SKIP 汇总章不存在:docs/接口文档汇总.md(③ 汇总章的接口小节数整条断言跳过,9 个服务的 operation 数已统计,见 --verbose;不算失败)
SKIP AI_DEV_LOG/（历史日志，不计入编号存在性断言）

无差异。

PASS 19 / FAIL 0 / SKIP 3
EXIT=0
```

```text
$ node .tmp/w157/verify-sha.mjs
SHA256SUMS 自校验（node crypto）
生成/校验时间：2026-12-21（Asia/Shanghai）
清单：SHA256SUMS.txt；清单条目数：97
一致：97/97；不一致/格式错误/缺失：0
目录内未被清单覆盖的文件（不含本清单与校验文件）：0
清单中列出但不存在的文件：0
结论：PASS，全部清单文件复算一致
EXIT=0
```

```text
$ node scripts/fill-inventory-results.mjs   # 第二次（幂等）运行
改前：bytes=29377 lines=233 sha16=ef66f19cc2d80a98
改后：bytes=29377 lines=233 sha16=ef66f19cc2d80a98
数据行：匹配 44/44；实际改动 0 行
改前直方图（第7列原值）：{"通过":18,"未通过":1,"受限":25}
改后直方图：{"通过":18,"未通过":1,"受限":25}
无需改动（第 7 列已是目标结论）。
最终：bytes=29377 lines=233 sha16=ef66f19cc2d80a98
EXIT=0
```

原始日志另存于 `.tmp/w180/`（工作区临时目录；收尾可删，不属交付证据）。四组命令退出码均为 0。

## 7. W157 原始证据与边界

- W157 目录仍为 **99 个文件**；`INDEX.md` 未改（mtime `2026-12-21T14:18:42.538Z`），97 条原始证据 `verify-sha.mjs` 自校验 **97/97 PASS**。
- 按既定核对步骤运行的自校验脚本会更新其自身的 `SHA256SUMS.verify.txt` 汇总文件（目录内原本存在，mtime 更新为 `2026-12-22T02:58:44.071Z`，文件数仍为 99）；**97 个被清单覆盖的原始证据与 `INDEX.md` 未改**。这一点如实说明，不以「目录完全未触碰」表述。
- 未重跑 W165 / 8.3b，未改旧证据，未使用 W160 报告作为 4.3 结果。

## 8. 边界与资源实测

- 开工 HEAD `97898e3`；`git status --porcelain` 行数：开工 272，完成时 **273**（新增 1 个未跟踪目录 `docs/qa/w180-4.3-record-amendment-tickets-20261222/`，其余未跟踪项未动）。未 `git add`、未暂存、未 commit。
- 本单未写入 `openspec/changes/add-handover-package-and-perf-dashboard/tasks.md`，4.3 仍为 `[ ]`（该文件在工作区为未跟踪文件，含 PM 的既有记录；本单未改）。
- 资源实测：校验时 `freemem_gib=2.1014`，回执前复测 **`freemem_gib=1.4375`**；运行容器 2 个（`minsheng-redis`、`minsheng-mysql`，均 healthy）；未起栈、未构建、未压测、未开微信开发者工具、未重启宿主服务。
- 本单不判 4.3 / 8.3 通过，不代产品经理勾选，不代替验收官签字。
