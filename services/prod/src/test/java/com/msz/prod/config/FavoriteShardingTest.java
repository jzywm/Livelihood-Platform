package com.msz.prod.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.common.sharding.ShardingKey;
import com.msz.prod.controller.GlobalExceptionHandler;
import com.msz.prod.repository.FavoriteMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.time.Instant;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.executor.statement.StatementHandler;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Bean;
import org.springframework.http.ResponseEntity;

/**
 * 任务 3.3 验收：{@code favorite} 月表路由（覆盖 test-plan 的 {@code UT-B01} / {@code UT-B02} /
 * {@code UT-B03} / {@code UT-B04} / {@code UT-B11}）。
 *
 * <p>被测对象是<b>生产装配</b>：拦截器直接取自 {@link ShardingConfiguration#monthlyShardingInterceptor()}
 * （{@code tableName=favorite}、{@code tablePrefix=favorite_}、{@code createdAtField=createdAt}），
 * 再用 MyBatis 的真实 {@link BoundSql} + 替身 {@link StatementHandler} 走一遍
 * {@code Interceptor#intercept}，因此断言的 SQL 就是运行期会被执行的那一条。</p>
 *
 * <p><b>不连数据库、不连 Redis</b>：只构造 {@link Configuration}/{@link BoundSql} 与 Mockito 替身。</p>
 */
class FavoriteShardingTest {

    /** 与 {@link FavoriteMapper#insert} 的注解 SQL 同形（裸表名 {@code favorite}）。 */
    private static final String INSERT_SQL = "INSERT INTO favorite (favorite_id, account_id, target_type, "
            + "target_id, name, created_at) VALUES (?, ?, ?, ?, ?, ?)";

    /** 与 {@link FavoriteMapper#selectByAccount} 的注解 SQL 同形（裸表名 {@code favorite}）。 */
    private static final String SELECT_SQL = "SELECT favorite_id, account_id, target_type, target_id, name, "
            + "created_at FROM favorite WHERE account_id = ? ORDER BY created_at DESC, favorite_id DESC "
            + "LIMIT ? OFFSET ?";

    private static final Pattern PHYSICAL_TABLE =
            Pattern.compile("\\b(favorite_\\d{6})\\b");

    private final MonthlyShardingInterceptor interceptor =
            new ShardingConfiguration().monthlyShardingInterceptor();

    @Test
    @DisplayName("UT-B01：created_at 按 UTC 归月，2026-01-31T23:59:59.999Z → favorite_202601、"
            + "2026-02-01T00:00:00Z → favorite_202602")
    void utB01RoutesByUtcMonth() throws Throwable {
        String january = route(INSERT_SQL, parameters(1001L, Instant.parse("2026-01-31T23:59:59.999Z")))
                .getSql();
        String february = route(INSERT_SQL, parameters(1001L, Instant.parse("2026-02-01T00:00:00Z")))
                .getSql();

        assertThat(january).startsWith("INSERT INTO favorite_202601 ");
        assertThat(january).doesNotContain("favorite_202602");
        assertThat(february).startsWith("INSERT INTO favorite_202602 ");
        assertThat(february).doesNotContain("favorite_202601");
    }

    @Test
    @DisplayName("UT-B02：已带月份后缀的表名（favorite_202601）再进拦截器不重复改写")
    void utB02AlreadySuffixedTableIsNotRewritten() throws Throwable {
        String sql = "SELECT favorite_id FROM favorite_202601 WHERE account_id = ?";
        String routed = route(sql, parameters(1001L, Instant.parse("2026-02-10T00:00:00Z"))).getSql();

        assertThat(routed).isEqualTo(sql);
        assertThat(routed).doesNotContain("favorite_202601_");
    }

    @Test
    @DisplayName("UT-B03：月表查询缺 createdAt → 拦截器抛 IllegalStateException，"
            + "GlobalExceptionHandler 翻 1003/400（不落 500/5000）")
    void utB03MissingCreatedAtIsTranslatedTo1003() throws Throwable {
        Map<String, Object> withoutCreatedAt = new HashMap<>();
        withoutCreatedAt.put("accountId", 1001L);

        assertThatThrownBy(() -> route(INSERT_SQL, withoutCreatedAt))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("createdAt");

        GlobalExceptionHandler handler = new GlobalExceptionHandler();
        HttpServletRequest request = mock(HttpServletRequest.class);
        ResponseEntity<Envelope<Object>> response = handler.handleIllegalArgument(
                new IllegalStateException("按月分表缺少 createdAt 参数，无法路由", null), request);

        assertThat(response.getStatusCode().value())
                .as("缺 createdAt 是调用形态问题，必须是 400 而不是 500")
                .isEqualTo(400);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().code())
                .as("1003（PARAM_RANGE）")
                .isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(response.getBody().code())
                .as("不得落到 5000（INTERNAL_ERROR）")
                .isNotEqualTo(ErrorCode.INTERNAL_ERROR);
        assertThat(response.getStatusCode().value()).isNotEqualTo(500);
    }

    @Test
    @DisplayName("UT-B04：@ShardingKey 声明与 @Param 名一致、createdAt 取 Instant，"
            + "且 ShardingConfiguration 只注册一个拦截器")
    void utB04ShardingKeyMatchesParameters() {
        Method[] methods = FavoriteMapper.class.getDeclaredMethods();
        assertThat(methods).isNotEmpty();
        for (Method method : methods) {
            String label = FavoriteMapper.class.getSimpleName() + "#" + method.getName();
            ShardingKey key = method.getAnnotation(ShardingKey.class);
            assertThat(key).as("%s 必须标 @ShardingKey", label).isNotNull();
            assertThat(key.accountIdField()).as("%s 的 accountIdField", label).isEqualTo("accountId");
            assertThat(key.createdAtField()).as("%s 的 createdAtField", label).isEqualTo("createdAt");
            assertThat(key.businessKeyField())
                    .as("%s 的 businessKeyField 保持缺省空串（与 acc WalletFlowMapper 同形）", label)
                    .isEmpty();

            Map<String, Parameter> byName = parameterNames(method);
            assertThat(byName).as("%s 的参数必须有 @Param 名", label).containsKeys("accountId", "createdAt");
            assertThat(byName.get("accountId").getType())
                    .as("%s 的 accountId 参数类型", label)
                    .isEqualTo(long.class);
            assertThat(byName.get("createdAt").getType())
                    .as("%s 的 createdAt 必须是 Instant（拦截器只接受 Instant/LocalDateTime）", label)
                    .isEqualTo(Instant.class);
        }

        long interceptorBeans = Arrays.stream(ShardingConfiguration.class.getDeclaredMethods())
                .filter(method -> method.isAnnotationPresent(Bean.class))
                .filter(method -> method.getReturnType().equals(MonthlyShardingInterceptor.class))
                .count();
        assertThat(interceptorBeans).as("只注册一个 MonthlyShardingInterceptor").isEqualTo(1L);
    }

    @Test
    @DisplayName("UT-B11：物理表名只含月份（^favorite_[0-9]{6}$），无 account 段")
    void utB11PhysicalTableNameHasNoAccountSegment() throws Throwable {
        String routed = route(SELECT_SQL, parameters(20261115L, Instant.parse("2026-11-15T08:00:00Z")))
                .getSql();

        Matcher matcher = PHYSICAL_TABLE.matcher(routed);
        assertThat(matcher.find()).as("改写后的 SQL 必须出现 favorite_YYYYMM").isTrue();
        String table = matcher.group(1);
        assertThat(table).matches("^favorite_\\d{6}$");
        assertThat(table).doesNotContain("account");
        assertThat(table).doesNotContain("20261115");
        assertThat(routed).doesNotContain("favorite_20261115");
    }

    // ── 替身与工具 ──────────────────────────────────────────────────────────

    /** 用真实 {@link BoundSql} + 替身 {@link StatementHandler} 走一遍拦截器，回读被改写的 SQL。 */
    private BoundSql route(String sql, Map<String, Object> parameters) throws Throwable {
        Configuration configuration = new Configuration();
        BoundSql boundSql = new BoundSql(configuration, sql, List.of(), parameters);
        StatementHandler handler = mock(StatementHandler.class);
        when(handler.getBoundSql()).thenReturn(boundSql);
        Invocation invocation = mock(Invocation.class);
        when(invocation.getTarget()).thenReturn(handler);
        interceptor.intercept(invocation);
        return boundSql;
    }

    private static Map<String, Object> parameters(long accountId, Instant createdAt) {
        Map<String, Object> parameters = new HashMap<>();
        parameters.put("accountId", accountId);
        parameters.put("createdAt", createdAt);
        return parameters;
    }

    private static Map<String, Parameter> parameterNames(Method method) {
        Map<String, Parameter> byName = new LinkedHashMap<>();
        for (Parameter parameter : method.getParameters()) {
            Param annotation = parameter.getAnnotation(Param.class);
            if (annotation != null) {
                byName.put(annotation.value(), parameter);
            }
        }
        return byName;
    }
}