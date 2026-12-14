# Proposal

## Why

项目主体功能已交付（9 个服务、小程序 14 页、PC 18 页，33 个变更归档、21 份主规格），但仓库停在「做完了却没收口」的状态：一个已完成变更的实现整体滞留在工作区（158 项未提交、109 个文件、4093 行新增），六个在途变更的勾选与真实产物脱节，而唯一还能推进覆盖率的后端缺陷 P-65 至今没有变更承接。这三件事互为前提——不在干净工作区上跑门禁，就分不清哪些红是新的；不把假红清掉，台账就一直在说假话；不修 P-65，小程序秒杀页（P-11）就永远停在「部分验证」。

## What Changes

本变更按 **A → B → C 三个有序阶段**推进，每阶段有独立判据，前阶段未达标不进下一阶段。

- **A 落盘**：把工作区 158 项按归属拆成分组提交（`fix(miniprogram)` / `feat(prod,aicore)` / `docs(tech)` / `chore(qa)`），走 `commit-check` 门禁后入库，直到 `git status --porcelain` 为空。本阶段**只做提交与验证，不新增代码**。
- **B 清红**：用干净工作区复跑全量门禁，把「产物已存在但勾选没回填」的假红改正（`add-load-test-harness` 的 4.x/5.3 等 7 项），并补齐 `align-delivery-docs-and-add-distance` 的 5.1 全量门禁；**不勾**任何未取得证据的项。
- **C 修 P-65**：PROD 把「供应商号 → CRED 主体号」的解析收敛为**唯一解析点**，六个调用面（商品详情、选品广场、供应商档案、决策辅助、秒杀列表、秒杀详情）全部走它；解析不出权威主体时**按「无信用分」降级**（`creditScore=0` / `trusted=false` + WARN），不再把 `s_` 号直送 CRED 换回 `400` 折成 `504 + 5002`。**关键前提**：现有唯一那处映射（`s_N` → `m_` + 账户号）的拼接规则**未被证明**等于 CRED 的 `merchant_id`（CRED 的商户号是入驻时发的雪花号，账户号只是它的唯一键），故 C 阶段 MUST 先取证；取不到证据时按 `未解析` fail-closed，并把真实映射登记为新的待定口径。
- **不改契约**：CRED、PROD 的 `openapi.yaml` 均不动；`main spec` 的 `prod-service` 只改「出向依赖」一条需求的语义边界。
- **明确不做**：不碰压测实跑（`add-peak-hour-simulation` 的 23 项）、不补真机证据（BUG-018）、不在本变更做微信工具内点验。

## Capabilities

### New Capabilities

无。本变更不引入新能力，A/B 两阶段不改变任何系统行为。

### Modified Capabilities

- `prod-service`: 「出向依赖」需求增加信用分主体解析的单一落点与解析失败的降级语义——MUST NOT 把供应商号直接当信用主体号送 CRED，MUST NOT 因主体无法解析返回 `504 + 5002`，MUST 在同一解析点产出「已解析 / 未解析 / 无档案」三态并据此决定是否组装信用于响应。

## Impact

- **代码**：`services/prod`（`infrastructure/client/CredClient.java`、`application/port/CreditReadPort.java`、六个调用面 `ItemDetailQuery` / `MarketSearchQuery` / `SupplierProfileQuery` / `AssistQuery` / `SeckillActivityQuery`、`application/support/CreditScores.java`、`repository/SupplierBindingMapper.java`）；`apps/miniprogram` 与 `apps/pc` 的秒杀页仅随接口行为受益，不改端侧代码。
- **提交面**：工作区 158 项（小程序五六十个文件、PROD 新增 SKU/评价聚合类、AICORE OCR upload/adopt、九份 `tech.md`、两条新脚本、`docs/qa` 两份台账）。
- **文档与口径**：`docs/联调口径/pending.md` 的 P-65 状态与依据、`docs/qa/MP-缺陷台账.md` 的 BUG-022 状态、`apps/miniprogram/docs/04-逐页点验清单.md` 的 P-11 结论、`BASELINE.md` 新增本变更小节。
- **门禁**：`pnpm lint` / `pnpm typecheck` / `pnpm test` / `mvn -q -B -pl services/prod -am test` / `openspec validate --all --strict` / 六条 `scripts/check-*.mjs`。
- **不变的部分**：无数据库迁移（C 阶段不动 schema）、无新增 operation、无网关改动、`P-50` 已落地的出向身份头转发不复用为「顺手也改 subjectId」的理由——两者是不同缺口，分别登记。
- **遗留给其他变更**：本机压测实跑（`add-load-test-harness` 6.x / `add-peak-hour-simulation` 全部）、真机安全区（BUG-018）、微信工具内 8 项人工点验；以及 P-65 真正的权威映射方案（见 design「开放问题」）。
