package com.msz.cred.pojo.entity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 1.4 验收：用反射把 {@code pojo/entity} 的 8 个实体与 `services/cred/docs/er.md` §6 数据字典逐列比对。
 *
 * <p>断言四件事：① 每表属性数与 §6 列数一致、属性名 = 列名 camelCase 一一对应；
 * ② 每列 Java 类型类别与 §6 类型一致（bigint→long、int→Integer、tinyint(1)→boolean、
 * varchar/enum/JSON→String、decimal→BigDecimal、datetime(3)→LocalDateTime、date→LocalDate）；
 * ③ JSON 列必须由 {@code String} 承载；④ 「密文」列必须带 {@code @Encrypted} 且级别为 §6 标注的 L1/L2。</p>
 *
 * <p>期望清单在本类里显式抄录一份（作为独立断言源），另有一条用例在能定位到 er.md 时
 * 直接解析 §6.1~§6.8 的表格再比一次，保证「实体 ↔ er.md」不会随文档改列而漂移。
 * 测试不连接 MySQL / Redis。</p>
 */
class CredEntitySchemaTest {

    /** §6 列规格：列名 + Java 类型 + 是否 JSON 列 + 密文级别（null = 非密文）。 */
    private record Column(String name, Class<?> javaType, boolean jsonText, String encryptedLevel) {
    }

    /** 一张表：实体类 + 按 §6 顺序排列的列。 */
    private record EntitySpec(Class<?> type, List<Column> columns) {
    }

    /** er.md §6 表格行：列名 + SQL 类型 + 说明（说明里带「密文」标注）。 */
    private record ErColumn(String name, String sqlType, String note) {
    }

    private static Column col(String name, Class<?> javaType) {
        return new Column(name, javaType, false, null);
    }

    private static Column jsonText(String name) {
        return new Column(name, String.class, true, null);
    }

    private static Column enc(String name, String level) {
        return new Column(name, String.class, false, level);
    }

    private static Map<String, EntitySpec> specs() {
        Map<String, EntitySpec> specs = new LinkedHashMap<>();
        specs.put("merchant", new EntitySpec(Merchant.class, List.of(
                col("merchant_id", long.class),
                col("account_id", long.class),
                enc("name", "L1"),
                col("category", String.class),
                enc("license_no", "L2"),
                col("license_no_hash", String.class),
                enc("legal_person", "L1"),
                col("scope", String.class),
                enc("contact", "L2"),
                col("audit_status", String.class),
                col("age_gate_restricted", boolean.class),
                col("age_gate_updated_at", LocalDateTime.class),
                col("created_at", LocalDateTime.class),
                col("updated_at", LocalDateTime.class))));
        specs.put("merchant_archive", new EntitySpec(MerchantArchive.class, List.of(
                col("merchant_id", long.class),
                col("name", String.class),
                col("category", String.class),
                jsonText("license_json"),
                jsonText("punishments"),
                jsonText("inspections"),
                col("complaint_rate", BigDecimal.class),
                col("review_rate", BigDecimal.class),
                col("credit_score", BigDecimal.class),
                jsonText("anomaly_tags"),
                col("price_version", Integer.class),
                col("updated_at", LocalDateTime.class))));
        specs.put("price_list", new EntitySpec(PriceList.class, List.of(
                col("price_list_id", long.class),
                col("merchant_id", long.class),
                col("version", Integer.class),
                jsonText("items"),
                col("status", String.class),
                col("updated_by", long.class),
                col("created_at", LocalDateTime.class),
                col("updated_at", LocalDateTime.class))));
        specs.put("commitment", new EntitySpec(Commitment.class, List.of(
                col("merchant_id", long.class),
                col("commit_type", String.class),
                col("status", String.class),
                col("reason", String.class),
                col("committed_at", LocalDateTime.class),
                col("updated_at", LocalDateTime.class))));
        specs.put("person", new EntitySpec(Person.class, List.of(
                col("person_id", long.class),
                col("account_id", long.class),
                enc("name", "L1"),
                enc("id_no", "L1"),
                col("occupation", String.class),
                col("audit_status", String.class),
                col("created_at", LocalDateTime.class),
                col("updated_at", LocalDateTime.class))));
        specs.put("certificate", new EntitySpec(Certificate.class, List.of(
                col("certificate_id", long.class),
                col("subject_type", String.class),
                col("subject_id", long.class),
                col("cert_type", String.class),
                col("cert_name", String.class),
                col("file_url", String.class),
                jsonText("ocr_result"),
                col("audit_status", String.class),
                col("cert_status", String.class),
                col("valid_to", LocalDate.class),
                col("created_at", LocalDateTime.class),
                col("updated_at", LocalDateTime.class))));
        specs.put("credit_score", new EntitySpec(CreditScore.class, List.of(
                col("subject_type", String.class),
                col("subject_id", long.class),
                col("score", BigDecimal.class),
                jsonText("dims"),
                jsonText("deductions"),
                col("trusted", boolean.class),
                col("version", Integer.class),
                col("updated_source", String.class),
                col("updated_at", LocalDateTime.class))));
        specs.put("redblack", new EntitySpec(RedBlack.class, List.of(
                col("redblack_id", long.class),
                col("subject_type", String.class),
                col("subject_id", long.class),
                col("name", String.class),
                col("list_type", String.class),
                col("score", BigDecimal.class),
                col("reason", String.class),
                col("category", String.class),
                col("effective_at", LocalDateTime.class),
                col("updated_at", LocalDateTime.class))));
        return specs;
    }

    @Test
    @DisplayName("8 张表 79 列：属性数 / 属性名（camelCase）/ 类型类别与 er.md §6 逐条一致")
    void entityFieldsMatchErSection6ColumnList() {
        Map<String, EntitySpec> specs = specs();
        assertEquals(8, specs.size(), "er.md §6 数据域是 8 张表");
        int total = 0;
        for (Map.Entry<String, EntitySpec> entry : specs.entrySet()) {
            String table = entry.getKey();
            EntitySpec spec = entry.getValue();
            List<Field> fields = persistentFields(spec.type());
            assertEquals(spec.columns().size(), fields.size(),
                    table + " 属性数应与 er.md §" + sectionOf(table) + " 列数一致");

            List<String> expectedNames = spec.columns().stream().map(Column::name).collect(Collectors.toList());
            List<String> actualNames = fields.stream().map(Field::getName).collect(Collectors.toList());
            assertEquals(expectedNames.stream().map(CredEntitySchemaTest::camelCase).collect(Collectors.toList()),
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
        assertEquals(79, total, "8 表列数合计（§6.1 14 + §6.2 12 + §6.3 8 + §6.4 6 + §6.5 8 + §6.6 12 + §6.7 9 + §6.8 10）");
    }

    @Test
    @DisplayName("JSON 列（items/dims/deductions/anomaly_tags 等）以 String 承载")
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
                assertNull(field.getAnnotation(Encrypted.class),
                        entry.getKey() + "." + column.name() + " 不属密文列");
            }
        }
        assertEquals(8, jsonColumns, "JSON 列应为 license_json/punishments/inspections/anomaly_tags/items/ocr_result/dims/deductions");
    }

    @Test
    @DisplayName("密文列带 @Encrypted 且级别与 er.md 的 L1/L2 标注一致，非密文列不得误标")
    void encryptedColumnsAreMarkedWithLevel() {
        List<String> marked = new ArrayList<>();
        for (Map.Entry<String, EntitySpec> entry : specs().entrySet()) {
            Class<?> type = entry.getValue().type();
            Map<String, String> expected = entry.getValue().columns().stream()
                    .filter((c) -> c.encryptedLevel() != null)
                    .collect(Collectors.toMap(Column::name, Column::encryptedLevel));
            for (Field field : persistentFields(type)) {
                Encrypted annotation = field.getAnnotation(Encrypted.class);
                String columnName = snakeCase(field.getName());
                if (expected.containsKey(columnName)) {
                    assertNotNull(annotation, entry.getKey() + "." + columnName + " 是 L1/L2 密文列，必须带 @Encrypted");
                    assertEquals(expected.get(columnName), annotation.level(),
                            entry.getKey() + "." + columnName + " 加密级别应为 " + expected.get(columnName));
                    assertEquals(String.class, field.getType(), entry.getKey() + "." + columnName + " 密文列应以 String 承载");
                    marked.add(entry.getKey() + "." + columnName + ":" + annotation.level());
                } else {
                    assertNull(annotation,
                            entry.getKey() + "." + columnName + " 在 er.md §6 未标注密文，不得误加 @Encrypted");
                }
            }
        }
        assertTrue(marked.containsAll(List.of(
                        "merchant.legal_person:L1",
                        "merchant.license_no:L2",
                        "merchant.contact:L2",
                        "person.name:L1",
                        "person.id_no:L1")),
                "spec「脱敏输出与分级授权」列出的 L1/L2 字段必须全部标注，实际=" + marked);
        assertTrue(marked.contains("merchant.name:L1"),
                "er.md §7.1「安全」把 merchant.name 一并列为 L1 密文，实际=" + marked);
    }

    @Test
    @DisplayName("直接解析 er.md §6.1~§6.8 表格：列名 / 类型类别 / 密文标注与实体一致")
    void erDocumentMatchesEntityColumns() throws IOException {
        Path erDoc = erDocPath();
        Assumptions.assumeTrue(erDoc != null, "未找到 services/cred/docs/er.md，跳过文档交叉校验");
        Map<String, List<ErColumn>> documented = parseErSection6(Files.readString(erDoc, StandardCharsets.UTF_8));
        assertEquals(8, documented.size(), "应解析出 §6.1~§6.8 共 8 张表：" + documented.keySet());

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
                if (er.note().contains("密文")) {
                    String level = er.note().contains("L1") ? "L1" : "L2";
                    assertEquals(level, spec.encryptedLevel(),
                            table + "." + er.name() + " er.md 标注 " + level + " 密文");
                }
            }
        }
    }

    @Test
    @DisplayName("主键策略：单表雪花主键为 long；credit_score 用 (subject_type, subject_id) 联合主键，不造代理 id")
    void primaryKeysFollowErSection54() {
        Map<Class<?>, String> singlePk = Map.of(
                Merchant.class, "merchantId",
                MerchantArchive.class, "merchantId",
                PriceList.class, "priceListId",
                Commitment.class, "merchantId",
                Person.class, "personId",
                Certificate.class, "certificateId",
                RedBlack.class, "redblackId");
        for (Map.Entry<Class<?>, String> entry : singlePk.entrySet()) {
            Field pk = fieldOf(entry.getKey(), entry.getValue());
            assertEquals(long.class, pk.getType(), entry.getKey().getSimpleName() + "." + entry.getValue() + " 应为 long");
            assertEquals(1, persistentFields(entry.getKey()).stream()
                            .filter((f) -> f.getName().equals(entry.getValue())).count(),
                    entry.getKey().getSimpleName() + " 主键字段应唯一");
        }
        List<String> creditScoreFields = persistentFields(CreditScore.class).stream()
                .map(Field::getName).collect(Collectors.toList());
        assertTrue(creditScoreFields.containsAll(List.of("subjectType", "subjectId")),
                "credit_score 的联合主键是 (subject_type, subject_id)");
        assertFalse(creditScoreFields.contains("id"), "credit_score 不得凭空造代理主键 id");
        assertTrue(persistentFields(Merchant.class).stream().noneMatch((f) -> f.getName().equals("deleted")),
                "er.md 无 deleted 列，实体不得自造软删除字段");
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
        List<Path> candidates = List.of(Path.of("docs", "er.md"), Path.of("services", "cred", "docs", "er.md"));
        for (Path candidate : candidates) {
            if (Files.isRegularFile(candidate)) {
                return candidate.toAbsolutePath();
            }
        }
        return null;
    }

    private static final Pattern SECTION_HEADING = Pattern.compile("^###\\s+6\\.\\d+\\s+`?([a-z_]+)`?.*$");
    private static final Pattern SEPARATOR = Pattern.compile("[-: ]+");

    /** 解析 er.md §6.1~§6.8 的「字段 / 类型 / 空 / 键 / 默认 / 说明」表格。 */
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
            return BigDecimal.class;
        }
        if (type.startsWith("datetime")) {
            return LocalDateTime.class;
        }
        if (type.startsWith("date")) {
            return LocalDate.class;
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

    private static String snakeCase(String camel) {
        StringBuilder out = new StringBuilder(camel.length() + 4);
        for (int i = 0; i < camel.length(); i++) {
            char c = camel.charAt(i);
            if (Character.isUpperCase(c)) {
                out.append('_').append(Character.toLowerCase(c));
            } else {
                out.append(c);
            }
        }
        return out.toString();
    }

    private static String sectionOf(String table) {
        return switch (table) {
            case "merchant" -> "6.1";
            case "merchant_archive" -> "6.2";
            case "price_list" -> "6.3";
            case "commitment" -> "6.4";
            case "person" -> "6.5";
            case "certificate" -> "6.6";
            case "credit_score" -> "6.7";
            case "redblack" -> "6.8";
            default -> "6";
        };
    }

    /** 保持 Set 导入的可读用途：加密级别只允许 L1/L2。 */
    @Test
    @DisplayName("加密级别取值只有 L1/L2 两档")
    void encryptedLevelVocabularyIsL1OrL2() {
        Set<String> allowed = Set.of("L1", "L2");
        for (EntitySpec spec : specs().values()) {
            for (Field field : persistentFields(spec.type())) {
                Encrypted annotation = field.getAnnotation(Encrypted.class);
                if (annotation != null) {
                    assertTrue(allowed.contains(annotation.level()),
                            spec.type().getSimpleName() + "." + field.getName() + " 级别非 L1/L2：" + annotation.level());
                }
            }
        }
    }
}