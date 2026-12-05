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

- [ ] 4.1 建立计划骨架：用户定义变量（网关地址、直连地址、内部令牌）、CSV 数据源（读 `testdata/accounts/mobiles-10k.csv`）、HTTP 默认值、结果文件路径；验证：单次旅程执行全绿
- [ ] 4.2 串联四跳（注册 → 回调 → 登录 → 业务读/写）并加入 JDBC 断言；验证：执行 10 次旅程后 `account` 行数 +10，且令牌可访问 `GET /acc/wallet/flows`
- [ ] 4.3 用 `Precise Throughput Timer` 将 10,000 次均匀铺满 10 分钟，线程数 500；验证：墙钟耗时落在 600 秒 ±5%，实际速率曲线无前密后疏
- [ ] 4.4 增加全接口冒烟组：9 个服务共 142 个 operation 各 1 次，断言非 5xx、非 404；验证：输出覆盖表，未覆盖项显式列名
- [ ] 4.5 配置断言与统计口径：业务码 0、429 单列、失败率不含限流；验证：HTML Dashboard 中包含失败率、429 计数与 JDBC 断言结果三块

## 5. 运行手册与口径回填

- [ ] 5.1 编写压测运行手册：前置条件、环境变量、启动顺序、执行命令、结果归档位置；验证：按手册在干净环境从零跑通一轮
- [x] 5.2 回填 `services/acc/docs/test-plan.md` §3.4 预灌规模与 §3.7 的 ★ 项，并标注「本机冒烟 ≠ 容量结论」；验证：`node scripts/check-doc-consistency.mjs` 通过
- [ ] 5.3 编写报告模板：首页口径声明、指标表、一致性校验表、未覆盖项；验证：用一轮真实结果填满模板且无空项

## 6. 集成验收

- [ ] 6.1 执行 10,000 次全量旅程，按验收判据核对：四跳成功率、账户行数、读/写 P95、连接池 pending、429 计数；验证：数据与报告同时归档
- [ ] 6.2 清理后重跑第二轮，验证可复现；验证：两轮结果同量级，且重置脚本无残留

## Workflow follow-up

- 归档前运行 `openspec validate --strict` 并确认全绿。
- 归档后在 `AI_DEV_LOG/` 当日文件记录收口结论（产出物 + 验证证据）。
- 将月表前滚登记进运维手册的季度检查项。
