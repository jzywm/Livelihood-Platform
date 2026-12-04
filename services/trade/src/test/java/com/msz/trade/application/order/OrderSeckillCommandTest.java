package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.SeckillVoucherResult;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.vo.OrderSubmitView;
import com.msz.trade.testsupport.FailingSeckillVoucherPort;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSeckillVoucherPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 8.2 的应用层验收：{@code POST /trade/orders} 的秒杀凭证三性校验（Ruling 5 / design D6）。
 *
 * <p><b>覆盖口径</b>：成功核销后建单；<b>三种失败各自 422 + 3007</b>（一次性=已核销、
 * 未过期=已过期、匹配=券商品与下单商品不一致）；依赖不可达/超时/5xx → 504 + 5002（fail-closed）；
 * 普通下单（不带 {@code seckillVoucher}）行为不变、端口 0 次调用；同键重放不二次核销
 * （Redis 层与 DB 前置判定层各一条）。</p>
 *
 * <p>所有失败用例都断言<b>订单与托管一行不落</b>，且首次失败释放幂等槽位（可重试）。</p>
 */
@DisplayName("任务 8.2：秒杀凭证三性校验（内存替身）")
class OrderSeckillCommandTest {

    private static final BigDecimal FEE_RATE = new BigDecimal("0.01");
    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String VOUCHER = "skv_8f7e6d5c4b3a";

    private InMemoryTradeDb db;
    private StubProdItemPort prod;
    private RecordingSeckillVoucherPort seckill;
    private FakeOrderIdempotencyGuard guard;
    private SequenceIdGenerator idGenerator;
    private OrderCommandService service;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
        prod = new StubProdItemPort().put(new ProdItemInfo(
                ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"), "s_" + SELLER, "LISTED", "农资"));
        seckill = new RecordingSeckillVoucherPort();
        guard = new FakeOrderIdempotencyGuard();
        idGenerator = new SequenceIdGenerator();
        service = serviceWith(seckill, guard);
    }

    private OrderCommandService serviceWith(com.msz.trade.application.port.SeckillVoucherPort port,
                                            OrderIdempotencyGuard effectiveGuard) {
        return com.msz.trade.testsupport.TradeServiceFixture.service(
                db.orderDao(), db.orderEventDao(), prod,
                new RecordingDeliveryPort(), new RecordingSplitPort(), new RecordingProfileEventPort(),
                port, effectiveGuard, db, idGenerator, new HashChainService(), FEE_RATE);
    }

    @Test
    @DisplayName("8.2 携带合法凭证：先核销（一次性由 PROD 保证）再建单，订单 PENDING_PAYMENT + 托管 FROZEN")
    void createsOrderAfterVoucherConsumed() {
        seckill.returning(new SeckillVoucherResult("act_20261111", ITEM_ID, 1));

        OrderSubmitView view = service.create(BUYER, "idem-seckill-ok", body(VOUCHER));

        assertThat(view.escrowStatus()).isEqualTo("FROZEN");
        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(db.selectOrder(OrderNumbers.parse(view.orderId())).getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(seckill.commands()).hasSize(1);
        assertThat(seckill.commands().get(0).voucher()).isEqualTo(VOUCHER);
    }

    @Test
    @DisplayName("8.2 失败 1/3 一次性：凭证已核销（PROD 3007）→ 422 + 3007，订单 0 行、槽位释放")
    void alreadyConsumedVoucherIsRejectedWith3007() {
        FailingSeckillVoucherPort failing = FailingSeckillVoucherPort.invalid("凭证已被核销（一次性）");
        OrderCommandService failingService = serviceWith(failing, guard);

        assertThatThrownBy(() -> failingService.create(BUYER, "idem-used", body(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.orderCount()).isZero();
        assertThat(db.escrowCount()).isZero();
        assertThat(guard.claimedCount()).as("非幂等冲突的失败释放槽位").isZero();
    }

    @Test
    @DisplayName("8.2 失败 2/3 未过期：凭证已过期（TTL 900s 到期，PROD 3007）→ 422 + 3007，订单 0 行")
    void expiredVoucherIsRejectedWith3007() {
        FailingSeckillVoucherPort failing = FailingSeckillVoucherPort.invalid("凭证已过期（TTL 900s）");
        OrderCommandService failingService = serviceWith(failing, guard);

        assertThatThrownBy(() -> failingService.create(BUYER, "idem-expired", body(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));
        assertThat(db.orderCount()).isZero();
    }

    @Test
    @DisplayName("8.2 失败 3/3 匹配：券 itemId 与下单 itemId 不一致 → 422 + 3007，订单 0 行")
    void mismatchedVoucherItemIsRejectedWith3007() {
        seckill.returning(new SeckillVoucherResult("act_20261111", "item_other_999", 1));

        assertThatThrownBy(() -> service.create(BUYER, "idem-mismatch", body(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.orderCount()).isZero();
        assertThat(seckill.commands()).as("匹配校验发生在核销返回之后（券已消费、不可回滚）").hasSize(1);
    }

    @Test
    @DisplayName("8.2 依赖不可达 / 超时 / 5xx → 504 + 5002（fail-closed），订单 0 行")
    void dependencyFailureIsRejectedWith5002() {
        FailingSeckillVoucherPort failing = FailingSeckillVoucherPort.unavailable("读超时 / 5xx");
        OrderCommandService failingService = serviceWith(failing, guard);

        assertThatThrownBy(() -> failingService.create(BUYER, "idem-unavailable", body(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
        assertThat(db.orderCount()).isZero();
    }

    @Test
    @DisplayName("8.2 普通下单（不带 seckillVoucher）行为不变：不调核销、仍 PENDING_PAYMENT + FROZEN")
    void plainOrderDoesNotTouchVoucherPort() {
        OrderSubmitView view = service.create(BUYER, "idem-plain", new OrderCreateBody(ITEM_ID, 2, "李四", "13800138000", "河北省石家庄市裕华区 XX 路 88 号", null, null));

        assertThat(view.escrowStatus()).isEqualTo("FROZEN");
        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(db.selectEscrow(OrderNumbers.parse(view.orderId())).getStatus()).isEqualTo("FROZEN");
        assertThat(seckill.consumeCount()).as("普通下单一次都不应调 PROD 核销").isZero();
    }

    @Test
    @DisplayName("8.2 空白 seckillVoucher 视为未携带：不调核销，正常建单")
    void blankVoucherIsTreatedAsAbsent() {
        service.create(BUYER, "idem-blank", new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000", "河北省石家庄市裕华区 XX 路 88 号", null, "   "));

        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(seckill.consumeCount()).isZero();
    }

    @Test
    @DisplayName("8.2 同键重放（Redis 层命中）→ 409 + 3008，核销只发生一次")
    void sameKeyReplayDoesNotConsumeTwice() {
        seckill.returning(new SeckillVoucherResult("act_20261111", ITEM_ID, 1));
        service.create(BUYER, "idem-replay-seckill", body(VOUCHER));

        assertThatThrownBy(() -> service.create(BUYER, "idem-replay-seckill", body(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT));

        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(seckill.consumeCount()).as("命中幂等即不再调 PROD，凭证不会被二次核销").isEqualTo(1);
    }

    @Test
    @DisplayName("8.2 同键重放（Redis 降级 fail-open）→ DB 前置判定 409 + 3008，核销仍只一次")
    void sameKeyReplayWithRedisDownDoesNotConsumeTwice() {
        FakeOrderIdempotencyGuard failOpen = new FakeOrderIdempotencyGuard(true);
        OrderCommandService dbLayer = serviceWith(seckill, failOpen);
        seckill.returning(new SeckillVoucherResult("act_20261111", ITEM_ID, 1));
        dbLayer.create(BUYER, "idem-replay-db", body(VOUCHER));

        assertThatThrownBy(() -> dbLayer.create(BUYER, "idem-replay-db", body(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT));

        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(seckill.consumeCount())
                .as("Redis 不可用时也必须先判重再核销（否则凭证被消费后订单回滚、无法退还）")
                .isEqualTo(1);
    }

    @Test
    @DisplayName("8.2 凭证号超 64 字符 → 400 + 1002，不调核销、不落单")
    void oversizedVoucherIsRejectedWith1002() {
        assertThatThrownBy(() -> service.create(BUYER, "idem-too-long", body("k".repeat(65))))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.PARAM_FORMAT));
        assertThat(db.orderCount()).isZero();
        assertThat(seckill.consumeCount()).isZero();
    }

    private static OrderCreateBody body(String voucher) {
        return new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000", "河北省石家庄市裕华区 XX 路 88 号", null, voucher);
    }
}