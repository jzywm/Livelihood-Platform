# Design

## Context

见 `proposal.md` 的 Why 与 What。这里只记录决定方案形态的现状事实，均已在仓库中核对：

**工作区状态**：`git log -1` = `85dbfa3`（2026-12-07 19:11），`git status --porcelain` = 158 项，`git diff --stat` = 109 文件 / +4093 −591。`git log -- openspec/changes/fix-miniprogram-page-defects` **零提交** —— 该变更 28 项任务已勾、小程序测试 842 用例全绿，但实现整体未入库。工作区未跟踪项里还夹着**与代码无关的本机文件** `resume/`（已被 `.gitignore:121` 忽略，不在 158 项内）与 `openspec/changes/{audit-miniprogram-pages,fix-miniprogram-page-defects}/`（变更工件本身也未入库）。

**P-65 的现状链**（逐层核对）：
1. `supplier_binding`（`V3__supplier_binding_seed.sql`）：`account_id` 主键 → `supplier_id`，种子行 `100001/100002 → s_0001`，即一个供应商可绑多个账户。
2. `ItemDetailQuery.toCredSubjectId`（`:115-125`）是**全服务唯一**的换算点：`s_` 开头 → 取 `supplier_binding` 里 `ACTIVE` 的第一行 → 拼 `"m_" + accountId`。
3. 另外五处**直接透传** `item.getSupplierId()` / 形参 `supplierId`：`MarketSearchQuery:121`、`SupplierProfileQuery:75,77`、`AssistQuery:96`、`SeckillActivityQuery:140,177`。
4. CRED 侧 `BusinessNo.parse()` 只认 `m_` / `p_` 两前缀，`s_0001` 落进 `parseDigits("s_0001")` → 非十进制 → `1002 PARAM_FORMAT` → HTTP `400`。
5. PROD `CredClient.findCreditProfile` 只在 `404` 时降级为空 `Optional`；`400` 走 `RestClientException` 分支 → `unavailable()` → `5002` → 网关折 `504`。这就是 BUG-022 / P-11 的现场。

**推翻原假设的证据**：CRED 的 `merchant.merchant_id` 是入驻时 `infra-idgen` 发的**雪花号**，`account_id` 只是它的 `uk_account` 唯一键（`services/cred/docs/er.md:20-21,277-278`）。台账里手工插的 `m_90001` 与账户 `1002` 并存，`m_1002 ≠ m_90001` —— **没有任何证据支持 `merchant_id == account_id`**。因此第 2 条那处映射的拼接规则本身是不成立的推断，不能作为「复制到另外五处」的模板。

## Goals / Non-Goals

**Goals：**

- 三个阶段各自有「可被判红」的退出判据，而不是靠感觉宣布完成。
- C 阶段把 P-65 的失败模式从「整页 504」降级为「无信用分」，同时不制造新的假数据。
- 六个调用面共用**一个**解析点，杜绝「逐调用点手拼」—— 这是 P-50 已经付过一次学费的教训。
- 让台账（`pending.md` / 两份缺陷台账 / `04-逐页点验清单`）与代码事实重新一致。

**Non-Goals：**

- 不实现「权威映射」本身。CRED 是否提供 `account_id` 反查、以及 `m_` 号到底怎么由 PROD 侧取得，属于契约级决策，本变更只做到 fail-closed 与口径登记。
- 不改 CRED / PROD 的 `openapi.yaml`、不动数据库 schema、不新增 operation、不改网关。
- 不做压测实跑、不补真机证据、不在微信工具内点验。
- 不清理 `resume/`（已被 gitignore，与本变更无关）。

## Decisions

### D1 · 三阶段串行，但只用一个变更

**选**：一个变更、三个任务组（1.x 落盘 → 2.x 清红 → 3.x 修 C），归档时一次收口。
**不选**：三个独立变更。理由有两条：A 的本质是**上一批变更的收尾**而不是新能力，把它做成 OpenSpec 变更会让「提交代码」这种动作获得 proposal/design 的形式，语义错位；而 B 的判据（哪些红是真的）**必须**建立在 A 之后的干净工作区上，拆开会产生「B 变更依赖 A 变更已完成」的跨变更前置，归档顺序反而更脆。
**代价**：本变更的 tasks.md 会比常规变更长（约 26 条），且 A/B 两组无可交付的代码产物。用「每组一个独立退出判据」缓解。

### D2 · A 阶段分组按「语义归属」而非「文件类型」

**选**：按变更归属分 5 组提交：

| 组 | 内容 | 判据 |
|---|---|---|
| A1 | `fix-miniprogram-page-defects` 的端侧实现 + 该变更工件 | `pnpm --filter @minsheng/miniprogram test` 全绿 |
| A2 | PROD SKU / 评价聚合（`feat(prod)`） | `mvn -pl services/prod test` 全绿 |
| A3 | AICORE OCR `uploads` / `adopt` | `pytest` 全绿 |
| A4 | 九份 `docs/tech.md` + `check-service-tech-docs.mjs` + 钩子/CI 各一行 | 脚本 `exit 0` |
| A5 | 台账与口径回写（`docs/qa/*`、`pending.md`、`04-逐页点验清单`、`05-交付记录`） | 两条文档门禁 `exit 0` |

**不选**：按 `apps/` `services/` `docs/` 三层拆。那会把同一个变更的实现与它的台账回写劈到两个 commit，`git bisect` 时无法一起回滚。
**注意**：A4 会一并带上 `.githooks/pre-commit` 与 `.github/workflows/pr-checks.yml` 各新增一行 `node scripts/check-service-tech-docs.mjs` —— 这是让新脚本真正生效的必要改动，不是顺手改动，须在提交信息里点明。

### D3 · C 阶段的解析点下沉到端口实现，不留在各用例里

**选**：在 `CreditReadPort` 的边界上新增一层「供应商号 → 主体号」的解析，六个调用面统一走它；解析三态（`已解析` / `未解析` / `无档案`）在该层归并后对上只暴露「有分 / 无分」。
**不选**：① 在 `CreditScores` 里做——那是无状态工具类，放进去等于把 DB 依赖塞进纯函数；② 每个 Query 各调一次 `SupplierBindingMapper`——正是 P-50 的老路；③ 在 `CredClient` 内部静默重试——把「谁该负责解析」藏进 HTTP 客户端，接口语义会变。
**约束**：解析层 MUST NOT 引入 Web / Servlet 类型，MUST NOT 反向依赖 controller，与 `SupplierBindingResolver` 同层同级。

### D4 · 400 不再折成 504；`504` 只留给真超时与熔断

**选**：`CredClient` 捕获 `HttpClientErrorException` 家族时按状态分流 —— `404` → `无档案`；**其余 4xx（含 `400` / `1002`）→ `未解析` + WARN**；只有 `ResourceAccessException`（超时）与熔断才抛 `5002`。
**不选**：保持现状 `5002`。理由：`504 + 5002` 的语义是「依赖不可用 / 超时」，用它表达「我方送错了主体号」是**把己方缺陷伪装成依赖故障**，会让下一次排查再次跑偏——P-62 已经有过「误归 P-50」的前科。
**代价**：`400` 从「整页失败」变成「静默降级 + WARN」，风险是缺陷被日志吞掉。缓解：WARN 必须带供应商号，且 C 阶段的验收用例必须断言 WARN 出现。

### D5 · 映射规则未成立时一律 fail-closed

**选**：现有 `"m_" + accountId` 的拼接经任务 3.1 取证**已判「不等价」**（证据见 Open Questions 第 4 条），按 `未解析` 处理，并在取得 `P-66` 定档的权威映射前不放开。
**不选**：「先把它复制到六处，反正至少有 404 兜底」。理由：那样会把「一处已被证伪的推断」升级为「六处一致的行为」，一旦沿用，错误面扩大到整个商品域，且因为处处一致而更难被发现。**取证结论比原假设更严**：该拼接不会触发 `400`（裸十进制被 `BusinessNo.java:70` 接受），而是静默查到别的主体或落 `3006 无信用分`——比现状的 `504` 更难排查，故不存在「至少有 404 兜底」这条退路。
**落地形态**：映射规则以**具名常量/开关**集中声明，默认关闭；`P-66` 定档后只改一处即放开，并有单测锁定换算值（与 `fix-merchant-login-landing` 里「期望值写死字面量」的做法同源）。
**取舍**：这会让 P-11 在 C 阶段结束后仍可能是「无信用分」而不是「有真实分数」——但页面从 `504` 恢复为可用，且缺陷从「静默算错」变成「显式无分」，这是本阶段能诚实地达到的上限。

### D6 · B 阶段只改勾选，不改实现

**选**：B 阶段允许的写域仅限 `tasks.md` 的复选框与紧随其后的证据行；任何需要改代码才能变绿的红项，一律登记为新的待办而不是当场修。
**不选**：顺手修。理由：B 的目的是「让台账说真话」，混入修复会让「哪些红在 A 之前就存在」这个基线事实永久丢失。

## Risks / Trade-offs

- **[A 阶段提交被门禁拦可卡住整个变更]** → 逐组提交、逐组跑对应门禁；某组被拦时先单独立住该组并记录原因，其余组照常推进，不让 A 变成全有全无。
- **[158 项里混入不该入库的内容]** → 提交前逐组 `git diff --cached --stat` 人工过一遍；确认 `resume/` 与 `*/.pytest_cache`、`.env.local`、`.tmp/` 均不在暂存区（前三者已有 gitignore 规则）。
- **[D4 把 400 降级后，真实缺陷被日志吞掉]** → 见 D4 缓解；另在 `pending.md` 保留 P-65 行并注明「降级 ≠ 修好」。
- **[D5 让秒杀页长期显示「无信用分」，被误读为已修复]** → 台账 BUG-022 的状态写「降级为无信用分（fail-closed），权威映射待 P-66 定档」，不写「已修复」。
- **[B 阶段的「假红」判断可能出错]** → 判据固定为「产物存在 + 可复跑的只读命令 exit 0」；两者缺一即不勾。本变更已实测 `node perf/scripts/verify-plan.mjs` → `OK 421 passed, 0 failed`（exit 0），可作为范例。
- **[A 阶段把 842 个小程序用例的绿建立在未提交状态上]** → A1 提交后必须在干净树上复跑一次，不得沿用工作区里的历史结论。

## Migration Plan

无数据迁移、无契约变更、无部署顺序要求。回滚按阶段独立：A 的提交可用 `git revert` 单组撤销；B 只动 `tasks.md`；C 的代码改动可用开关（D5）关掉而无需回退代码。

## Open Questions

1. **PROD 如何权威地取得 CRED 主体号** —— 三条候选：① CRED 提供 `account_id → merchant_id` 只读反查（需契约升版）；② PROD 在 `supplier_binding` 增列 `cred_subject_id` 由登记方写入；③ 商户入驻时 PROD 缓存入驻返回值。**待定**，登记为新的 `P-66`，本变更不预设答案。
2. `SUPPLIER` 主体类型（`credit_score.subject_type = SUPPLIER`）是否才应该是 PROD 的取值类型 —— 现有代码一律取 `m_`（商户类型），但商品归属的是**供应商**。若走 `SUPPLIER`，主体号是无前缀的十进制，`s_0001` 的位数形态反而更接近它。需 CRED 确认。并入 `P-66`。
3. B 阶段复跑到的红项若涉及 `services/*`，是否允许在本变更内修 —— 当前按 D6 视为 out of scope；若实际红项阻断 A 的提交，需要在执行时回到本条重新裁决。
4. **`"m_" + accountId` 是否等价于 CRED 主体号 —— 已取证，判「不等价」**（任务 3.1，取证记录见 `.tmp/fanout/close-backlog-and-fix-cred-subject-id/g3-cred-mapping.md`）。证据：`m_` 前缀在 `BusinessNo.java:22` 与 `merchant.merchant_id` 显式绑定（`BusinessNoTest.java:25` 单测锁死该口径），而 `merchant_id` 是入驻时 `infra-idgen` 发的雪花号（`er.md:230`）、`account_id` 只是并列的 `uk_account` 唯一键（`er.md:278`、`V1__cred_schema.sql:38-39`）；入驻流程里两个值各自独立产生（`MerchantOnboardService.java:90,103`），CRED 自己读「我的信用分」也要先 `selectByAccountId` 再取 `merchantId`（`MerchantMapper.java:63`、`ScoreMineService.java:63-67`）。**实测反例**：本机种子同一行 `merchant_id=90001` / `account_id=1002`（`.tmp/mp-audit/seed-cred.sql:2`），CRED 真实返回 `merchantId=m_90001`（`.tmp/m90001.json`），而拼接得到 `m_1002`。**故 D5 取值定为 `false`（fail-closed）且本变更内不设放开分支**：该拼接不会触发 `400`（裸十进制被 `BusinessNo.java:70` 接受），而是静默查错主体或落到 `3006 无信用分`，比现状的 `504` 更难排查。本条只判定「拼接规则不等价」，**不改变第 1 条**——权威映射方案（三条候选）仍待 `P-66` 定档，本变更不预设答案。
