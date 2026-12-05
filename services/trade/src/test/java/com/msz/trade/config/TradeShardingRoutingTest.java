package com.msz.trade.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.common.sharding.ShardingKey;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.repository.EscrowMapper;
import com.msz.trade.repository.OrderEventMapper;
import com.msz.trade.repository.OrderMapper;
import com.msz.trade.repository.TradeReviewMapper;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.executor.statement.StatementHandler;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Bean;

/**
 * 任务 2.2 验收：{@code order} / {@code escrow} 月表路由（父 agent Ruling 2 / 3 / 7）。
 *
 * <p>被测对象是<b>生产装配</b>：拦截器直接取自
 * {@link TradeShardingConfiguration#orderMonthlyShardingInterceptor()} /
 * {@link TradeShardingConfiguration#escrowMonthlyShardingInterceptor()}，SQL 直接取
 * {@link OrderMapper} / {@link EscrowMapper} 的注解值（不是手抄的「同形 SQL」），
 * 再用 MyBatis 的真实 {@link BoundSql} + 替身 {@link StatementHandler} 走一遍
 * {@code Interceptor#intercept} —— 因此断言的 SQL 就是运行期会被执行的那一条。</p>
 *
 * <p>不连数据库、不连 Redis：只构造 {@link Configuration} / {@link BoundSql} 与 Mockito 替身。</p>
 */
class TradeShardingRoutingTest {

    private final TradeShardingConfiguration configuration = new TradeShardingConfiguration();

    private final MonthlyShardingInterceptor orderInterceptor =
            configuration.orderMonthlyShardingInterceptor();

    private final MonthlyShardingInterceptor escrowInterceptor =
            configuration.escrowMonthlyShardingInterceptor();

    @Test
    @DisplayName("同月落表：order.insert 的 created_at=2026-11-15T08:00Z → `order_202611`")
    void sameMonthOrderLandsInOrder202611() throws Throwable {
        BoundSql routed = route(orderInterceptor, sqlOf(OrderMapper.class, "insert", OrderEntity.class),
                parameters(1001L, LocalDateTime.of(2026, 11, 15, 8, 0, 0)));

        assertThat(routed.getSql()).contains("`order_202611`");
        assertThat(routed.getSql()).doesNotContain("order_202610").doesNotContain("`order` ");
    }

    @Test
    @DisplayName("跨月分别落表：created_at=2026-10-31T23:59:59.999 → `order_202610`，"
            + "2026-11-01T00:00:00 → `order_202611`（UTC 归月边界）")
    void crossMonthOrdersLandInDifferentTables() throws Throwable {
        String october = route(orderInterceptor,
                sqlOf(OrderMapper.class, "selectPageByBuyer", long.class, LocalDateTime.class, int.class, int.class),
                parameters(1001L, LocalDateTime.of(2026, 10, 31, 23, 59, 59, 999_000_000))).getSql();
        String november = route(orderInterceptor,
                sqlOf(OrderMapper.class, "selectPageByBuyer", long.class, LocalDateTime.class, int.class, int.class),
                parameters(1001L, LocalDateTime.of(2026, 11, 1, 0, 0, 0))).getSql();

        assertThat(october).contains("`order_202610`").doesNotContain("order_202611");
        assertThat(november).contains("`order_202611`").doesNotContain("order_202610");
    }

    @Test
    @DisplayName("escrow 同款：created_at 的 UTC 月份 → `escrow_YYYYMM`，与订单同月表")
    void escrowLandsInSameMonthTableAsOrder() throws Throwable {
        String october = route(escrowInterceptor,
                sqlOf(EscrowMapper.class, "insert", EscrowEntity.class),
                parameters(1001L, LocalDateTime.of(2026, 10, 15, 0, 0, 0))).getSql();
        String november = route(escrowInterceptor,
                sqlOf(EscrowMapper.class, "selectByOrderId", long.class, long.class, LocalDateTime.class),
                parameters(1001L, LocalDateTime.of(2026, 11, 2, 0, 0, 0))).getSql();

        assertThat(october).startsWith("INSERT INTO escrow_202610 ");
        assertThat(november).contains("FROM escrow_202611 ").doesNotContain("escrow_202610");
    }

    @Test
    @DisplayName("不分片表不被改写：order_event / trade_review 的 SQL 原样穿过两个拦截器")
    void unshardedTablesAreNeverRewritten() throws Throwable {
        String eventSql = sqlOf(OrderEventMapper.class, "insert", OrderEventEntity.class);
        String reviewSql = sqlOf(TradeReviewMapper.class, "selectPageByOrderId", long.class, int.class, int.class);

        BoundSql routedEvent = route(escrowInterceptor, eventSql, parameters(1001L,
                LocalDateTime.of(2026, 11, 15, 0, 0, 0)));
        assertThat(routedEvent.getSql()).isEqualTo(eventSql).contains("order_event");

        assertThat(route(orderInterceptor, reviewSql, parameters(1001L,
                LocalDateTime.of(2026, 11, 15, 0, 0, 0))).getSql()).isEqualTo(reviewSql);
    }

    @Test
    @DisplayName("已带月份后缀的表名不再改写（order_202611 不变成 order_202611_202610）")
    void alreadySuffixedTableIsNotRewritten() throws Throwable {
        String sql = "SELECT order_id FROM order_202611 WHERE buyer_id = ?";
        String routed = route(orderInterceptor, sql, parameters(1001L,
                LocalDateTime.of(2026, 10, 10, 0, 0, 0))).getSql();

        assertThat(routed).isEqualTo(sql);
    }

    @Test
    @DisplayName("缺 created_at：拦截器抛 IllegalStateException（1003 由 repository 边界前置拦，见 OrderShardingGuardTest）")
    void missingCreatedAtMakesInterceptorFail() throws Throwable {
        Map<String, Object> withoutCreatedAt = new HashMap<>();
        withoutCreatedAt.put("buyerId", 1001L);

        assertThatThrownBy(() -> route(orderInterceptor,
                sqlOf(OrderMapper.class, "insert", OrderEntity.class), withoutCreatedAt))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("createdAt");
    }

    @Test
    @DisplayName("装配口径：两个拦截器实例（order / escrow），且 Mapper 的 @ShardingKey 声明与 @Param 名逐字一致")
    void shardingDeclarationsMatchMapperParameters() {
        long interceptorBeans = Arrays.stream(TradeShardingConfiguration.class.getDeclaredMethods())
                .filter(method -> method.isAnnotationPresent(Bean.class))
                .filter(method -> method.getReturnType().equals(MonthlyShardingInterceptor.class))
                .count();
        assertThat(interceptorBeans).as("order 与 escrow 各一个（一个实例只认一张裸表名）").isEqualTo(2L);

        for (Method method : OrderMapper.class.getDeclaredMethods()) {
            assertShardingDeclaration(OrderMapper.class, method, OrderEntity.class);
        }
        for (Method method : EscrowMapper.class.getDeclaredMethods()) {
            assertShardingDeclaration(EscrowMapper.class, method, EscrowEntity.class);
        }
        for (Method method : TradeReviewMapper.class.getDeclaredMethods()) {
            assertThat(method.getAnnotation(ShardingKey.class))
                    .as("trade_review 暂不分片，不标 @ShardingKey：%s", method.getName())
                    .isNull();
        }
        for (Method method : OrderEventMapper.class.getDeclaredMethods()) {
            assertThat(method.getAnnotation(ShardingKey.class))
                    .as("order_event 不分片，不标 @ShardingKey：%s", method.getName())
                    .isNull();
        }
    }

    // ── 替身与工具 ──────────────────────────────────────────────────────────

    /**
     * 只拿 {@code order_id} 的月表扫描/条件更新方法（任务 3.2/3.3 / Ruling 2、Ruling 4）：
     * buyerId <b>在进入方法时不可知</b>（否则就不需要「逐月试查」），因此这些方法不声明 buyerId
     * 入参，只保留 {@code createdAt} 驱动月表改写；分片键语义仍由 {@code @ShardingKey} 声明为 buyerId。
     *
     * <p><b>为何也包含时效扫描（任务 5.2 / 5.3）</b>：{@code selectExpiredPendingPayment} /
     * {@code selectExpiredPendingAcceptance} 是<b>全库级</b>按月表扫描（「哪些待支付/待验收订单过期了」
     * 本来就没有买家维度），同样只能靠 {@code createdAt}（该月首日）驱动月表改写；
     * 为满足「参数必须有 buyerId」而伪造一个买家号会让 SQL 变成按买家过滤、扫不到其它买家的订单，
     * 所以这两个方法与只带 {@code order_id} 的月表方法同档处理。
     */
    private static final Set<String> MONTH_SCAN_WITHOUT_BUYER_PARAM =
            Set.of("selectByOrderIdOnly", "updateStatus", "updateStatusWithShippedAt",
                    "selectExpiredPendingPayment", "selectExpiredPendingAcceptance",
                    // 任务 3.2 / design D4：配送单号写回只拿到 order_id（调用方已有订单行），
                    // 用不上买家分片键，也不该为它伪造 buyerId
                    "updateDeliveryOrderId");

    /**
     * 卖家视角方法（任务 6.1）：没有 {@code buyer_id}（卖家列表本来就用不上买家分片键），
     * 只能按 {@code seller_id} + 月表逐月查、内存归并；分片声明如实写 {@code sellerId}。
     */
    private static final Set<String> SELLER_SCOPED =
            Set.of("selectPageBySellerAndStatus", "countBySellerAndStatus");

    private static void assertShardingDeclaration(Class<?> mapper, Method method, Class<?> entityType) {
        String label = mapper.getSimpleName() + "#" + method.getName();
        ShardingKey key = method.getAnnotation(ShardingKey.class);
        assertThat(key).as("%s 必须标 @ShardingKey", label).isNotNull();
        String expectedBusinessKey = SELLER_SCOPED.contains(method.getName()) ? "sellerId" : "buyerId";
        assertThat(key.businessKeyField())
                .as("%s 的分片键语义（买家维度 buyer_id / 卖家视角 seller_id）", label)
                .isEqualTo(expectedBusinessKey);
        assertThat(key.createdAtField()).as("%s 的 createdAtField", label).isEqualTo("createdAt");

        Map<String, Parameter> byName = new LinkedHashMap<>();
        for (Parameter parameter : method.getParameters()) {
            Param annotation = parameter.getAnnotation(Param.class);
            if (annotation != null) {
                byName.put(annotation.value(), parameter);
            }
        }
        if (byName.isEmpty()) {
            assertThat(method.getParameterCount())
                    .as("%s 唯一入参是 entity（拦截器经 getCreatedAt 取路由键）", label)
                    .isEqualTo(1);
            assertThat(method.getParameterTypes()[0]).isEqualTo(entityType);
            return;
        }
        if (MONTH_SCAN_WITHOUT_BUYER_PARAM.contains(method.getName())) {
            assertThat(byName).as("%s 是只带 order_id 的月表扫描/条件更新：必须有 createdAt、不得伪造 buyerId",
                            label)
                    .containsKey("createdAt").doesNotContainKey("buyerId");
            return;
        }
        if (SELLER_SCOPED.contains(method.getName())) {
            assertThat(byName).as("%s 是卖家视角查询：按 seller_id + createdAt 逐月查", label)
                    .containsKeys("sellerId", "createdAt").doesNotContainKey("buyerId");
            return;
        }
        assertThat(byName).as("%s 的参数必须有 @Param 名", label).containsKeys("buyerId", "createdAt");
        assertThat(byName.get("buyerId").getType()).as("%s 的 buyerId 参数类型", label).isEqualTo(long.class);
        assertThat(byName.get("createdAt").getType())
                .as("%s 的 createdAt 必须是 LocalDateTime（UTC 墙钟，拦截器原生支持）", label)
                .isEqualTo(LocalDateTime.class);
    }

    /** 用真实 {@link BoundSql} + 替身 {@link StatementHandler} 走一遍拦截器，回读被改写的 SQL。 */
    private static BoundSql route(MonthlyShardingInterceptor interceptor, String sql,
                                  Map<String, Object> parameters) throws Throwable {
        Configuration configuration = new Configuration();
        BoundSql boundSql = new BoundSql(configuration, sql, List.of(), parameters);
        StatementHandler handler = mock(StatementHandler.class);
        when(handler.getBoundSql()).thenReturn(boundSql);
        Invocation invocation = mock(Invocation.class);
        when(invocation.getTarget()).thenReturn(handler);
        interceptor.intercept(invocation);
        return boundSql;
    }

    /** Mapper 注解里的真实 SQL（{@code @Insert} / {@code @Select} 的 value 拼接）。 */
    private static String sqlOf(Class<?> mapper, String methodName, Class<?>... parameterTypes) {
        try {
            Method method = mapper.getMethod(methodName, parameterTypes);
            Insert insert = method.getAnnotation(Insert.class);
            if (insert != null) {
                return String.join(" ", insert.value());
            }
            Select select = method.getAnnotation(Select.class);
            assertThat(select).as("%s#%s 必须有 @Insert 或 @Select", mapper.getSimpleName(), methodName).isNotNull();
            return String.join(" ", select.value());
        } catch (NoSuchMethodException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Map<String, Object> parameters(long buyerId, LocalDateTime createdAt) {
        Map<String, Object> parameters = new HashMap<>();
        parameters.put("buyerId", buyerId);
        parameters.put("createdAt", createdAt);
        return parameters;
    }
}