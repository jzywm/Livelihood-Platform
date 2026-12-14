# Tasks

> 口径：A → B → C 三个有序阶段，每组有独立退出判据；前组判据未达标不进后组（D1）。
> A/B 两组**不交付代码**（D6）；C 组按 D3–D5 落地。
> 提交面注意：`.githooks/pre-commit` 与 `.github/workflows/pr-checks.yml` 各新增一行 `check-service-tech-docs.mjs`，属 A4 的必要改动，非顺手改动。

## 1. A · 落盘（只做提交与验证，不新增代码）

- [x] 1.1 提交前清场核对：`git status --porcelain` 逐行分类，确认 `resume/`、`apps/miniprogram/.env.local`、`.tmp/`、`*/.pytest_cache` 均不在暂存范围；验证：`git status --porcelain | Measure-Object -Line` 的数目与分类表一致，且 `git check-ignore -v resume/` 命中 `.gitignore:121`
      - 证据（2026-12-13，分类表 `.tmp/fanout/close-backlog-and-fix-cred-subject-id/classification.md`）：159 项逐行分类完毕（` M`=109 / `??`=50），归入 A1–A5 共 125 条、未列入 34 条。**发现并修正一处 design 与事实不符**：`resume/` 原**未被** `.gitignore` 忽略（`.gitignore` 全文 0 命中 `resume`，原第 121 行是空行；`git check-ignore -v resume/` 报 121 是「带尾斜杠无规则命中」的假阳性，判据失效），`git ls-files -o --exclude-standard -- resume/` 可列出 3 个个人简历文件 → 已补 `.gitignore` 规则 `/resume/`（现命中 `.gitignore:123`），简历不再可能被误提交；`.tmp/` 命中 `.gitignore:70`、`.env.*` 命中 `.gitignore:8`，二者确在忽略范围。**deviation**：design.md 记 `status=158`，实测 159（剔除 `?? resume/` 后为 158，与其余逐项吻合）
- [x] 1.2 A1 小程序端侧：暂存 `fix-miniprogram-page-defects` 的端侧实现 + 该变更工件（`openspec/changes/fix-miniprogram-page-defects/`），按 `fix(miniprogram)` 提交；验证：`pnpm --filter @minsheng/miniprogram test` 在**干净树**上复跑全绿（不少于 68 文件 / 842 用例），且 `grep -rn "it\.fails(" apps/miniprogram/src` 为 0
      - 证据：提交 `d4f094d`（68 文件 / +4267 −440）。`pnpm --filter @minsheng/miniprogram test` → **exit 0，Test Files 68 passed (68) / Tests 842 passed (842)**；`it.fails(` 调用数 = **0**（仅两处注释提及该词：`home-board.spec.ts:342`、`RankingsFilters.spec.ts:7`，非调用）
- [x] 1.3 A2 PROD 读聚合：暂存 SKU / 评价聚合相关新增类与 `V5__sku.sql`，按 `feat(prod)` 提交；验证：`mvn -q -B -pl services/prod -am test` 退出码 0
      - 证据：提交 `564b24d`（27 文件 / +1268 −29，含 21 个新增类 + `V5__sku.sql` + 6 个既有文件连带改动）。`mvn -B -pl services/prod -am test` → **exit 0，BUILD SUCCESS**；`msz-common` 81 用例 / `prod` 449 用例，**Failures 0 / Errors 0**
- [x] 1.4 A3 AICORE OCR：暂存 `uploads` / `adopt` 实现、迁移与用例，按 `feat(aicore)` 提交；验证：AICORE 测试套件退出码 0，且 `grep -c "adopt" services/aicore/src -r` 命中 ≥1
      - 证据：提交 `399a848`（18 文件 / +1172 −36）。新增用例 `tests/api/test_ocr_adopt.py` 13 + `tests/api/test_ocr_uploads.py` 11 = **24 个全绿**；`adopt` 在 `services/aicore/src` 命中 **96**（≥1）。**基线红项（非本次引入，已实测确认）**：全量套件有 `test_provider_mock.py` 2 失败（socket 自检误判事件循环 self-pipe）+ `test_trace.py` 1 错误（全量运行时序污染，单跑通过）；把本次 aicore 改动全部 stash 后**同样这 3 项依旧失败**，且三文件均未在本变更中被触碰 → 按裁决记为既有基线红项，修复另立待办
- [x] 1.5 A4 技术文档：暂存九份 `docs/tech.md`、`scripts/check-service-tech-docs.mjs`、钩子与 CI 各一行，按 `docs(tech)` 提交；验证：`node scripts/check-service-tech-docs.mjs` 退出码 0，且 `git show --stat HEAD` 含该两处一行改动
      - 证据：提交 `e8f382a`（17 文件 / +10509 −16，实为 9 个业务服务 + `_common` 共 **10 份** tech.md）。`node scripts/check-service-tech-docs.mjs` → **exit 0，PASS 410 / FAIL 0 / SKIP 2**；`git diff --cached` 确认 `.githooks/pre-commit` 与 `.github/workflows/pr-checks.yml` **各新增恰一行** `node scripts/check-service-tech-docs.mjs`，无其他改动
- [x] 1.6 A5 台账回写：暂存 `docs/qa/*`、`docs/联调口径/*`、`04-逐页点验清单.md`、`05-交付记录.md`、`06-巡页手册.md`、`docs/standards/14-*`、`docs/技术文档索引.md`、`openspec/specs/service-tech-docs/` 与已归档的 `add-service-tech-docs`，按 `chore(qa)` 提交；验证：`node scripts/check-doc-consistency.mjs` 与 `node scripts/check-doc-operation-refs.mjs` 均退出码 0
      - 证据：提交 `6d56396`（17 文件 / +1648 −18）。`node scripts/check-doc-consistency.mjs` → **exit 0（PASS 19 / FAIL 0 / SKIP 3）**；`node scripts/check-doc-operation-refs.mjs` → **exit 0（PASS 113 / FAIL 0 / SKIP 0）**。**deviation**：`05-交付记录.md` 已入库且无改动，故不在本提交内；「已归档的 add-service-tech-docs」实际路径为 `openspec/changes/archive/2026-12-08-add-service-tech-docs/`，已按实提交；`audit-miniprogram-pages` 工件随本提交一并入库
- [x] 1.7 A6 `fix-miniprogram-page-defects` 后端落地（**范围扩展，2026-12-13 裁决**）：A1 原文只收端侧，该变更的**后端**改动在 A1–A5 无处安放，本组承接 —— 共 32 条：P-50 出向身份头（`ClientHeaders` + `CredClientTest`）、P-62 整数解码（`StringRedisOps` / `LettuceStringRedisOps` / `SeckillStockGate` / `SeckillVoucherStore` / `SeckillVoucherConsumeFlow` / `RedisEvidenceTailStore` 及 4 个用例）、P-57 角色归一（`assist/core/security.py` 及 2 个用例）、P-53 TRADE 读通道配置（`ProdProperties` / `OutboundClientConfiguration` / `application.yml` / `.env.example` / `ProdPropertiesBindingTest`），按 `feat(prod,common,assist)` 提交；验证：`mvn -q -B -pl services/prod -am test` 退出码 0，且该提交 `git show --stat HEAD` 的文件集合与 `classification.md` §2.1 + §2.2 完全一致（多一个或少一个即判失败）
      - 证据：提交 `914fc01`（21 文件 / +485 −56）。`mvn -B -pl services/prod -am test` → **exit 0**（common 81 / prod 449，0 失败）。文件集合与 `classification.md` §2.1（15 条）+ §2.2（5 条）**完全一致**，另加 1 个因真实回归必须同批修的 `StringRedisOpsSetTest.java`（见下）。**修复的真实回归**：P-62 新增 `evalInteger` default 方法后，`StringRedisOpsSetTest.ut_legacy_primitives_unchanged` 因只排除 `set` 而失败（实测 `mvn -B -pl services/prod -am test` 报 `Tests run: 79, Failures: 1`）→ 改为 `NEW_DEFAULT_PRIMITIVES = (set, evalInteger)` 并新增 2 条断言，六既有原语的抽象方法与签名断言**原样保留**（未用 `@Disabled`、未删用例、未放宽 `containsExactly`）
- [x] 1.8 A6 附带项（**范围扩展，2026-12-13 裁决**）：① `packages/shared/src/datetime.ts` 与 `datetime.test.ts`（前端共享组件，随 `fix(miniprogram)` 提交）；② A2 的 6 个既有文件连带改动（`ProdDaoSupport` / `MapperContractTest` / `MigrationScriptTest` / `ShardingConfigurationBeanTest` / `FakeSessionFactory` / `ReadFixture`，6→7 Mapper 断言，**必须并入 A2 否则 prod 测试不绿**）；③ 4 条文档索引同步（`docs/README.md` / `docs/90-文件清单.md` / `docs/adr/03-裁剪说明.md` / `docs/architecture/01-项目介绍.md`，随 A4 提交）；④ 第 10 份 `services/_common/docs/tech.md`（随 A4 提交）；验证：`git status --porcelain` 除本变更工件与 `BASELINE.md` 外为空，且 `git log --oneline -8` 可见 A1–A6 的提交
      - 证据：① 随独立提交 `214e2cc`（3 文件 / +65 −0，含 `formatDateTimeMinute` 与 `.gitignore` 的 `/resume/` 规则）；② 已并入 `564b24d`（A2）；③④ 已并入 `e8f382a`（A4）。`git log --oneline -7` 可见 A1–A6 六个提交 + 共享组件提交
- [x] 1.9 A 组退出判据：验证：`git status --porcelain` 中除 `openspec/changes/close-backlog-and-fix-cred-subject-id/`、`openspec/changes/audit-miniprogram-pages/`（前者由收尾 `docs(openspec)` 提交、后者属他变更留待其会话）与 `BASELINE.md` 外为空；`git log --oneline -8` 能看到 A1–A6 的提交且提交信息均不带 `[AI]` 前缀（记忆规则六）
      - 证据：`git status --porcelain` → 仅 `?? openspec/changes/close-backlog-and-fix-cred-subject-id/`（`audit-miniprogram-pages` 已在 `6d56396` 入库）。`git log --oneline -7` 可见 `d4f094d` / `564b24d` / `399a848` / `e8f382a` / `6d56396` / `914fc01` / `214e2cc`，`git log --oneline -7 | Select-String "\[AI\]"` **零命中**。pre-commit 钩子每次均跑 `pnpm lint` + 四条 `check-*.mjs` + `openspec validate --all --strict`，全部通过（28 passed / 0 failed）后才放行

## 2. B · 清红（只改勾选与证据，不改实现）

- [ ] 2.1 建立干净树基线：在 1.8 的干净工作区上跑一次全量门禁并记录退出码与用例数，写入 `BASELINE.md` 新小节；验证：`pnpm lint` / `pnpm typecheck` / `pnpm test` 三条均有明确退出码与用例数记录，未执行项标注「未执行」而非省略
- [ ] 2.2 回填 `add-load-test-harness` 已完成的 7 项：4.1 / 4.2 / 4.3 / 4.4 / 4.5 / 5.3 按「产物存在 + 只读命令可复跑」判据回勾，5.1 按 `perf/README.md` §0 的 BLOCKED 结论**保持未勾**；验证：`node perf/scripts/verify-plan.mjs` 退出码 0（实测 `OK 421 passed, 0 failed`），`node perf/scripts/generate-smoke.mjs --check` 退出码 0，且该变更 `tasks.md` 中 6.1 / 6.2 仍为未勾
- [ ] 2.3 补齐 `align-delivery-docs-and-add-distance` 任务 5.1：跑该任务原文列出的全量门禁并回填证据；验证：`mvn -q -B verify`、`node scripts/check-java-layering.mjs --service delivery`、`check-contract-drift`、`check-handwritten-api-types`、`check-doc-consistency`、`check-doc-contract-status`、`pnpm test`、`openspec validate --all --strict` 逐条退出码 0，并记入 `BASELINE.md`
- [ ] 2.4 复核其余在途变更的勾选真实性：对 `audit-miniprogram-pages` 6.1b、`fix-miniprogram-page-defects` 5.3、`verify-frontend-e2e-acceptance` 1.4 / 2.5 逐条确认仍未取得证据**且保持未勾**，把「为什么不能勾」写进各自任务行；验证：上述 5 项在本次提交后仍为未勾，且每项后面有阻塞原因（真机 / 微信工具 / 环境）
- [ ] 2.5 B 组退出判据：验证：`openspec validate --all --strict` 全绿（本变更外的在途变更不得因勾选变动而变红），且 2.2–2.4 未新增任何实现代码改动（`git diff --stat` 只含 `tasks.md` 与 `BASELINE.md`）

## 3. C · 修 P-65（唯一解析点 + fail-closed 降级）

- [x] 3.1 取证「权威映射」：核对 CRED 的 `merchant_id` 与 `account_id` 关系，确认 `"m_" + accountId` 是否等价于 CRED 主体号；把结论与证据写入 design 的开放问题并决定 D5 开关的取值；验证：结论有 `文件:行` 或实测响应佐证；若无法取证则明确记录「未取证」，且后续任务按 fail-closed 执行
      - 证据（2026-12-13，取证记录 `.tmp/fanout/close-backlog-and-fix-cred-subject-id/g3-cred-mapping.md`）：**判「不等价」**。`BusinessNo.java:22` 的 `MERCHANT("m_", "merchant.merchant_id")` 只包装 `merchant_id`；`services/cred/docs/er.md:20-21,230` 与 `V1__cred_schema.sql:38-39` 证实 `merchant_id` 是 infra-idgen 雪花主键、`account_id` 仅为 `UNIQUE KEY uk_account`；`MerchantOnboardService.java:90` 与 `:103` 显示二者取自两条独立路径；实测反例 `.tmp/mp-audit/seed-cred.sql:2` 的 `merchant_id=90001 / account_id=1002` 对应 `.tmp/m90001.json` 回 `200 + merchantId=m_90001`，而拼接得 `m_1002`。**D5 取值 = `false`（fail-closed）**，本变更内不设放开分支。校验命令：`grep -rn '"m_" +' services/prod/src/main/java` 命中 ≤1 且只在解析点内
- [ ] 3.2 实现单一解析点：在 `CreditReadPort` 侧新增供应商号 → 主体号解析，产出 `已解析` / `未解析` / `无档案` 三态；验证：新增单测覆盖三态各一条，且 `grep` 确认六个调用面无一处自拼主体号（`grep -rn '"m_" +' services/prod/src/main/java` 命中 ≤1 且在解析点内）
- [ ] 3.3 六处调用面接入解析点：商品详情、选品广场、供应商档案、决策辅助、秒杀列表、秒杀详情；验证：`mvn -q -B -pl services/prod -am test` 退出码 0，且秒杀两个调用面（`SeckillActivityQuery` 的列表与详情）各有用例断言不再透传 `s_` 号
- [ ] 3.4 `CredClient` 错误分流：`404` → 无档案；其余 4xx（含 `400` / `1002`）→ 未解析 + 带供应商号的 WARN；仅超时 / 熔断抛 `5002`；验证：单测覆盖 `404` / `400` / 超时三条分支，断言 `400` 不再产生 `5002` 且 WARN 含供应商号
- [ ] 3.5 降级口径固化：`未解析` 与 `无档案` 统一输出 `creditScore = 0`、`trusted = false`，不写 `null`、不伪造分数；验证：`CreditScores` 相关用例断言两态输出一致，且响应中 `creditScore` 字段始终存在
- [ ] 3.6 真实链路验证：经网关请求 `GET /prod/seckill/activities?page=1&pageSize=20`，确认由 `504 + 5002` 变为 `200`；验证：curl 输出 HTTP 200 + `code=0`，PROD 日志出现带 `s_0001` 的 WARN 且无 `504`
- [ ] 3.7 登记新口径 P-66 并回写既有条目：在 `docs/联调口径/pending.md` 新增 P-66（权威映射待定，含三条候选与默认取值），把 P-65 状态改为「已降级为无信用分（fail-closed），权威映射待 P-66」；验证：`node scripts/check-doc-consistency.mjs` 退出码 0，`README.md` §5 索引与 `changelog.md` 同步
- [ ] 3.8 回写缺陷台账与页面清单：`docs/qa/MP-缺陷台账.md` 的 BUG-022 状态写「降级、非修复」，`apps/miniprogram/docs/04-逐页点验清单.md` 的 P-11 结论按实测更新；验证：两份文件中 BUG-022 / P-11 的措辞不与 3.6 的实测结果矛盾，且 `node scripts/check-doc-operation-refs.mjs` 退出码 0

## 4. 集成验证

- [ ] 4.1 全量门禁：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`mvn -q -B verify`、`openspec validate --all --strict`、六条 `scripts/check-*.mjs` 全部退出码 0；验证：逐条记录命令与退出码，写入 `BASELINE.md` 本变更小节
- [ ] 4.2 三阶段判据复核：确认 1.8 / 2.5 / 4.1 三条判据在最终树上同时成立；验证：工作区干净、`--all --strict` 全绿、无未勾的「已完成但未取证」项
- [ ] 4.3 归档前 `specs` 复核：确认 delta 的 1 条 MODIFIED 需求含原 3 个场景 + 新增 4 个场景，归档后主 spec 不丢场景；验证：`openspec validate close-backlog-and-fix-cred-subject-id --strict` 退出码 0

## Workflow follow-up

- 归档前运行 `openspec validate --all --strict` 并确认全绿。
- 归档时把 `prod-service` 的「出向依赖」delta 合入主 spec，确认 12 条需求数量不变、场景总数增加。
- 归档后在 `AI_DEV_LOG/` 当日文件记录收口结论（三阶段判据 + 验证证据），并补记 `2026-12-08` 缺失的当日记录。
- 遗留给后续变更：压测实跑（`add-load-test-harness` 6.x / `add-peak-hour-simulation` 23 项）、BUG-018 真机、微信工具内 8 项人工点验、P-66 权威映射定档。
