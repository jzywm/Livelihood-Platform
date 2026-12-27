package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler;
import java.io.IOException;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Result;
import org.apache.ibatis.annotations.Results;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 1.5 验收：8 个 Mapper 的注解 SQL 静态断言。
 *
 * <p>四类断言：① 每条语句只引用 {@code er.md} §6 定义的 8 张表；② 语句里出现的每个标识符
 * 都必须是该表的列名（或 SQL 关键字），不出现 {@code SELECT *}、不出现跨表 {@code JOIN} 拼接；
 * ③ 条件更新（版本锁/状态锁）必须把锁条件写在 {@code WHERE} 里；④ L1/L2 密文列必须挂
 * {@link EncryptedStringTypeHandler}（写入用 {@code typeHandler=}，读取用 {@code @Result}）。</p>
 *
 * <p>本测试只读源码注解与 {@code docs/er.md}，不连真实 MySQL。</p>
 */
class CredMapperSqlTest {

    private static final List<Class<?>> MAPPERS = List.of(
            MerchantMapper.class,
            MerchantArchiveMapper.class,
            PriceListMapper.class,
            CommitmentMapper.class,
            PersonMapper.class,
            CertificateMapper.class,
            CreditScoreMapper.class,
            RedBlackMapper.class);

    /** 注解 SQL 里出现的 SQL 关键字（列名断言时放行）。 */
    private static final Set<String> KEYWORDS = Set.of(
            "select", "from", "where", "and", "or", "is", "null", "not",
            "insert", "into", "values", "update", "set", "delete",
            "order", "by", "desc", "asc", "limit", "offset", "count",
            "on", "duplicate", "key", "like",
            // 分页窗口函数（仍为单表 SQL，不引入 JOIN）
            "over", "as");

    /** 窗口函数的输出别名（非表列，仅用于一次查询同时返回 total_count）。 */
    private static final Set<String> PROJECTION_ALIASES = Set.of("total_count");

    private static final Pattern TABLE_PATTERN =
            Pattern.compile("\\b(?:FROM|INTO|UPDATE)\\s+([a-z_][a-z0-9_]*)",
                    Pattern.CASE_INSENSITIVE);
    private static final Pattern IDENTIFIER = Pattern.compile("[a-z_][a-z0-9_]*");
    private static final Pattern PLACEHOLDER = Pattern.compile("#\\{[^}]*\\}");
    private static final Pattern ER_HEADING =
            Pattern.compile("^###\\s+6\\.\\d+\\s+([A-Za-z_][A-Za-z0-9_]*)");
    private static final Pattern ER_SEPARATOR = Pattern.compile("^\\|[-\\s:|]+\\|$");

    private static Map<String, Set<String>> erColumns;
    private static List<SqlStatement> statements;

    @BeforeAll
    static void load() throws IOException {
        erColumns = parseErColumns();
        statements = new ArrayList<>();
        for (Class<?> mapper : MAPPERS) {
            statements.addAll(statementsOf(mapper));
        }
    }

    @Test
    @DisplayName("8 个 Mapper 都已声明 SQL，且只引用 er.md §6 的 8 张表")
    void onlyErTablesAreReferenced() {
        assertThat(statements).as("8 个 Mapper 至少各有一条注解 SQL").hasSizeGreaterThanOrEqualTo(8);
        assertThat(statements.stream().map(s -> s.mapper().getSimpleName()).distinct())
                .containsExactlyInAnyOrderElementsOf(MAPPERS.stream().map(Class::getSimpleName).toList());
        for (SqlStatement statement : statements) {
            String table = tableOf(statement.sql());
            assertThat(table)
                    .as("%s#%s 必须能解析出唯一目标表", statement.mapper().getSimpleName(), statement.method())
                    .isNotNull();
            assertThat(erColumns.keySet())
                    .as("%s#%s 的表名 %s 必须与 er.md §6 表名一致",
                            statement.mapper().getSimpleName(), statement.method(), table)
                    .contains(table);
        }
        assertThat(erColumns.keySet()).containsExactlyInAnyOrder(
                "merchant", "merchant_archive", "price_list", "commitment",
                "person", "certificate", "credit_score", "redblack");
    }

    @Test
    @DisplayName("SQL 只引用所属表的 er.md 列名：无 SELECT *、无跨表 JOIN 拼接")
    void onlyErColumnsAreReferencedAndNoSelectStarOrJoin() {
        for (SqlStatement statement : statements) {
            String label = statement.mapper().getSimpleName() + "#" + statement.method();
            String upper = statement.sql().toUpperCase(Locale.ROOT);
            assertThat(upper).as("%s 不得出现 SELECT *", label).doesNotContain("SELECT *");
            assertThat(upper).as("%s 不得跨表 JOIN（任务 1.5 要求单表 SQL）", label).doesNotContain(" JOIN ");

            String table = tableOf(statement.sql());
            Set<String> allowed = new LinkedHashSet<>(erColumns.get(table));
            allowed.addAll(KEYWORDS);
            allowed.addAll(erColumns.keySet());
            allowed.addAll(PROJECTION_ALIASES);
            for (String identifier : identifiers(statement.sql())) {
                assertThat(allowed)
                        .as("%s 引用的标识符 %s 必须是 %s 的 er.md 列名或 SQL 关键字", label, identifier, table)
                        .contains(identifier);
            }
        }
    }

    @Test
    @DisplayName("条件更新（版本锁/状态锁）把锁条件写在 WHERE 里，且所有 UPDATE/DELETE 都带 WHERE")
    void conditionalUpdatesCarryLocksInWhereClause() {
        for (SqlStatement statement : statements) {
            String upper = statement.sql().toUpperCase(Locale.ROOT);
            if (statement.annotation().equals(Update.class) || statement.annotation().equals(Delete.class)) {
                assertThat(upper)
                        .as("%s#%s 的 UPDATE/DELETE 必须带 WHERE", statement.mapper().getSimpleName(),
                                statement.method())
                        .contains(" WHERE ");
            }
        }
        assertThat(sqlOf(MerchantMapper.class, "updateAuditStatus"))
                .as("核验状态锁：当前状态必须写进 WHERE")
                .contains("WHERE merchant_id = #{merchantId} AND audit_status = #{expectedStatus}");
        assertThat(sqlOf(CommitmentMapper.class, "updateStatus"))
                .as("承诺状态锁：当前状态必须写进 WHERE")
                .contains("WHERE merchant_id = #{merchantId} AND status = #{expectedStatus}");
        assertThat(sqlOf(MerchantArchiveMapper.class, "advancePriceVersion"))
                .as("价目版本锁：price_version 必须写进 WHERE")
                .contains("WHERE merchant_id = #{merchantId} AND price_version = #{expectedVersion}");
        assertThat(sqlOf(CreditScoreMapper.class, "updateWithVersion"))
                .as("信用分版本锁：version 必须写进 WHERE")
                .contains("AND version = #{expectedVersion}");
    }

    @Test
    @DisplayName("L1/L2 密文列写入挂 typeHandler，读取用 @Result 解密")
    void encryptedColumnsUseTypeHandler() throws NoSuchMethodException {
        String enc = MerchantMapper.ENC;
        assertThat(enc).isEqualTo(EncryptedStringTypeHandler.class.getName());

        String merchantInsert = sqlOf(MerchantMapper.class, "insert");
        for (String property : List.of("name", "licenseNo", "legalPerson", "contact")) {
            assertThat(merchantInsert)
                    .as("merchant.%s 是密文列（er.md §7.1 安全）", property)
                    .contains("#{" + property + ",typeHandler=" + enc + "}");
        }
        assertThat(sqlOf(MerchantMapper.class, "updateProfile"))
                .contains("#{name,typeHandler=" + enc + "}")
                .contains("#{contact,typeHandler=" + enc + "}");

        String personInsert = sqlOf(PersonMapper.class, "insert");
        assertThat(personInsert)
                .contains("#{name,typeHandler=" + enc + "}")
                .contains("#{idNo,typeHandler=" + enc + "}");

        assertThat(encryptedResultProperties(MerchantMapper.class, "selectById"))
                .containsExactlyInAnyOrder("name", "licenseNo", "legalPerson", "contact");
        assertThat(encryptedResultProperties(MerchantMapper.class, "selectByAccountId"))
                .containsExactlyInAnyOrder("name", "licenseNo", "legalPerson", "contact");
        assertThat(encryptedResultProperties(MerchantMapper.class, "selectByLicenseNoHash"))
                .containsExactlyInAnyOrder("name", "licenseNo", "legalPerson", "contact");
        assertThat(encryptedResultProperties(PersonMapper.class, "selectById"))
                .containsExactlyInAnyOrder("name", "idNo");
        assertThat(encryptedResultProperties(PersonMapper.class, "selectByAccountId"))
                .containsExactlyInAnyOrder("name", "idNo");
    }

    @Test
    @DisplayName("@Encrypted 注解是密文列唯一依据：Mapper 的 typeHandler 列与实体标注逐项一致")
    void encryptedAnnotationDrivesTypeHandlerColumns() {
        assertThat(encryptedFields(com.msz.cred.pojo.entity.Merchant.class))
                .as("R-7：er.md §7.1 安全条目把 merchant.name 也定为 L1 密文")
                .containsExactlyInAnyOrder("name", "licenseNo", "legalPerson", "contact");
        assertThat(encryptedFields(com.msz.cred.pojo.entity.Person.class))
                .containsExactlyInAnyOrder("name", "idNo");

        String merchantInsert = sqlOf(MerchantMapper.class, "insert");
        for (String property : encryptedFields(com.msz.cred.pojo.entity.Merchant.class)) {
            assertThat(merchantInsert)
                    .as("实体标了 @Encrypted 的 merchant.%s 必须在 Mapper 写入时挂 typeHandler", property)
                    .contains("#{" + property + ",typeHandler=");
        }
        String personInsert = sqlOf(PersonMapper.class, "insert");
        for (String property : encryptedFields(com.msz.cred.pojo.entity.Person.class)) {
            assertThat(personInsert)
                    .as("实体标了 @Encrypted 的 person.%s 必须在 Mapper 写入时挂 typeHandler", property)
                    .contains("#{" + property + ",typeHandler=");
        }
    }

    @Test
    @DisplayName("两个分页列表 SQL 均用 COUNT(*) OVER() 一次查询返回 total_count，排序与分页口径显式声明")
    void pageWithTotalUsesCountOverWindow() {
        String archive = sqlOf(MerchantArchiveMapper.class, "selectPageWithTotal");
        assertThat(archive)
                .as("找好店分页+总数：窗口函数给出同条件 total")
                .contains("COUNT(*) OVER() AS total_count")
                .contains("ORDER BY credit_score DESC, merchant_id ASC LIMIT #{limit} OFFSET #{offset}");

        String redBlack = sqlOf(RedBlackMapper.class, "selectPageWithTotal");
        assertThat(redBlack)
                .as("红黑榜分页+总数：窗口函数给出同条件 total")
                .contains("COUNT(*) OVER() AS total_count")
                .contains("ORDER BY effective_at DESC, redblack_id DESC LIMIT #{limit} OFFSET #{offset}");
    }

    // ------------------------------------------------------------------
    // 反射取注解 SQL
    // ------------------------------------------------------------------

    private static List<SqlStatement> statementsOf(Class<?> mapper) {
        List<SqlStatement> result = new ArrayList<>();
        for (Method method : mapper.getDeclaredMethods()) {
            Select select = method.getAnnotation(Select.class);
            if (select != null) {
                result.add(new SqlStatement(mapper, method.getName(), Select.class,
                        String.join(" ", select.value())));
                continue;
            }
            Insert insert = method.getAnnotation(Insert.class);
            if (insert != null) {
                result.add(new SqlStatement(mapper, method.getName(), Insert.class,
                        String.join(" ", insert.value())));
                continue;
            }
            Update update = method.getAnnotation(Update.class);
            if (update != null) {
                result.add(new SqlStatement(mapper, method.getName(), Update.class,
                        String.join(" ", update.value())));
                continue;
            }
            Delete delete = method.getAnnotation(Delete.class);
            if (delete != null) {
                result.add(new SqlStatement(mapper, method.getName(), Delete.class,
                        String.join(" ", delete.value())));
            }
        }
        return result;
    }

    private static String sqlOf(Class<?> mapper, String methodName) {
        return statements.stream()
                .filter(s -> s.mapper().equals(mapper) && s.method().equals(methodName))
                .map(SqlStatement::sql)
                .findFirst()
                .orElseThrow(() -> new AssertionError("缺少 Mapper 方法：" + mapper.getSimpleName()
                        + "#" + methodName));
    }

    private static List<String> encryptedResultProperties(Class<?> mapper, String methodName)
            throws NoSuchMethodException {
        Method method = null;
        for (Method candidate : mapper.getDeclaredMethods()) {
            if (candidate.getName().equals(methodName)) {
                method = candidate;
                break;
            }
        }
        assertThat(method).as("%s#%s 必须存在", mapper.getSimpleName(), methodName).isNotNull();
        Results results = method.getAnnotation(Results.class);
        assertThat(results).as("%s#%s 必须用 @Results 声明密文列解密", mapper.getSimpleName(), methodName)
                .isNotNull();
        for (Result result : results.value()) {
            assertThat(result.typeHandler())
                    .as("%s.%s 的 @Result 必须指定 EncryptedStringTypeHandler",
                            mapper.getSimpleName(), result.property())
                    .isEqualTo(EncryptedStringTypeHandler.class);
        }
        return new ArrayList<>(java.util.Arrays.stream(results.value()).map(Result::property).toList());
    }

    private static Set<String> encryptedFields(Class<?> entity) {
        Set<String> fields = new LinkedHashSet<>();
        for (java.lang.reflect.Field field : entity.getDeclaredFields()) {
            if (field.isAnnotationPresent(com.msz.cred.pojo.entity.Encrypted.class)) {
                fields.add(field.getName());
            }
        }
        return fields;
    }

    private static String tableOf(String sql) {
        Matcher matcher = TABLE_PATTERN.matcher(sql);
        return matcher.find() ? matcher.group(1).toLowerCase(Locale.ROOT) : null;
    }

    private static Set<String> identifiers(String sql) {
        String cleaned = PLACEHOLDER.matcher(sql).replaceAll(" ");
        Set<String> identifiers = new LinkedHashSet<>();
        Matcher matcher = IDENTIFIER.matcher(cleaned.toLowerCase(Locale.ROOT));
        while (matcher.find()) {
            identifiers.add(matcher.group());
        }
        return identifiers;
    }

    // ------------------------------------------------------------------
    // er.md §6 列名解析（只读文档，与 CredSchemaSqlTest 同口径）
    // ------------------------------------------------------------------

    private static Map<String, Set<String>> parseErColumns() throws IOException {
        Map<String, Set<String>> parsed = new LinkedHashMap<>();
        String current = null;
        for (String line : Files.readAllLines(erPath())) {
            Matcher heading = ER_HEADING.matcher(line);
            if (heading.find()) {
                current = heading.group(1).toLowerCase(Locale.ROOT);
                parsed.put(current, new LinkedHashSet<>());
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
            parsed.get(current).add(cells[0].trim().toLowerCase(Locale.ROOT));
        }
        return parsed;
    }

    private static Path erPath() {
        Path direct = Path.of("docs/er.md");
        return Files.exists(direct) ? direct : Path.of("services/cred").resolve("docs/er.md");
    }

    private record SqlStatement(Class<?> mapper, String method, Class<?> annotation, String sql) {
    }
}
