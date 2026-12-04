package com.msz.trade.repository;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import java.util.Objects;
import javax.sql.DataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;

/**
 * TRADE 数据层手动装配：拼 {@link Configuration} 并产出 {@link SqlSessionFactory}——
 * 4 张表（{@code order_YYYYMM} / {@code escrow_YYYYMM} / {@code trade_review} / {@code order_event}）
 * 共用一个工厂，与 prod {@code ProdDaoSupport} / cred {@code CredDaoSupport} / profile
 * {@code ProfileDaoSupport} 同构（07 号 §2.9）。装配入口见
 * {@code com.msz.trade.config.TradeShardingConfiguration}。
 *
 * <p><b>注册内容</b>：</p>
 * <ul>
 *   <li>驼峰映射（{@code mapUnderscoreToCamelCase}）：列名 {@code total_amount} ↔ 属性 {@code totalAmount}；</li>
 *   <li>{@link LocalCacheScope#STATEMENT}：关闭会话级一级缓存，每次查询真实读库——资金链路
 *       「写后立即读」（下单后查托管、验收后查状态）不得读到旧快照（er.md §5.5）；</li>
 *   <li><b>两个</b> {@link MonthlyShardingInterceptor} 实例：{@code tableName=order}、
 *       {@code tableName=escrow}（一个实例只认一张裸表名，父 agent Ruling 2）；</li>
 *   <li>4 个注解式 Mapper：{@code OrderMapper} / {@code EscrowMapper} / {@code TradeReviewMapper} /
 *       {@code OrderEventMapper}（er.md 一表一个 + design D2 的 {@code order_event}）</li>
 *   <li>{@code WriteIdempotencyMapper}（V3 写操作幂等，design D6）与 {@code ScheduledTaskLeaseMapper}
 *       （V2 调度任务数据库租约，design D4）——两张基础设施表都<b>不分片</b>，SQL 不被任何拦截器改写</li>
 * </ul>
 *
 * <p><b>不建连接池、不做事务管理</b>：{@link DataSource} 由装配层注入；事务边界由 DAO 自己持有
 * （一方法一 session，跨表写一次 commit，见 {@code OrderDao} / {@code EscrowDao}）。
 * {@code trade_review} / {@code order_event} 不分片，故其 SQL 不被任何拦截器改写。</p>
 */
public final class TradeDaoSupport {

    /** MyBatis 环境标识：只用于日志/诊断，无业务含义。 */
    public static final String ENVIRONMENT_ID = "trade";

    private final MonthlyShardingInterceptor orderMonthlyShardingInterceptor;
    private final MonthlyShardingInterceptor escrowMonthlyShardingInterceptor;

    /**
     * @param orderMonthlyShardingInterceptor  {@code tableName=order} 的月表路由拦截器
     * @param escrowMonthlyShardingInterceptor {@code tableName=escrow} 的月表路由拦截器
     */
    public TradeDaoSupport(MonthlyShardingInterceptor orderMonthlyShardingInterceptor,
                           MonthlyShardingInterceptor escrowMonthlyShardingInterceptor) {
        this.orderMonthlyShardingInterceptor = Objects.requireNonNull(
                orderMonthlyShardingInterceptor, "orderMonthlyShardingInterceptor");
        this.escrowMonthlyShardingInterceptor = Objects.requireNonNull(
                escrowMonthlyShardingInterceptor, "escrowMonthlyShardingInterceptor");
    }

    /**
     * 构建 4 表共享的 {@link SqlSessionFactory}。
     *
     * <p>构建过程不打开数据库连接（连接在 {@code openSession()} 后首次执行语句时才取），
     * 因此装配单测可用 mock / 不可达 {@link DataSource} 验 mapper 注册与配置项。</p>
     *
     * @param dataSource TRADE 真实数据源（由装配层注入）
     * @return 已注册 4 个 Mapper 与 2 个月表拦截器的工厂
     */
    public SqlSessionFactory factory(DataSource dataSource) {
        Objects.requireNonNull(dataSource, "dataSource");
        Configuration configuration = new Configuration(
                new Environment(ENVIRONMENT_ID, new JdbcTransactionFactory(), dataSource));
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.setLocalCacheScope(LocalCacheScope.STATEMENT);
        configuration.addInterceptor(orderMonthlyShardingInterceptor);
        configuration.addInterceptor(escrowMonthlyShardingInterceptor);
        configuration.addMapper(OrderMapper.class);
        configuration.addMapper(EscrowMapper.class);
        configuration.addMapper(TradeReviewMapper.class);
        configuration.addMapper(OrderEventMapper.class);
        configuration.addMapper(WriteIdempotencyMapper.class);
        // 5.1 调度任务数据库租约（design D4）：scheduled_task_lease 不分片，不进月表拦截器
        configuration.addMapper(ScheduledTaskLeaseMapper.class);
        return new SqlSessionFactoryBuilder().build(configuration);
    }
}