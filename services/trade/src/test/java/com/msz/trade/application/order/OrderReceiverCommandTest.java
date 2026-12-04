package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.vo.OrderSubmitView;
import com.msz.trade.testsupport.FailingDeliveryPort;
import com.msz.trade.testsupport.FailingSeckillVoucherPort;
import com.msz.trade.testsupport.FailingSplitPort;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryIdempotencyStore;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingStockBackfillPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import com.msz.trade.testsupport.StubSellerAccountPort;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.1 验收：下单收货信息三项必填与落库（Ruling B / design D3）。
 *
 * <p><b>口径</b>：{@code receiverName} / {@code receiverPhone} / {@code receiverAddress} 任一
 * {@code null}、空串或纯空白 → {@code 400 + 1001}，且<b>不落单</b>（订单、托管、事件一行都不写，
 * 连幂等槽位都不占用）；三项齐全则原值（去首尾空白）随订单快照落库。</p>
 */
@DisplayName("任务 3.1：下单收货信息三项必填与落库")
class OrderReceiverCommandTest {

    private static final BigDecimal FEE_RATE = new BigDecimal("0.01");
    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String NAME = "李四";
    private static final String PHONE = "13800138000";
    private static final String ADDRESS = "河北省石家庄市裕华区 XX 路 88 号";

    private InMemoryTradeDb db;
    private FakeOrderIdempotencyGuard guard;
    private OrderCommandService service;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
        guard = new FakeOrderIdempotencyGuard();
        service = new OrderCommandService(
                db.orderDao(), db.orderEventDao(),
                new StubProdItemPort().put(new com.msz.trade.application.port.ProdItemInfo(
                        ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"),
                        "s_" + SELLER, "LISTED", "农资")),
                new FailingDeliveryPort(), new FailingSplitPort(), new RecordingProfileEventPort(),
                FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                guard, db, new SequenceIdGenerator(), new HashChainService(),
                new StubSellerAccountPort().bind("s_" + SELLER, SELLER),
                new StockBackfillOutlet(new RecordingStockBackfillPort()),
                new OrderWriteIdempotency(new InMemoryIdempotencyStore()), FEE_RATE);
    }

    @Test
    @DisplayName("3.1 三项齐全 → 下单成功，三列按原值（去首尾空白）落库")
    void createWithAllReceiverFieldsPersistsSnapshot() {
        OrderSubmitView view = service.create(BUYER, "receiver-ok",
                body("  " + NAME + "  ", PHONE, ADDRESS));

        long orderId = OrderNumbers.parse(view.orderId());
        OrderEntity stored = db.selectOrder(orderId);
        assertThat(stored).isNotNull();
        assertThat(stored.getReceiverName()).isEqualTo(NAME);
        assertThat(stored.getReceiverPhone()).isEqualTo(PHONE);
        assertThat(stored.getReceiverAddress()).isEqualTo(ADDRESS);
        assertThat(stored.getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(db.escrowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("3.1 缺收货人 / 缺电话 / 缺地址 → 各 400 + 1001，且不落单、不占幂等槽位")
    void missingAnyReceiverFieldIsRejectedWith1001AndWritesNothing() {
        assertRejected(body(null, PHONE, ADDRESS));
        assertRejected(body(NAME, null, ADDRESS));
        assertRejected(body(NAME, PHONE, null));

        assertThat(db.orderCount()).isZero();
        assertThat(db.escrowCount()).isZero();
        assertThat(guard.claimedCount()).as("参数校验在抢占幂等槽位之前").isZero();
    }

    @Test
    @DisplayName("3.1 空字符串 / 纯空白视为缺失 → 400 + 1001，且不落单")
    void blankReceiverFieldIsTreatedAsMissing() {
        assertRejected(body("", PHONE, ADDRESS));
        assertRejected(body(NAME, "   ", ADDRESS));
        assertRejected(body(NAME, PHONE, "\t\n"));

        assertThat(db.orderCount()).isZero();
        assertThat(guard.claimedCount()).isZero();
    }

    @Test
    @DisplayName("3.1 超列宽 → 400 + 1002（不静默截断、不落库）")
    void overlongReceiverFieldIsRejectedWith1002() {
        assertThatThrownBy(() -> service.create(BUYER, "receiver-long",
                body("李".repeat(65), PHONE, ADDRESS)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.PARAM_FORMAT));
        assertThat(db.orderCount()).isZero();
    }

    private void assertRejected(OrderCreateBody body) {
        assertThatThrownBy(() -> service.create(BUYER, "receiver-missing", body))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .as("缺收货信息必须是 1001，而不是 Bean Validation 的 1002")
                        .isEqualTo(ErrorCode.PARAM_MISSING));
    }

    private static OrderCreateBody body(String name, String phone, String address) {
        return new OrderCreateBody(ITEM_ID, 1, name, phone, address, null, null);
    }
}