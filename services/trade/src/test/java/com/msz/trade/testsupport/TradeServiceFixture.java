package com.msz.trade.testsupport;

import com.msz.common.evidence.HashChainService;
import com.msz.common.idgen.IdGenerator;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.order.OrderIdempotencyGuard;
import com.msz.trade.application.order.OrderMonthLocator;
import com.msz.trade.application.order.OrderWriteIdempotency;
import com.msz.trade.application.order.StockBackfillOutlet;
import com.msz.trade.application.port.CredScorePort;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.port.SeckillVoucherPort;
import com.msz.trade.application.port.SellerAccountPort;
import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.port.SupplierPickup;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.OrderEventDao;
import com.msz.trade.repository.TradeReviewDao;
import java.math.BigDecimal;

/**
 * 既有用例的装配助手（任务 7.2 引入的两个新协作者 + 4.1 的幂等闸门）。
 *
 * <p><b>为什么需要</b>：订单写用例的构造器新增了「卖家账户映射 / 回补出口 / 写操作幂等」三个
 * 协作对象，十余处历史用例只为签名变化改写一遍没有价值。本类给出<b>行为等价于生产语义</b>的默认值：
 * 卖家映射 {@code s_2001 → 2001}（与各用例预置商品的 supplierId 一致）、回补记录型桩、
 * 数据库语义的内存幂等存储。需要精细控制的用例（4.1/4.2、6.1、7.2）直接调构造器。</p>
 */
public final class TradeServiceFixture {

    /** 各用例预置商品的供应商号后缀 / 卖家账户号（{@code s_2001} → {@code 2001}）。 */
    public static final long DEFAULT_SELLER_ACCOUNT = 2001L;

    private TradeServiceFixture() {
    }

    /** 默认卖家映射：{@code s_2001 → 2001}（其余 supplierId 一律 fail-closed 5002）。 */
    public static SellerAccountPort sellerAccounts() {
        return new StubSellerAccountPort()
                .bind("s_" + DEFAULT_SELLER_ACCOUNT, DEFAULT_SELLER_ACCOUNT);
    }

    /**
     * 默认取货点来源：给本用例的默认供应商 {@code s_2001} 登记一个三字段齐备的取货点。
     *
     * <p>只有请求携带成对 {@code receiverLng}/{@code receiverLat} 时才会真正建单；不带的用例
     * 照旧「跳过建单」——本替身让「坐标齐备 → 建单」这条路径在 HTTP 切片里也走得通。</p>
     */
    public static StubSupplierPickupPort pickup() {
        return new StubSupplierPickupPort()
                .bind("s_" + DEFAULT_SELLER_ACCOUNT,
                        new SupplierPickup("裕华区 XX 商铺 3 号门",
                                new BigDecimal("114.511"), new BigDecimal("38.042")));
    }

    /** 默认回补出口：记录型桩包在唯一出口里（同一订单只调用一次）。 */
    public static StockBackfillOutlet backfillOutlet() {
        return new StockBackfillOutlet(new RecordingStockBackfillPort());
    }

    /** 默认写操作幂等闸门：内存存储（语义与数据库实现一致，不含 Redis）。 */
    public static OrderWriteIdempotency writeIdempotency() {
        return new OrderWriteIdempotency(new InMemoryIdempotencyStore());
    }

    /** 不带秒杀端口的装配（历史用例都不携带 {@code seckillVoucher}）。 */
    public static OrderCommandService service(OrderDao orderDao,
                                              OrderEventDao orderEventDao,
                                              ProdItemPort prodItemPort,
                                              DeliveryPort deliveryPort,
                                              SplitPort splitPort,
                                              ProfileEventPort profileEventPort,
                                              OrderIdempotencyGuard idempotencyGuard,
                                              OrderMonthLocator monthLocator,
                                              IdGenerator idGenerator,
                                              HashChainService hashChainService,
                                              BigDecimal feeRate) {
        return service(orderDao, orderEventDao, prodItemPort, deliveryPort, splitPort, profileEventPort,
                FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                idempotencyGuard, monthLocator, idGenerator, hashChainService, feeRate);
    }

    /** 完整装配（携带秒杀端口）。 */
    public static OrderCommandService service(OrderDao orderDao,
                                              OrderEventDao orderEventDao,
                                              ProdItemPort prodItemPort,
                                              DeliveryPort deliveryPort,
                                              SplitPort splitPort,
                                              ProfileEventPort profileEventPort,
                                              SeckillVoucherPort seckillVoucherPort,
                                              OrderIdempotencyGuard idempotencyGuard,
                                              OrderMonthLocator monthLocator,
                                              IdGenerator idGenerator,
                                              HashChainService hashChainService,
                                              BigDecimal feeRate) {
        return new OrderCommandService(
                orderDao, orderEventDao, prodItemPort, deliveryPort, splitPort, profileEventPort,
                seckillVoucherPort, idempotencyGuard, monthLocator, idGenerator, hashChainService,
                sellerAccounts(), backfillOutlet(), writeIdempotency(), feeRate,
                pickup(), DeliveryCommand.DEFAULT_RIDER_ACCOUNT_ID);
    }

    /** 互评写用例的默认装配（幂等闸门为内存存储）。 */
    public static ReviewCommandService reviewService(OrderDao orderDao,
                                                     OrderMonthLocator monthLocator,
                                                     TradeReviewDao tradeReviewDao,
                                                     CredScorePort credScorePort,
                                                     IdGenerator idGenerator) {
        return new ReviewCommandService(orderDao, monthLocator, tradeReviewDao, credScorePort,
                idGenerator, writeIdempotency());
    }
}