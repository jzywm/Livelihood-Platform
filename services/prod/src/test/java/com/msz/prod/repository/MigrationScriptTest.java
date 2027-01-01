package com.msz.prod.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.1 验收（{@code UT-B11} 的 DDL 侧）：<b>纯文本解析</b> Flyway 迁移脚本，不连数据库。
 *
 * <p>断言五件事：</p>
 * <ol>
 *   <li>迁移目录存在，且 V1 五张不分片表 / V2 收藏 13 张月表 / V3 绑定种子 / V4 取货点三列 /
 *       V5 {@code sku} 表五个前向脚本齐全（V4 只加列、可空、无默认值、不回填）；</li>
 *   <li>7 张业务表齐全：{@code item} / {@code sku} / {@code favorite}（13 张 {@code favorite_YYYYMM}）/
 *       {@code inquiry} / {@code seckill_activity} / {@code seckill_sku} / {@code supplier_binding}；</li>
 *   <li>每张表的列名 / 类型 / 默认值与 {@code services/prod/docs/er.md} §6 数据字典逐条一致
 *       （{@code status}/{@code responded_at}、{@code uk_activity_spec} + {@code version}、
 *       {@code account_id} 主键 + {@code idx_supplier_id} 普通索引等按任务点名逐个断言）；</li>
 *   <li>索引名与 §7 表设计说明书逐条一致（{@code idx_supplier_status} / {@code idx_category_status} /
 *       {@code idx_status_updated} / {@code idx_account_created} / {@code uk_account_target} /
 *       {@code idx_supplier_status}（inquiry）/ {@code idx_status_start} / {@code idx_item_created} /
 *       {@code uk_activity_spec} / {@code idx_supplier_id}）；</li>
 *   <li>月表月份连续、只含月份（{@code ^favorite_\d{6}$}、无 account 段），种子行存在且幂等，
 *       脚本不含破坏性 DDL。</li>
 * </ol>
 *
 * <p>脚本从 classpath 读取（{@code target/classes/db/migration}），因此断言对象就是随产物发布的
 * 那一份，不是源码目录里的另一份。</p>
 */
class MigrationScriptTest {

    /** 迁移脚本：文件短名 → 全文（按版本号升序）。 */
    private static final Map<String, String> SCRIPTS = new LinkedHashMap<>();

    private static final Pattern CREATE_TABLE =
            Pattern.compile("CREATE\\s+TABLE\\s+([a-z_][a-z0-9_]*)", Pattern.CASE_INSENSITIVE);

    /** 不分片的 6 张表（第 7 张逻辑表 favorite 由 13 张月表承载）。 */
    private static final List<String> UNSHARDED_TABLES =
            List.of("item", "sku", "inquiry", "seckill_activity", "seckill_sku", "supplier_binding");

    /** 收藏月表的月份基准：脚本编写当月（2026-11），预建 13 个月（当月 + 未来 12 个月）。 */
    private static final YearMonth FAVORITE_BASELINE_MONTH = YearMonth.of(2026, 11);
    private static final int FAVORITE_MONTH_COUNT = 13;

    @BeforeAll
    static void loadScripts() throws IOException, URISyntaxException {
        Path dir = Path.of(Objects.requireNonNull(
                MigrationScriptTest.class.getClassLoader().getResource("db/migration"),
                "classpath:db/migration 不存在：迁移脚本未随资源发布").toURI());
        try (Stream<Path> files = Files.list(dir)) {
            files.filter(path -> path.getFileName().toString().endsWith(".sql"))
                    .sorted(Comparator.comparing(path -> path.getFileName().toString()))
                    .forEach(path -> SCRIPTS.put(path.getFileName().toString(),
                            read(path)));
        }
    }

    @Test
    @DisplayName("迁移目录含既有四个前向脚本（V1 五表 / V2 收藏月表 / V3 绑定种子 / V4 取货点三列）+ V5 sku 表")
    void migrationDirectoryHasThreeForwardOnlyScripts() {
        assertThat(SCRIPTS.keySet())
                .as("既有四个前向脚本（本变更只追加 V5，不改旧文件）")
                .contains("V1__prod_schema.sql", "V2__favorite_monthly_tables.sql",
                        "V3__supplier_binding_seed.sql", "V4__supplier_binding_pickup.sql",
                        "V5__sku.sql");
        assertThat(SCRIPTS.keySet())
                .as("迁移文件名必须是 Flyway 的 V<版本>__<描述>.sql 形态（后续追加月份表只加文件、不改旧文件）")
                .allMatch(name -> name.matches("^V\\d+__[a-z0-9_]+\\.sql$"));
        String all = String.join("\n", SCRIPTS.values()).toUpperCase(Locale.ROOT);
        assertThat(all)
                .as("迁移只前向：不删表、不删数据、不建库、不切换库")
                .doesNotContain("DROP TABLE", "DELETE FROM", "TRUNCATE TABLE", "CREATE DATABASE", "USE ");
    }

    @Test
    @DisplayName("V4 前向迁移给 supplier_binding 追加取货点三列：可空、无默认值、不回填")
    void pickupColumnsAreAddedForwardOnlyWithoutDefaultsOrBackfill() {
        String script = SCRIPTS.get("V4__supplier_binding_pickup.sql");
        assertThat(script)
                .as("任务 2.1 的迁移脚本必须随产物发布（classpath:db/migration）")
                .isNotNull();

        String normalized = script.toUpperCase(Locale.ROOT).replaceAll("\\s+", " ");
        assertThat(normalized).contains(
                "ALTER TABLE SUPPLIER_BINDING",
                "ADD COLUMN PICKUP_DETAIL VARCHAR(200) NULL",
                "ADD COLUMN PICKUP_LNG DECIMAL(10,6) NULL",
                "ADD COLUMN PICKUP_LAT DECIMAL(10,6) NULL");
        assertThat(normalized)
                .as("未登记即空：三列 MUST NOT 设默认值、MUST NOT 用 0 或默认坐标占位")
                .doesNotContain("DEFAULT", "NOT NULL");
        assertThat(normalized)
                .as("先加列不回填：不含任何数据订正语句")
                .doesNotContain("UPDATE", "INSERT", "0.000000");
        assertThat(normalized)
                .as("只加列：不改既有列、不删列、不加索引")
                .doesNotContain("DROP COLUMN", "MODIFY COLUMN", "ADD KEY", "ADD INDEX");
    }

    @Test
    @DisplayName("V6 前向迁移给 supplier_binding 追加 cred_subject_id 权威映射列（P-66 方案②），仅回填目标行")
    void credSubjectMappingColumnIsAddedAndOnlyDemoTargetBackfilled() {
        String script = SCRIPTS.get("V6__supplier_binding_cred_subject.sql");
        assertThat(script)
                .as("P-66 方案② 的迁移脚本必须随产物发布（classpath:db/migration）")
                .isNotNull();

        String normalized = script.toUpperCase(Locale.ROOT).replaceAll("\\s+", " ");
        assertThat(normalized).contains(
                "ALTER TABLE SUPPLIER_BINDING",
                "ADD COLUMN CRED_SUBJECT_ID VARCHAR(64) NULL",
                "COMMENT '");
        assertThat(normalized)
                .as("可空、无默认值：无映射保持 NULL，fail-closed 按无信用分降级")
                .doesNotContain("NOT NULL", "DEFAULT");
        assertThat(normalized)
                .as("只回填演示种子 1002 ↔ s_0001 ↔ m_2004 的 ACTIVE 目标行，且仅在为空时写入")
                .contains(
                        "UPDATE SUPPLIER_BINDING",
                        "SET CRED_SUBJECT_ID = 'M_2004'",
                        "ACCOUNT_ID = 1002",
                        "SUPPLIER_ID = 'S_0001'",
                        "STATUS = 'ACTIVE'",
                        "CRED_SUBJECT_ID IS NULL");
        assertThat(normalized)
                .as("只加列 + 回填目标行：不改既有列、不删列、不删数据、不加索引")
                .doesNotContain(
                        "DROP COLUMN", "MODIFY COLUMN", "DROP TABLE", "DELETE FROM", "TRUNCATE TABLE",
                        "ADD KEY", "ADD INDEX");
    }

    @Test
    @DisplayName("7 张业务表齐全：6 张不分片表 + 13 张 favorite_YYYYMM 月表，无裸表 favorite")
    void sixBusinessTablesAreDeclared() {
        List<String> tables = declaredTables();
        List<String> monthTables = tables.stream().filter(name -> name.startsWith("favorite_")).toList();
        List<String> unsharded = tables.stream().filter(name -> !name.startsWith("favorite_")).toList();

        assertThat(unsharded)
                .as("er.md §2 实体清单：6 张不分片表")
                .containsExactlyInAnyOrderElementsOf(UNSHARDED_TABLES);
        assertThat(monthTables).as("favorite 预建 13 个月表").hasSize(FAVORITE_MONTH_COUNT);
        assertThat(tables).as("7 张业务表 = 6 张不分片 + favorite（13 张月表）")
                .hasSize(UNSHARDED_TABLES.size() + FAVORITE_MONTH_COUNT);
        assertThat(tables).as("不存在名为 favorite 的裸物理表（裸表名只出现在 SQL 里经拦截器改写）")
                .doesNotContain("favorite");
    }

    @Test
    @DisplayName("月表月份连续、只含月份（^favorite_[0-9]{6}$、无 account 段），基准月 2026-11")
    void favoriteMonthlyTablesCoverThirteenConsecutiveMonths() {
        List<String> monthTables = declaredTables().stream()
                .filter(name -> name.startsWith("favorite_"))
                .toList();
        assertThat(monthTables).allMatch(name -> name.matches("^favorite_\\d{6}$"),
                "月表名只含月份、无 account 段（UT-B11）");

        List<YearMonth> months = monthTables.stream()
                .map(name -> YearMonth.of(
                        Integer.parseInt(name.substring("favorite_".length(), "favorite_".length() + 4)),
                        Integer.parseInt(name.substring("favorite_".length() + 4))))
                .sorted()
                .toList();
        assertThat(months).as("13 张月表从脚本编写当月起连续").hasSize(FAVORITE_MONTH_COUNT);
        assertThat(months.get(0)).isEqualTo(FAVORITE_BASELINE_MONTH);
        for (int i = 1; i < months.size(); i++) {
            assertThat(months.get(i)).as("第 %d 张月表必须紧接上一张", i + 1)
                    .isEqualTo(months.get(i - 1).plusMonths(1));
        }
    }

    @Test
    @DisplayName("每张表的列名 / 类型 / 默认值与索引名逐条对齐 er.md §6 与 §7")
    void everyTableMatchesErDictionaryAndIndexes() {
        for (String table : UNSHARDED_TABLES) {
            String block = normalizedBlock(table);
            assertThat(block).as("%s 的表定义必须存在", table).isNotEmpty();
            assertThat(requiredColumnsOf(table)).as("%s 的列定义", table)
                    .allSatisfy(fragment -> assertThat(block)
                            .as("%s 缺列定义：%s（er.md §6）", table, fragment)
                            .contains(fragment));
            assertThat(requiredIndexesOf(table)).as("%s 的索引定义", table)
                    .allSatisfy(fragment -> assertThat(block)
                            .as("%s 缺索引定义：%s（er.md §7）", table, fragment)
                            .contains(fragment));
        }
        for (String monthTable : declaredTables().stream()
                .filter(name -> name.startsWith("favorite_")).toList()) {
            String block = normalizedBlock(monthTable);
            assertThat(requiredColumnsOf("favorite")).as("%s 的列定义（与 er.md §6.2 一致）", monthTable)
                    .allSatisfy(fragment -> assertThat(block).contains(fragment));
            assertThat(requiredIndexesOf("favorite")).as("%s 的索引定义（与 er.md §7.2 一致）", monthTable)
                    .allSatisfy(fragment -> assertThat(block).contains(fragment));
        }
    }

    @Test
    @DisplayName("inquiry 含 status / responded_at 两列，status 默认 PENDING")
    void inquiryDeclaresStatusAndRespondedAt() {
        String block = normalizedBlock("inquiry");
        assertThat(block).contains(
                "STATUS ENUM('PENDING','RESPONDED') NOT NULL DEFAULT 'PENDING'",
                "RESPONDED_AT DATETIME(3) NULL");
    }

    @Test
    @DisplayName("seckill_sku 含 uk_activity_spec 唯一键与 version 乐观锁列")
    void seckillSkuDeclaresUniqueActivitySpecAndVersion() {
        String block = normalizedBlock("seckill_sku");
        assertThat(block).contains(
                "UNIQUE KEY UK_ACTIVITY_SPEC (ACTIVITY_ID, SPEC)",
                "VERSION BIGINT UNSIGNED NOT NULL DEFAULT 0",
                "SOLD INT UNSIGNED NOT NULL DEFAULT 0",
                "STOCK INT UNSIGNED NOT NULL DEFAULT 0");
    }

    @Test
    @DisplayName("supplier_binding 以 account_id 为主键、supplier_id 为不唯一普通索引，并带幂等种子行")
    void supplierBindingUsesAccountIdPrimaryKeyAndSupplierIdIndex() {
        String block = normalizedBlock("supplier_binding");
        assertThat(block).contains(
                "PRIMARY KEY (ACCOUNT_ID)",
                "KEY IDX_SUPPLIER_ID (SUPPLIER_ID)");
        assertThat(block).as("supplier_id 不唯一：不得出现 uk_supplier 类唯一键").doesNotContain("UNIQUE KEY");

        String seed = SCRIPTS.get("V3__supplier_binding_seed.sql").toUpperCase(Locale.ROOT);
        assertThat(seed).contains(
                "INSERT INTO SUPPLIER_BINDING",
                "'ACTIVE'",
                "'DISABLED'",
                "ON DUPLICATE KEY UPDATE");
        Matcher rows = Pattern.compile("\\(\\s*\\d+\\s*,\\s*'S_\\d+'\\s*,\\s*'(?:ACTIVE|DISABLED)'\\s*\\)")
                .matcher(seed);
        List<String> seeds = new ArrayList<>();
        while (rows.find()) {
            seeds.add(rows.group());
        }
        assertThat(seeds).as("supplier_binding 种子行 ≥1（er.md §7.7 由初始化/运维登记）")
                .isNotEmpty();
        assertThat(seed).as("种子幂等：重复执行不产生第二行").contains("ACCOUNT_ID = ACCOUNT_ID");
    }

    // ── 解析与期望值 ────────────────────────────────────────────────────────

    private static String read(Path path) {
        try {
            return Files.readString(path, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException("读取迁移脚本失败: " + path, e);
        }
    }

    private static List<String> declaredTables() {
        List<String> names = new ArrayList<>();
        for (String script : SCRIPTS.values()) {
            Matcher matcher = CREATE_TABLE.matcher(script);
            while (matcher.find()) {
                names.add(matcher.group(1).toLowerCase(Locale.ROOT));
            }
        }
        return names;
    }

    /** 取某张表的 {@code CREATE TABLE ... ENGINE=InnoDB} 片段并归一化（大写 + 折叠空白）。 */
    private static String normalizedBlock(String table) {
        for (String script : SCRIPTS.values()) {
            Matcher matcher = Pattern.compile("CREATE\\s+TABLE\\s+" + Pattern.quote(table) + "(?![a-z0-9_])",
                    Pattern.CASE_INSENSITIVE).matcher(script);
            if (!matcher.find()) {
                continue;
            }
            int start = matcher.start();
            int engine = script.toUpperCase(Locale.ROOT).indexOf("ENGINE=INNODB", start);
            if (engine < 0) {
                throw new AssertionError(table + " 的表定义缺少 ENGINE=InnoDB 表尾");
            }
            return script.substring(start, engine).toUpperCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
        }
        return "";
    }

    private static List<String> requiredColumnsOf(String table) {
        return switch (table) {
            case "item" -> List.of(
                    "ITEM_ID BIGINT UNSIGNED NOT NULL",
                    "SUPPLIER_ID VARCHAR(32) NOT NULL",
                    "CATEGORY VARCHAR(50) NOT NULL",
                    "BATCH_ID VARCHAR(32) NOT NULL",
                    "NAME VARCHAR(100) NOT NULL",
                    "SPEC VARCHAR(100) NULL",
                    "PRICE DECIMAL(18,2) NOT NULL",
                    "UNIT VARCHAR(20) NOT NULL",
                    "IMAGE_KEYS JSON NULL",
                    "REPORT_KEYS JSON NULL",
                    "STATUS ENUM('DRAFT','REVIEWING','LISTED','DELISTED','FORCE_DELISTED') NOT NULL DEFAULT 'DRAFT'",
                    "REVIEWED_AT DATETIME(3) NULL",
                    "REVIEWED_BY VARCHAR(64) NULL",
                    "DELISTED_AT DATETIME(3) NULL",
                    "DELIST_REASON VARCHAR(255) NULL",
                    "CREATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)",
                    "UPDATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)");
            case "favorite" -> List.of(
                    "FAVORITE_ID VARCHAR(32) NOT NULL",
                    "ACCOUNT_ID BIGINT UNSIGNED NOT NULL",
                    "TARGET_TYPE ENUM('ITEM','SUPPLIER') NOT NULL",
                    "TARGET_ID VARCHAR(64) NOT NULL",
                    "NAME VARCHAR(100) NULL",
                    "CREATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)");
            case "inquiry" -> List.of(
                    "INQUIRY_ID VARCHAR(32) NOT NULL",
                    "ACCOUNT_ID BIGINT UNSIGNED NOT NULL",
                    "SUPPLIER_ID VARCHAR(32) NULL",
                    "ITEM_ID VARCHAR(32) NULL",
                    "CONTENT VARCHAR(1000) NOT NULL",
                    "QUANTITY VARCHAR(100) NULL",
                    "BUDGET VARCHAR(100) NULL",
                    "STATUS ENUM('PENDING','RESPONDED') NOT NULL DEFAULT 'PENDING'",
                    "RESPONDED_AT DATETIME(3) NULL",
                    "CREATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)");
            case "seckill_activity" -> List.of(
                    "ACTIVITY_ID VARCHAR(32) NOT NULL",
                    "ITEM_ID VARCHAR(32) NOT NULL",
                    "SECKILL_PRICE DECIMAL(18,2) NOT NULL",
                    "PURCHASE_LIMIT INT UNSIGNED NOT NULL DEFAULT 1",
                    "STATUS ENUM('UPCOMING','ONGOING','ENDED') NOT NULL DEFAULT 'UPCOMING'",
                    "START_AT DATETIME(3) NOT NULL",
                    "END_AT DATETIME(3) NOT NULL",
                    "CREATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)",
                    "UPDATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)");
            case "seckill_sku" -> List.of(
                    "SECKILL_SKU_ID BIGINT UNSIGNED NOT NULL",
                    "ACTIVITY_ID VARCHAR(32) NOT NULL",
                    "SPEC VARCHAR(100) NOT NULL DEFAULT ''",
                    "STOCK INT UNSIGNED NOT NULL DEFAULT 0",
                    "SOLD INT UNSIGNED NOT NULL DEFAULT 0",
                    "VERSION BIGINT UNSIGNED NOT NULL DEFAULT 0",
                    "CREATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)",
                    "UPDATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)");
            case "supplier_binding" -> List.of(
                    "ACCOUNT_ID BIGINT UNSIGNED NOT NULL",
                    "SUPPLIER_ID VARCHAR(32) NOT NULL",
                    "STATUS ENUM('ACTIVE','DISABLED') NOT NULL DEFAULT 'ACTIVE'",
                    "CREATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)",
                    "UPDATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)");
            case "sku" -> List.of(
                    "SKU_ID BIGINT UNSIGNED NOT NULL",
                    "ITEM_ID BIGINT UNSIGNED NOT NULL",
                    "SPEC VARCHAR(100) NOT NULL DEFAULT ''",
                    "PRICE DECIMAL(18,2) NOT NULL",
                    "STOCK INT UNSIGNED NOT NULL DEFAULT 0",
                    "VERSION INT UNSIGNED NOT NULL DEFAULT 0",
                    "CREATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)",
                    "UPDATED_AT DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)");
            default -> throw new IllegalArgumentException("未登记的表: " + table);
        };
    }

    private static List<String> requiredIndexesOf(String table) {
        return switch (table) {
            case "item" -> List.of(
                    "PRIMARY KEY (ITEM_ID)",
                    "KEY IDX_SUPPLIER_STATUS (SUPPLIER_ID, STATUS, CREATED_AT)",
                    "KEY IDX_CATEGORY_STATUS (CATEGORY, STATUS)",
                    "KEY IDX_STATUS_UPDATED (STATUS, UPDATED_AT)");
            case "favorite" -> List.of(
                    "PRIMARY KEY (FAVORITE_ID)",
                    "KEY IDX_ACCOUNT_CREATED (ACCOUNT_ID, CREATED_AT)",
                    "UNIQUE KEY UK_ACCOUNT_TARGET (ACCOUNT_ID, TARGET_TYPE, TARGET_ID)");
            case "inquiry" -> List.of(
                    "PRIMARY KEY (INQUIRY_ID)",
                    "KEY IDX_ACCOUNT_CREATED (ACCOUNT_ID, CREATED_AT)",
                    "KEY IDX_SUPPLIER_STATUS (SUPPLIER_ID, STATUS, CREATED_AT)");
            case "seckill_activity" -> List.of(
                    "PRIMARY KEY (ACTIVITY_ID)",
                    "KEY IDX_STATUS_START (STATUS, START_AT)",
                    "KEY IDX_ITEM_CREATED (ITEM_ID, CREATED_AT)");
            case "seckill_sku" -> List.of(
                    "PRIMARY KEY (SECKILL_SKU_ID)",
                    "UNIQUE KEY UK_ACTIVITY_SPEC (ACTIVITY_ID, SPEC)");
            case "supplier_binding" -> List.of(
                    "PRIMARY KEY (ACCOUNT_ID)",
                    "KEY IDX_SUPPLIER_ID (SUPPLIER_ID)");
            case "sku" -> List.of(
                    "PRIMARY KEY (SKU_ID)",
                    "UNIQUE KEY UK_ITEM_SPEC (ITEM_ID, SPEC)",
                    "KEY IDX_ITEM_ID (ITEM_ID)");
            default -> throw new IllegalArgumentException("未登记的表: " + table);
        };
    }
}
