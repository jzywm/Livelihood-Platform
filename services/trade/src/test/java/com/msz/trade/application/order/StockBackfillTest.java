package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.StockBackfillResult;
import com.msz.trade.infrastructure.client.NoopStockBackfillPort;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.testsupport.FailingDeliveryPort;
import com.msz.trade.testsupport.FailingSeckillVoucherPort;
import com.msz.trade.testsupport.FailingSplitPort;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryIdempotencyStore;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingStockBackfillPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import com.msz.trade.testsupport.StubSellerAccountPort;
import com.msz.trade.pojo.vo.OrderView;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 6.1 验收：库存回补单一出口（design D7 / 口径 {@code P-30}）。
 *
 * <p><b>四条断言</b>：取消触发出口一次；取消 + 超时关单对同一订单只调一次；出口抛异常时取消仍成功
 * （状态 {@code CLOSED}、托管 {@code REFUNDED}）；默认实现记「回补待定 P-30」且返回未执行。
 * 全链路<b>不触碰任何库存写接口</b>（TRADE 侧根本没有这样的端口）。</p>
 */
@DisplayName("任务 6.1：库存回补单一出口（只调一次 / 异常不阻断 / 默认未执行）")
class StockBackfillTest {

    private static final BigDecimal FEE_RATE = new BigDecimal("0.01");
    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";

    private InMemoryTradeDb db;
    private RecordingStockBackfillPort backfill;
    private SequenceIdGenerator idGenerator;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
        backfill = new RecordingStockBackfillPort();
        idGenerator = new SequenceIdGenerator();
    }

    @Test
    @DisplayName("6.1 取消触发回补出口恰好一次（trigger=CANCEL），且取消成功")
    void cancelTriggersBackfillOnce() {
        OrderCommandService service = service(new StockBackfillOutlet(backfill));
        String orderNo = newOrderNo(service, "backfill-cancel");

        OrderView view = service.cancel(orderNo, buyer());

        assertThat(view.status()).isEqualTo("CLOSED");
        assertThat(backfill.callCount()).isEqualTo(1);
        assertThat(backfill.commands().get(0).orderId()).isEqualTo(OrderNumbers.parse(orderNo));
        assertThat(backfill.commands().get(0).trigger()).isEqualTo(StockBackfillOutlet.TRIGGER_CANCEL);
    }

    @Test
    @DisplayName("6.1 取消 + 超时关单先后触发 → 出口只被调用一次（同一订单幂等）")
    void cancelAndTimeoutCloseCallBackfillOnlyOnce() {
        StockBackfillOutlet outlet = new StockBackfillOutlet(backfill);
        OrderCommandService service = service(outlet);
        String orderNo = newOrderNo(service, "backfill-then-close");
        long orderId = OrderNumbers.parse(orderNo);

        service.cancel(orderNo, buyer());
        // 超时关单（任务 5.2）对同一订单再次触发同一条出口
        StockBackfillResult second = outlet.backfillOnce(orderId, StockBackfillOutlet.TRIGGER_TIMEOUT_CLOSE);

        assertThat(backfill.callCount()).as("同一订单只调用一次出口").isEqualTo(1);
        assertThat(outlet.hasTriggered(orderId)).isTrue();
        assertThat(second.executed()).isFalse();
    }

    @Test
    @DisplayName("6.1 出口抛异常 → 取消仍成功（CLOSED + 托管 REFUNDED），只记 WARN 不阻断")
    void backfillExceptionDoesNotBreakCancel() {
        StockBackfillOutlet outlet = new StockBackfillOutlet(backfill.throwing());
        OrderCommandService service = service(outlet);
        String orderNo = newOrderNo(service, "backfill-throw");
        long orderId = OrderNumbers.parse(orderNo);

        OrderView view;
        try (LogCapture logs = new LogCapture(StockBackfillOutlet.class)) {
            view = service.cancel(orderNo, buyer());
            assertThat(logs.hasMessage("库存回补出口异常")).isTrue();
        }

        assertThat(view.status()).isEqualTo("CLOSED");
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("CLOSED");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("REFUNDED");
        assertThat(backfill.callCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("6.1 默认实现：记「回补待定 P-30」可辨识日志，返回未执行（不写「已回补」）")
    void noopImplementationLogsPendingMarkerAndReturnsNotExecuted() {
        NoopStockBackfillPort port = new NoopStockBackfillPort();

        StockBackfillResult result;
        try (LogCapture logs = new LogCapture(NoopStockBackfillPort.class)) {
            result = port.backfill(new com.msz.trade.application.port.StockBackfillCommand(123L, "CANCEL"));
            assertThat(logs.hasMessage(NoopStockBackfillPort.PENDING_MARKER)).isTrue();
            assertThat(logs.hasMessage("已回补")).as("不得出现「已回补」字样").isFalse();
        }

        assertThat(result.executed()).isFalse();
        assertThat(result.reason()).contains("回补待定 P-30");
    }

    @Test
    @DisplayName("6.1 状态非法（已支付取消）→ 3007 且不触发回补出口")
    void rejectedCancelDoesNotTriggerBackfill() {
        OrderCommandService service = service(new StockBackfillOutlet(backfill));
        String orderNo = newOrderNo(service, "backfill-rejected");
        service.pay(orderNo, buyer());

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> service.cancel(orderNo, buyer()))
                .isInstanceOf(com.msz.trade.domain.support.TradeBusinessException.class)
                .satisfies(e -> assertThat(((com.msz.trade.domain.support.TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));
        assertThat(backfill.callCount()).as("未成功取消不得触发回补").isZero();
    }

    private OrderCommandService service(StockBackfillOutlet outlet) {
        return new OrderCommandService(
                db.orderDao(), db.orderEventDao(),
                new StubProdItemPort().put(new ProdItemInfo(ITEM_ID, "小麦种子（50kg/袋）",
                        new BigDecimal("128.50"), "s_" + SELLER, "LISTED", "农资")),
                new FailingDeliveryPort(), new FailingSplitPort(), new RecordingProfileEventPort(),
                FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                new FakeOrderIdempotencyGuard(), db, idGenerator, new HashChainService(),
                new StubSellerAccountPort().bind("s_" + SELLER, SELLER), outlet,
                new OrderWriteIdempotency(new InMemoryIdempotencyStore()), FEE_RATE);
    }

    private static String newOrderNo(OrderCommandService service, String idemKey) {
        return service.create(BUYER, idemKey,
                new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000",
                        "河北省石家庄市裕华区 XX 路 88 号", null, null)).orderId();
    }

    private static OrderActor buyer() {
        return new OrderActor(BUYER, "CONSUMER", false);
    }

}