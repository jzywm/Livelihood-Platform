# W299 · 后端修复证据（P-66 方案② + mock OSS CORS）

- 日期：2027-01-01
- 基线：`6910607`（未 commit、未 push；未勾选 `openspec/changes/*/tasks.md`）
- 派发：软件公司-产品经理（W299），依据 W297 集成走查 `05-integration/REPORT.md` §6 缺陷 3、4
- 执行：软件公司-后端工程师

## 1. 缺陷 4（AC-02 阻断）：P-66 信用主体号权威映射（方案②）

### 1.1 代码改动

| 文件 | 位置 | 改动 |
|---|---|---|
| `services/prod/src/main/resources/db/migration/V6__supplier_binding_cred_subject.sql` | 新增 23 行 | `ALTER TABLE supplier_binding ADD COLUMN cred_subject_id VARCHAR(64) NULL COMMENT '...'`；`UPDATE supplier_binding SET cred_subject_id='m_2004' WHERE account_id=1002 AND supplier_id='s_0001' AND status='ACTIVE' AND cred_subject_id IS NULL`。只加列 + 仅回填目标行，不删不改其他列/行；可空、无默认值 |
| `services/prod/src/main/java/com/msz/prod/pojo/entity/SupplierBindingEntity.java` | 19、62–67、134–139 | 新增字段 `credSubjectId` + getter/setter；类注释说明 V6 权威映射列 |
| `services/prod/src/main/java/com/msz/prod/repository/SupplierBindingMapper.java` | 36、46–48 | `COLUMNS` 追加 `cred_subject_id`（Select 列 9 个）；`insert` 的 INSERT 列表/取值追加 `cred_subject_id`/`#{credSubjectId}`；ON DUPLICATE 语句不变 |
| `services/prod/src/main/java/com/msz/prod/application/support/CredSubjectResolver.java` | 23–27、60–61、102–104、120–144 | `s_` 分支读取该供应商 ACTIVE 绑定行（`ORDER BY account_id ASC`）后，取第一条非空（trim 后非空）`cred_subject_id` 返回 `RESOLVED` 并带 subjectId；全空/空白或仅 `DISABLED` 行 → `UNRESOLVED`（fail-closed，原 WARN 文案更新）；`ACCOUNT_PREFIX_MAPPING_ENABLED=false` 与死分支保留，注释改为永久关闭/不构成放开路径 |
| `services/prod/src/test/java/com/msz/prod/support/FakeSupplierBindingMapper.java` | 重载 `bind(accountId, supplierId, status, credSubjectId)`、`copy` 等 | 测试替身支持放置/保留 `credSubjectId`（旧三参重载委托为 null） |
| `services/prod/src/test/java/com/msz/prod/support/RecommendFixture.java` | 字段 `bindings`、`sessionFactory` | 暴露 `FakeSupplierBindingMapper bindings` 供推荐快照测试预置映射 |
| `services/prod/src/test/java/com/msz/prod/application/support/CredSubjectResolverTest.java` | 新增 4 个用例 | ① `authoritativeMappingResolvesSupplierId`（1002/s_0001/ACTIVE/m_2004 → RESOLVED m_2004）；② `firstNonBlankMappingOnActiveRowsWins`（null/空白跳过、DISABLED 的 m_9999 不参与 → m_2004）；③ `allBlankMappingsRemainUnresolved`；④ `disabledBindingMappingIsIgnored`。原 UNRESOLVED 用例（无映射）保留 |
| `services/prod/src/test/java/com/msz/prod/application/recommend/RecommendSnapshotTest.java` | 新增 2 个用例 | ① `productionChainIncludesItemWhenAuthoritativeMappingExists`：s_1 → m_2004、CRED 92.0 → 快照含 item_9001（creditScore=92.0）、profileReads=1；② `productionChainExcludesItemWhenMappingIsBlank`：映射为 `"  "` → items 为空、profileReads=0 |
| `services/prod/src/test/java/com/msz/prod/repository/MigrationScriptTest.java` | 新增 `credSubjectMappingColumnIsAddedAndOnlyDemoTargetBackfilled` | 静态解析 V6：ALTER ADD COLUMN CRED_SUBJECT_ID VARCHAR(64) NULL + COMMENT、UPDATE 仅目标行 `m_2004` 且仅 `IS NULL`、不含 NOT NULL/DEFAULT/DROP/DELETE/索引语句 |
| `services/prod/src/test/java/com/msz/prod/repository/MigrationMysqlTest.java` | 版本断言与列断言 | 默认跳过用例同步为 V1~V6、`cred_subject_id` 列与 V4 三列同为可空无默认值（共 4 列） |

### 1.2 种子脚本

`scripts/seed-merchant-item-chain-precond.mjs`（修改，未 commit）：

- 头部注释补 `cred_subject_id='m_2004'` 说明与幂等口径。
- 常量 `BINDING_CRED_SUBJECT_ID = 'm_2004'`。
- `--sql` 输出（见 `seed-sql.log`）：
  - `INSERT INTO prod.supplier_binding (account_id, supplier_id, status, created_at, updated_at, cred_subject_id) SELECT 1002, 's_0001', 'ACTIVE', ..., 'm_2004' FROM DUAL WHERE NOT EXISTS (...)`；
  - `UPDATE prod.supplier_binding SET cred_subject_id='m_2004' WHERE account_id=1002 AND supplier_id='s_0001' AND status='ACTIVE' AND (cred_subject_id IS NULL OR TRIM(cred_subject_id)='')` —— 已存在目标行时仅在为空时补写，不改其他行、不覆盖已有映射。
- `precheck` 新增：`prod.supplier_binding.cred_subject_id` 列不存在时报错并提示先执行 V6；目标绑定行已有非空且不等于 `m_2004` 的映射时拒绝覆盖。
- `readState` 新增 `binding1002Mapping`（目标行且映射为 `m_2004` 的行数），`printState` 展示，最终断言要求 `binding1002Mapping === 1`；`apply` 统计新增 `writtenMapping`。
- 实测：`node --check scripts/seed-merchant-item-chain-precond.mjs` → exit 0；`node scripts/seed-merchant-item-chain-precond.mjs --sql` → exit 0（输出 32 行，含上述 INSERT/UPDATE，明文手机号正则 `1[3-9][0-9]{9}` 命中 0）。**未对真实数据库执行 `--apply` / `--verify`（本次环境未起库）**。

## 2. 缺陷 3：mock OSS scoped CORS

| 文件 | 位置 | 改动 |
|---|---|---|
| `services/aicore/src/aicore/api/mock_oss.py` | 模块 docstring 24–29、`ALLOWED_ORIGINS` 60–72 | `ALLOWED_ORIGINS` 从 H5 两个 origin 扩为 6 个：`http://127.0.0.1:5173`、`http://localhost:5173`、`http://127.0.0.1:5174`、`http://localhost:5174`、`http://127.0.0.1:17321`、`http://localhost:17321`；仍为 `frozenset` 精确匹配，无通配；注释同步 H5/PC/Electron 口径 |
| `services/aicore/tests/api/test_mock_oss.py` | 常量 33–45、CORS 用例 229–310 | 新增 `test_allowed_origins_cover_h5_pc_and_electron_loopback_exactly`（写死 6 个 origin 集合且不含 `*`）；`test_allowed_origins_get_acao_without_credentials_on_success_and_403` 改为遍历全部 6 个 origin；新增 `test_pc_and_electron_origins_pass_preflight`（4 个新 origin 的 OPTIONS 204 + 精确 ACAO/允许方法/允许头 + 无 credentials）；新增 `test_origin_matching_is_exact_not_prefix_or_wildcard`（`http://127.0.0.1:5174.evil.example`、`http://127.0.0.1:51740`、`http://localhost:17321.evil.example`、`https://127.0.0.1:5174`、`http://127.0.0.1:5173.evil.example` 均无 ACAO） |

## 3. 测试与校验实测结果

| 命令 | 退出码 | 关键输出 | 日志 |
|---|---|---|---|
| `mvn -f pom.xml -pl services/prod -am test-compile -o -q` | 0 | 无错误输出（日志为空文件，已清理） | — |
| `mvn -f pom.xml -pl services/prod test -o` | 0 | `Tests run: 492, Failures: 0, Errors: 0, Skipped: 9`；`BUILD SUCCESS`；`Total time: 43.784 s`。相关类：`RecommendSnapshotTest` 8/0/0/0、`CredSubjectResolverTest` 11/0/0/0、`MigrationScriptTest` 9/0/0/0。跳过：`SupplierAccountMysqlTest` 4、`StubClientTest` 4、`MigrationMysqlTest` 1（默认按环境变量跳过） | `prod-mvn-test.log` |
| `cd services/aicore && ./.venv/Scripts/python.exe -m pytest tests/api/test_mock_oss.py tests/api/test_ocr_mock_chain.py tests/integration/test_main_mock_store.py -o addopts="" -q` | 0 | `37 passed in 2.54s`；单独 `tests/api/test_mock_oss.py` → `33 passed in 2.09s` | `aicore-pytest.log` |
| `cd services/aicore && ./.venv/Scripts/python.exe -m ruff check src/aicore/api/mock_oss.py tests/api/test_mock_oss.py` | 0 | `All checks passed!` | `aicore-ruff.log` |
| `npx --no-install openspec validate --all --strict` | 0 | `Totals: 36 passed, 0 failed (36 items)`（含 `✓ change/add-merchant-item-chain`） | `openspec-validate.log` |
| `node scripts/check-doc-consistency.mjs` | 0 | `PASS 19 / FAIL 0 / SKIP 3`、`无差异。` | `doc-consistency.log` |

> 说明：`openspec validate` 首次运行因新增 Requirement 正文 >500 字符触发 strict 警告（1 failed），已将细节移入 Scenario、要求正文压缩后重跑为 0 failed（证据日志为最终通过的那一次）。

## 4. 文档同步

- `docs/联调口径/pending.md` 第 105 行 P-66：状态 `待定` → `已落地（方案②，2027-01-01）`；目标口径列追加“已定档（方案②）… `cred_subject_id` 唯一权威映射、V6/种子写入、演示 1002↔s_0001↔cred.merchant 2004（`m_2004`）”；依据列把“权威映射方案本身仍待定，本条保持待定”替换为方案②实现要点与证据路径。
- `docs/联调口径/changelog.md` 第 8 行新增 `2027-01-01 | P-66（方案② 定档并实现）`（只插入一行，原行未改）。
- `services/prod/docs/er.md`：第 8 行版本历史追加 v1.5；第 140 行 `supplier_binding` 实体说明补列；§6.7（第 382 行）补 `cred_subject_id` 字段行；第 386 行补 6 条权威映射口径。
- `openspec/changes/add-merchant-item-chain/specs/prod-service/spec.md` 第 66 行起追加 `## ADDED Requirements` + `### Requirement: 信用主体号权威映射` + 两个 Scenario（有映射时推荐含该商品 / 无映射按无信用分降级）。
- `services/prod/docs/er.md` 的增量与 `MigrationScriptTest` V6 静态断言一致（列可空、无默认值、仅目标行回填）。

## 5. 未实测项 / 未解决项 / 说明

1. **未启动任何真实服务，未连真实数据库**：V6 的真实 Flyway 执行、种子脚本 `--apply` / `--verify` 的真库幂等回填未在本机实测（`MigrationMysqlTest` 与 `SupplierAccountMysqlTest` 需 `PROD_IT_MYSQL=true` 且本机 MySQL 3307 可用，本次默认跳过）。
2. **新环境顺序依赖**：V3 旧种子不含 `(1002, s_0001)` 行，因此新库上 V6 的 UPDATE 影响 0 行，映射由 `scripts/seed-merchant-item-chain-precond.mjs` 的 INSERT 写入；已有旧环境（目标行已存在但无映射）由 V6 或种子 UPDATE 回填。若只跑 Flyway 不跑种子脚本，新库不会出现 `(1002, s_0001)` 行（与 W297 前的数据前置口径一致）。
3. **mock OSS CORS 仅用 FastAPI TestClient 验证**，未在真实浏览器 / PC 5174 / Electron 17321 页面发起上传请求；未改动网关或其他路径的 CORS（仍不出现 `Access-Control-Allow-*` 头，既有测试覆盖）。
4. **工作区中 `apps/pc/*` 的改动不是本次产生**（并行任务），本次未触碰也无法保证其状态；未 commit/push、未勾选 `tasks.md`。
5. P-66 第二问（`SUPPLIER` 主体类型）按方案②演示映射落为 `m_2004`（MERCHANT 主体）；若 CRED 后续改判 `SUPPLIER`，需另开条目调整，不影响本次 fail-closed/权威列机制。

## 6. 本次改动文件清单（均未提交）

- 新增：`services/prod/src/main/resources/db/migration/V6__supplier_binding_cred_subject.sql`
- 修改（后端）：`SupplierBindingEntity.java`、`SupplierBindingMapper.java`、`CredSubjectResolver.java`、`FakeSupplierBindingMapper.java`、`RecommendFixture.java`、`CredSubjectResolverTest.java`、`RecommendSnapshotTest.java`、`MigrationScriptTest.java`、`MigrationMysqlTest.java`
- 修改（种子）：`scripts/seed-merchant-item-chain-precond.mjs`
- 修改（aicore）：`services/aicore/src/aicore/api/mock_oss.py`、`services/aicore/tests/api/test_mock_oss.py`
- 修改（文档）：`docs/联调口径/pending.md`、`docs/联调口径/changelog.md`、`services/prod/docs/er.md`、`openspec/changes/add-merchant-item-chain/specs/prod-service/spec.md`
- 证据：`docs/qa/merchant-item-chain-20270101/06-fix-backend/`（本 README 与各日志）
