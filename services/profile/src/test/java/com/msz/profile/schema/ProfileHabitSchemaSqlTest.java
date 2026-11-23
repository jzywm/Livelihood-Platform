package com.msz.profile.schema;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 2.1 验收：{@code V2__profile_habit_schema.sql}（长期记忆四表）与
 * {@code services/profile/docs/er.md} §6.4~§6.7 / §7.4~§7.7 的静态一致性校验。
 *
 * <p>本测试只读文件（V2 迁移 SQL + docs/er.md），不连真实 MySQL：DDL 解析全部基于真实迁移文件，
 * 期望值来自 er.md 数据字典（SSOT）或由「逻辑表名 + 年月」纯规则推导，不在测试里复制建表语句。
 * 覆盖 spec「行为事件采集与日聚合」「习惯与因素的唯一权威存储」中结构可判定的部分：</p>
 * <ul>
 *   <li>统一窗口重复聚合只有一行 → {@code uk_agg(account_id, stat_date, event_type, category_code)}
 *       存在且覆盖全部月表（幂等 upsert 的落点）；</li>
 *   <li>行为事件幂等 → {@code uk_account_source_event(account_id, source_event_id)}：{@code source_event_id}
 *       是调用方幂等键（{@code POST /profile/internal/events} 的 {@code eventId} / MQ 消息 id），与
 *       PROFILE 雪花 {@code event_id} 分离；重试命中唯一键即返回、不改计数，故幂等落 DB 层而非 Redis
 *       （Redis 只用于 3.3 任务租约，避免双写不一致）；</li>
 *   <li>记录不含人格标签 → 四表列名不含 personality / tag / label 一类推断列；</li>
 *   <li>无交易期样本来源如实标注 → {@code sample_source} 默认 {@code BEHAVIOR}；</li>
 *   <li>按月分表 → 物理表名 {@code <逻辑表名>_YYYYMM} 且跨年边界 202612 → 202701 连续。</li>
 * </ul>
 */
class ProfileHabitSchemaSqlTest {

    /** er.md §6.4~§6.7 的四张长期记忆逻辑表（顺序即数据字典顺序）。 */
    private static final List<String> LOGICAL_TABLES = List.of(
            "behavior_event", "behavior_daily_agg", "profile_habit", "profile_habit_factor");

    /** er.md §5.2：只有行为事件与日聚合按月分表。 */
    private static final List<String> SHARDED_TABLES = List.of("behavior_event", "behavior_daily_agg");

    /** er.md §5.2：长期记忆结论表是主数据，不分片。 */
    private static final List<String> UNSHARDED_TABLES = List.of("profile_habit", "profile_habit_factor");

    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("yyyyMM");

    /** DDL 头部声明的机器可读分表窗口；期望表名由它 + 纯规则推导。 */
    private static final Pattern SHARD_WINDOW = Pattern.compile("SHARD_WINDOW=(\\d{6})\\.\\.(\\d{6})");

    private static final Pattern SHARD_TABLE =
            Pattern.compile("^(behavior_event|behavior_daily_agg)_(\\d{6})$");

    private static final Pattern CJK = Pattern.compile("[\\u4e00-\\u9fa5]");

    private static String sql;
    private static String ddlWithoutComments;
    private static Map<String, TableDef> tables;
    private static Map<String, List<ColumnDef>> erColumns;

    @BeforeAll
    static void load() throws IOException {
        sql = Files.readString(sqlPath());
        ddlWithoutComments = stripLineComments(sql);
        tables = parseSql(ddlWithoutComments);
        erColumns = parseErDoc(erPath());
    }

    @Test
    @DisplayName("四张逻辑表齐备：习惯两表不分片，行为两表只以 <逻辑表名>_YYYYMM 月表存在")
    void provisionsExactlyFourLogicalTables() {
        Set<String> logical = new LinkedHashSet<>();
        tables.keySet().forEach(name -> logical.add(logicalBase(name)));
        assertThat(logical)
                .as("er.md §6.4~§6.7 的四张逻辑表必须由 V2 建出")
                .containsExactlyInAnyOrderElementsOf(LOGICAL_TABLES);
        assertThat(tables)
                .as("按月分表：不得存在未带月份后缀的裸表 behavior_event / behavior_daily_agg")
                .doesNotContainKeys("behavior_event", "behavior_daily_agg");
        assertThat(tables.size())
                .as("14 张 behavior_event + 14 张 behavior_daily_agg + 2 张主数据表")
                .isEqualTo(30);

        for (String table : UNSHARDED_TABLES) {
            assertThat(tables).as("er.md §5.2：%s 不分片", table).containsKey(table);
            assertThat(tables.get(table).likeOf()).as("%s 必须是完整建表定义", table).isNull();
            assertThat(tables.get(table).columns()).as("%s 必须有列定义", table).isNotEmpty();
        }

        for (String logicalTable : SHARDED_TABLES) {
            String firstMonth = logicalTable + "_202512";
            assertThat(tables).as("窗口首月 %s 必须存在", firstMonth).containsKey(firstMonth);
            assertThat(tables.get(firstMonth).likeOf())
                    .as("%s 必须是窗口首月的完整建表定义（后续月表以它为模板）", firstMonth)
                    .isNull();
            assertThat(physicalShards(logicalTable)).as("%s 应有 14 张月表", logicalTable).hasSize(14);
            for (String shard : physicalShards(logicalTable)) {
                if (!shard.equals(firstMonth)) {
                    assertThat(tables.get(shard).likeOf())
                            .as("%s 必须以 %s 为模板克隆，结构与索引一致", shard, firstMonth)
                            .isEqualTo(firstMonth);
                    assertThat(tables.get(shard).columns())
                            .as("克隆表 %s 不应自带列定义（结构随模板）", shard)
                            .isEmpty();
                }
            }
        }
    }

    @Test
    @DisplayName("按月分表纯规则：<逻辑表名>_YYYYMM，窗口 202512~202701 连续且跨年 202612 -> 202701")
    void monthlySuffixRuleIsPureAndContiguousAcrossYearBoundary() {
        // 纯规则：表名后缀 = 业务时间字段的 UTC 年月（yyyyMM），跨年按自然月进位。
        assertThat(physicalTableName("behavior_event", YearMonth.of(2025, 12)))
                .isEqualTo("behavior_event_202512");
        assertThat(physicalTableName("behavior_event", YearMonth.of(2026, 12)))
                .isEqualTo("behavior_event_202612");
        assertThat(physicalTableName("behavior_event", YearMonth.of(2027, 1)))
                .isEqualTo("behavior_event_202701");
        assertThat(physicalTableName("behavior_daily_agg", YearMonth.of(2026, 12)))
                .isEqualTo("behavior_daily_agg_202612");
        assertThat(physicalTableName("behavior_daily_agg", YearMonth.of(2027, 1)))
                .isEqualTo("behavior_daily_agg_202701");
        assertThat(YearMonth.of(2026, 12).plusMonths(1))
                .as("跨年边界：2026 年 12 月的下一个月是 2027 年 1 月")
                .isEqualTo(YearMonth.of(2027, 1));

        Matcher window = SHARD_WINDOW.matcher(sql);
        assertThat(window.find())
                .as("DDL 头部必须声明机器可读的分表窗口 SHARD_WINDOW=YYYYMM..YYYYMM")
                .isTrue();
        YearMonth from = YearMonth.parse(window.group(1), MONTH);
        YearMonth to = YearMonth.parse(window.group(2), MONTH);
        assertThat(from).as("窗口首月（12 热月 + 缓冲 + 预建次月的起点）").isEqualTo(YearMonth.of(2025, 12));
        assertThat(to).as("窗口末月（含跨年边界之后的一个月）").isEqualTo(YearMonth.of(2027, 1));

        List<String> months = new ArrayList<>();
        for (YearMonth month = from; !month.isAfter(to); month = month.plusMonths(1)) {
            months.add(month.format(MONTH));
        }
        assertThat(months).as("按月连续月份（202512 起 14 个月）").hasSize(14)
                .contains("202612", "202701");
        assertThat(months.indexOf("202701") - months.indexOf("202612"))
                .as("202612 与 202701 是相邻月，窗口不断月")
                .isEqualTo(1);

        for (String logicalTable : SHARDED_TABLES) {
            List<String> expected = new ArrayList<>();
            for (YearMonth month = from; !month.isAfter(to); month = month.plusMonths(1)) {
                expected.add(physicalTableName(logicalTable, month));
            }
            assertThat(physicalShards(logicalTable))
                    .as("%s 的月表集合必须与纯规则按月推导的结果一致（无缺月、无错后缀）", logicalTable)
                    .containsExactlyElementsOf(expected);
        }

        for (String name : tables.keySet()) {
            Matcher matcher = SHARD_TABLE.matcher(name);
            if (matcher.matches()) {
                String suffix = matcher.group(2);
                assertThat(suffix).as("%s 的月份后缀必须是 6 位数字", name).matches("\\d{6}");
                assertThat(Integer.parseInt(suffix.substring(4)))
                        .as("%s 的月份后缀必须落在 01~12", name)
                        .isBetween(1, 12);
            }
        }
    }

    @Test
    @DisplayName("唯一键对齐 design D1 / er.md §6.5~§6.7：uk_account_habit、uk_account_factor、uk_agg")
    void uniqueKeysMatchAuthoritativeStorage() {
        assertUniqueKey("profile_habit", "uk_account_habit",
                List.of("account_id", "habit_type", "topic_key"));
        assertUniqueKey("profile_habit_factor", "uk_account_factor",
                List.of("account_id", "factor_code"));

        for (String shard : physicalShards("behavior_daily_agg")) {
            assertUniqueKey(shard, "uk_agg",
                    List.of("account_id", "stat_date", "event_type", "category_code"));
        }

        // 幂等 upsert 的落点必须唯一且覆盖全部月表（同窗口重复聚合覆盖原行）
        long aggShardsWithUk = physicalShards("behavior_daily_agg").stream()
                .filter(shard -> definitionOf(shard).uniqueKey("uk_agg") != null)
                .count();
        assertThat(aggShardsWithUk)
                .as("14 张 behavior_daily_agg 月表都必须带 uk_agg")
                .isEqualTo(14);
    }

    @Test
    @DisplayName("行为事件幂等键：source_event_id 非空 + uk_account_source_event(account_id, source_event_id) 覆盖 14 张月表")
    void behaviorEventIdempotencyKeyEnforcedOnEveryMonthTable() {
        // design D2：POST /profile/internal/events 以调用方 eventId 幂等。event_id 是 PROFILE 雪花发号，
        // 不能当调用方幂等键，故单列 source_event_id（eventId / MQ 消息 id）并由
        // uk_account_source_event(account_id, source_event_id) 兜底：重试命中即返回、不改计数。
        TableDef definition = definitionOf("behavior_event");
        ColumnDef sourceEventId = definition.column("source_event_id");
        assertThat(sourceEventId).as("behavior_event 必须有调用方幂等键列 source_event_id").isNotNull();
        assertThat(sourceEventId.type())
                .as("er.md §6.4：调用方幂等键为 varchar(64)")
                .isEqualTo("VARCHAR(64)");
        assertThat(sourceEventId.notNull())
                .as("调用方幂等键必须 NOT NULL（内部入口与 MQ 生产方都必带）")
                .isTrue();
        assertThat(definition.primaryKey())
                .as("雪花 event_id 仍是主键，调用方幂等键不参与 PROFILE 发号")
                .containsExactly("event_id");

        List<String> shards = physicalShards("behavior_event");
        assertThat(shards).as("behavior_event 应有 14 张月表").hasSize(14);
        for (String shard : shards) {
            assertUniqueKey(shard, "uk_account_source_event", List.of("account_id", "source_event_id"));
        }
    }

    @Test
    @DisplayName("列名/类型/可空/默认值逐列对齐 er.md §6.4~§6.7（四表合计 45 列）")
    void columnsMatchErDocDictionary() {
        Map<String, String> sections = Map.of(
                "behavior_event", "6.4",
                "behavior_daily_agg", "6.5",
                "profile_habit", "6.6",
                "profile_habit_factor", "6.7");
        int total = 0;
        for (String logicalTable : LOGICAL_TABLES) {
            assertThat(erColumns)
                    .as("er.md §%s 应解析出 %s", sections.get(logicalTable), logicalTable)
                    .containsKey(logicalTable);
            TableDef definition = definitionOf(logicalTable);
            List<String> docColumns = erColumns.get(logicalTable).stream().map(ColumnDef::name).toList();
            assertThat(definition.columnNames())
                    .as("%s 的列名/列顺序必须逐列对齐 er.md §%s", logicalTable, sections.get(logicalTable))
                    .containsExactlyElementsOf(docColumns);
            for (ColumnDef expected : erColumns.get(logicalTable)) {
                ColumnDef actual = definition.column(expected.name());
                assertThat(actual).as("%s.%s 必须存在", logicalTable, expected.name()).isNotNull();
                assertThat(actual.type())
                        .as("%s.%s 的类型必须逐字对齐 er.md §%s（枚举取值 / JSON / 长度）",
                                logicalTable, expected.name(), sections.get(logicalTable))
                        .isEqualTo(expected.type());
                assertThat(actual.notNull())
                        .as("%s.%s 的可空性必须对齐 er.md §%s 的「空」列",
                                logicalTable, expected.name(), sections.get(logicalTable))
                        .isEqualTo(expected.notNull());
                assertThat(actual.defaultExpr())
                        .as("%s.%s 的默认值必须对齐 er.md §%s 的「默认」列",
                                logicalTable, expected.name(), sections.get(logicalTable))
                        .isEqualTo(expected.defaultExpr());
            }
            total += definition.columns().size();
        }
        assertThat(total).as("四表列数合计（6 + 11 + 15 + 13）").isEqualTo(45);
    }

    @Test
    @DisplayName("不建人格推断标签列：四表列名不含 personality / tag / label 一类字段，只留权重·样本·证据")
    void noPersonalityInferenceLabelColumns() {
        List<String> allColumns = LOGICAL_TABLES.stream()
                .flatMap(table -> definitionOf(table).columnNames().stream())
                .toList();
        assertThat(allColumns)
                .as("spec「记录不含人格标签」：不得出现人格推断标签类列")
                .noneMatch(name -> name.contains("personality")
                        || name.contains("persona")
                        || name.contains("label")
                        || name.contains("_tag")
                        || name.startsWith("tag"));
        assertThat(ddlWithoutComments.toUpperCase(Locale.ROOT))
                .as("DDL 中不得出现 personality 列")
                .doesNotContain("PERSONALITY");

        for (String habitTable : UNSHARDED_TABLES) {
            assertThat(definitionOf(habitTable).columnNames())
                    .as("%s 只存权重/样本量/置信度/可解释证据", habitTable)
                    .contains("weight", "sample_count", "confidence", "evidence");
        }
    }

    @Test
    @DisplayName("生命周期与 30 天清理：status 三态、cleanup_deadline、sample_source 默认 BEHAVIOR、十类因素码")
    void lifecycleStatesAndCleanupDeadlineMatchErDoc() {
        for (String habitTable : UNSHARDED_TABLES) {
            TableDef definition = definitionOf(habitTable);

            ColumnDef status = definition.column("status");
            assertThat(status).as("%s 必须有生命周期状态列（er.md §3 / §6.6~§6.7）", habitTable).isNotNull();
            assertThat(status.type())
                    .as("%s.status 取值必须是 ACTIVE/DISABLED/DELETED", habitTable)
                    .isEqualTo("ENUM('ACTIVE','DISABLED','DELETED')");
            assertThat(status.defaultExpr()).as("%s.status 默认 ACTIVE", habitTable).isEqualTo("ACTIVE");

            ColumnDef deadline = definition.column("cleanup_deadline");
            assertThat(deadline)
                    .as("%s 必须有删除后 30 天清理期限列 cleanup_deadline", habitTable)
                    .isNotNull();
            assertThat(deadline.type()).as("%s.cleanup_deadline 为毫秒精度时间", habitTable)
                    .isEqualTo("DATETIME(3)");
            assertThat(deadline.notNull()).as("%s.cleanup_deadline 未删除前可空", habitTable).isFalse();
            assertThat(definition.columnNames()).as("%s 必须留软删时间", habitTable).contains("deleted_at");
        }

        ColumnDef sampleSource = definitionOf("profile_habit").column("sample_source");
        assertThat(sampleSource.type())
                .as("er.md §6.6：样本来源三态，M1 无交易期只能是 BEHAVIOR")
                .isEqualTo("ENUM('BEHAVIOR','PURCHASE','MIXED')");
        assertThat(sampleSource.defaultExpr())
                .as("spec「无交易期样本来源如实标注」：默认 BEHAVIOR，不得默认 PURCHASE")
                .isEqualTo("BEHAVIOR");

        assertThat(definitionOf("profile_habit_factor").column("factor_code").type())
                .as("因素码十类唯一口径（PRICE/CREDIT/TRACE/REVIEW/DELIVERY/BRAND/PROMO/SPEC/FRESHNESS/CERT）")
                .isEqualTo("ENUM('PRICE','CREDIT','TRACE','REVIEW','DELIVERY','BRAND','PROMO','SPEC','FRESHNESS','CERT')");

        for (String behaviorTable : SHARDED_TABLES) {
            assertThat(definitionOf(behaviorTable).column("cleanup_deadline"))
                    .as("%s 是热表（到点冷归档 OSS），er.md 未定义 cleanup_deadline", behaviorTable)
                    .isNull();
        }
    }

    @Test
    @DisplayName("每张表与每个索引都有中文注释，字符集与 V1 保持一致（InnoDB + utf8mb4，无排序规则覆写）")
    void everyTableAndIndexCarriesChineseComment() {
        for (String logicalTable : LOGICAL_TABLES) {
            TableDef definition = definitionOf(logicalTable);
            assertThat(definition.tableComment())
                    .as("%s 必须有中文表注释", logicalTable)
                    .isNotNull();
            assertThat(CJK.matcher(definition.tableComment()).find())
                    .as("%s 的表注释必须是中文", logicalTable)
                    .isTrue();
            assertThat(definition.options())
                    .as("%s 的引擎/字符集必须与 V1 一致", logicalTable)
                    .contains("ENGINE=InnoDB")
                    .contains("DEFAULT CHARSET=utf8mb4");
            assertThat(definition.options()).as("%s 不覆写排序规则", logicalTable).doesNotContain("COLLATE");
            assertThat(definition.indexes()).as("%s 至少有一个唯一键或查询索引", logicalTable).isNotEmpty();
            for (IndexDef index : definition.indexes()) {
                assertThat(index.comment())
                        .as("%s 的索引 %s 必须有中文注释", logicalTable, index.name())
                        .isNotNull();
                assertThat(CJK.matcher(index.comment()).find())
                        .as("%s 的索引 %s 的注释必须是中文", logicalTable, index.name())
                        .isTrue();
            }
        }
    }

    @Test
    @DisplayName("只写迁移 DDL：无 DML/外键/级联、无 id_allocator，索引列均为已定义列")
    void migrationContainsOnlySchemaDdl() {
        String upper = ddlWithoutComments.toUpperCase(Locale.ROOT);
        assertThat(upper).as("迁移文件不含 DML").doesNotContain("INSERT INTO")
                .doesNotContain("UPDATE ")
                .doesNotContain("DELETE FROM");
        assertThat(upper).as("不建 database、不建用户、不做级联").doesNotContain("CREATE DATABASE")
                .doesNotContain("CREATE USER")
                .doesNotContain("FOREIGN KEY")
                .doesNotContain("ON DELETE")
                .doesNotContain("ON UPDATE");
        assertThat(upper).as("公共号段表 id_allocator 不在本服务迁移内").doesNotContain("ID_ALLOCATOR");

        for (TableDef table : tables.values()) {
            if (table.likeOf() != null) {
                continue;
            }
            List<String> columns = table.columnNames();
            for (String column : table.primaryKey()) {
                assertThat(columns).as("%s 主键列 %s 必须是已定义列", table.name(), column).contains(column);
            }
            for (IndexDef index : table.indexes()) {
                assertThat(index.comment())
                        .as("%s 的索引 %s 缺中文注释", table.name(), index.name())
                        .isNotNull();
                for (String column : indexColumnNames(index)) {
                    assertThat(columns)
                            .as("%s 的索引 %s 列 %s 必须是已定义列", table.name(), index.name(), column)
                            .contains(column);
                }
            }
        }
    }

    // ------------------------------------------------------------------
    // 纯规则与断言辅助
    // ------------------------------------------------------------------

    /** 按月分表纯规则：物理表名 = 逻辑表名 + "_" + UTC 年月（yyyyMM），跨年按自然月进位。 */
    private static String physicalTableName(String logicalTable, YearMonth month) {
        return logicalTable + "_" + month.format(MONTH);
    }

    private static String logicalBase(String physicalTable) {
        Matcher matcher = SHARD_TABLE.matcher(physicalTable);
        return matcher.matches() ? matcher.group(1) : physicalTable;
    }

    private static List<String> physicalShards(String logicalTable) {
        return tables.keySet().stream()
                .filter(name -> name.startsWith(logicalTable + "_"))
                .filter(name -> SHARD_TABLE.matcher(name).matches())
                .sorted()
                .toList();
    }

    /**
     * 取表的完整列/索引定义：按月分表的逻辑表解析到窗口首月的完整定义（其余月表由 LIKE 克隆，
     * 结构一致），克隆月表跟随 LIKE 模板，主数据表直接返回自身定义。
     */
    private static TableDef definitionOf(String tableName) {
        String resolved = tableName;
        if (!tables.containsKey(resolved) && SHARDED_TABLES.contains(tableName)) {
            List<String> shards = physicalShards(tableName);
            assertThat(shards).as("%s 的月表必须存在", tableName).isNotEmpty();
            resolved = shards.get(0);
        }
        TableDef definition = tables.get(resolved);
        assertThat(definition).as("缺少表 %s", tableName).isNotNull();
        int depth = 0;
        while (definition.likeOf() != null) {
            depth++;
            assertThat(depth).as("%s 的 LIKE 模板链只允许一层（单层克隆）", tableName).isLessThanOrEqualTo(1);
            definition = tables.get(definition.likeOf());
            assertThat(definition).as("%s 的 LIKE 模板必须存在", tableName).isNotNull();
        }
        return definition;
    }

    private static void assertUniqueKey(String tableName, String keyName, List<String> expectedColumns) {
        IndexDef uniqueKey = definitionOf(tableName).uniqueKey(keyName);
        assertThat(uniqueKey)
                .as("%s 必须有唯一键 %s（重算覆盖写/幂等 upsert 依赖它）", tableName, keyName)
                .isNotNull();
        assertThat(uniqueKey.unique()).as("%s 必须是 UNIQUE KEY", keyName).isTrue();
        assertThat(indexColumnNames(uniqueKey))
                .as("%s 的列组成必须对齐 er.md §6/§7", keyName)
                .containsExactlyElementsOf(expectedColumns);
    }

    private static List<String> indexColumnNames(IndexDef index) {
        List<String> columns = new ArrayList<>();
        for (String expression : index.columns()) {
            columns.add(expression.replaceAll("(?i)\\s+(DESC|ASC)$", ""));
        }
        return columns;
    }

    // ------------------------------------------------------------------
    // 迁移 SQL 解析（基于真实文件，不复制建表语句）
    // ------------------------------------------------------------------

    private static final Pattern CREATE_TABLE =
            Pattern.compile("CREATE\\s+TABLE\\s+([A-Za-z_][A-Za-z0-9_]*)", Pattern.CASE_INSENSITIVE);
    private static final Pattern PRIMARY_KEY =
            Pattern.compile("^PRIMARY\\s+KEY\\s*\\(([^)]*)\\)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern UNIQUE_KEY = Pattern.compile(
            "^UNIQUE\\s+KEY\\s+([A-Za-z0-9_]+)\\s*\\(([^)]*)\\)(?:\\s+COMMENT\\s+'([^']*)')?$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern PLAIN_KEY = Pattern.compile(
            "^KEY\\s+([A-Za-z0-9_]+)\\s*\\(([^)]*)\\)(?:\\s+COMMENT\\s+'([^']*)')?$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern TABLE_COMMENT = Pattern.compile("COMMENT\\s*=\\s*'([^']*)'");
    private static final Pattern COLUMN_HEAD =
            Pattern.compile("^([A-Za-z_][A-Za-z0-9_]*)\\s+(.+)$");
    private static final Pattern COLUMN_PARTS = Pattern.compile(
            "^([A-Za-z]+(?:\\s+UNSIGNED)?(?:\\([^()]*\\))?)"
                    + "(?:\\s+(NOT\\s+NULL|NULL))?"
                    + "(?:\\s+DEFAULT\\s+(\\S+))?$",
            Pattern.CASE_INSENSITIVE);

    private static Map<String, TableDef> parseSql(String text) {
        Map<String, TableDef> parsed = new LinkedHashMap<>();
        Matcher matcher = CREATE_TABLE.matcher(text);
        while (matcher.find()) {
            String name = matcher.group(1).toLowerCase(Locale.ROOT);
            int cursor = matcher.end();
            while (cursor < text.length() && Character.isWhitespace(text.charAt(cursor))) {
                cursor++;
            }
            if (text.regionMatches(true, cursor, "LIKE", 0, 4)) {
                int semicolon = text.indexOf(';', cursor);
                String template = text.substring(cursor + 4, semicolon).trim().toLowerCase(Locale.ROOT);
                parsed.put(name, new TableDef(name, template, List.of(), List.of(), List.of(), null, ""));
                continue;
            }
            int open = text.indexOf('(', cursor);
            int close = matchingParen(text, open);
            String body = text.substring(open + 1, close);
            int semicolon = text.indexOf(';', close);
            String options = text.substring(close + 1, semicolon);
            parsed.put(name, parseTable(name, body, options));
        }
        return parsed;
    }

    private static TableDef parseTable(String name, String body, String options) {
        List<ColumnDef> columns = new ArrayList<>();
        List<String> primaryKey = new ArrayList<>();
        List<IndexDef> indexes = new ArrayList<>();

        for (String raw : splitTopLevel(body)) {
            String item = raw.replaceAll("\\s+", " ").trim();
            if (item.isEmpty()) {
                continue;
            }
            Matcher pk = PRIMARY_KEY.matcher(item);
            Matcher uk = UNIQUE_KEY.matcher(item);
            Matcher key = PLAIN_KEY.matcher(item);
            if (pk.matches()) {
                primaryKey.addAll(columnNames(pk.group(1)));
            } else if (uk.matches()) {
                indexes.add(new IndexDef(uk.group(1).toLowerCase(Locale.ROOT),
                        columnExpressions(uk.group(2)), uk.group(3), true));
            } else if (key.matches()) {
                indexes.add(new IndexDef(key.group(1).toLowerCase(Locale.ROOT),
                        columnExpressions(key.group(2)), key.group(3), false));
            } else {
                columns.add(parseColumn(item));
            }
        }

        Matcher comment = TABLE_COMMENT.matcher(options);
        String tableComment = comment.find() ? comment.group(1) : null;
        return new TableDef(name, null, columns, indexes, primaryKey, tableComment, options);
    }

    private static ColumnDef parseColumn(String item) {
        Matcher head = COLUMN_HEAD.matcher(item);
        if (!head.matches()) {
            throw new IllegalStateException("无法解析列定义：" + item);
        }
        String name = head.group(1).toLowerCase(Locale.ROOT);
        Matcher parts = COLUMN_PARTS.matcher(head.group(2).trim());
        if (!parts.matches()) {
            throw new IllegalStateException("无法解析列类型：" + item);
        }
        String type = parts.group(1).toUpperCase(Locale.ROOT).replaceAll("\\s+", " ");
        boolean notNull = parts.group(2) != null
                && parts.group(2).toUpperCase(Locale.ROOT).startsWith("NOT");
        String defaultExpr = parts.group(3) == null ? null : normalizeDefault(parts.group(3));
        return new ColumnDef(name, type, notNull, defaultExpr);
    }

    private static List<String> columnNames(String raw) {
        List<String> names = new ArrayList<>();
        for (String expression : columnExpressions(raw)) {
            names.add(expression.replaceAll("(?i)\\s+(DESC|ASC)$", ""));
        }
        return names;
    }

    private static List<String> columnExpressions(String raw) {
        List<String> expressions = new ArrayList<>();
        for (String part : raw.split(",")) {
            String expression = part.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
            if (!expression.isEmpty()) {
                expressions.add(expression);
            }
        }
        return expressions;
    }

    private static int matchingParen(String text, int open) {
        int depth = 0;
        boolean inQuote = false;
        for (int i = open; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '\'') {
                inQuote = !inQuote;
            } else if (!inQuote && c == '(') {
                depth++;
            } else if (!inQuote && c == ')') {
                depth--;
                if (depth == 0) {
                    return i;
                }
            }
        }
        throw new IllegalStateException("迁移 SQL 括号不配对");
    }

    private static List<String> splitTopLevel(String body) {
        List<String> parts = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        int depth = 0;
        boolean inQuote = false;
        for (char c : body.toCharArray()) {
            if (c == '\'') {
                inQuote = !inQuote;
            } else if (!inQuote) {
                if (c == '(') {
                    depth++;
                } else if (c == ')') {
                    depth--;
                } else if (c == ',' && depth == 0) {
                    parts.add(current.toString());
                    current.setLength(0);
                    continue;
                }
            }
            current.append(c);
        }
        parts.add(current.toString());
        return parts;
    }

    /** 去掉整行的 {@code --} 注释，避免注释里的中文与关键字干扰结构断言。 */
    private static String stripLineComments(String text) {
        StringBuilder cleaned = new StringBuilder();
        for (String line : text.split("\n", -1)) {
            if (line.trim().startsWith("--")) {
                cleaned.append('\n');
            } else {
                cleaned.append(line).append('\n');
            }
        }
        return cleaned.toString();
    }

    // ------------------------------------------------------------------
    // er.md §6 数据字典解析（SSOT）
    // ------------------------------------------------------------------

    private static final Pattern ER_HEADING =
            Pattern.compile("^###\\s+6\\.\\d+\\s+([A-Za-z_][A-Za-z0-9_]*)");
    private static final Pattern ER_SEPARATOR = Pattern.compile("^\\|[-\\s:|]+\\|$");

    private static Map<String, List<ColumnDef>> parseErDoc(Path path) throws IOException {
        Map<String, List<ColumnDef>> parsed = new LinkedHashMap<>();
        String current = null;
        for (String line : Files.readAllLines(path)) {
            Matcher heading = ER_HEADING.matcher(line);
            if (heading.find()) {
                current = heading.group(1).toLowerCase(Locale.ROOT);
                parsed.put(current, new ArrayList<>());
                continue;
            }
            if (current == null) {
                continue;
            }
            String trimmed = line.trim();
            if (!trimmed.startsWith("|")) {
                if (!parsed.get(current).isEmpty()) {
                    current = null;
                }
                continue;
            }
            if (ER_SEPARATOR.matcher(trimmed).matches()) {
                continue;
            }
            String[] cells = trimmed.replaceAll("^\\|", "").replaceAll("\\|$", "").split("\\|", -1);
            if (cells.length < 5 || "字段".equals(cells[0].trim())) {
                continue;
            }
            String field = cells[0].trim().toLowerCase(Locale.ROOT);
            String type = cells[1].trim().toUpperCase(Locale.ROOT).replaceAll("\\s+", " ");
            boolean notNull = "NO".equals(cells[2].trim().toUpperCase(Locale.ROOT));
            String defaultValue = normalizeDefault(cells[4].trim());
            parsed.get(current).add(new ColumnDef(field, type, notNull, defaultValue));
        }
        return parsed;
    }

    /** er.md 的 — / NULL 表示「无默认值」，SQL 侧对应不写 DEFAULT 子句。 */
    private static String normalizeDefault(String raw) {
        String value = raw.trim();
        if (value.isEmpty() || "—".equals(value) || "-".equals(value) || "NULL".equalsIgnoreCase(value)) {
            return null;
        }
        if (value.length() > 1 && value.startsWith("'") && value.endsWith("'")) {
            value = value.substring(1, value.length() - 1);
        }
        return value.toUpperCase(Locale.ROOT);
    }

    // ------------------------------------------------------------------
    // 路径解析（兼容模块目录与仓库根两种工作目录）
    // ------------------------------------------------------------------

    private static Path sqlPath() {
        return resolve("src/main/resources/db/migration/V2__profile_habit_schema.sql");
    }

    private static Path erPath() {
        return resolve("docs/er.md");
    }

    private static Path resolve(String moduleRelative) {
        Path direct = Path.of(moduleRelative);
        return Files.exists(direct) ? direct : Path.of("services/profile").resolve(moduleRelative);
    }

    private record ColumnDef(String name, String type, boolean notNull, String defaultExpr) {
    }

    private record IndexDef(String name, List<String> columns, String comment, boolean unique) {
    }

    private record TableDef(String name, String likeOf, List<ColumnDef> columns, List<IndexDef> indexes,
                            List<String> primaryKey, String tableComment, String options) {

        ColumnDef column(String columnName) {
            return columns.stream().filter(c -> c.name().equals(columnName)).findFirst().orElse(null);
        }

        IndexDef uniqueKey(String keyName) {
            return indexes.stream()
                    .filter(i -> i.unique() && i.name().equals(keyName))
                    .findFirst()
                    .orElse(null);
        }

        List<String> columnNames() {
            return columns.stream().map(ColumnDef::name).toList();
        }
    }
}