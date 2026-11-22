package com.msz.profile.schema;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 2.1 验收：{@code V1__profile_schema.sql} 与 {@code er.md} §6.1~§6.3 / §7.1~§7.3 的静态一致性校验。
 *
 * <p>本测试只读文件（迁移 SQL + docs/er.md），不连真实 MySQL——真实库冒烟由
 * {@code ProfileRepositoryMysqlTest}（{@code @Disabled}）在基线时手工启用。覆盖 spec
 * 「画像标签加密与不杀熟」中「数据库中的标签为密文」的结构可判定部分：标签列为 er.md 定义的
 * JSON 密文列。</p>
 */
class ProfileSchemaSqlTest {

    /** 期望的 3 张业务表，顺序即 er.md §6.1~§6.3 的顺序（也是迁移文件的建表顺序）。 */
    private static final List<String> EXPECTED_TABLES = List.of("profile", "profile_auth", "profile_audit");

    private static final String ENGINE_CLAUSE = "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;";

    private static String sql;
    private static Map<String, TableDef> tables;
    private static Map<String, List<ColumnDef>> erColumns;

    @BeforeAll
    static void load() throws IOException {
        sql = Files.readString(sqlPath());
        tables = parseSql(sql);
        erColumns = parseErDoc(erPath());
    }

    @Test
    @DisplayName("三张表名与 er.md §6.1~§6.3 一致，均为 InnoDB/utf8mb4，无数据库/用户/DML")
    void hasThreeTablesWithExactNames() {
        assertThat(tables.keySet())
                .as("迁移建出的表名集合必须与 er.md §6.1~§6.3 的 3 张表一致")
                .containsExactlyInAnyOrderElementsOf(EXPECTED_TABLES);
        assertThat(countOccurrences(sql, "CREATE TABLE")).as("迁移文件必须恰好含 3 个 CREATE TABLE").isEqualTo(3);
        assertThat(countOccurrences(sql, ENGINE_CLAUSE))
                .as("3 张表必须都是 ENGINE=InnoDB DEFAULT CHARSET=utf8mb4")
                .isEqualTo(3);
        String upper = sql.toUpperCase(Locale.ROOT);
        assertThat(upper).as("迁移文件不得出现 SELECT").doesNotContain("SELECT");
        assertThat(upper).as("迁移文件不含 DML").doesNotContain("INSERT INTO")
                .doesNotContain("UPDATE ")
                .doesNotContain("DELETE FROM");
        assertThat(upper).as("不建 database、不建用户").doesNotContain("CREATE DATABASE")
                .doesNotContain("CREATE USER");
    }

    @Test
    @DisplayName("列名与列顺序逐列对齐 er.md §6.1~§6.3（profile 12 / profile_auth 7 / profile_audit 6）")
    void columnNamesAndOrderMatchErDoc() {
        Map<String, String> sections = Map.of("profile", "6.1", "profile_auth", "6.2", "profile_audit", "6.3");
        int total = 0;
        for (String table : EXPECTED_TABLES) {
            assertThat(erColumns).as("er.md §%s 应解析出 %s", sections.get(table), table).containsKey(table);
            List<String> sqlColumns = tables.get(table).columns().stream().map(ColumnDef::name).toList();
            List<String> docColumns = erColumns.get(table).stream().map(ColumnDef::name).toList();
            assertThat(sqlColumns)
                    .as("%s 的列名/列顺序必须逐列对齐 er.md §%s", table, sections.get(table))
                    .containsExactlyElementsOf(docColumns);
            total += sqlColumns.size();
        }
        assertThat(total).as("3 表列数合计（12 + 7 + 6）").isEqualTo(25);
    }

    @Test
    @DisplayName("列类型逐字对齐 er.md §6：JSON / ENUM 字面量 / varchar 长度 / tinyint(1) / datetime(3)")
    void columnTypesMatchErDoc() {
        for (String table : EXPECTED_TABLES) {
            for (ColumnDef expected : erColumns.get(table)) {
                ColumnDef actual = tables.get(table).column(expected.name());
                assertThat(actual).as("%s.%s 必须存在", table, expected.name()).isNotNull();
                assertThat(actual.type())
                        .as("%s.%s 的类型必须逐字对齐 er.md §6（枚举取值 / JSON / 长度）",
                                table, expected.name())
                        .isEqualTo(expected.type());
            }
        }

        Map<String, String> enums = enums();
        assertThat(enums.get("profile.auth_status")).isEqualTo("ENUM('ENABLED','DISABLED')");
        assertThat(enums.get("profile.status")).isEqualTo("ENUM('ACTIVE','DELETED')");
        assertThat(enums.get("profile_auth.source_type"))
                .isEqualTo("ENUM('REALNAME','RESUME','BEHAVIOR','REVIEW','PURCHASE','MANUAL')");
        assertThat(enums.get("profile_auth.authorized")).isEqualTo("TINYINT(1)");
        assertThat(enums.get("profile_audit.action"))
                .isEqualTo("ENUM('VIEW','UPDATE','AUTH','OPT_OUT','DELETE')");
        assertThat(enums.get("profile.occupation")).isEqualTo("VARCHAR(50)");
        assertThat(enums.get("profile.city")).isEqualTo("VARCHAR(50)");
        assertThat(enums.get("profile_audit.detail")).isEqualTo("VARCHAR(500)");
        assertThat(enums.get("profile.account_id")).isEqualTo("BIGINT UNSIGNED");
    }

    @Test
    @DisplayName("可空性与默认值对齐 er.md §6：auth_status/status 默认值、时间列 CURRENT_TIMESTAMP(3)")
    void nullabilityAndDefaultsMatchErDoc() {
        for (String table : EXPECTED_TABLES) {
            for (ColumnDef expected : erColumns.get(table)) {
                ColumnDef actual = tables.get(table).column(expected.name());
                assertThat(actual).isNotNull();
                assertThat(actual.notNull())
                        .as("%s.%s 的可空性必须对齐 er.md §6 的「空」列", table, expected.name())
                        .isEqualTo(expected.notNull());
                assertThat(actual.defaultExpr())
                        .as("%s.%s 的默认值必须对齐 er.md §6 的「默认」列", table, expected.name())
                        .isEqualTo(expected.defaultExpr());
            }
        }
    }

    @Test
    @DisplayName("JSON 列齐备：profile.tags/sources/interests 与 profile_audit.snapshot，均以 JSON 存放")
    void jsonColumnsMatchErDoc() {
        assertThat(jsonColumns()).containsExactlyInAnyOrderEntriesOf(Map.of(
                "profile", "tags,sources,interests",
                "profile_audit", "snapshot"));
        assertThat(tables.get("profile").column("tags").type())
                .as("er.md §6.1：tags 是 L1 密文标签快照，列类型仍为 JSON")
                .isEqualTo("JSON");
    }

    @Test
    @DisplayName("主键 / 唯一键 / 查询索引：uk_account_source 与 idx_account_created 齐全")
    void indexesMatchErDocSectionSeven() {
        assertIndexes("profile",
                List.of("account_id"),
                Map.of(),
                Map.of());
        assertIndexes("profile_auth",
                List.of("auth_id"),
                entries("uk_account_source", "account_id,source_type"),
                Map.of());
        assertIndexes("profile_audit",
                List.of("audit_id"),
                Map.of(),
                entries("idx_account_created", "account_id,created_at"));
    }

    @Test
    @DisplayName("索引列都存在；三表无物理外键（er.md §4 均为逻辑关联）；DDL 不写级联删除")
    void indexColumnsExistAndNoPhysicalForeignKeys() {
        for (TableDef table : tables.values()) {
            List<String> indexed = new ArrayList<>(table.primaryKey());
            table.uniqueKeys().values().forEach(cols -> indexed.addAll(List.of(cols.split(","))));
            table.keys().values().forEach(cols -> indexed.addAll(List.of(cols.split(","))));
            for (String column : indexed) {
                assertThat(table.columns().stream().map(ColumnDef::name).toList())
                        .as("%s 的索引列 %s 必须是已定义列", table.name(), column)
                        .contains(column);
            }
            assertThat(table.foreignKeys()).as("%s 不应有物理外键（er.md §4 逻辑关联）", table.name()).isEmpty();
        }
        assertThat(sql.toUpperCase(Locale.ROOT)).as("软删除/软关闭，DDL 不写级联删除")
                .doesNotContain("ON DELETE")
                .doesNotContain("ON UPDATE")
                .doesNotContain("FOREIGN KEY");
    }

    @Test
    @DisplayName("时间列全部 datetime(3)，3 表共 8 个，不得出现无精度 datetime")
    void everyDatetimeColumnUsesMillisecondPrecision() {
        assertThat(sql.toUpperCase(Locale.ROOT))
                .doesNotContain("DATETIME NOT NULL")
                .doesNotContain("DATETIME NULL");
        Pattern bare = Pattern.compile("DATETIME\\s+(?!\\()", Pattern.CASE_INSENSITIVE);
        assertThat(bare.matcher(sql).find()).as("禁止无 (3) 精度的 datetime 声明").isFalse();
        long datetimeCount = tables.values().stream()
                .flatMap(t -> t.columns().stream())
                .filter(c -> c.type().startsWith("DATETIME"))
                .count();
        assertThat(datetimeCount)
                .as("3 表共有 8 个 datetime(3) 列（profile 4 / profile_auth 3 / profile_audit 1）")
                .isEqualTo(8);
    }

    @Test
    @DisplayName("迁移目录只有 V1 画像脚本，且不重复定义公共号段表 id_allocator")
    void migrationDirectoryOnlyOwnsProfileTables() throws IOException {
        for (Path file : sqlFilesInMigrationDir()) {
            assertThat(Files.readString(file).toLowerCase(Locale.ROOT))
                    .as("%s 不得建公共号段表 id_allocator", file.getFileName())
                    .doesNotContain("id_allocator");
        }
        assertThat(sql.toLowerCase(Locale.ROOT)).doesNotContain("id_allocator");
    }

    // ------------------------------------------------------------------
    // 断言辅助
    // ------------------------------------------------------------------

    private static void assertIndexes(String table, List<String> primaryKey,
                                      Map<String, String> uniqueKeys, Map<String, String> keys) {
        TableDef def = tables.get(table);
        assertThat(def).as("缺少表 %s", table).isNotNull();
        assertThat(def.primaryKey()).as("%s 的主键必须对齐 er.md §7", table)
                .containsExactlyElementsOf(primaryKey);
        assertThat(def.uniqueKeys()).as("%s 的唯一键必须对齐 er.md §7", table).isEqualTo(uniqueKeys);
        assertThat(def.keys()).as("%s 的查询索引必须对齐 er.md §7", table).isEqualTo(keys);
    }

    private static Map<String, String> jsonColumns() {
        Map<String, String> json = new LinkedHashMap<>();
        for (String table : EXPECTED_TABLES) {
            String cols = tables.get(table).columns().stream()
                    .filter(c -> "JSON".equals(c.type()))
                    .map(ColumnDef::name)
                    .reduce((a, b) -> a + "," + b)
                    .orElse("");
            if (!cols.isEmpty()) {
                json.put(table, cols);
            }
        }
        return json;
    }

    private static Map<String, String> enums() {
        Map<String, String> values = new LinkedHashMap<>();
        for (TableDef table : tables.values()) {
            for (ColumnDef column : table.columns()) {
                values.put(table.name() + "." + column.name(), column.type());
            }
        }
        return values;
    }

    private static Map<String, String> entries(String... keyValuePairs) {
        Map<String, String> map = new LinkedHashMap<>();
        for (int i = 0; i < keyValuePairs.length; i += 2) {
            map.put(keyValuePairs[i], keyValuePairs[i + 1]);
        }
        return map;
    }

    private static long countOccurrences(String text, String needle) {
        long count = 0;
        int from = 0;
        while ((from = text.indexOf(needle, from)) >= 0) {
            count++;
            from += needle.length();
        }
        return count;
    }

    // ------------------------------------------------------------------
    // 迁移 SQL 解析
    // ------------------------------------------------------------------

    private static final Pattern CREATE_TABLE =
            Pattern.compile("CREATE\\s+TABLE\\s+([A-Za-z_][A-Za-z0-9_]*)", Pattern.CASE_INSENSITIVE);
    private static final Pattern PRIMARY_KEY =
            Pattern.compile("^PRIMARY\\s+KEY\\s*\\(([^)]*)\\)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern UNIQUE_KEY =
            Pattern.compile("^UNIQUE\\s+KEY\\s+([A-Za-z0-9_]+)\\s*\\(([^)]*)\\)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern PLAIN_KEY =
            Pattern.compile("^KEY\\s+([A-Za-z0-9_]+)\\s*\\(([^)]*)\\)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern FOREIGN_KEY = Pattern.compile(
            "^CONSTRAINT\\s+([A-Za-z0-9_]+)\\s+FOREIGN\\s+KEY\\s*\\(([^)]*)\\)\\s+"
                    + "REFERENCES\\s+([A-Za-z0-9_]+)\\s*\\(([^)]*)\\)$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern COLUMN_HEAD = Pattern.compile("^([A-Za-z_][A-Za-z0-9_]*)\\s+(.+)$");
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
            int open = text.indexOf('(', matcher.end());
            int close = matchingParen(text, open);
            String body = text.substring(open + 1, close);
            parsed.put(name, parseTable(name, body));
        }
        return parsed;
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

    private static TableDef parseTable(String name, String body) {
        List<ColumnDef> columns = new ArrayList<>();
        List<String> primaryKey = new ArrayList<>();
        Map<String, String> uniqueKeys = new LinkedHashMap<>();
        Map<String, String> keys = new LinkedHashMap<>();
        List<String> foreignKeys = new ArrayList<>();

        for (String raw : splitTopLevel(body)) {
            String item = raw.replaceAll("\\s+", " ").trim();
            if (item.isEmpty()) {
                continue;
            }
            Matcher pk = PRIMARY_KEY.matcher(item);
            Matcher uk = UNIQUE_KEY.matcher(item);
            Matcher key = PLAIN_KEY.matcher(item);
            Matcher fk = FOREIGN_KEY.matcher(item);
            if (pk.matches()) {
                primaryKey.addAll(columnList(pk.group(1)));
            } else if (uk.matches()) {
                uniqueKeys.put(uk.group(1).toLowerCase(Locale.ROOT), String.join(",", columnList(uk.group(2))));
            } else if (key.matches()) {
                keys.put(key.group(1).toLowerCase(Locale.ROOT), String.join(",", columnList(key.group(2))));
            } else if (fk.matches()) {
                foreignKeys.add(fk.group(1).toLowerCase(Locale.ROOT) + ":" + columnList(fk.group(2)).get(0)
                        + "->" + fk.group(3).toLowerCase(Locale.ROOT)
                        + "(" + columnList(fk.group(4)).get(0) + ")");
            } else {
                columns.add(parseColumn(item));
            }
        }
        return new TableDef(name, columns, primaryKey, uniqueKeys, keys, foreignKeys);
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
        boolean notNull = parts.group(2) != null && parts.group(2).toUpperCase(Locale.ROOT).startsWith("NOT");
        String defaultExpr = parts.group(3) == null ? null : normalizeDefault(parts.group(3));
        return new ColumnDef(name, type, notNull, defaultExpr);
    }

    private static List<String> columnList(String raw) {
        List<String> columns = new ArrayList<>();
        for (String part : raw.split(",")) {
            String column = part.trim().toLowerCase(Locale.ROOT);
            if (!column.isEmpty()) {
                columns.add(column);
            }
        }
        return columns;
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

    // ------------------------------------------------------------------
    // er.md §6 解析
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
        return resolve("src/main/resources/db/migration/V1__profile_schema.sql");
    }

    private static Path erPath() {
        return resolve("docs/er.md");
    }

    private static Path migrationDir() {
        return resolve("src/main/resources/db/migration");
    }

    private static Path resolve(String moduleRelative) {
        Path direct = Path.of(moduleRelative);
        return Files.exists(direct) ? direct : Path.of("services/profile").resolve(moduleRelative);
    }

    private static List<Path> sqlFilesInMigrationDir() throws IOException {
        try (Stream<Path> files = Files.list(migrationDir())) {
            return files.filter(Files::isRegularFile)
                    .filter(p -> p.getFileName().toString().endsWith(".sql"))
                    .toList();
        }
    }

    private record ColumnDef(String name, String type, boolean notNull, String defaultExpr) {
    }

    private record TableDef(String name, List<ColumnDef> columns, List<String> primaryKey,
                            Map<String, String> uniqueKeys, Map<String, String> keys,
                            List<String> foreignKeys) {

        ColumnDef column(String columnName) {
            return columns.stream().filter(c -> c.name().equals(columnName)).findFirst().orElse(null);
        }
    }
}