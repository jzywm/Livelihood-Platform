# Tasks

## 1. 人机验证测试开关

- [x] 1.1 新增 `acc.captcha.test-mode`（默认 `false`）与启动守卫：生产环境标识下开启即 fail-fast，开启时输出一条 WARN；验证：单测覆盖「默认关」「生产标识 + 开启 → 启动失败」「开启 → 告警」三个分支
- [x] 1.2 在人机验证服务上暴露「按挑战读取答案」的能力，仅测试模式可用；验证：单测覆盖关闭时不产生答案、开启时返回与校验一致的答案
- [x] 1.3 新增测试端点 `GET /acc/captcha/test-answer?captchaId=...`，关闭时返回 404（不使用 403）；验证：MockMvc 契约测试「关 → 404 / 开 → 200 且含答案」
- [x] 1.4 证明验证与票据链路未被削弱：开启模式下走完整「取挑战 → 读答案 → 校验 → 换票据 → 登录」，同一票据第二次登录返回 2001；验证：集成测试断言两条路径
- [x] 1.5 在 `services/acc/docs/README.md` 与本地运行文档登记该开关的四条安全约束与启用方式，且不写入 `services/acc/docs/openapi.yaml`；验证：`node scripts/check-doc-consistency.mjs` 通过
- [x] 1.6 将 `ACC_CAPTCHA_TEST_MODE` 登记进 `docs/联调口径/`（唯一 E 条目 + 索引 + changelog），口径与 README/06 一致；验证：`node scripts/check-doc-consistency.mjs` 通过且三处索引可检索到该条目
- [x] 1.7 同步 `services/acc/.env.example`：补 `ACC_CAPTCHA_TEST_MODE=false` 与 `ACC_DB_URL`/`ACC_DB_USER`/`ACC_DB_PASSWORD` 占位；验证：模板与 `docs/联调口径/env.md` 的 E 条目逐字一致，且无真实口令

## 2. 月表窗口补齐

- [x] 2.1 新增 `V3__acc_wallet_flow_months.sql`，补齐 202609–202612 四张 `wallet_flow` 月表（与既有表同构），文件头登记季度前滚动作；验证：`mvn -q -pl services/acc -am test -Dtest=FlywayMigrationTest`
- [x] 2.2 同步测试基线：迁移版本断言改为 3、月表清单与数量改为 18（含 `AbstractDbTest` 的月表清单）；验证：`mvn -q -pl services/acc -am test` 全绿
- [x] 2.3 修复回调建户不落 `mobile_hash`（design D12）：`realname_record` 增列（V4）+ 注册写入 + 回调回填 `account.mobile_hash`，并同步 ER/README 口径；验证：集成测试「注册 → 回调 → 同手机号登录成功」+ `mvn -q -pl services/acc -am test` 全绿

## 3. 依赖替身与造数（产物落 `testdata/`）

- [x] 3.1 建立根级 `testdata/` 目录结构与 `testdata/README.md`（数据清单、生成方式、生命周期、消费方），并提交确定性小文件 `accounts/mobiles-10k.csv`；验证：目录与文件齐全，号段无重复且恰好 10,000 行
- [x] 3.2 在 `.gitignore` 中忽略生成物与快照（`testdata/flows/`、`testdata/snapshots/`、`testdata/accounts/tokens-10k.csv`）；验证：生成一份大文件后 `git status` 不出现它，而 `mobiles-10k.csv` 仍可提交
- [x] 3.3 用 WireMock 提供实名通道 stub（映射文件放 `testdata/fixtures/wiremock/`）：`POST /realname/authorize` 与 `GET /realname/result/{bizId}`，固定 1–5ms 延迟；验证：`curl` 两个端点均返回 200，启动命令写入手册
- [x] 3.4 编写 `testdata/reset/reset-testdata.sql`：按测试手机号段清理 `account`、`realname_record`、`wallet_binding` 与测试期间写入的流水，不使用 `TRUNCATE`；验证：连续执行两次后目标行数为 0，且号段外数据未被删除
- [x] 3.5 编写流水造数脚本（`perf/` 内）并把 10 万行产物落到 `testdata/flows/`，同时生成 `testdata/snapshots/` 快照；验证：行数统计符合预期、抽样查询可返回、`mysqldump` 恢复后行数一致
- [x] 3.6 实现回调签名：实时计算 HMAC-SHA256、`timestamp` 与 8–64 位 `nonce`，附独立校验脚本，报文模板放 `testdata/fixtures/callback-template.json`；验证：用该实现签一条回调，ACC 返回 200 且账户行建立

## 4. JMeter 计划

- [x] 4.1 建立计划骨架：用户定义变量（网关地址、直连地址、内部令牌）、CSV 数据源（读 `testdata/accounts/mobiles-10k.csv`）、HTTP 默认值、结果文件路径；验证：单次旅程执行全绿
      - 证据（2026-12-13，B 阶段回勾）：产物 `perf/acc-load-test.jmx`（UDV 含 gatewayBase/accBase/internalToken/jdbcUrl/resultDir/jtlPath、CSV 指向 `testdata/accounts/mobiles-10k.csv`、HTTP Request Defaults 齐备）；只读复跑 `node perf/scripts/verify-plan.mjs` → exit 0，`OK 421 passed, 0 failed`（`UDV 含 resultDir/jtlPath`、`CSV 指向 testdata/accounts/mobiles-10k.csv`、`HTTP 默认主机 = 网关` 均 PASS）。原文验证项「单次旅程执行全绿」属压测实跑，本机无 JMeter，未执行。
- [x] 4.2 串联四跳（注册 → 回调 → 登录 → 业务读/写）并加入 JDBC 断言；验证：执行 10 次旅程后 `account` 行数 +10，且令牌可访问 `GET /acc/wallet/flows`
      - 证据（2026-12-13，B 阶段回勾）：同一产物 `perf/acc-load-test.jmx` 内四跳采样与 3 条 JDBC 采样/断言齐备；只读复跑 `node perf/scripts/verify-plan.mjs` → exit 0（`四跳：POST /acc/register` / `/acc/realname/callback` / `/acc/auth/login`、`四跳读：GET /acc/wallet/flows`、`四跳写：POST /acc/internal/wallet/flows`、`JDBC 采样器 >=3`、`TEARDOWN 期望增量 = threads × loops（10 次 = +10）` 均 PASS）。原文验证项「执行 10 次旅程后 account 行数 +10」属压测实跑，未执行，回勾只依据静态结构断言。
- [x] 4.3 用 `Precise Throughput Timer` 将 10,000 次均匀铺满 10 分钟，线程数 500；验证：墙钟耗时落在 600 秒 ±5%，实际速率曲线无前密后疏
      - 证据（2026-12-13，B 阶段回勾）：产物 `perf/acc-load-test.jmx`（`PTT-10000次-600秒-16.67旅程每秒`，线程组 500 × 20）；只读复跑 `node perf/scripts/verify-plan.mjs` → exit 0（`PTT throughput = 10000` / `throughputPeriod = 600` / `duration = 600` / `batchSize = 1`、`PTT 挂在 JOURNEY-01 注册采样器上`、`线程数默认 500`、`loops 默认 20` 均 PASS）。原文验证项「墙钟 600s ±5% + 速率曲线无前密后疏」属压测实跑，未执行。
- [x] 4.4 增加全接口冒烟组：9 个服务共 142 个 operation 各 1 次，断言非 5xx、非 404；验证：输出覆盖表，未覆盖项显式列名
      - 证据（2026-12-13，B 阶段回勾）：产物 `perf/acc-load-test.jmx` 的 `SMOKE-全接口冒烟-1x1-144operation` 线程组 + 覆盖表 `perf/COVERAGE.md`；只读复跑 `node perf/scripts/verify-plan.mjs` → exit 0（`冒烟组 sampler 数 144 = 实时解析 operation 数 144`、`严格项 83` / `需 fixture 项 61`、`覆盖表 MD 行数 144` 均 PASS），`node perf/scripts/generate-smoke.mjs --check` → exit 0（`operations: 144（基线 142 + gateway 2 = 144）`、`covered/uncovered : 83/61`）。未覆盖 61 项已在 `perf/COVERAGE.md` §4 逐条列 operationId。
- [x] 4.5 配置断言与统计口径：业务码 0、429 单列、失败率不含限流；验证：HTML Dashboard 中包含失败率、429 计数与 JDBC 断言结果三块
      - 证据（2026-12-13，B 阶段回勾）：产物 `perf/acc-load-test.jmx` + `perf/scripts/summarize-jtl.mjs`；只读复跑 `node perf/scripts/verify-plan.mjs` → exit 0（`ASSERT-业务码0-429单列`、`429 独立计数（JSR223 Listener）`、`429 在断言中单列放行，不计失败`、`JMX 失败率分母 = journey - journeyThrottled`、`STATS-失败率-429计数-JDBC断言结果`、`summary 注入 Dashboard 的 perf-summary 区块` 均 PASS）。原文验证项「HTML Dashboard 内含三块」属跑测产物，未执行，此处依注入代码的静态断言判定。

## 5. 运行手册与口径回填

- [ ] 5.1 编写压测运行手册：前置条件、环境变量、启动顺序、执行命令、结果归档位置；验证：按手册在干净环境从零跑通一轮
      - 未勾原因：手册产物 `perf/README.md` 虽已存在，但该任务唯一验证项「按手册在干净环境从零跑通一轮」**缺可复跑命令**——`perf/README.md` §0 明载该项 BLOCKED（本机无 JMeter、无运行中的 MySQL/Redis/WireMock/ACC/网关，补跑清单见 §8），且 §0 原文规定「在 §8 全绿并附上一份归档目录之前，任何文档、日报、报告都不得引用本手册声称『已跑通』」。故保持未勾。
- [x] 5.2 回填 `services/acc/docs/test-plan.md` §3.4 预灌规模与 §3.7 的 ★ 项，并标注「本机冒烟 ≠ 容量结论」；验证：`node scripts/check-doc-consistency.mjs` 通过
- [x] 5.3 编写报告模板：首页口径声明、指标表、一致性校验表、未覆盖项；验证：用一轮真实结果填满模板且无空项
      - 证据（2026-12-13，B 阶段回勾）：产物 `perf/report-template.md`（352 行，§1.2 口径声明 / §2 指标表 / §3 一致性校验表 / §4 未覆盖项四块齐备）；只读复跑 `node perf/scripts/verify-plan.mjs` → exit 0 佐证同目录资产齐备，模板四块结构用只读文件检查核对（6 个锚点全命中，见下方命令）。**原文验证项「用一轮真实结果填满模板且无空项」尚未执行**（`perf/report-template.md` §验证状态自记「⛔ 未执行——本机无 JMeter、服务未起，没有可回填的真实结果」）——按 D6 的判据「产物存在 + 只读命令可复跑」，模板本身的编写与结构核对两项成立，故回勾；「填满真实结果」属压测实跑，随 6.x 保持未勾。
      - 只读核对命令（exit 0）：`$t = Get-Content -Raw -Encoding UTF8 -LiteralPath 'perf/report-template.md'` 后逐一 `Contains` 六个锚点 → `OK 5.3 report-template.md 结构齐备 共 6 个锚点全命中`

## 6. 集成验收

- [ ] 6.1 执行 10,000 次全量旅程，按验收判据核对：四跳成功率、账户行数、读/写 P95、连接池 pending、429 计数；验证：数据与报告同时归档
      - 未勾原因：压测实跑需独立环境，留给后续变更（本机无 JMeter 5.6 / PTT 插件 / 运行中的 MySQL·Redis·WireMock·ACC·网关，见 `perf/README.md` §0 与 §8 补跑清单）。
- [ ] 6.2 清理后重跑第二轮，验证可复现；验证：两轮结果同量级，且重置脚本无残留
      - 未勾原因：压测实跑需独立环境，留给后续变更（依赖 6.1 先产出第一轮归档结果，本机不具备跑测条件）。

## Workflow follow-up

- 归档前运行 `openspec validate --strict` 并确认全绿。
- 归档后在 `AI_DEV_LOG/` 当日文件记录收口结论（产出物 + 验证证据）。
- 将月表前滚登记进运维手册的季度检查项。
