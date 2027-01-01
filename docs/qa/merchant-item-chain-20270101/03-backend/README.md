# add-merchant-item-chain 后端实施证据（cred 3.1–3.4、prod 4.1–4.2）

- 日期：2027-01-01（Asia/Shanghai）
- 仓库：C:\soft\progrom\Livelihood-Platform（分支 main）
- 实施范围：services/cred、services/prod 的后端代码与单元测试；未改 seed、未改契约/`services/*/docs/openapi.yaml`、未改 er.md、未改 tasks.md、未 commit/push。
- 本目录只记录命令原始输出与数字，不作「通过/已验收」结论。

## 1. 实际执行的命令与结果

| # | 命令 | 退出码 | 原始输出/摘要 | 文件 |
|---|---|---|---|---|
| 1 | `mvn -f pom.xml -pl services/prod -am test-compile -o -q` | 0 | 无输出（编译成功） | — |
| 2 | `mvn -f pom.xml -pl services/prod test -o` | 0 | `Tests run: 485, Failures: 0, Errors: 0, Skipped: 9`，`BUILD SUCCESS` | `prod-mvn-test.log` |
| 3 | `mvn -f pom.xml -pl services/cred test -o` | 0 | `Tests run: 496, Failures: 0, Errors: 0, Skipped: 3`，`BUILD SUCCESS` | `cred-mvn-test.log` |
| 4 | `npx openspec validate --all --strict` | 0 | `Totals: 36 passed, 0 failed (36 items)` | `openspec-validate.log` |
| 5 | `node scripts/check-doc-consistency.mjs` | 0 | `PASS 19 / FAIL 0 / SKIP 3`，输出「无差异。」 | `doc-consistency.log` |

说明：
- 先执行过 `mvn -f pom.xml -pl services/cred -am test -o`，退出码 1：卡在 `services/_common` 的
  `com.msz.common.idgen.JdbcSegmentSourceTest.startEmbeddedMariaDbAndApplyClasspathDdl:54`，输出
  `ERROR: Cannot write to mysqld's stdin` / `FATAL ERROR: database creation failed` /
  `ManagedProcess An error occurred while installing the database`（_common 77 个测试、1 个 error；cred 未执行）。
  因此编译用 `-am test-compile`，测试用 `-pl services/cred test -o`。该失败是嵌入式 MariaDB 环境问题，未改 _common。
- prod 首次完整跑得到 `Tests run: 485, Failures: 1`：`ItemReviewTaskTest.supplierAccountWithReviewerRoleIsForbidden`
  把「仅 DISABLED 绑定」的账号也期望成 403；按 `SupplierBindingResolver` 既有口径 DISABLED 视同未绑定，
  与 `ItemReviewFlow.requirePlatformReviewer` 一致（只排除 ACTIVE 绑定）。修改该测试期望后重跑，最终结果为上表 #2。

## 2. 测试统计与跳过项

- cred：496 条，0 失败/0 错误/3 跳过。
  - `MerchantReviewServiceTest`：9 条（新建，含并发第二次 3007）。
  - `MerchantDaoTest.auditStatusReadsForwardToMapperInAutoCommitSessions`：1 条（新增）。
  - `MerchantAuditServiceTest` 新增 5 个测试方法（覆盖两路径与四字段）。
  - `MerchantControllerTest` 新增 auditStatus 透传/非法枚举、review 接口等 8 个测试方法。
  - `CredApiContractTest` 仅同步契约计数常量：前端 operation 15、总 operation 17（契约文件本身未改）。
  - 跳过 3：`RedBlackRefreshMysqlProbeTest` 1、`RedisIdempotencyStoreIntegrationTest` 1、`CredRepositoryMysqlTest` 1。
- prod：485 条，0 失败/0 错误/9 跳过。
  - `ItemReviewTaskTest`：7 条（新建）。
  - `SupplierMineTest`：5 条（新建）。
  - 跳过 9：`SupplierAccountMysqlTest` 4、`StubClientTest` 4、`MigrationMysqlTest` 1。
- 运行环境没有可用的真实 MariaDB/Redis，MySQL 集成测试均处于 skipped；本目录没有真实 HTTP/curl 探针输出。

## 3. Jacoco（整类口径，不是本次新增代码的 diff 覆盖率）

命令运行后已生成 `services/prod/target/site/jacoco/jacoco.csv` 与
`services/cred/target/site/jacoco/jacoco.csv`。摘录见 `jacoco-prod-changed.csv`、`jacoco-cred-changed.csv`。

| 模块 | 类 | 行覆盖（covered/total） | 方法覆盖（covered/total） | 分支覆盖（covered/total） |
|---|---|---|---|---|
| prod | `ItemReviewTaskQuery` | 28/28 | 4/4 | 8/8 |
| prod | `SupplierMineQuery` | 6/6 | 3/3 | 0/0 |
| prod | `ItemReviewTaskViewMapper` | 8/8 | 2/2 | 1/2 |
| prod | `ItemReadController` | 27/27 | 6/6 | 1/2 |
| prod | `SupplierController` | 16/16 | 3/3 | 2/4 |
| cred | `MerchantReviewService` | 24/24 | 3/3 | 20/20 |
| cred | `MerchantAuditService` | 82/82 | 11/11 | 31/32 |
| cred | `MerchantDao` | 49/49 | 10/10 | 3/4 |
| cred | `MerchantController` | 89/90 | 20/20 | 4/8 |

未单独计算「本次新增/改动行」的覆盖率增量，只有上述整类数字。

## 4. 改动文件与定位

### 任务 3.1–3.4（cred）

| 文件 | 说明与行号 |
|---|---|
| `services/cred/src/main/java/com/msz/cred/repository/MerchantMapper.java` | `selectByAuditStatus` L113、`countByAuditStatus` L119（`WHERE audit_status = #{auditStatus} ORDER BY created_at ASC, merchant_id ASC`；4 个加密字段 TypeHandler） |
| `services/cred/src/main/java/com/msz/cred/repository/MerchantDao.java` | `selectByAuditStatus` L95、`countByAuditStatus` L103（自动提交只读 session，不 commit） |
| `services/cred/src/main/java/com/msz/cred/application/merchant/MerchantAuditService.java` | `audit` L83、`parseAuditStatus` L162、两条 `toItem` L176/L198（auditStatus 缺省走原 `merchant_archive` 路径；有值走新查询，从档案补齐 certStatus/creditScore/anomalyTags/updatedAt；`EXPIRED`/非法 → 1003） |
| `services/cred/src/main/java/com/msz/cred/pojo/bo/MerchantAuditItemResult.java` | L19，补 `auditStatus/licenseNo/legalPerson/submittedAt` 四字段 |
| `services/cred/src/main/java/com/msz/cred/pojo/vo/MerchantAuditItemView.java` | L19，同四字段 |
| `services/cred/src/main/java/com/msz/cred/application/merchant/MerchantReviewService.java` | `review` L53（仅 PENDING 条件更新；APPROVE→APPROVED/REJECT→REJECTED；reason 校验不落库；不存在 3006、非 PENDING 3007、参数 1002） |
| `services/cred/src/main/java/com/msz/cred/pojo/dto/MerchantReviewRequest.java` | L9 |
| `services/cred/src/main/java/com/msz/cred/pojo/bo/MerchantReviewResult.java` | L12 |
| `services/cred/src/main/java/com/msz/cred/pojo/vo/MerchantReviewView.java` | L12 |
| `services/cred/src/main/java/com/msz/cred/controller/MerchantController.java` | L91/L101 构造注入 `MerchantReviewService`；`audit` L149–L155 透传 `auditStatus`；`review` L171–L179（`CredRequests.requireRegulator`）；视图映射 L262 |

### 任务 4.1–4.2（prod）

| 文件 | 说明与行号 |
|---|---|
| `services/prod/src/main/java/com/msz/prod/repository/ItemMapper.java` | `selectReviewing` L83（固定 REVIEWING，`ORDER BY created_at ASC, item_id ASC`）、`countReviewing` L88 |
| `services/prod/src/main/java/com/msz/prod/application/review/ItemReviewTaskQuery.java` | `list` L56、角色/供应商排除 `requirePlatformReviewer` L71 |
| `services/prod/src/main/java/com/msz/prod/pojo/bo/ItemReviewTaskItem.java` | L11 |
| `services/prod/src/main/java/com/msz/prod/pojo/bo/ItemReviewTaskPage.java` | L10 |
| `services/prod/src/main/java/com/msz/prod/pojo/vo/ItemReviewTaskItemView.java` | L12 |
| `services/prod/src/main/java/com/msz/prod/controller/support/ItemReviewTaskViewMapper.java` | `toViews` L18、`toView` L23（价格两位小数、createdAt ISO-8601） |
| `services/prod/src/main/java/com/msz/prod/controller/ItemReadController.java` | `@GetMapping("/review")` L132、`reviewTasks` L133（声明在 `/{itemId}` 之前并含 D11 注释） |
| `services/prod/src/main/java/com/msz/prod/application/supplier/SupplierMineQuery.java` | `load` L34（复用 `SupplierBindingResolver.resolve`，仅 ACTIVE） |
| `services/prod/src/main/java/com/msz/prod/pojo/bo/SupplierMineBinding.java` | L10 |
| `services/prod/src/main/java/com/msz/prod/pojo/vo/SupplierMineView.java` | L11 |
| `services/prod/src/main/java/com/msz/prod/controller/SupplierController.java` | `@GetMapping("/mine")` L55、`mine` L56（声明在 `/{supplierId}` 之前） |

### 测试文件

cred：
- `services/cred/src/test/java/com/msz/cred/application/merchant/MerchantReviewServiceTest.java`（L34 类、9 个测试）
- `services/cred/src/test/java/com/msz/cred/repository/MerchantDaoTest.java`（L176 新增）
- `services/cred/src/test/java/com/msz/cred/application/merchant/MerchantAuditServiceTest.java`（新增 5 个）
- `services/cred/src/test/java/com/msz/cred/controller/MerchantControllerTest.java`（新增 8 个，L250 起 auditStatus/review）
- `services/cred/src/test/java/com/msz/cred/contract/CredApiContractTest.java`（L67/L71 常量 15/17）
- `services/cred/src/test/java/com/msz/cred/security/MaskingAndAuthorizationRegressionTest.java`（构造第 9 参）

prod：
- `services/prod/src/test/java/com/msz/prod/controller/ItemReviewTaskTest.java`（L27，7 个）
- `services/prod/src/test/java/com/msz/prod/controller/SupplierMineTest.java`（L25，5 个）
- 装配同步：`support/ReadFixture.java`（新增 `itemReviewTasks()`/`supplierMine()`）、`support/FakeItemMapper.java`（新增 `selectReviewing`/`countReviewing`）、`controller/ItemDetailTest.java`、`MarketSearchTest.java`、`MyItemTest.java`、`RecommendShapeTest.java`、`SupplierProfileTest.java`、`infrastructure/client/CredClientTest.java`、`support/CommerceFixture.java`（构造参数跟随新依赖）。

## 5. 设计决定与边界说明

1. cred `auditStatus` 路径只按 `audit_status` 过滤分页并计数，`industry/keyword` 不下推不生效；`certStatus` 仍先做枚举合法性校验（非法 → 1003），但不参与过滤。`auditStatus` 缺省时保持原 `merchant_archive` 路径与结果不变，新四字段为 `null`。
2. cred `auditStatus` 路径的结果以 `merchant` 行为准，`certStatus/creditScore/anomalyTags/updatedAt` 从 `merchant_archive` 快照补齐，档案缺失时分别回落（`certStatus=null`、`creditScore=null`、`anomalyTags=[]`、`updatedAt=merchant.updated_at`）；`licenseNo` 经 `MaskingPolicy.maskCredentialNo`、`legalPerson` 经 `MaskingPolicy.maskName`。
3. cred `review` 仅 `REGULATOR` 可调用（控制器 `CredRequests.requireRegulator` → 403+2002）；`REJECT` 的 `reason` 仅校验非空且 ≤255（→1002），不写入数据库；`APPROVE` 忽略 reason；状态迁移用 `updateAuditStatus` 带 `PENDING` 期望值的条件更新，并发下仅一次生效，另一请求 3007。
4. `CredApiContractTest` 常量 14/16→15/17，是因为已落盘契约为 15 个前端 operation + 2 个外部 = 17；只同步测试口径，未改契约文件。
5. prod `/prod/items/review` 角色口径与审核动作 `ItemReviewFlow` 一致：`X-User-Role` 显式属于 OPERATOR/REGULATOR（trim+大写归一），且账号在 `supplier_binding` 中无 ACTIVE 绑定；仅 DISABLED 绑定视同未绑定。排序 `created_at ASC, item_id ASC`，分页用 `PageWindows` 归一，结果只返回 REVIEWING。
6. prod `GET /prod/suppliers/mine` 复用 `SupplierBindingResolver.resolve`：ACTIVE → 200+`{supplierId}`；无行或 DISABLED → 403+2002；只读，不建行不改状态。
7. 403 响应文案：`ErrorResponse.of(code, traceId)` 不接受自定义 message，实际 `message` 为 `ErrorCode` 默认「无权限 / 越权」；契约 example 中的「当前账户无有效供应商绑定」等自定义文案不会出现在响应体里，`code=2002` 与 HTTP 403 正确。
8. `/prod/items/review` 与 `/prod/suppliers/mine` 均声明在对应 `/{itemId}`、`/{supplierId}` 之前，并加字面量优先注释（D11）。

## 6. 未完成/未实测

- 真实 MariaDB 集成测试（`CredRepositoryMysqlTest`、`MigrationMysqlTest`、`SupplierAccountMysqlTest` 等）在本次环境中 skipped；未做真实 MariaDB/Redis 实测。
- 未做 curl/HTTP 级实测：本机未启动服务栈与数据库（嵌入式 MariaDB 已无法启动，见第 1 节）；仅有 MockMvc 与单元测试证据。
- 未执行 `npx openspec archive`、未勾选 `openspec/changes/add-merchant-item-chain/tasks.md`、未 commit/push。
