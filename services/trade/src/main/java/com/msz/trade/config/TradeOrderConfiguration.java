package com.msz.trade.config;

import com.msz.common.evidence.HashChainService;
import com.msz.common.idempotency.IdempotencyStore;
import com.msz.common.idgen.DefaultIdGenMetrics;
import com.msz.common.idgen.IdGenAlert;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.idgen.JdbcSegmentSource;
import com.msz.common.idgen.SnowflakeIdGenerator;
import com.msz.common.redis.StringRedisOps;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.order.OrderIdempotencyGuard;
import com.msz.trade.application.order.OrderMonthLocator;
import com.msz.trade.application.order.OrderWriteIdempotency;
import com.msz.trade.application.order.StockBackfillOutlet;
import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.port.SeckillVoucherPort;
import com.msz.trade.application.port.SellerAccountPort;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.port.StockBackfillPort;
import com.msz.trade.application.port.SupplierPickupPort;
import com.msz.trade.application.query.OrderQueryService;
import com.msz.trade.infrastructure.idempotency.RedisOrderIdempotencyGuard;
import com.msz.trade.infrastructure.redis.SpringStringRedisOps;
import com.msz.trade.infrastructure.sharding.OrderMonthCatalog;
import com.msz.trade.repository.EscrowDao;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.OrderEventDao;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.core.StringRedisTemplate;

/**
 * 订单写链路装配（任务 3.1 ~ 3.5；design D4 / D5 / D12、Ruling 1/2/3/4）。
 *
 * <p><b>装配什么</b>：</p>
 * <ul>
 *   <li>{@link StringRedisOps} → {@link SpringStringRedisOps}（桥 Boot 的 {@code StringRedisTemplate}，
 *       构造不建连：本机无 Redis 也能起服务）；</li>
 *   <li>{@link OrderIdempotencyGuard} → {@link RedisOrderIdempotencyGuard}（TTL 取
 *       {@code trade.idempotency-ttl}，fail-open）；</li>
 *   <li>{@link OrderMonthLocator} → {@link OrderMonthCatalog}（30s 短缓存，Ruling 2）；</li>
 *   <li>{@link IdGenerator} → 雪花 + 号段双轨（订单/托管/事件三个号共用一个号源，前缀由业务层拼）；</li>
 *   <li>{@link HashChainService}（托管存证哈希，er.md §6.2 {@code hash} NOT NULL）；</li>
 *   <li>{@link OrderCommandService}（四条写用例）。费率作为构造参数传入——
 *       <b>不</b>把 {@code BigDecimal} 注册成 Bean（那会污染所有需要 BigDecimal 的注入点）。</li>
 * </ul>
 *
 * <p><b>为什么不用 {@code @Service} 让容器扫 {@link OrderCommandService}</b>：它有一个
 * {@code BigDecimal feeRate} 构造参数，没有类型可区分的 Bean 源；显式 {@code @Bean} 是唯一
 * 不引入 {@code @Qualifier} 魔法、也不让 application 依赖 config 的装配方式
 * （07 号「任何包都不得 import config」）。</p>
 *
 * <p><b>全部 Bean 标 {@link ConditionalOnMissingBean}</b>：测试可注册同类型替身（内存幂等/月表目录、
 * Recording/Failing 端口）而不出现两个候选。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties({TradeOrderProperties.class, TradeOutboundProperties.class})
public class TradeOrderConfiguration {

    private static final Logger log = LoggerFactory.getLogger(TradeOrderConfiguration.class);

    /** Redis 原语适配（六个原语，不建连）。 */
    @Bean
    @ConditionalOnMissingBean(StringRedisOps.class)
    public StringRedisOps tradeStringRedisOps(StringRedisTemplate stringRedisTemplate) {
        return new SpringStringRedisOps(stringRedisTemplate);
    }

    /** 下单幂等第 1 层：Redis 槽位（键 {@code trade:idem:{buyerId}:{idemKey}}，fail-open）。 */
    @Bean
    @ConditionalOnMissingBean(OrderIdempotencyGuard.class)
    public OrderIdempotencyGuard orderIdempotencyGuard(StringRedisOps stringRedisOps,
                                                       TradeOrderProperties properties) {
        long ttlSeconds = properties.effectiveIdempotencyTtl().toSeconds();
        return new RedisOrderIdempotencyGuard(stringRedisOps, ttlSeconds);
    }

    /** 月表目录（Ruling 2）：只回答「现有哪几张 order_YYYYMM」，30s 缓存。 */
    @Bean
    @ConditionalOnMissingBean(OrderMonthLocator.class)
    public OrderMonthLocator orderMonthLocator(DataSource dataSource) {
        return new OrderMonthCatalog(dataSource, OrderMonthCatalog.DEFAULT_CACHE_MILLIS);
    }

    /**
     * 写操作幂等闸门（任务 4.1 / 4.2 / design D6 / Ruling G12）：作用域 {@code orderId + operation}。
     *
     * <p>存储是数据库实现（{@code JdbcWriteIdempotencyStore}，由 {@code TradeShardingConfiguration}
     * 装配），<b>正确性不依赖 Redis</b>——本机无 Redis 时同键重放仍返回首次结果。</p>
     *
     * @param idempotencyStore 幂等记录存储（{@code trade_write_idempotency}）
     * @return 写操作幂等闸门
     */
    @Bean
    @ConditionalOnMissingBean(OrderWriteIdempotency.class)
    public OrderWriteIdempotency orderWriteIdempotency(IdempotencyStore idempotencyStore) {
        return new OrderWriteIdempotency(idempotencyStore);
    }

    /**
     * 库存回补唯一出口（任务 6.1 / design D7）：同一订单只触发一次，出口异常不影响取消/关单。
     *
     * @param stockBackfillPort 回补端口（默认桩，P-30 定档后替换实现）
     * @return 回补出口
     */
    @Bean
    @ConditionalOnMissingBean(StockBackfillOutlet.class)
    public StockBackfillOutlet stockBackfillOutlet(StockBackfillPort stockBackfillPort) {
        return new StockBackfillOutlet(stockBackfillPort);
    }

    /** 雪花 + 号段双轨号源（订单/托管/事件三个号同一号源；L2 号段表 {@code id_allocator}）。 */
    @Bean
    @ConditionalOnMissingBean(IdGenerator.class)
    public IdGenerator tradeIdGenerator(DataSource dataSource, TradeOrderProperties properties) {
        IdGenAlert alert = (level, message) -> log.warn("发号告警 level={} message={}", level, message);
        return new SnowflakeIdGenerator(
                properties.effectiveWorkerId(),
                System::currentTimeMillis,
                new JdbcSegmentSource(dataSource, properties.effectiveInstanceId()),
                alert,
                new DefaultIdGenMetrics(),
                new SnowflakeIdGenerator.Config());
    }

    /** 存证哈希链（纯 JDK，无状态；托管行 {@code hash} 列的生成器）。 */
    @Bean
    @ConditionalOnMissingBean(HashChainService.class)
    public HashChainService hashChainService() {
        return new HashChainService();
    }

    /** 四条写用例 + 验收（任务 3.1 ~ 3.5 / 4.1 ~ 4.2）的唯一装配点；费率取 {@code trade.fee-rate}（缺省 0.01）。
     *
     * <p><b>建配送单的两个新依赖</b>（任务 3.4 / design D3）：{@link SupplierPickupPort}（PROD 取货点权威读，
     * 装配见 {@link TradeOutboundConfiguration}）与 {@code trade.delivery.rider-account-id}（E-61，缺省 20001）。
     * 两者进的是 {@code OrderDeliveryWiring}，建单仍在订单事务提交之后、失败只记 WARN。</p>
     */
    @Bean
    @ConditionalOnMissingBean(OrderCommandService.class)
    public OrderCommandService orderCommandService(OrderDao orderDao,
                                                   OrderEventDao orderEventDao,
                                                   ProdItemPort prodItemPort,
                                                   DeliveryPort deliveryPort,
                                                   SplitPort splitPort,
                                                   ProfileEventPort profileEventPort,
                                                   SeckillVoucherPort seckillVoucherPort,
                                                   OrderIdempotencyGuard orderIdempotencyGuard,
                                                   OrderMonthLocator orderMonthLocator,
                                                   IdGenerator tradeIdGenerator,
                                                   HashChainService hashChainService,
                                                   SellerAccountPort sellerAccountPort,
                                                   StockBackfillOutlet stockBackfillOutlet,
                                                   OrderWriteIdempotency orderWriteIdempotency,
                                                   SupplierPickupPort supplierPickupPort,
                                                   TradeOrderProperties properties,
                                                   TradeOutboundProperties outboundProperties) {
        TradeOutboundProperties.DeliveryEndpoint delivery =
                outboundProperties == null ? null : outboundProperties.delivery();
        long riderAccountId = delivery == null
                ? DeliveryCommand.DEFAULT_RIDER_ACCOUNT_ID
                : delivery.effectiveRiderAccountId();
        return new OrderCommandService(
                orderDao,
                orderEventDao,
                prodItemPort,
                deliveryPort,
                splitPort,
                profileEventPort,
                seckillVoucherPort,
                orderIdempotencyGuard,
                orderMonthLocator,
                tradeIdGenerator,
                hashChainService,
                sellerAccountPort,
                stockBackfillOutlet,
                orderWriteIdempotency,
                properties.effectiveFeeRate(),
                supplierPickupPort,
                riderAccountId);
    }

    /**
     * 查询面三条只读用例（任务 6.1 ~ 6.3）的装配点。
     *
     * <p>不注入 {@code trade.fee-rate}：详情的分账金额取<b>订单行</b>的 {@code fee_rate}
     * （下单时冻结的费率），否则费率调整后历史订单展示金额会漂移。</p>
     */
    @Bean
    @ConditionalOnMissingBean(OrderQueryService.class)
    public OrderQueryService orderQueryService(OrderDao orderDao,
                                               EscrowDao escrowDao,
                                               OrderEventDao orderEventDao,
                                               OrderMonthLocator orderMonthLocator) {
        return new OrderQueryService(orderDao, escrowDao, orderEventDao, orderMonthLocator);
    }
}