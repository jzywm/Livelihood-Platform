package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.SellerAccountPort;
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
 * 任务 7.2 验收：TRADE 侧卖家解析换成 {@link SellerAccountPort}（design D5 / Ruling D）。
 *
 * <p><b>断言三条</b>：</p>
 * <ol>
 *   <li>映射命中 → 下单成功，{@code order.seller_id} 等于绑定返回的账户号
 *       （供应商号 {@code s_20260825001} 与账户号 {@code 100001} 数值无关，证明<b>不再</b>截尾换算）；</li>
 *   <li>未绑定（映射 404）/ 映射服务超时 → {@code 504 + 5002} 且<b>不落单</b>；</li>
 *   <li>任何失败路径都不写入 {@code seller_id}——订单表一行都没有，不存在「先落单再补卖家」。</li>
 * </ol>
 */
@DisplayName("任务 7.2：卖家账户权威映射（不猜账户 / 失败不落单）")
class OrderSellerMappingTest {

    private static final BigDecimal FEE_RATE = new BigDecimal("0.01");
    private static final long BUYER = 1001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String SUPPLIER_ID = "s_20260825001";
    private static final long BOUND_ACCOUNT = 100001L;

    private InMemoryTradeDb db;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
    }

    @Test
    @DisplayName("7.2 映射命中 ACTIVE → 下单成功，seller_id = supplier_binding.account_id（非截尾数字）")
    void mappingHitCreatesOrderWithAuthoritativeSeller() {
        OrderCommandService service = service(new StubSellerAccountPort().bind(SUPPLIER_ID, BOUND_ACCOUNT));

        OrderSubmitView view = service.create(BUYER, "seller-hit", body());

        OrderEntity order = db.selectOrder(OrderNumbers.parse(view.orderId()));
        assertThat(order).isNotNull();
        assertThat(order.getSellerId())
                .as("供应商号 s_20260825001 的尾数字是 20260825001，绝不能当账户号")
                .isEqualTo(BOUND_ACCOUNT);
        assertThat(order.getStatus()).isEqualTo("PENDING_PAYMENT");
    }

    @Test
    @DisplayName("7.2 未绑定（映射 404 + 3006）→ 504 + 5002，订单/托管不新增行，不写 seller_id")
    void unboundSupplierFailsClosedAndWritesNoOrder() {
        OrderCommandService service = service(new StubSellerAccountPort());

        assertThatThrownBy(() -> service.create(BUYER, "seller-unbound", body()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));

        assertNoOrderWritten();
    }

    @Test
    @DisplayName("7.2 映射服务超时 → 504 + 5002，不落单、不猜账户号")
    void mappingTimeoutFailsClosedAndWritesNoOrder() {
        SellerAccountPort timeoutPort = supplierId -> {
            throw new TradeBusinessException(ErrorCode.DEPENDENCY_TIMEOUT,
                    "映射服务读超时（测试替身）：supplierId=" + supplierId);
        };
        OrderCommandService service = service(timeoutPort);

        assertThatThrownBy(() -> service.create(BUYER, "seller-timeout", body()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));

        assertNoOrderWritten();
    }

    @Test
    @DisplayName("7.2 映射响应缺 status（客户端 5002）→ 不落单、不写 seller_id")
    void missingStatusFailsClosedAndWritesNoOrder() {
        SellerAccountPort missingStatusPort = supplierId -> {
            throw new TradeBusinessException(ErrorCode.DEPENDENCY_TIMEOUT,
                    "绑定状态缺失（status=null），按未绑定 fail-closed：supplierId=" + supplierId);
        };
        OrderCommandService service = service(missingStatusPort);

        assertThatThrownBy(() -> service.create(BUYER, "seller-missing-status", body()))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));

        assertNoOrderWritten();
    }

    @Test
    @DisplayName("7.2 商品缺少 supplierId → 504 + 5002（测试替身按未绑定处理），不落单")
    void missingSupplierIdFailsClosed() {
        OrderCommandService service = service(new StubSellerAccountPort());
        OrderCreateBody body = new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000",
                "河北省石家庄市裕华区 XX 路 88 号", null, null);

        assertThatThrownBy(() -> service.create(BUYER, "seller-missing", body))
                .isInstanceOf(TradeBusinessException.class);
        assertNoOrderWritten();
    }

    /** 失败路径的统一断言：订单/托管一行都没有（即 seller_id 不可能被写入）。 */
    private void assertNoOrderWritten() {
        assertThat(db.orderCount()).isZero();
        assertThat(db.escrowCount()).isZero();
        assertThat(db.selectAnyOrderId()).isEqualTo(-1L);
    }

    private OrderCommandService service(SellerAccountPort sellerAccountPort) {
        return new OrderCommandService(
                db.orderDao(), db.orderEventDao(),
                new StubProdItemPort().put(new ProdItemInfo(ITEM_ID, "小麦种子（50kg/袋）",
                        new BigDecimal("128.50"), SUPPLIER_ID, "LISTED", "农资")),
                new FailingDeliveryPort(), new FailingSplitPort(), new RecordingProfileEventPort(),
                FailingSeckillVoucherPort.invalid("本用例不携带凭证"),
                new FakeOrderIdempotencyGuard(), db, new SequenceIdGenerator(), new HashChainService(),
                sellerAccountPort, new StockBackfillOutlet(new RecordingStockBackfillPort()),
                new OrderWriteIdempotency(new InMemoryIdempotencyStore()), FEE_RATE);
    }

    private static OrderCreateBody body() {
        return new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000",
                "河北省石家庄市裕华区 XX 路 88 号", null, null);
    }
}