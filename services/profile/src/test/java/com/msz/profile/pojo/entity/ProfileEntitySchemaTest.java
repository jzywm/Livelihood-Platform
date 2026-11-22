package com.msz.profile.pojo.entity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 2.3 验收：用反射把 {@code pojo/entity} 的 3 个实体与 {@code services/profile/docs/er.md}
 * §6.1~§6.3 数据字典逐列比对。
 *
 * <p>断言四件事：① 每表属性数与 §6 列数一致、属性名 = 列名 camelCase 一一对应（顺序一致）；
 * ② 每列 Java 类型类别与 §6 类型一致（bigint→long、tinyint(1)→boolean、varchar/enum/JSON→String、
 * datetime(3)→LocalDateTime）；③ JSON 列必须由 {@code String} 承载；④ 主键字段为 {@code long}，
 * 不自造 er.md 之外的列。另有一条用例直接解析 er.md §6.1~§6.3 表格再比一次，保证「实体 ↔ 文档」
 * 不随文档改列而漂移。测试不连接 MySQL / Redis。</p>
 *
 * <p><b>密文列</b>：{@code tags} / {@code sources} 的加密由 {@code EncryptedStringTypeHandler} 在
 * Mapper 边界完成（见 {@code repository/ProfileMapperSqlTest}），实体本身只承载明文 JSON 文本，
 * 因此本测试只断言它们是 {@code String}，不引入额外注解。</p>
 */
class ProfileEntitySchemaTest {

    /** §6 列规格：列名 + Java 类型 + 是否 JSON 列。 */
    private record Column(String name, Class<?> javaType, boolean jsonText) {
    }

    /** 一张表：实体类 + 按 §6 顺序排列的列。 */
    private record EntitySpec(Class<?> type, List<Column> columns) {
    }

    /** er.md §6 表格行：列名 + SQL 类型 + 说明（说明里带「密文」标注）。 */
    private record ErColumn(String name, String sqlType, String note) {
    }

    private static Column col(String name, Class<?> javaType) {
        return new Column(name, javaType, false);
    }

    private static Column jsonText(String name) {
        return new Column(name, String.class, true);
    }

    private static Map<String, EntitySpec> specs() {
        Map<String, EntitySpec> specs = new LinkedHashMap<>();
        specs.put("profile", new EntitySpec(Profile.class, List.of(
                col("account_id", long.class),
                jsonText("tags"),
                jsonText("sources"),
                col("auth_status", String.class),
                jsonText("interests"),
                col("occupation", String.class),
                col("city", String.class),
                col("status", String.class),
                col("deleted_at", LocalDateTime.class),
                col("cleanup_deadline", LocalDateTime.class),
                col("created_at", LocalDateTime.class),
                col("updated_at", LocalDateTime.class))));
        specs.put("profile_auth", new EntitySpec(ProfileAuth.class, List.of(
                col("auth_id", long.class),
                col("account_id", long.class),
                col("source_type", String.class),
                col("authorized", boolean.class),
                col("revoked_at", LocalDateTime.class),
                col("created_at", LocalDateTime.class),
                col("updated_at", LocalDateTime.class))));
        specs.put("profile_audit", new EntitySpec(ProfileAudit.class, List.of(
                col("audit_id", long.class),
                col("account_id", long.class),
                col("action", String.class),
                col("detail", String.class),
                jsonText("snapshot"),
                col("created_at", LocalDateTime.class))));
        return specs;
    }

    @Test
    @DisplayName("3 张表 25 列：属性数 / 属性名（camelCase）/ 类型类别与 er.md §6.1~§6.3 逐条一致")
    void entityFieldsMatchErSection6ColumnList() {
        Map<String, EntitySpec> specs = specs();
        assertEquals(3, specs.size(), "er.md §6.1~§6.3 是 3 张表");
        int total = 0;
        for (Map.Entry<String, EntitySpec> entry : specs.entrySet()) {
            String table = entry.getKey();
            EntitySpec spec = entry.getValue();
            List<Field> fields = persistentFields(spec.type());
            assertEquals(spec.columns().size(), fields.size(),
                    table + " 属性数应与 er.md §" + sectionOf(table) + " 列数一致");

            List<String> expectedNames = spec.columns().stream().map(Column::name).collect(Collectors.toList());
            List<String> actualNames = fields.stream().map(Field::getName).collect(Collectors.toList());
            assertEquals(expectedNames.stream().map(ProfileEntitySchemaTest::camelCase).collect(Collectors.toList()),
                    actualNames, table + " 属性名应为列名 camelCase 且顺序与 er.md 一致");

            for (int i = 0; i < fields.size(); i++) {
                Field field = fields.get(i);
                Column column = spec.columns().get(i);
                assertEquals(column.javaType(), field.getType(),
                        table + "." + column.name() + " 类型类别与 er.md §6 不一致");
                assertTrue(Modifier.isPrivate(field.getModifiers()),
                        table + "." + field.getName() + " 应为 private 字段");
                assertAccessors(spec.type(), field.getName(), column.javaType());
            }
            assertNoBusinessMethods(spec.type());
            total += spec.columns().size();
        }
        assertEquals(25, total, "3 表列数合计（§6.1 12 + §6.2 7 + §6.3 6）");
    }

    @Test
    @DisplayName("JSON 列（tags/sources/interests/snapshot）以 String 承载 JSON 文本")
    void jsonColumnsAreCarriedAsString() {
        int jsonColumns = 0;
        for (Map.Entry<String, EntitySpec> entry : specs().entrySet()) {
            for (Column column : entry.getValue().columns()) {
                if (!column.jsonText()) {
                    continue;
                }
                jsonColumns++;
                Field field = fieldOf(entry.getValue().type(), camelCase(column.name()));
                assertEquals(String.class, field.getType(),
                        entry.getKey() + "." + column.name() + " 是 JSON 列，必须以 String 承载 JSON 文本");
            }
        }
        assertEquals(4, jsonColumns, "JSON 列应为 tags/sources/interests/snapshot");
    }

    @Test
    @DisplayName("主键策略：profile.account_id / profile_auth.auth_id / profile_audit.audit_id 均为 long")
    void primaryKeysFollowErSection54() {
        Map<Class<?>, String> singlePk = Map.of(
                Profile.class, "accountId",
                ProfileAuth.class, "authId",
                ProfileAudit.class, "auditId");
        for (Map.Entry<Class<?>, String> entry : singlePk.entrySet()) {
            Field pk = fieldOf(entry.getKey(), entry.getValue());
            assertEquals(long.class, pk.getType(),
                    entry.getKey().getSimpleName() + "." + entry.getValue() + " 应为 long");
            assertEquals(1, persistentFields(entry.getKey()).stream()
                            .filter((f) -> f.getName().equals(entry.getValue())).count(),
                    entry.getKey().getSimpleName() + " 主键字段应唯一");
        }
        assertFalse(persistentFields(Profile.class).stream().anyMatch((f) -> f.getName().equals("deleted")),
                "er.md 无 deleted 列，实体不得自造软删除字段（软删走 status + deleted_at）");
        assertFalse(persistentFields(ProfileAuth.class).stream().anyMatch((f) -> f.getName().equals("id")),
                "profile_auth 主键是 auth_id，不得另造 id");
        assertFalse(persistentFields(ProfileAudit.class).stream().anyMatch((f) -> f.getName().equals("id")),
                "profile_audit 主键是 audit_id，不得另造 id");
    }

    @Test
    @DisplayName("直接解析 er.md §6.1~§6.3 表格：列名 / 类型类别与实体一致，tags/sources 标注为密文")
    void erDocumentMatchesEntityColumns() throws IOException {
        Path erDoc = erDocPath();
        Assumptions.assumeTrue(erDoc != null, "未找到 services/profile/docs/er.md，跳过文档交叉校验");
        Map<String, List<ErColumn>> documented = parseErSection6(Files.readString(erDoc, StandardCharsets.UTF_8));

        for (Map.Entry<String, EntitySpec> entry : specs().entrySet()) {
            String table = entry.getKey();
            List<ErColumn> erColumns = documented.get(table);
            assertNotNull(erColumns, "er.md §6 缺少表 " + table);
            List<Column> specColumns = entry.getValue().columns();
            assertEquals(erColumns.size(), specColumns.size(), table + " 列数与 er.md §6 不一致");
            for (int i = 0; i < erColumns.size(); i++) {
                ErColumn er = erColumns.get(i);
                Column spec = specColumns.get(i);
                assertEquals(er.name(), spec.name(), table + " 第 " + (i + 1) + " 列列名与 er.md 不一致");
                assertEquals(javaTypeOf(er.sqlType()), spec.javaType(),
                        table + "." + er.name() + "（" + er.sqlType() + "）Java 类型类别不符");
                boolean documentedCipher = er.note().contains("密文");
                boolean expectedCipher = "profile".equals(table)
                        && ("tags".equals(er.name()) || "sources".equals(er.name()));
                assertEquals(expectedCipher, documentedCipher,
                        table + "." + er.name() + " 的密文标注与实体口径不一致（profile.tags/sources 标密文）");
            }
        }
    }

    // ── 断言辅助 ──────────────────────────────────────────────────────────────

    /** 持久化字段：排除 static / synthetic，按声明顺序返回（与 §6 列序对齐）。 */
    private static List<Field> persistentFields(Class<?> type) {
        return Arrays.stream(type.getDeclaredFields())
                .filter((f) -> !Modifier.isStatic(f.getModifiers()) && !f.isSynthetic())
                .collect(Collectors.toList());
    }

    private static void assertAccessors(Class<?> type, String fieldName, Class<?> javaType) {
        String suffix = Character.toUpperCase(fieldName.charAt(0)) + fieldName.substring(1);
        String getter = (javaType == boolean.class || javaType == Boolean.class) ? "is" + suffix : "get" + suffix;
        try {
            Method get = type.getDeclaredMethod(getter);
            assertEquals(javaType, get.getReturnType(), type.getSimpleName() + "." + getter + "() 返回类型不符");
            Method set = type.getDeclaredMethod("set" + suffix, javaType);
            assertEquals(void.class, set.getReturnType(), type.getSimpleName() + ".set" + suffix + "() 应返回 void");
        } catch (NoSuchMethodException e) {
            throw new AssertionError(type.getSimpleName() + " 缺少 " + fieldName + " 的属性访问器", e);
        }
    }

    /** G-08 口径：pojo/entity 只允许属性访问器，不得出现业务方法。 */
    private static void assertNoBusinessMethods(Class<?> type) {
        List<String> illegal = Arrays.stream(type.getDeclaredMethods())
                .filter((m) -> !Modifier.isStatic(m.getModifiers()) && !m.isSynthetic())
                .map(Method::getName)
                .filter((name) -> !(name.matches("(get|is)[A-Z]\\w*") || name.matches("set[A-Z]\\w*")))
                .collect(Collectors.toList());
        assertTrue(illegal.isEmpty(), type.getSimpleName() + " 只应有 getter/setter，实际多出 " + illegal);
    }

    private static Field fieldOf(Class<?> type, String fieldName) {
        try {
            return type.getDeclaredField(fieldName);
        } catch (NoSuchFieldException e) {
            throw new AssertionError(type.getSimpleName() + " 缺少字段 " + fieldName, e);
        }
    }

    private static Path erDocPath() {
        List<Path> candidates = List.of(Path.of("docs", "er.md"), Path.of("services", "profile", "docs", "er.md"));
        for (Path candidate : candidates) {
            if (Files.isRegularFile(candidate)) {
                return candidate.toAbsolutePath();
            }
        }
        return null;
    }

    private static final Pattern SECTION_HEADING = Pattern.compile("^###\\s+6\\.\\d+\\s+`?([a-z_]+)`?.*$");
    private static final Pattern SEPARATOR = Pattern.compile("[-: ]+");

    /** 解析 er.md §6.1~§6.9 的「字段 / 类型 / 空 / 键 / 默认 / 说明」表格。 */
    private static Map<String, List<ErColumn>> parseErSection6(String markdown) {
        Map<String, List<ErColumn>> tables = new LinkedHashMap<>();
        String current = null;
        for (String rawLine : markdown.split("\\R")) {
            String line = rawLine.trim();
            Matcher heading = SECTION_HEADING.matcher(line);
            if (heading.matches()) {
                current = heading.group(1);
                tables.put(current, new ArrayList<>());
                continue;
            }
            if (line.startsWith("#") || line.startsWith("---")) {
                current = null;
                continue;
            }
            if (current == null || !line.startsWith("|")) {
                continue;
            }
            String[] cells = line.split("\\|", -1);
            if (cells.length < 7) {
                continue;
            }
            String name = cells[1].replace("`", "").trim();
            String sqlType = cells[2].trim();
            if (name.isEmpty() || name.equals("字段") || SEPARATOR.matcher(name).matches()) {
                continue;
            }
            tables.get(current).add(new ErColumn(name, sqlType, cells[6].trim()));
        }
        return tables;
    }

    /** er.md §6 的 SQL 类型 → 实体 Java 类型类别（本文档固定的映射口径）。 */
    private static Class<?> javaTypeOf(String sqlType) {
        String type = sqlType.toLowerCase(Locale.ROOT).replace("unsigned", "").trim();
        if (type.startsWith("bigint")) {
            return long.class;
        }
        if (type.startsWith("tinyint")) {
            return boolean.class;
        }
        if (type.startsWith("int")) {
            return Integer.class;
        }
        if (type.startsWith("varchar") || type.startsWith("enum") || type.startsWith("json")) {
            return String.class;
        }
        if (type.startsWith("decimal")) {
            return java.math.BigDecimal.class;
        }
        if (type.startsWith("datetime")) {
            return LocalDateTime.class;
        }
        throw new AssertionError("er.md §6 出现未纳入映射的列类型：" + sqlType);
    }

    private static String camelCase(String snake) {
        StringBuilder out = new StringBuilder(snake.length());
        boolean upper = false;
        for (char c : snake.toCharArray()) {
            if (c == '_') {
                upper = true;
            } else if (upper) {
                out.append(Character.toUpperCase(c));
                upper = false;
            } else {
                out.append(c);
            }
        }
        return out.toString();
    }

    private static String sectionOf(String table) {
        return switch (table) {
            case "profile" -> "6.1";
            case "profile_auth" -> "6.2";
            case "profile_audit" -> "6.3";
            default -> "6";
        };
    }
}