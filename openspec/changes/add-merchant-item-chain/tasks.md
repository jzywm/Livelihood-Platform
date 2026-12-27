# Tasks

本清单对应 change `add-merchant-item-chain`，需求正文见 [PRD 35](../../../docs/requirements/35-商户商品链路与两个审核端需求.md)，技术取舍见 [design.md](design.md)，验收判据见 `specs/*/spec.md` 与 PRD 35 §5（AC-01…AC-34）。

执行边界（每条任务都受其约束）：只做本 change 范围内的事；不改 8.1 / 8.3 / 4.2 的既有证据与口径；不 commit；不自行把任何任务勾成已完成——证据齐全、经核验后才勾。

## 1. 演示数据前置

- [x] 1.1 编写幂等数据前置脚本：补 `prod.supplier_binding (1002, s_0001, ACTIVE)` 一行、新增 `acc.account 1005`（角色 `MERCHANT`、实名 `REALNAMED`，实名字段 `real_name` / `id_no` 密文按 1002 行同构复制；本库 `acc.account` 无 `password` / `password_hash` 列，不新增此类字段、不写明文口令；`mobile` / `mobile_hash` 为 1005 独立生成）；脚本连跑两次，第二次必须零变更。验证：两次执行输出前后行数与变更行数（第二次 0），并附脚本路径与两次运行日志。
- [x] 1.2 在宿主库落地 1.1 并取实测快照。验证：查询输出证明 `supplier_binding` 存在 `(1002, s_0001, ACTIVE)`、`acc.account` 存在 `1005`，且既有 4 行绑定、8 行 `cred.merchant` 数量与内容不变（前后各一次查询结果贴入证据）。
- [x] 1.3 验证 1005 能走通 PC 登录（现有手机号 + 图形验证码登录链，不改鉴权、不关验证码、不使用免验证码入口）。验证：PC 登录请求链日志（`/acc/captcha`、verify、login、`/acc/me`）全部 200 且落 `1005`；若登录链路因账号字段缺失失败，记录阻断与缺失字段，不自行改业务代码。

## 2. 契约与文档先行

- [x] 2.1 `services/cred/docs/openapi.yaml`：`/cred/merchants/audit` 增加可选查询参数 `auditStatus`（枚举 `PENDING/APPROVED/REJECTED`）、响应条目补 `auditStatus` / `licenseNo`（脱敏）/`legalPerson`（脱敏）/`submittedAt` 四个非必填字段；新增 `POST /cred/merchants/{merchantId}/review`（请求 `action` 必填、`reason` 驳回必填，响应含 `merchantId` / `auditStatus` / `reviewedAt`）。验证：`npx --no-install openspec validate add-merchant-item-chain --strict` 为 valid，且 openapi 可被既有加载器解析（贴命令与输出）。
- [x] 2.2 `services/prod/docs/openapi.yaml`：新增 `GET /prod/suppliers/mine`（200 返回 `supplierId`，无有效绑定 `403 + 2002`）与 `GET /prod/items/review`（分页 `page` / `pageSize`，只回 `REVIEWING`，条目含 `itemId` / `name` / `category` / `price` / `unit` / `createdAt`）。验证：同 2.1 的校验命令输出，并贴两条 path 的行号。
- [x] 2.3 同步服务文档说明：`services/cred/docs/er.md` 注明 `merchant.audit_status` 是核验状态、与 `certificate.cert_status` 分属两域、`idx_audit (audit_status, created_at)` 支撑按状态分页；`services/cred/docs/README.md` 与 `services/prod/docs/README.md` 的接口数/清单按新增 operation 同步。验证：`node scripts/check-doc-consistency.mjs` 输出 `PASS` 且 `FAIL 0`。

## 3. cred 服务实现（证照核验）

- [ ] 3.1 `MerchantMapper` 新增按 `audit_status` 的分页查询与同条件计数（`WHERE audit_status = #{auditStatus}`、`ORDER BY created_at ASC, merchant_id ASC`），`MerchantDao` 转发；不新增表、不改既有 SQL。验证：新增 DAO/Mapper 测试在真实 MariaDB 上执行，断言行数、分页边界与 `created_at` 排序；贴 surefire 统计。
- [ ] 3.2 `MerchantAuditService` 支持 `auditStatus`：缺省时走原 `merchant_archive` 路径且结果与改动前逐条一致；有值时走 3.1 查询，`license_no` / `legal_person` 解密后经 `MaskingPolicy.maskCredentialNo` / `maskName` 输出；`MerchantAuditItemResult` 补 4 字段（另一路径缺该 4 字段时按 `null` 返回）。验证：单测覆盖两路径与 4 字段，既有 audit 相关测试全部通过；新增代码覆盖率 ≥80%（贴 Jacoco 统计）。
- [ ] 3.3 `MerchantController` 透传 `auditStatus`；非法枚举值走既有 `1003` 语义，不新增错误码。验证：Controller 测试断言 `200`（合法值）与 `1003`（非法值）两例，并贴一次手工 curl 的响应体。
- [ ] 3.4 新增 `POST /cred/merchants/{merchantId}/review`：复用 `MerchantDao.updateAuditStatus` 条件更新（期望状态 `PENDING`），`APPROVE → APPROVED`、`REJECT → REJECTED`；`reason` 缺失或超 255 → `1002`；非 `PENDING`（含已审、不存在之外的已变更行）→ `3007`；`merchantId` 不存在 → `3006`；不新增枚举值。验证：单测覆盖 5 条分支（通过 / 驳回 / 缺 reason / 非 PENDING / 不存在），并贴并发两请求仅一次生效的用例输出。

## 4. prod 服务实现（供应商与商品审核读接口）

- [ ] 4.1 新增 `GET /prod/suppliers/mine`：直接复用 `SupplierBindingResolver.resolve(accountId)`，`ACTIVE` 返回 `200` + `supplierId`，无行或 `DISABLED` 返回 `403 + 2002`；不提供任何写 operation。验证：单测三例（ACTIVE / 无行 / DISABLED），并贴一次手工请求与响应。
- [ ] 4.2 新增 `GET /prod/items/review`：只返回 `status = REVIEWING` 的商品，分页参数沿用既有归一规则，按 `created_at` 升序；handler 必须声明在 `/{itemId}` 之前并加注释说明字面量优先。验证：单测断言列表只含 `REVIEWING`、分页边界正确，并含一条「`GET /prod/items/review` 不落到详情处理」的断言；既有 `GET /prod/items/{itemId}` 测试仍通过。

## 5. 小程序商品列表

- [ ] 5.1 新增页面 `apps/miniprogram/src/pages/item/list.vue`、`pages.json` 条目与路径常量 `PAGE_PATHS.itemList`（现全仓无该常量，必须新建）。验证：`pnpm --filter @minsheng/miniprogram build:mp-weixin` 退出码 0，且构建产物中存在该页面；贴构建输出与产物路径。
- [ ] 5.2 实现列表行为：`GET /prod/items/recommended?page=&pageSize=10&category=`，卡片展示 `name` / `price`（起售价字符串原样） / `unit` / `creditScore` / `supplierName`；触底加载不重复，切换品类重置页码，`traceComplete` 恒 `false` 时一律显示「溯源暂不可用」，空列表显示「该品类暂无商品」。验证：既有小程序测试入口下的用例覆盖「首屏十条」「追加不重复」「切品类重置」「溯源不可用」「空态」五点，贴测试统计。
- [ ] 5.3 首页入口可点：`quick-entries.ts` 的 `itemDetail` 改 `available:true` + `path: PAGE_PATHS.itemList` + `unavailableNote:null`，同步 `HomeBoard.vue` 文案与 `router/reachability.spec.ts` 的 P-10 例外（14 页改 15 页）。验证：可达性用例通过，并贴从首页点入列表页、再进详情的实际跳转记录（含 `itemId`）。

## 6. PC 商户入驻页

- [ ] 6.1 新增 `apps/pc/src/pages/ManageOnboardPage.tsx` 并为注册表 M-02（`/manage/onboard`、`scope:'manage'`、`milestone:'M1'`）补 `delivery:'in-scope'` 与页面组件映射（两件必须齐）。验证：路由/注册表测试断言 M-02 同时具备组件与 `delivery`，且直达 `/manage/onboard` 渲染该页而非占位；贴测试统计。
- [ ] 6.2 表单字段严格按 `MerchantOnboardRequest`：`licenseNo`、`licenseImageKey`（只读回填）、`legalPerson`、`scope`（≤2000）、`category`（下拉农资/食材）、`permitImageKey`（可选）；不得出现商户名称、手机号、联系方式。验证：组件测试断言字段集合与必填校验（缺任一必填不可提交），并断言不存在名称/手机号输入框。
- [ ] 6.3 证照上传三步回流：`POST /aicore/ocr/uploads {docType}` → 200 取 `{imageKey, uploadUrl}` → 直传 → `imageKey` 原样回填且不可手改。验证：走 W154 mock 通道完成一次上传的实际请求日志（uploads 200、直传成功、提交体中的 `imageKey` 与返回一致）；报告中必须写明「mock 通道、真实 OSS 未接入（F4/G-1 仍开）、识别值为 mock 哈希模拟值」。
- [ ] 6.4 提交与结果态：`POST /cred/merchant` 带 `Idempotency-Key`，成功展示 `merchantId` + 「待核验（PENDING）」+ 「去上架商品」跳 `/manage/products`；错误映射 `1002` 指到字段、`3001`、`3003`、`3008` 四条各有对应文案。验证：单测覆盖四条错误映射与成功态，并贴一次成功提交的响应体。

## 7. PC 商品上架表单

- [ ] 7.1 `ManageProductsPage.tsx` 顶部新增「上架商品」主按钮与上架抽屉（复用现有抽屉风格），字段按 `ItemCreateRequest` 九项：`supplierId`（由 `GET /prod/suppliers/mine` 带出、只读、未绑定时禁用提交）、`category`、`batchId`、`name`、`spec`、`price`、`unit`、`imageKeys`、`reportKeys`；空态文案改为「完成商品上架后，可在此按状态筛选、查看规格与批量下架」并带直达按钮。验证：组件测试断言九字段、`supplierId` 只读、未绑定时提交按钮禁用；贴测试统计。
- [ ] 7.2 提交与结果态：`POST /prod/items` 带 `Idempotency-Key`，成功返回 `{itemId, status:'REVIEWING'}` 后关闭表单、刷新列表并切到「待审核」；错误映射 `1002` / `3003`「检测报告已过期，请更换」 / `2002`「当前账号未绑定供应商」 / `3005`「供应商资质未就绪」；批号与价格前端校验与契约正则一致。验证：单测覆盖四条错误映射、成功刷新与两条正则校验；贴一次真实提交的响应体。

## 8. 两个监管审核页

- [ ] 8.1 新增 `apps/pc/src/pages/SuperviseCertReviewPage.tsx` 并为注册表 R-03（`/supervise/archives/review`）补 `delivery:'in-scope'` 与组件映射；列表数据源 `GET /cred/merchants/audit?auditStatus=PENDING`，列 `merchantId` / `licenseNo`（脱敏） / `legalPerson`（脱敏） / `category` / 提交时间，复用 `CertStatusBadge`。验证：路由测试断言 R-03 两件齐；组件测试断言五列渲染且执照号与法人姓名均为脱敏形态（不出现明文）。
- [ ] 8.2 证照通过/驳回动作：通过 `POST /cred/merchants/{merchantId}/review {action:'APPROVE'}`、驳回 `{action:'REJECT', reason}`（必填 ≤255，前端拦截）；成功后行移除或标灰；`3007` / `3006` / `2002` 三类错误各有提示。验证：单测覆盖通过、驳回、理由为空被拦截、`3007` → 提示刷新列表四条。
- [ ] 8.3 新增 `SuperviseItemReviewPage.tsx`，注册表新增 `R-23`（`path:'/supervise/items/review'`、`scope:'supervise'`、`delivery:'in-scope'`、挂「监管」组导航，顺序与 R-02 同级）；列表数据源 `GET /prod/items/review`，列 `itemId` / `name` / `category` / `price` / `unit` / `createdAt`，空态「暂无待审核商品」。验证：路由测试断言 `R-23` 唯一且两件齐；组件测试断言六列与空态文案。
- [ ] 8.4 商品审核动作与越权：行内「通过」`{action:'APPROVE'}` → `LISTED`、「驳回」必填理由 ≤255 `{action:'REJECT', reason}` → `DRAFT`；理由空或超长前端拦截（服务端仍应 `1002`）；仅 `X-User-Role: REGULATOR` 可操作，越权返回 `403 + 2002` 且页面不渲染入口。验证：单测覆盖通过/驳回/理由校验/越权不渲染入口四条；贴一次越权请求的服务端响应。

## 9. 集成走查与证据

- [ ] 9.1 两端走查：小程序（开发者工具 + automator）与 PC 各走一遍「列表 → 详情 → 入驻 → 上架 → 两个审核页 → 审核动作」。验证：新建证据目录（含请求日志、截图清单、`SHA256SUMS`），逐项给出结论；任一未走通的项如实记阻断，不写「通过」。
- [ ] 9.2 产出 AC 判定表：PRD 35 §5 的 AC-01…AC-34 逐条给出「通过 / 不通过 / 不适用（仅 AC-14 允许）」与对应证据路径或行号；`AC-33` 的哈希清单须可用 node `crypto` 复算并标注「未经人工目视核对」。验证：判定表落盘，抽查 3 条按所给路径能复算出同一结论。
- [ ] 9.3 收口校验：`npx --no-install openspec validate --all --strict` 与 `node scripts/check-doc-consistency.mjs` 各跑一次并贴原始输出与退出码，两条命令均须为通过。验证：两条输出与 `EXIT` 值贴入证据目录。

## Workflow follow-up

- 全部任务完成、AC 判定表齐备后，由产品经理汇总交验收官复核，不由执行者自行判定通过。
- 用户确认交付后再执行 `openspec archive`；本清单不预设归档动作。

## 口径记录（产品经理判定）

- 批次 1（1.1–1.3）判定通过，证据 `docs/qa/merchant-item-chain-20261221/01-data/`（`REPORT.md`、`SHA256SUMS.txt` 46 项由产品经理用 node `crypto` 独立复算 46/46 一致、`secret-scan.json` 45 文件 `hitsCount=0`、`target-assertions.tsv` 5 项 actual=expected、`login-chain.log` 4 个请求 4/23/40/61 行均 200 落 `acc_1005`）。判定时宿主库实测 `acc.account=4`（含 1005 MERCHANT/REALNAMED/ACTIVE）、`prod.supplier_binding=5`、`cred.merchant=8`。
- 口径 A（无口令字段）：`acc.account` 实测 11 列、无 `password` / `password_hash`，1002 行同样无口令可复制。1.1 原措辞「密码哈希按 1002 同构复制」与本库表结构不符，属任务文字问题，已按上表改为实名字段同构复制；**不接受**为满足措辞新增口令列或伪造哈希。登录方式为手机号 + 图形验证码，非口令登录。
- 口径 B（未用 demo-login）：1.3 走的是 `/acc/captcha` → verify → login → `/acc/me` 四步真实验证码链，`test-answer` 调用 0 次、`/acc/auth/demo-login` 未调用，符合「不关验证码」口径；免验证码入口如需单独验证应另开任务，不计入 1.3。

- 批次 2（2.1–2.3）判定通过，证据 `docs/qa/merchant-item-chain-20261221/02-contracts/`。产品经理独立核验：5 个授权文件 sha256 与 `hashes-after.txt` 逐一致（cred openapi `b0b2299…`、prod openapi `d4b0ed0…`、cred er.md `530faaf…`、cred README `0362222…`、prod README `2259a51…`）；`npx --no-install openspec validate --all --strict` 34 passed / 0 failed、`node scripts/check-doc-consistency.mjs` PASS 19 / FAIL 0 / SKIP 3；`check-contract-drift --report` 复现 PASS 6 / FAIL 2 / SKIP 1，三条 MISSING 与回执一致；行号抽查一致（cred openapi review L190、auditStatus 参数 L156、四字段 L836/838/842/846、AuditStatus L683；prod items/review L226、suppliers/mine L481、schema L985/1015/1025）；两份契约新接口均写「本批仅落文档与契约，服务端实现属后续批次」，无「已实现/可调用」表述；tasks 勾选前 13,803B / sha16 `9f394b4bbc2e49f5` / 3 已勾 25 未勾，`git status --porcelain` 262 行、HEAD `97898e38` 未变。
- 口径 C（枚举三值）：`merchant.audit_status` 取 `PENDING/APPROVED/REJECTED` 三值（`services/cred/docs/openapi.yaml:687` 的 `AuditStatus`），`EXPIRED` 只属 `certificate.audit_status`（同文件 L688 已注明；L1179 的 `[PENDING, APPROVED, REJECTED, EXPIRED]` 是证照审核状态枚举，不是本枚举）。PRD 35 §4.6 R6-4（L236）写四值属文字缺陷，待用户确认后做最小修订；本期不改已签字 PRD、也不给 `merchant.audit_status` 扩 `EXPIRED`。
- 口径 D（非法枚举错误码）：`GET /cred/merchants/audit` 的非法 `auditStatus` 一律返回 `1003`，沿用同端点既有 `certStatus` 口径（`services/cred/src/main/java/com/msz/cred/application/merchant/MerchantAuditService.java:63`），不新增错误码；PRD 35 L236 写的 `1002` 同属文字缺陷，与口径 C 一并待修订。批次 3 的实现与单测按 1003 断言，执行者不得自选 1002。
- 口径 E（契约漂移）：`services/*/docs/openapi.apifox.json` 属自动生成、禁止手改（`docs/standards/07-目录结构与命名约定.md:32`），而文档所述生成器 `.dsh/regen-apifox.cjs` 本仓库实测缺失（`find` 0 命中；仅 `AI_DEV_LOG/2026-11-21.md:243`、`BASELINE.md:200` 留有历史用法）；`docs/standards/08-开发规范与门禁.md:118` 的 P-09 已把 drift 以 `--report` 接入 CI。故接受当前 `PASS 6 / FAIL 2 / SKIP 1` 并在本记录留痕：另开轻量任务恢复 `.dsh/regen-apifox.cjs`、重导出 8 份产物（含 cred/prod 新增 3 个 operation）后再把 drift 切成阻断；不以手改产物代替。
- 口径 F（证据封条破损，须重封）：`secret-scan.json` 与 `secret-scan.log` 的 mtime 为 `2026-12-21T12:04:23.748Z`，晚于 `SHA256SUMS.txt`（`11:57:44.515Z`）与 `SHA256SUMS.verify.log`（`11:57:45.110Z`）6 分 39 秒；`secret-scan.json` 现哈希 `69715ae…` ≠ 清单 `0efd5fd…`（仅 `generatedAt` 时间戳变化，`filesScanned=23`、`hitsCount=0` 未变）。本次判定不受影响（交付物事实由产品经理直接核验，且 `hashes-after.txt` 在清单内哈希一致），但 W166 收尾必须重封：重跑目录内 `tools/make-sha256sums.mjs` 与 `tools/verify-sha256sums.mjs`，在 `REPORT.md` 记一行重封时间与原因，重封后交产品经理复算；若重封暴露其它不一致，2.1–2.3 的勾选即撤回。
