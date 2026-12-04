package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.StockBackfillResult;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.pojo.vo.OrderSubmitView;
import com.msz.trade.pojo.vo.OrderView;
import com.msz.trade.pojo.vo.PayView;
import com.msz.trade.testsupport.CountingProdItemPort;
import com.msz.trade.testsupport.FailingDeliveryPort;
import com.msz.trade.testsupport.FailingSeckillVoucherPort;
import com.msz.trade.testsupport.FailingSplitPort;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryIdempotencyStore;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingStockBackfillPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubSellerAccountPort;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 6.2 验收：订单主链不改库存（design D7 / 口径 {@code P-30} / {@code P-33}）。
 *
 * <p>PROD 没有 {@code sku.stock} 账本，TRADE 也没有扣减/回补库存的写接口。本类对
 * 「下单 → 支付 → 取消」三次操作前后断言三件事：</p>
 * <ol>
 *   <li>PROD 库存读数完全不变（{@link CountingProdItemPort#availableStock()}）；</li>
 *   <li>商品读调用次数符合预期（下单 1 + 支付补读品类 1；取消 0），没有任何库存写调用；</li>
 *   <li>三个响应体序列化后不含 {@code stock} / {@code 库存} / {@code 已回补} 字样。</li>
 * </ol>
 */
@DisplayName("任务 6.2：下单/支付/取消不改库存，响应不含库存或已回补字样")
class OrderStockInvarianceTest {

    private static final BigDecimal FEE_RATE = new BigDecimal("0.01");
    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";

    private InMemoryTradeDb db;
    private CountingProdItemPort prod;
    private RecordingStockBackfillPort backfill;
    private OrderCommandService service;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
        prod = new CountingProdItemPort(500)
                .put(new ProdItemInfo(ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"),
                        "s_" + SELLER, "LISTED", "农资"));
        backfill = new RecordingStockBackfillPort();
        service = new OrderCommandService(
                db.orderDao(), db.orderEventDao(), prod,
                new FailingDeliveryPort(), new FailingSplitPort(), new RecordingProfileEventPort(),
                FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                new FakeOrderIdempotencyGuard(), db, new SequenceIdGenerator(), new HashChainService(),
                new StubSellerAccountPort().bind("s_" + SELLER, SELLER),
                new StockBackfillOutlet(backfill),
                new OrderWriteIdempotency(new InMemoryIdempotencyStore()), FEE_RATE);
    }

    @Test
    @DisplayName("6.2 下单 → 支付 → 取消：PROD 库存读数不变、读次数固定、响应无库存字样")
    void createPayCancelNeverTouchStock() throws Exception {
        int stockBefore = prod.availableStock();
        ObjectMapper json = new ObjectMapper().findAndRegisterModules();

        OrderSubmitView created = service.create(BUYER, "stock-create",
                new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000",
                        "河北省石家庄市裕华区 XX 路 88 号", null, null));
        assertThat(prod.availableStock()).as("下单不改库存").isEqualTo(stockBefore);
        assertNoStockWording(json.writeValueAsString(created));

        PayView paid = service.pay(created.orderId(), buyer());
        assertThat(prod.availableStock()).as("支付不改库存").isEqualTo(stockBefore);
        assertNoStockWording(json.writeValueAsString(paid));

        // 取消只能作用于待支付订单：另起一单再取消（同一商品、同一库存读数）
        OrderSubmitView toCancel = service.create(BUYER, "stock-cancel",
                new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000",
                        "河北省石家庄市裕华区 XX 路 88 号", null, null));
        OrderView cancelled = service.cancel(toCancel.orderId(), buyer());
        assertThat(prod.availableStock()).as("取消不改库存（回补出口默认未执行）").isEqualTo(stockBefore);
        assertNoStockWording(json.writeValueAsString(cancelled));

        assertThat(prod.readCount()).as("两单各读 1 次商品 + 支付补读 1 次品类；取消不读商品").isEqualTo(3);
        assertThat(backfill.callCount()).as("取消触发了一次回补出口").isEqualTo(1);
        assertThat(backfill.lastResult().executed()).as("默认实现返回未执行").isFalse();
        assertThat(cancelled.status()).isEqualTo("CLOSED");
        assertThat(db.selectOrder(OrderNumbers.parse(created.orderId())).getStatus()).isEqualTo("PAID");
    }

    @Test
    @DisplayName("6.2 同一商品连续下单两次：库存读数仍与下单前一致（spec「下单不改库存」）")
    void twoConsecutiveOrdersKeepStockReading() {
        int stockBefore = prod.availableStock();

        service.create(BUYER, "stock-twice-1", body());
        service.create(BUYER, "stock-twice-2", body());

        assertThat(prod.availableStock()).isEqualTo(stockBefore);
        assertThat(db.orderCount()).isEqualTo(2);
    }

    /** 断言序列化结果里没有库存数字或回补结果字段/文案。 */
    private static void assertNoStockWording(String serialized) {
        assertThat(serialized).as("响应不得出现「已回补」").doesNotContain("已回补");
        assertThat(serialized.toLowerCase()).as("响应不得出现 stock / 库存字段或文案")
                .doesNotContain("stock")
                .doesNotContain("库存");
    }

    /** 默认实现的结果在 outlet 里只进日志；这里用端口的调用记录确认「未执行」语义。 */
    private static OrderCreateBody body() {
        return new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000",
                "河北省石家庄市裕华区 XX 路 88 号", null, null);
    }

    private static OrderActor buyer() {
        return new OrderActor(BUYER, "CONSUMER", false);
    }
}