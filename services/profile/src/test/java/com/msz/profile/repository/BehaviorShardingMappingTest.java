package com.msz.profile.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.common.sharding.ShardingKey;
import com.msz.profile.domain.support.MonthlyTableRoute;
import com.msz.profile.infrastructure.crypto.AesGcmCipher;
import com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.profile.infrastructure.crypto.FixedKeyProvider;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import javax.sql.DataSource;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 2.4 验收：按 {@code _common} 的 {@code MonthlyShardingInterceptor} / {@code ShardingKey}
 * 配置行为两张月表的路由（不连 MySQL）。
 *
 * <p><b>为什么这样断言</b>：{@code _common} 的拦截器一个实例只认一张裸表名（多张月表要各注册一个），
 * 路由键由 {@code createdAtField} 决定。因此本用例断言五件事：</p>
 * <ol>
 *   <li>工厂里注册了<b>两个</b> {@link MonthlyShardingInterceptor} 实例（事件 + 聚合各一）；</li>
 *   <li>两个实例的<b>配置成对匹配</b>：{@code behavior_event} ↔ {@code createdAt}（列 {@code created_at}）、
 *       {@code behavior_daily_agg} ↔ {@code statDate}（列 {@code stat_date}），月表前缀按 {@code 表名 + "_"}
 *       推导——把两条链路的表名/路由字段对调，本用例必须失败；</li>
 *   <li>两个实例是<b>不同对象</b>，且<b>路由行为正交</b>：各自只改写自己那张裸表，不误伤另一张；</li>
 *   <li>两个 Mapper 的注解 SQL 写的是<b>裸表名</b>（{@code behavior_event} / {@code behavior_daily_agg}），
 *       不带月份后缀——否则拦截器不会改写（{@code "_"} 属单词字符）；</li>
 *   <li>{@link ShardingKey} 声明了分片键（{@code accountId} + {@code eventType}）与路由键
 *       （{@code createdAt} / {@code statDate}），且聚合的 upsert 是 {@code uk_agg} 幂等累加。</li>
 * </ol>
 *
 * <p>表名后缀本身的纯规则与跨年边界由 {@code domain/support/MonthlyTableRouteTest} 覆盖。</p>
 */
class BehaviorShardingMappingTest {

    private static Configuration configuration;

    @BeforeAll
    static void loadFactory() {
        byte[] keyBytes = new byte[32];
        Arrays.fill(keyBytes, (byte) 7);
        SecretKey key = new SecretKeySpec(keyBytes, "AES");
        AesGcmCipher cipher = new AesGcmCipher(new FixedKeyProvider("k1", Map.of("k1", key)));
        EncryptedStringTypeHandler handler = new EncryptedStringTypeHandler(cipher, true);
        SqlSessionFactory factory = new ProfileDaoSupport(handler).factory(mock(DataSource.class));
        configuration = factory.getConfiguration();
    }

    @Test
    @DisplayName("2.4 工厂注册两个按月分表拦截器（事件按 created_at、聚合按 stat_date，各一个实例）")
    void registersTwoMonthlyShardingInterceptors() {
        List<?> interceptors = configuration.getInterceptors();
        assertThat(interceptors).hasSize(2);
        assertThat(interceptors).allSatisfy(interceptor ->
                assertThat(interceptor).isInstanceOf(MonthlyShardingInterceptor.class));
    }

    @Test
    @DisplayName("2.4 事件链路拦截器：逻辑表 behavior_event、路由字段 createdAt（列 created_at）")
    void eventInterceptorBindsBehaviorEventByCreatedAt() {
        MonthlyShardingInterceptor event = interceptorFor(MonthlyTableRoute.EVENT_TABLE);

        assertThat(privateString(event, "tableName"))
                .as("事件链路拦截器的逻辑表名")
                .isEqualTo(MonthlyTableRoute.EVENT_TABLE);
        assertThat(privateString(event, "createdAtField"))
                .as("事件链路按 createdAt（列 created_at）选月表，不得是聚合的 statDate")
                .isEqualTo("createdAt")
                .isNotEqualTo("statDate");
        assertThat(privateString(event, "tablePrefix"))
                .as("月表前缀 = 逻辑表名 + _，与 V2 迁移的 behavior_event_YYYYMM 逐字一致")
                .isEqualTo(MonthlyTableRoute.EVENT_TABLE + "_");
    }

    @Test
    @DisplayName("2.4 聚合链路拦截器：逻辑表 behavior_daily_agg、路由字段 statDate（列 stat_date）")
    void aggInterceptorBindsBehaviorDailyAggByStatDate() {
        MonthlyShardingInterceptor agg = interceptorFor(MonthlyTableRoute.AGG_TABLE);

        assertThat(privateString(agg, "tableName"))
                .as("聚合链路拦截器的逻辑表名")
                .isEqualTo(MonthlyTableRoute.AGG_TABLE);
        assertThat(privateString(agg, "createdAtField"))
                .as("聚合链路按 statDate（列 stat_date）选月表，不得是事件的 createdAt")
                .isEqualTo("statDate")
                .isNotEqualTo("createdAt");
        assertThat(privateString(agg, "tablePrefix"))
                .as("月表前缀 = 逻辑表名 + _，与 V2 迁移的 behavior_daily_agg_YYYYMM 逐字一致")
                .isEqualTo(MonthlyTableRoute.AGG_TABLE + "_");
    }

    @Test
    @DisplayName("2.4 两个拦截器是不同实例，且表名/路由字段成对匹配、不可互换")
    void interceptorsAreDistinctAndNotInterchangeable() {
        List<MonthlyShardingInterceptor> interceptors = shardingInterceptors();
        assertThat(interceptors).hasSize(2);
        assertThat(interceptors.get(0)).as("两张月表必须各有一个独立实例").isNotSameAs(interceptors.get(1));

        List<String> bindings = interceptors.stream()
                .map(interceptor -> privateString(interceptor, "tableName")
                        + "|" + privateString(interceptor, "createdAtField")
                        + "|" + privateString(interceptor, "tablePrefix"))
                .toList();
        assertThat(bindings)
                .as("成对断言：把两套 tableName/createdAtField 对调后此处必须不再相等")
                .containsExactlyInAnyOrder(
                        MonthlyTableRoute.EVENT_TABLE + "|createdAt|" + MonthlyTableRoute.EVENT_TABLE + "_",
                        MonthlyTableRoute.AGG_TABLE + "|statDate|" + MonthlyTableRoute.AGG_TABLE + "_");
        assertThat(bindings.get(0)).as("两个实例的配置必须不同，否则等价于只注册了一个").isNotEqualTo(
                bindings.get(1));
    }

    @Test
    @DisplayName("2.4 路由行为正交：事件实例只改写 behavior_event、聚合实例只改写 behavior_daily_agg")
    void eachInterceptorRewritesOnlyItsOwnTable() throws Exception {
        MonthlyShardingInterceptor event = interceptorFor(MonthlyTableRoute.EVENT_TABLE);
        MonthlyShardingInterceptor agg = interceptorFor(MonthlyTableRoute.AGG_TABLE);

        Map<String, Object> eventParams = Map.of("createdAt", LocalDateTime.of(2026, 1, 15, 0, 0));
        Map<String, Object> aggParams = Map.of("statDate", LocalDateTime.of(2026, 2, 1, 0, 0));
        String eventSql = "SELECT * FROM behavior_event WHERE account_id = ?";
        String aggSql = "SELECT * FROM behavior_daily_agg WHERE account_id = ?";

        assertThat(rewrite(event, eventSql, eventParams))
                .as("事件实例按 createdAt 的 UTC 月份改写")
                .contains("behavior_event_202601");
        assertThat(rewrite(agg, aggSql, aggParams))
                .as("聚合实例按 statDate 的 UTC 月份改写")
                .contains("behavior_daily_agg_202602");
        assertThat(rewrite(event, aggSql, aggParams))
                .as("事件实例不认聚合表名（表名对调后这里会改成 behavior_daily_agg_...）")
                .isEqualTo(aggSql)
                .doesNotContain("behavior_daily_agg_");
        assertThat(rewrite(agg, eventSql, eventParams))
                .as("聚合实例不认事件表名（表名对调后这里会改成 behavior_event_...）")
                .isEqualTo(eventSql)
                .doesNotContain("behavior_event_");
    }

    @Test
    @DisplayName("2.4 两张月表的 Mapper 已注册且代理可构建（注解 SQL 绑定无误）")
    void registersBothMonthlyTableMappers() {
        for (Class<?> mapper : List.of(BehaviorEventMapper.class, BehaviorDailyAggMapper.class)) {
            assertThat(configuration.hasMapper(mapper)).as("factory 必须已注册 %s", mapper.getSimpleName()).isTrue();
            assertThat(configuration.getMapper(mapper, mock(SqlSession.class))).isNotNull();
            assertThat(configuration.getMappedStatementNames())
                    .anyMatch(name -> name.startsWith(mapper.getName() + "."));
        }
    }

    @Test
    @DisplayName("2.4 事件 SQL 写裸表名 behavior_event（由拦截器改写为 _YYYYMM）")
    void eventSqlUsesBareTableName() {
        String insert = sqlOf(BehaviorEventMapper.class, "insert", Insert.class);
        assertThat(insert).startsWith("INSERT INTO behavior_event (");
        assertThat(insert).as("带月份后缀的表名不会被改写，故必须写裸表名").doesNotContain("behavior_event_");
        assertThat(insert).contains("#{sourceEventId}").contains("#{createdAt}").contains("#{payload}");

        String select = sqlOf(BehaviorEventMapper.class, "selectBySourceEventId", Select.class);
        assertThat(select).startsWith("SELECT event_id, account_id, source_event_id, event_type, payload, created_at "
                + "FROM behavior_event WHERE account_id = #{accountId} AND source_event_id = #{sourceEventId}");
    }

    @Test
    @DisplayName("2.4 聚合 SQL 写裸表名 behavior_daily_agg，且 uk_agg 命中时 event_count 累加（覆盖原行）")
    void aggSqlUsesBareTableNameAndAccumulates() {
        String upsert = sqlOf(BehaviorDailyAggMapper.class, "upsert", Insert.class);

        assertThat(upsert).startsWith("INSERT INTO behavior_daily_agg (");
        assertThat(upsert).as("带月份后缀的表名不会被改写，故必须写裸表名").doesNotContain("behavior_daily_agg_");
        assertThat(upsert).contains("ON DUPLICATE KEY UPDATE event_count = event_count + #{agg.eventCount}");
        assertThat(upsert).as("同一窗口重复聚合覆盖原行、计数为累计值，不新增行")
                .contains("aggregated_at = #{agg.aggregatedAt}");
        assertThat(upsert).as("路由专用参数不参与 SQL 绑定（stat_date 仍取实体里的 DATE）")
                .doesNotContain("#{statDate}")
                .contains("#{agg.statDate}");
    }

    @Test
    @DisplayName("2.4 ShardingKey 声明分片键与路由键：事件 createdAt / 聚合 statDate，分片键 accountId + eventType")
    void shardingKeysDeclaredOnMapperMethods() throws NoSuchMethodException {
        assertShardingKey(BehaviorEventMapper.class.getMethod("insert", com.msz.profile.pojo.entity.BehaviorEvent.class),
                "createdAt");
        assertShardingKey(BehaviorEventMapper.class.getMethod("selectBySourceEventId", long.class, String.class,
                java.time.LocalDateTime.class), "createdAt");
        assertShardingKey(BehaviorDailyAggMapper.class.getMethod("upsert",
                com.msz.profile.pojo.entity.BehaviorDailyAgg.class, java.time.LocalDateTime.class), "statDate");
    }

    // ------------------------------------------------------------------ 夹具

    /** 取出工厂注册的全部按月分表拦截器（类型不符直接失败，不做强制转换）。 */
    private static List<MonthlyShardingInterceptor> shardingInterceptors() {
        List<?> interceptors = configuration.getInterceptors();
        assertThat(interceptors).hasSize(2);
        assertThat(interceptors).allSatisfy(interceptor ->
                assertThat(interceptor).isInstanceOf(MonthlyShardingInterceptor.class));
        return interceptors.stream().map(MonthlyShardingInterceptor.class::cast).toList();
    }

    /** 按逻辑表名定位唯一拦截器；重复注册同一张表也视为配置错误。 */
    private static MonthlyShardingInterceptor interceptorFor(String tableName) {
        List<MonthlyShardingInterceptor> matches = shardingInterceptors().stream()
                .filter(interceptor -> tableName.equals(privateString(interceptor, "tableName")))
                .toList();
        assertThat(matches).as("必须恰好注册 1 个认 %s 的拦截器实例", tableName).hasSize(1);
        return matches.get(0);
    }

    /**
     * 读私有的注册期配置字段。
     *
     * <p>{@code MonthlyShardingInterceptor} 把 {@code tableName} / {@code createdAtField} / {@code tablePrefix}
     * 封装成只写不读的私有状态（只经 {@code setProperties} 写入），没有 getter，故用反射读注册实参；
     * 行为面另由 {@link #eachInterceptorRewritesOnlyItsOwnTable()} 用 {@code rewrite} 独立验证。</p>
     */
    private static String privateString(MonthlyShardingInterceptor interceptor, String fieldName) {
        try {
            Field field = MonthlyShardingInterceptor.class.getDeclaredField(fieldName);
            field.setAccessible(true);
            Object value = field.get(interceptor);
            assertThat(value).as("拦截器配置字段 %s 不能为 null（未注册成功）", fieldName).isNotNull();
            return (String) value;
        } catch (ReflectiveOperationException e) {
            throw new AssertionError("无法读取 MonthlyShardingInterceptor#" + fieldName + "，断言口径需同步", e);
        }
    }

    /** 调用包内可见的 {@code rewrite(sql, param)}：不改生产代码，验证真实路由行为。 */
    private static String rewrite(MonthlyShardingInterceptor interceptor, String sql, Object parameterObject)
            throws Exception {
        Method rewrite = MonthlyShardingInterceptor.class.getDeclaredMethod("rewrite", String.class, Object.class);
        rewrite.setAccessible(true);
        try {
            return (String) rewrite.invoke(interceptor, sql, parameterObject);
        } catch (InvocationTargetException e) {
            throw new AssertionError("路由改写抛出异常（表名与路由字段可能已对调）: " + e.getCause(), e.getCause());
        }
    }

    private static void assertShardingKey(Method method, String expectedCreatedAtField) {
        ShardingKey key = method.getAnnotation(ShardingKey.class);
        assertThat(key).as("%s#%s 必须声明 @ShardingKey", method.getDeclaringClass().getSimpleName(),
                method.getName()).isNotNull();
        assertThat(key.accountIdField()).isEqualTo("accountId");
        assertThat(key.businessKeyField()).as("分片键第二段 eventType（er.md §5.2）").isEqualTo("eventType");
        assertThat(key.createdAtField()).as("按月路由键").isEqualTo(expectedCreatedAtField);
    }

    private static String sqlOf(Class<?> mapper, String methodName, Class<? extends java.lang.annotation.Annotation> type)
            throws AssertionError {
        for (Method method : mapper.getDeclaredMethods()) {
            if (!method.getName().equals(methodName)) {
                continue;
            }
            if (type == Insert.class) {
                Insert insert = method.getAnnotation(Insert.class);
                if (insert != null) {
                    return String.join(" ", insert.value());
                }
            }
            if (type == Select.class) {
                Select select = method.getAnnotation(Select.class);
                if (select != null) {
                    return String.join(" ", select.value());
                }
            }
        }
        throw new AssertionError("缺少注解 SQL：" + mapper.getSimpleName() + "#" + methodName);
    }
}