package com.msz.trade.application.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.AcceptBody;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.pojo.dto.ShipBody;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.4 的<b>默认单测</b>版并发用例：同一订单 {@code pay} 与 {@code cancel} 并发，
 * 只允许一个成功、另一个 {@code 3007}，且最终「订单状态 ↔ 托管状态」一致；连跑 20 轮。
 *
 * <p><b>它在验证什么</b>：生产代码里<b>没有</b> {@code synchronized}（Ruling 4），并发正确性只来自
 * 「条件更新 + 影响行数判定」。因此替身在 {@code InMemoryTradeDb} 里用锁模拟 DB 单行条件更新的原子性
 * ——替身内部可以有锁，生产代码不许有；若实现退化成「先读-判断-再无条件写」，两轮里就必然出现
 * 「pay 与 cancel 都成功」，本用例会立刻红。</p>
 *
 * <p>真库版同用例见 {@code repository/OrderConcurrencyMysqlTest}（{@code TRADE_IT_MYSQL=true} 门控）。</p>
 */
@DisplayName("任务 3.4：pay 与 cancel 并发只允许一个成功（连跑 20 轮，内存替身）")
class OrderConcurrencyUnitTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final int ROUNDS = 20;

    /** 一次并发调用的结果：成功，或业务码。 */
    private record Outcome(boolean success, int code) {
    }

    @Test
    @DisplayName("20 轮 pay/cancel 并发：恰一个 200、一个 3007；CLOSED↔REFUNDED 或 PAID↔FROZEN")
    void concurrentPayAndCancelAllowOnlyOneWinnerOver20Rounds() throws Exception {
        List<String> winners = new ArrayList<>();
        for (int round = 1; round <= ROUNDS; round++) {
            InMemoryTradeDb db = new InMemoryTradeDb();
            StubProdItemPort prod = new StubProdItemPort().put(new ProdItemInfo(
                    ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"), "s_" + SELLER, "LISTED", "农资"));
            OrderCommandService service = com.msz.trade.testsupport.TradeServiceFixture.service(
                    db.orderDao(), db.orderEventDao(), prod,
                    new RecordingDeliveryPort(), new RecordingSplitPort(), new RecordingProfileEventPort(),
                    new FakeOrderIdempotencyGuard(true), db, new SequenceIdGenerator(),
                    new HashChainService(), new BigDecimal("0.01"));
            OrderEntity order = seedPendingOrder(db, 700_000L + round);
            long orderId = order.getOrderId();
            String orderNo = OrderNumbers.toApi(orderId);

            CyclicBarrier barrier = new CyclicBarrier(2);
            ExecutorService pool = Executors.newFixedThreadPool(2);
            try {
                Future<Outcome> payFuture = pool.submit(payTask(service, orderNo, barrier));
                Future<Outcome> cancelFuture = pool.submit(cancelTask(service, orderNo, barrier));
                Outcome pay = payFuture.get(10, TimeUnit.SECONDS);
                Outcome cancel = cancelFuture.get(10, TimeUnit.SECONDS);

                int successCount = (pay.success() ? 1 : 0) + (cancel.success() ? 1 : 0);
                assertThat(successCount).as("第 %d 轮：pay/cancel 只能有一个成功", round).isEqualTo(1);
                Outcome loser = pay.success() ? cancel : pay;
                assertThat(loser.success()).isFalse();
                assertThat(loser.code()).as("第 %d 轮：失败方必须是 3007", round)
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);

                String orderStatus = db.selectOrder(orderId).getStatus();
                String escrowStatus = db.selectEscrow(orderId).getStatus();
                if (pay.success()) {
                    winners.add("PAY");
                    assertThat(orderStatus).isEqualTo("PAID");
                    assertThat(escrowStatus).as("支付成功时托管必须仍 FROZEN").isEqualTo("FROZEN");
                    assertThat(db.firstEvent(orderId, "CANCELLED")).isNull();
                } else {
                    winners.add("CANCEL");
                    assertThat(orderStatus).isEqualTo("CLOSED");
                    assertThat(escrowStatus).as("取消成功时托管必须已释放").isEqualTo("REFUNDED");
                    assertThat(db.firstEvent(orderId, "PAID")).isNull();
                }
            } finally {
                pool.shutdownNow();
            }
        }
        assertThat(winners).hasSize(ROUNDS);
    }

    @Test
    @DisplayName("GAP6 同用户并发同键下单（Redis 降级，只靠 uk_idem）：10 轮均「一成一 3008、订单数 1」")
    void concurrentSameKeyCreateAllowsOnlyOneOrder() throws Exception {
        for (int round = 1; round <= 10; round++) {
            InMemoryTradeDb db = new InMemoryTradeDb();
            StubProdItemPort prod = new StubProdItemPort().put(new ProdItemInfo(
                    ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"), "s_" + SELLER, "LISTED", "农资"));
            OrderCommandService service = com.msz.trade.testsupport.TradeServiceFixture.service(
                    db.orderDao(), db.orderEventDao(), prod, new RecordingDeliveryPort(), new RecordingSplitPort(),
                    new RecordingProfileEventPort(), new FakeOrderIdempotencyGuard(true), db,
                    new SequenceIdGenerator(), new HashChainService(), new BigDecimal("0.01"));
            String key = "conc-key-" + round;

            CyclicBarrier barrier = new CyclicBarrier(2);
            ExecutorService pool = Executors.newFixedThreadPool(2);
            try {
                Future<Outcome> first = pool.submit(createTask(service, key, barrier));
                Future<Outcome> second = pool.submit(createTask(service, key, barrier));
                Outcome a = first.get(10, TimeUnit.SECONDS);
                Outcome b = second.get(10, TimeUnit.SECONDS);

                assertThat((a.success() ? 1 : 0) + (b.success() ? 1 : 0))
                        .as("第 %d 轮：同键并发只能成一单", round).isEqualTo(1);
                Outcome loser = a.success() ? b : a;
                assertThat(loser.code()).isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT);
                assertThat(db.orderCount()).as("第 %d 轮：订单数仍为 1", round).isEqualTo(1);
            } finally {
                pool.shutdownNow();
            }
        }
    }

    @Test
    @DisplayName("GAP6 pay×ship 并发（20 轮）：pay 恒 200；ship 要么在 pay 提交后成功(200,终态 SHIPPED)，"
            + "要么 3007(终态 PAID)；不存在 ship 先于支付生效")
    void concurrentPayAndShipNeverShipBeforePayment() throws Exception {
        int shipWins = 0;
        for (int round = 1; round <= 20; round++) {
            InMemoryTradeDb db = new InMemoryTradeDb();
            StubProdItemPort prod = new StubProdItemPort().put(new ProdItemInfo(
                    ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"), "s_" + SELLER, "LISTED", "农资"));
            OrderCommandService service = com.msz.trade.testsupport.TradeServiceFixture.service(
                    db.orderDao(), db.orderEventDao(), prod, new RecordingDeliveryPort(), new RecordingSplitPort(),
                    new RecordingProfileEventPort(), new FakeOrderIdempotencyGuard(true), db,
                    new SequenceIdGenerator(), new HashChainService(), new BigDecimal("0.01"));
            OrderEntity order = seedPendingOrder(db, 730_000L + round);
            long orderId = order.getOrderId();
            String orderNo = OrderNumbers.toApi(orderId);

            CyclicBarrier barrier = new CyclicBarrier(2);
            ExecutorService pool = Executors.newFixedThreadPool(2);
            Outcome pay;
            Outcome ship;
            try {
                Future<Outcome> payFuture = pool.submit(payTask(service, orderNo, barrier));
                Future<Outcome> shipFuture = pool.submit(shipTask(service, orderNo, barrier));
                pay = payFuture.get(10, TimeUnit.SECONDS);
                ship = shipFuture.get(10, TimeUnit.SECONDS);
            } finally {
                pool.shutdownNow();
            }

            assertThat(pay.success()).as("第 %d 轮：PENDING_PAYMENT + 买家 → pay 必成功", round).isTrue();
            String finalStatus = db.selectOrder(orderId).getStatus();
            if (ship.success()) {
                shipWins++;
                assertThat(finalStatus).as("第 %d 轮：ship 成功 ⇒ 终态 SHIPPED", round).isEqualTo("SHIPPED");
                assertThat(db.selectOrder(orderId).getShippedAt()).isNotNull();
                assertThat(db.firstEvent(orderId, "PAID")).as("ship 只能发生在支付之后").isNotNull();
                assertThat(db.firstEvent(orderId, "SHIPPED")).isNotNull();
            } else {
                assertThat(ship.code()).as("第 %d 轮：ship 失败必须是 3007", round)
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
                assertThat(finalStatus).as("第 %d 轮：ship 失败 ⇒ 终态仍是 PAID", round).isEqualTo("PAID");
                assertThat(db.firstEvent(orderId, "SHIPPED")).isNull();
            }
        }
        // 两种结果都合法（PAID→SHIPPED 是独立合法窗口），这里只要求「不出现 ship 抢在支付前生效」；
        // 若实现退化成读-判断-写，就会出现 SHIPPED 终态却没有 PAID 事件（已被上面的断言挡住）。
        assertThat(shipWins).isBetween(0, 20);
    }

    @Test
    @DisplayName("4.1×4.2 10 轮 accept/reject 并发：恰一个成功、另一个 3007；COMPLETED↔RELEASED 或 REFUNDING↔FROZEN")
    void concurrentAcceptAndRejectAllowOnlyOneWinner() throws Exception {
        for (int round = 1; round <= 10; round++) {
            InMemoryTradeDb db = new InMemoryTradeDb();
            StubProdItemPort prod = new StubProdItemPort().put(new ProdItemInfo(
                    ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"), "s_" + SELLER, "LISTED", "农资"));
            OrderCommandService service = com.msz.trade.testsupport.TradeServiceFixture.service(
                    db.orderDao(), db.orderEventDao(), prod, new RecordingDeliveryPort(), new RecordingSplitPort(),
                    new RecordingProfileEventPort(), new FakeOrderIdempotencyGuard(true), db,
                    new SequenceIdGenerator(), new HashChainService(), new BigDecimal("0.01"));
            OrderEntity order = seedOrderInStatus(db, 750_000L + round, "PENDING_ACCEPTANCE");
            String orderNo = OrderNumbers.toApi(order.getOrderId());

            CyclicBarrier barrier = new CyclicBarrier(2);
            ExecutorService pool = Executors.newFixedThreadPool(2);
            Outcome accept;
            Outcome reject;
            try {
                Future<Outcome> acceptFuture = pool.submit(acceptTask(service, orderNo, barrier));
                Future<Outcome> rejectFuture = pool.submit(rejectTask(service, orderNo, barrier));
                accept = acceptFuture.get(10, TimeUnit.SECONDS);
                reject = rejectFuture.get(10, TimeUnit.SECONDS);
            } finally {
                pool.shutdownNow();
            }

            int successCount = (accept.success() ? 1 : 0) + (reject.success() ? 1 : 0);
            assertThat(successCount).as("第 %d 轮：accept/reject 只能一个成功", round).isEqualTo(1);
            Outcome loser = accept.success() ? reject : accept;
            assertThat(loser.success()).isFalse();
            assertThat(loser.code()).as("第 %d 轮：失败方必须 3007", round)
                    .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
            String orderStatus = db.selectOrder(order.getOrderId()).getStatus();
            String escrowStatus = db.selectEscrow(order.getOrderId()).getStatus();
            if (accept.success()) {
                assertThat(orderStatus).isEqualTo("COMPLETED");
                assertThat(escrowStatus).isEqualTo("RELEASED");
                assertThat(db.firstEvent(order.getOrderId(), "ACCEPTED")).isNotNull();
            } else {
                assertThat(orderStatus).isEqualTo("REFUNDING");
                assertThat(escrowStatus).as("拒绝验收托管不变").isEqualTo("FROZEN");
                assertThat(db.firstEvent(order.getOrderId(), "REJECTED")).isNotNull();
            }
        }
    }

    private static Callable<Outcome> acceptTask(OrderCommandService service, String orderNo, CyclicBarrier barrier) {
        return () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                service.accept(orderNo, new OrderActor(BUYER, "CONSUMER", true),
                        new AcceptBody("ACCEPTED", null, null));
                return new Outcome(true, ErrorCode.OK);
            } catch (TradeBusinessException e) {
                return new Outcome(false, e.code());
            }
        };
    }

    private static Callable<Outcome> rejectTask(OrderCommandService service, String orderNo, CyclicBarrier barrier) {
        return () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                service.accept(orderNo, new OrderActor(BUYER, "CONSUMER", true),
                        new AcceptBody("FULL_REJECT", null, null));
                return new Outcome(true, ErrorCode.OK);
            } catch (TradeBusinessException e) {
                return new Outcome(false, e.code());
            }
        };
    }

    private static Callable<Outcome> createTask(OrderCommandService service, String key, CyclicBarrier barrier) {
        return () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                service.create(BUYER, key, new OrderCreateBody(ITEM_ID, 1, "李四", "13800138000", "河北省石家庄市裕华区 XX 路 88 号", null, null));
                return new Outcome(true, ErrorCode.OK);
            } catch (TradeBusinessException e) {
                return new Outcome(false, e.code());
            }
        };
    }

    private static Callable<Outcome> shipTask(OrderCommandService service, String orderNo, CyclicBarrier barrier) {
        return () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                service.ship(orderNo, new OrderActor(SELLER, "MERCHANT", false), new ShipBody(null, null));
                return new Outcome(true, ErrorCode.OK);
            } catch (TradeBusinessException e) {
                return new Outcome(false, e.code());
            }
        };
    }

    private static Callable<Outcome> payTask(OrderCommandService service, String orderNo, CyclicBarrier barrier) {
        return () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                service.pay(orderNo, new OrderActor(BUYER, "CONSUMER", false));
                return new Outcome(true, ErrorCode.OK);
            } catch (TradeBusinessException e) {
                return new Outcome(false, e.code());
            }
        };
    }

    private static Callable<Outcome> cancelTask(OrderCommandService service, String orderNo, CyclicBarrier barrier) {
        return () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                service.cancel(orderNo, new OrderActor(BUYER, "CONSUMER", false));
                return new Outcome(true, ErrorCode.OK);
            } catch (TradeBusinessException e) {
                return new Outcome(false, e.code());
            }
        };
    }

    private static OrderEntity seedPendingOrder(InMemoryTradeDb db, long orderId) {
        return seedOrderInStatus(db, orderId, "PENDING_PAYMENT");
    }

    private static OrderEntity seedOrderInStatus(InMemoryTradeDb db, long orderId, String status) {
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 20, 10, 0);
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(BUYER);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName("小麦种子（50kg/袋）");
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus(status);
        order.setIdemKey("conc-" + orderId);
        order.setCreatedAt(createdAt);
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 1);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(BUYER);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("conc-hash");
        escrow.setCreatedAt(createdAt);
        db.seed(order, escrow);
        return order;
    }
}