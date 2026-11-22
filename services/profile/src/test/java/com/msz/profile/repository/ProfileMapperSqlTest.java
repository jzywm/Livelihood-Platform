package com.msz.profile.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler;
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
 * 任务 2.3 验收：3 个 Mapper 的注解 SQL 静态断言。
 *
 * <p>五类断言：① 每条语句只引用 {@code er.md} §6.1~§6.3 定义的 3 张表；② 语句里出现的每个标识符
 * 都必须是该表的列名（或 SQL 关键字），不出现 {@code SELECT *}、不出现跨表 {@code JOIN}；
 * ③ 查询一律按 {@code account_id}，密文列（{@code tags}/{@code sources}）不参与检索；
 * ④ 密文列必须挂 {@link EncryptedStringTypeHandler}（写入 {@code typeHandler=}、读取 {@code @Result}）；
 * ⑤ 审计表只增不改，Mapper 中<b>不得</b>出现 UPDATE / DELETE。</p>
 *
 * <p>本测试只读源码注解与 {@code docs/er.md}，不连真实 MySQL。</p>
 */
class ProfileMapperSqlTest {

    private static final List<Class<?>> MAPPERS = List.of(
            ProfileMapper.class, ProfileAuthMapper.class, ProfileAuditMapper.class);

    /** 注解 SQL 里出现的 SQL 关键字（列名断言时放行）。 */
    private static final Set<String> KEYWORDS = Set.of(
            "select", "from", "where", "and", "or", "is", "null", "not",
            "insert", "into", "values", "update", "set", "delete",
            "order", "by", "desc", "asc", "limit", "offset", "count",
            "on", "duplicate", "key", "coalesce", "current_timestamp");

    private static final Pattern TABLE_PATTERN =
            Pattern.compile("\\b(?:FROM|INTO|UPDATE)\\s+([a-z_][a-z0-9_]*)", Pattern.CASE_INSENSITIVE);
    private static final Pattern IDENTIFIER = Pattern.compile("[a-z_][a-z0-9_]*");
    private static final Pattern PLACEHOLDER = Pattern.compile("#\\{[^}]*\\}");
    private static final Pattern STRING_LITERAL = Pattern.compile("'[^']*'");
    private static final Pattern ER_HEADING =
            Pattern.compile("^###\\s+6\\.\\d+\\s+([A-Za-z_][A-Za-z0-9_]*)");
    private static final Pattern ER_SEPARATOR = Pattern.compile("^\\|[-\\s:|]+\\|$");

    private static Map<String, Set<String>> erColumns;
    private static List<SqlStatement> statements;

    @BeforeAll
    static void load() throws IOException {
        erColumns = parseErColumns();
        // 本变更只落 3 张主数据表；er.md §6.4~§6.9 属 P2，不参与本组 SQL 的列名放行
        erColumns.keySet().retainAll(List.of("profile", "profile_auth", "profile_audit"));
        statements = new ArrayList<>();
        for (Class<?> mapper : MAPPERS) {
            statements.addAll(statementsOf(mapper));
        }
    }

    @Test
    @DisplayName("3 个 Mapper 都已声明 SQL，且只引用 er.md §6.1~§6.3 的 3 张表")
    void onlyErTablesAreReferenced() {
        assertThat(statements).as("3 个 Mapper 至少各有一条注解 SQL").hasSizeGreaterThanOrEqualTo(3);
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
        assertThat(erColumns.keySet()).containsExactlyInAnyOrder("profile", "profile_auth", "profile_audit");
    }

    @Test
    @DisplayName("SQL 只引用所属表的 er.md 列名：无 SELECT *、无跨表 JOIN 拼接")
    void onlyErColumnsAreReferencedAndNoSelectStarOrJoin() {
        for (SqlStatement statement : statements) {
            String label = statement.mapper().getSimpleName() + "#" + statement.method();
            String upper = statement.sql().toUpperCase(Locale.ROOT);
            assertThat(upper).as("%s 不得出现 SELECT *", label).doesNotContain("SELECT *");
            assertThat(upper).as("%s 不得跨表 JOIN（本变更为单表 SQL）", label).doesNotContain(" JOIN ");

            String table = tableOf(statement.sql());
            Set<String> allowed = new LinkedHashSet<>(erColumns.get(table));
            allowed.addAll(KEYWORDS);
            allowed.addAll(erColumns.keySet());
            for (String identifier : identifiers(statement.sql())) {
                assertThat(allowed)
                        .as("%s 引用的标识符 %s 必须是 %s 的 er.md 列名或 SQL 关键字", label, identifier, table)
                        .contains(identifier);
            }
        }
    }

    @Test
    @DisplayName("查询一律按 account_id 下推，密文列不参与检索（design D3）")
    void queriesAlwaysFilterByAccountIdAndNeverSearchCiphertext() {
        for (SqlStatement statement : statements) {
            if (!statement.annotation().equals(Select.class)) {
                continue;
            }
            String label = statement.mapper().getSimpleName() + "#" + statement.method();
            assertThat(statement.sql())
                    .as("%s 必须带 WHERE account_id = #{accountId}", label)
                    .contains("account_id = #{accountId}");
            assertThat(statement.sql().toUpperCase(Locale.ROOT))
                    .as("%s 密文列不做检索条件", label)
                    .doesNotContain("TAGS =")
                    .doesNotContain("SOURCES =")
                    .doesNotContain("LIKE");
        }
    }

    @Test
    @DisplayName("L1/L2 密文列（profile.tags / profile.sources）写入挂 typeHandler，读取用 @Result 解密")
    void encryptedColumnsUseTypeHandler() throws NoSuchMethodException {
        assertThat(ProfileMapper.ENC).isEqualTo(EncryptedStringTypeHandler.class.getName());

        String insert = sqlOf(ProfileMapper.class, "insert");
        assertThat(insert).contains("#{tags,typeHandler=" + ProfileMapper.ENC + "}")
                .contains("#{sources,typeHandler=" + ProfileMapper.ENC + "}");
        assertThat(sqlOf(ProfileMapper.class, "updateProfile"))
                .contains("#{tags,typeHandler=" + ProfileMapper.ENC + "}");
        assertThat(sqlOf(ProfileMapper.class, "updateSources"))
                .contains("#{sources,typeHandler=" + ProfileMapper.ENC + "}");

        assertThat(encryptedResultProperties(ProfileMapper.class, "selectByAccountId"))
                .as("读取画像时必须解密 tags 与 sources")
                .containsExactlyInAnyOrder("tags", "sources");

        // 非密文 Mapper 不得误挂加密 TypeHandler
        for (Class<?> mapper : List.of(ProfileAuthMapper.class, ProfileAuditMapper.class)) {
            for (SqlStatement statement : statements) {
                if (statement.mapper().equals(mapper)) {
                    assertThat(statement.sql())
                            .as("%s 无密文列，不得挂 EncryptedStringTypeHandler", statement.method())
                            .doesNotContain(EncryptedStringTypeHandler.class.getName());
                }
            }
        }
    }

    @Test
    @DisplayName("审计表只增不改：ProfileAuditMapper 没有任何 UPDATE / DELETE 语句")
    void auditMapperHasNoUpdateOrDelete() {
        for (Method method : ProfileAuditMapper.class.getDeclaredMethods()) {
            assertThat(method.getAnnotation(Update.class))
                    .as("审计 Mapper 不得声明 UPDATE：%s", method.getName()).isNull();
            assertThat(method.getAnnotation(Delete.class))
                    .as("审计 Mapper 不得声明 DELETE：%s", method.getName()).isNull();
        }
        for (SqlStatement statement : statements) {
            if (!statement.mapper().equals(ProfileAuditMapper.class)) {
                continue;
            }
            String upper = statement.sql().toUpperCase(Locale.ROOT);
            assertThat(upper).as("审计 SQL 只能 INSERT/SELECT").doesNotContainPattern("^\\s*UPDATE ")
                    .doesNotContainPattern("^\\s*DELETE ");
        }
        // 其余 Mapper 的 UPDATE 必须带 WHERE（禁止全表更新）
        for (SqlStatement statement : statements) {
            if (statement.annotation().equals(Update.class) || statement.annotation().equals(Delete.class)) {
                assertThat(statement.sql().toUpperCase(Locale.ROOT))
                        .as("%s#%s 的 UPDATE/DELETE 必须带 WHERE",
                                statement.mapper().getSimpleName(), statement.method())
                        .contains(" WHERE ");
            }
        }
    }

    @Test
    @DisplayName("四权语句覆盖 er.md §6.1：软删写 status=DELETED/deleted_at/cleanup_deadline/updated_at")
    void softDeleteWritesLifecycleColumns() {
        String sql = sqlOf(ProfileMapper.class, "softDelete");
        assertThat(sql).contains("status = 'DELETED'")
                .contains("deleted_at = #{deletedAt}")
                .contains("cleanup_deadline = #{cleanupDeadline}")
                .contains("updated_at = #{updatedAt}")
                .contains("WHERE account_id = #{accountId}");
        assertThat(sqlOf(ProfileMapper.class, "updateAuthStatus"))
                .contains("auth_status = #{authStatus}")
                .contains("WHERE account_id = #{accountId}");
        assertThat(sqlOf(ProfileAuthMapper.class, "updateAuthorization"))
                .contains("authorized = #{authorized}")
                .contains("revoked_at = #{revokedAt}")
                .contains("WHERE account_id = #{accountId} AND source_type = #{sourceType}");
        assertThat(sqlOf(ProfileAuditMapper.class, "selectPage"))
                .contains("ORDER BY created_at DESC")
                .contains("LIMIT #{limit} OFFSET #{offset}");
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
        Method method = mapper.getDeclaredMethod(methodName, long.class);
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

    private static String tableOf(String sql) {
        Matcher matcher = TABLE_PATTERN.matcher(sql);
        return matcher.find() ? matcher.group(1).toLowerCase(Locale.ROOT) : null;
    }

    /** 去掉占位符与字符串字面量后提取标识符（避免把 'DELETED' 等字面量当作列名）。 */
    private static Set<String> identifiers(String sql) {
        String cleaned = STRING_LITERAL.matcher(PLACEHOLDER.matcher(sql).replaceAll(" ")).replaceAll(" ");
        Set<String> identifiers = new LinkedHashSet<>();
        Matcher matcher = IDENTIFIER.matcher(cleaned.toLowerCase(Locale.ROOT));
        while (matcher.find()) {
            identifiers.add(matcher.group());
        }
        return identifiers;
    }

    // ------------------------------------------------------------------
    // er.md §6 列名解析（只读文档，与 ProfileSchemaSqlTest 同口径）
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
        return Files.exists(direct) ? direct : Path.of("services/profile").resolve("docs/er.md");
    }

    private record SqlStatement(Class<?> mapper, String method, Class<?> annotation, String sql) {
    }
}