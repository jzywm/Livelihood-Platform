package com.msz.trade.config;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.trade.repository.EscrowDao;
import com.msz.trade.repository.JdbcWriteIdempotencyStore;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.OrderEventDao;
import com.msz.trade.repository.ScheduledTaskLeaseDao;
import com.msz.trade.repository.TradeDaoSupport;
import com.msz.trade.repository.TradeReviewDao;
import java.util.Properties;
import javax.sql.DataSource;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * TRADE 数据接入层装配（design D3 / D14）：<b>月表路由与 MyBatis 工厂的唯一注入点</b>
 * （07 号 G-05 / G-15，与 prod {@code ShardingConfiguration} 同构）。
 *
 * <p><b>为什么两个拦截器实例</b>：{@code MonthlyShardingInterceptor} <b>一个实例只认一张裸表名</b>
 * （父 agent Ruling 2）。{@code order} 与 {@code escrow} 都要按月路由，故注册两个：
 * {@code tableName=order} / {@code tablePrefix=order_} 与 {@code tableName=escrow} /
 * {@code tablePrefix=escrow_}，{@code createdAtField} 都是 {@code createdAt}。
 * 其余两张表（{@code trade_review} / {@code order_event}）不分片，不注册第三个实例
 * （多注册会误改其它表名，且插件链序不可控）。</p>
 *
 * <p><b>为什么裸表名不带库名</b>：拦截器按词边界匹配，带库名前缀会让匹配面与 SQL 实际形态不一致
 * （prod 同口径）。</p>
 *
 * <p><b>MyBatis</b>：{@link SqlSessionFactory} 由 {@link TradeDaoSupport} 手写拼装，
 * <b>不建 {@code @MapperScan}</b>、不用 MyBatis-Plus 的 CRUD / 逻辑删除 / 多租户 / 自动填充
 * （父 agent Ruling 7）；4 个 Mapper 在 {@code TradeDaoSupport#factory} 里显式注册。
 * 本 Bean 覆盖 MyBatis-Plus starter 的自动装配（对方按 {@code @ConditionalOnMissingBean} 退让），
 * 因此拦截器只经本类进入插件链，不会重复注册。</p>
 *
 * <p><b>构建期不打开连接</b>：工厂与 Dao 的创建都不取连接，单测可用不可达 DataSource 验装配。</p>
 */
@Configuration(proxyBeanMethods = false)
public class TradeShardingConfiguration {

    /** 月表路由字段：与实体 {@code createdAt} 属性、Mapper {@code @Param("createdAt")} 逐字一致。 */
    private static final String CREATED_AT_FIELD = "createdAt";

    /**
     * {@code order} 的月表路由拦截器：裸表名 {@code order} → {@code order_YYYYMM}。
     *
     * <p>{@code order} 是 MySQL 关键字，Mapper 里写反引号裸表名 {@code `order`}；词边界匹配只看
     * 单词字符，反引号不影响改写结果（{@code `order`} → {@code `order_202611`}）。</p>
     */
    @Bean
    public MonthlyShardingInterceptor orderMonthlyShardingInterceptor() {
        return monthlyShardingInterceptor("order", "order_");
    }

    /** {@code escrow} 的月表路由拦截器：裸表名 {@code escrow} → {@code escrow_YYYYMM}。 */
    @Bean
    public MonthlyShardingInterceptor escrowMonthlyShardingInterceptor() {
        return monthlyShardingInterceptor("escrow", "escrow_");
    }

    /**
     * 4 表共享的 MyBatis 工厂（驼峰映射、{@code LocalCacheScope.STATEMENT}、4 个 Mapper、
     * 两个互不干扰的月表拦截器）。
     */
    @Bean
    public SqlSessionFactory tradeSqlSessionFactory(
            DataSource dataSource,
            @Qualifier("orderMonthlyShardingInterceptor")
            MonthlyShardingInterceptor orderMonthlyShardingInterceptor,
            @Qualifier("escrowMonthlyShardingInterceptor")
            MonthlyShardingInterceptor escrowMonthlyShardingInterceptor) {
        return new TradeDaoSupport(orderMonthlyShardingInterceptor, escrowMonthlyShardingInterceptor)
                .factory(dataSource);
    }

    /** 订单 DAO（月表入口带 1003 校验）。 */
    @Bean
    public OrderDao orderDao(SqlSessionFactory tradeSqlSessionFactory) {
        return new OrderDao(tradeSqlSessionFactory);
    }

    /** 托管 DAO（月表入口带 1003 校验，随订单同月表）。 */
    @Bean
    public EscrowDao escrowDao(SqlSessionFactory tradeSqlSessionFactory) {
        return new EscrowDao(tradeSqlSessionFactory);
    }

    /** 互评 DAO（不分片）。 */
    @Bean
    public TradeReviewDao tradeReviewDao(SqlSessionFactory tradeSqlSessionFactory) {
        return new TradeReviewDao(tradeSqlSessionFactory);
    }

    /** 订单时间轴 DAO（不分片，design D2）。 */
    @Bean
    public OrderEventDao orderEventDao(SqlSessionFactory tradeSqlSessionFactory) {
        return new OrderEventDao(tradeSqlSessionFactory);
    }

    /**
     * 写操作幂等记录存储（任务 4.1 / 4.2 / design D6 / Ruling G12）：数据库承载，
     * 正确性不依赖 Redis（本机无 Redis 时「同键重放返回首次结果」仍成立）。
     *
     * @param tradeSqlSessionFactory 5 表共享工厂（幂等表不分片）
     * @return 幂等存储
     */
    @Bean
    public JdbcWriteIdempotencyStore writeIdempotencyStore(SqlSessionFactory tradeSqlSessionFactory) {
        return new JdbcWriteIdempotencyStore(tradeSqlSessionFactory);
    }

    /**
     * 调度任务数据库租约的 DAO（任务 5.1 / design D4）：{@code scheduled_task_lease} 不分片，
     * 与月表共用一个 MyBatis 工厂，但 SQL 不会被月表拦截器改写。
     *
     * @param tradeSqlSessionFactory 共享工厂
     * @return 租约 DAO
     */
    @Bean
    public ScheduledTaskLeaseDao scheduledTaskLeaseDao(SqlSessionFactory tradeSqlSessionFactory) {
        return new ScheduledTaskLeaseDao(tradeSqlSessionFactory);
    }

    /**
     * 构造一个按月路由拦截器实例（只配 tableName 也可，但前缀与字段显式写出，评审读得到）。
     *
     * @param tableName   逻辑裸表名（{@code order} / {@code escrow}）
     * @param tablePrefix 物理月表前缀（{@code order_} / {@code escrow_}）
     */
    private static MonthlyShardingInterceptor monthlyShardingInterceptor(String tableName, String tablePrefix) {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor(CREATED_AT_FIELD);
        Properties properties = new Properties();
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_NAME, tableName);
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_PREFIX, tablePrefix);
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_CREATED_AT_FIELD, CREATED_AT_FIELD);
        interceptor.setProperties(properties);
        return interceptor;
    }
}