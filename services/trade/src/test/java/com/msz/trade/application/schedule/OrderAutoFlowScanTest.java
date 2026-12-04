package com.msz.trade.application.schedule;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.trade.application.order.StockBackfillOutlet;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.testsupport.AutoFlowSeeds;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.RecordingStockBackfillPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 5.2 / 5.3 / 5.4 的<b>行为</b>验收（内存库替身；真库等价性由
 * {@code OrderAutoFlowMysqlTest} 另证）。
 *
 * <p><b>本类钉死四件事</b>：</p>
 * <ol>
 *   <li>5.2 超时关单：{@code PENDING_PAYMENT} 过期 → {@code CLOSED} + 一条系统事件
 *       （{@code CANCELLED}/{@code OPERATOR}）+ 回补出口恰好一次（{@code TIMEOUT_CLOSE}）；</li>
 *   <li>5.3 自动确认：{@code PENDING_ACCEPTANCE} 超期 → {@code COMPLETED} + 托管 {@code RELEASED}
 *       + 一条系统事件（{@code ACCEPTED}/{@code OPERATOR}）+ 分账出口恰好一次；</li>
 *   <li>5.4 不误伤：刚创建 / 刚进入待验收（{@code shipped_at = now}）的订单<b>不动</b>；</li>
 *   <li>5.4 幂等：同一订单被两轮/两实例扫到只推进一次（条件更新 0 行即跳过），
 *       事件、回补、分账都不会有第二份；单轮扫描受 {@code LIMIT} 约束。</li>
 * </ol>
 *
 * <p><b>时间可注入</b>：{@code runOnce(now)} 的 {@code now} 由用例给定，因此「过期/未过期」是
 * 确定性的，不靠 {@code Thread.sleep}。</p>
 */
@DisplayName("任务 5.2-5.4：履约时效自动流转（超时关单 / 超期自动确认 / 不误伤 / 幂等）")
class OrderAutoFlowScanTest {

    /** 本轮「现在」（UTC 墙钟；用例里所有相对时刻都基于它）。 */
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 11, 30, 12, 0);

    private InMemoryTradeDb db;

    private RecordingSplitPort splitPort;

    private RecordingStockBackfillPort backfillPort;

    private StockBackfillOutlet backfillOutlet;

    private OrderAutoFlowPolicy policy;

    @BeforeEach
    void setUp() {
        db = new InMemoryTradeDb();
        splitPort = new RecordingSplitPort();
        backfillPort = new RecordingStockBackfillPort();
        backfillOutlet = new StockBackfillOutlet(backfillPort);
        policy = new OrderAutoFlowPolicy(Duration.ofMinutes(15), Duration.ofHours(48), 100);
    }

    // ------------------------------------------------------------------
    // 5.2 超时关单
    // ------------------------------------------------------------------

    @Test
    @DisplayName("5.2 待支付超 15 分钟 → CLOSED + 一条 OPERATOR 系统事件 + 回补出口一次（TIMEOUT_CLOSE）")
    void closesExpiredPendingPaymentAndBackfillsOnce() {
        long orderId = 6_001L;
        seed(orderId, 7001L, NOW.minusMinutes(20), "PENDING_PAYMENT", null, "auto-close-1");

        AutoFlowReport report = service(policy).runOnce(NOW);

        assertThat(report.closedCount()).isEqualTo(1);
        assertThat(report.confirmedCount()).isZero();
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("CLOSED");

        OrderEventEntity closed = db.firstEvent(orderId, "CANCELLED");
        assertThat(closed).as("超时关单必须写一条系统事件").isNotNull();
        assertThat(closed.getActorRole()).as("系统动作记 OPERATOR（前端据此渲染「系统动作」徽标）")
                .isEqualTo("OPERATOR");
        assertThat(closed.getActorId()).as("系统动作没有操作用户").isNull();
        assertThat(closed.getOccurredAt()).isEqualTo(NOW);
        assertThat(closed.getNote()).contains("15 分钟");
        assertThat(db.eventsOf(orderId)).as("只有首条 CREATED + 一条 CANCELLED").hasSize(2);

        assertThat(backfillPort.callCount()).as("回补出口恰好一次").isEqualTo(1);
        assertThat(backfillPort.commands().get(0).orderId()).isEqualTo(orderId);
        assertThat(backfillPort.commands().get(0).trigger()).isEqualTo(StockBackfillOutlet.TRIGGER_TIMEOUT_CLOSE);
        assertThat(splitPort.commands()).as("关单不触发分账").isEmpty();
        assertThat(db.selectEscrow(orderId).getStatus()).as("超时关单 = 取消口径：托管 REFUNDED")
                .isEqualTo("REFUNDED");

        // 托管只变更一次：再扫一轮不再动任何东西
        assertThat(service(policy).runOnce(NOW).changed()).isFalse();
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("REFUNDED");
        assertThat(backfillPort.callCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("5.2 托管释放失败 → 整笔回滚：订单仍待支付、无系统事件、不回补（不留「已关且冻结」脏态）")
    void closeRollsBackWhenEscrowReleaseMisses() {
        long orderId = 6_003L;
        seed(orderId, 7003L, NOW.minusMinutes(20), "PENDING_PAYMENT", null, "auto-close-rollback");
        db.failNextEscrowUpdate();

        AutoFlowReport report = service(policy).runOnce(NOW);

        assertThat(report.closedCount()).isZero();
        assertThat(db.selectOrder(orderId).getStatus()).as("订单的 CLOSED 随托管失败回滚")
                .isEqualTo("PENDING_PAYMENT");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("FROZEN");
        assertThat(db.firstEvent(orderId, "CANCELLED")).isNull();
        assertThat(backfillPort.callCount()).isZero();
    }

    @Test
    @DisplayName("5.4 刚创建（未超 15 分钟）的待支付订单不被推进")
    void freshPendingPaymentIsNotClosed() {
        long orderId = 6_002L;
        seed(orderId, 7002L, NOW.minusMinutes(5), "PENDING_PAYMENT", null, "auto-close-fresh");

        AutoFlowReport report = service(policy).runOnce(NOW);

        assertThat(report.changed()).isFalse();
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(db.firstEvent(orderId, "CANCELLED")).isNull();
        assertThat(backfillPort.callCount()).isZero();
    }

    // ------------------------------------------------------------------
    // 5.3 验收超期自动确认
    // ------------------------------------------------------------------

    @Test
    @DisplayName("5.3 待验收超 48h → COMPLETED + 托管 RELEASED + 一条 OPERATOR 系统事件 + 分账一次")
    void confirmsExpiredPendingAcceptanceAndReleasesEscrow() {
        long orderId = 6_011L;
        long buyerId = 7011L;
        LocalDateTime createdAt = NOW.minusHours(50);
        LocalDateTime shippedAt = NOW.minusHours(49);
        seed(orderId, buyerId, createdAt, "PENDING_ACCEPTANCE", shippedAt, "auto-accept-1");

        AutoFlowReport report = service(policy).runOnce(NOW);

        assertThat(report.confirmedCount()).isEqualTo(1);
        assertThat(report.closedCount()).isZero();
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("COMPLETED");
        assertThat(db.selectOrder(orderId).getAcceptedAt()).as("系统动作也是一次验收动作")
                .isEqualTo(NOW);
        assertThat(db.selectEscrow(orderId).getStatus()).as("放款：托管 FROZEN → RELEASED")
                .isEqualTo("RELEASED");

        OrderEventEntity confirmed = db.firstEvent(orderId, "ACCEPTED");
        assertThat(confirmed).isNotNull();
        assertThat(confirmed.getActorRole()).isEqualTo("OPERATOR");
        assertThat(confirmed.getActorId()).isNull();
        assertThat(confirmed.getNote()).contains("48 小时").contains("放款");

        assertThat(splitPort.commands()).as("自动确认触发分账出口一次").hasSize(1);
        assertThat(splitPort.commands().get(0).orderId()).isEqualTo("O-" + orderId);
        assertThat(splitPort.commands().get(0).goodsAmount()).isEqualByComparingTo(AutoFlowSeeds.expectedGoodsAmount());
        assertThat(splitPort.commands().get(0).feeAmount()).isEqualByComparingTo(AutoFlowSeeds.expectedFeeAmount());
        assertThat(backfillPort.callCount()).as("自动确认不回补库存").isZero();
    }

    @Test
    @DisplayName("5.4 刚进入待验收（shipped_at = now，即使 created_at 很旧）的订单不被推进")
    void freshPendingAcceptanceIsNotConfirmed() {
        long orderId = 6_012L;
        seed(orderId, 7012L, NOW.minusDays(3), "PENDING_ACCEPTANCE", NOW.minusMinutes(10), "auto-accept-fresh");

        AutoFlowReport report = service(policy).runOnce(NOW);

        assertThat(report.changed()).isFalse();
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_ACCEPTANCE");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("FROZEN");
        assertThat(db.firstEvent(orderId, "ACCEPTED")).isNull();
        assertThat(splitPort.commands()).isEmpty();
    }

    // ------------------------------------------------------------------
    // 5.4 幂等 / 多实例 / 分批
    // ------------------------------------------------------------------

    @Test
    @DisplayName("5.4 同一订单被两轮扫到只推进一次（条件更新 0 行即跳过，事件/回补/分账都只有一份）")
    void secondScanDoesNotAdvanceAgain() {
        long payOrder = 6_021L;
        long acceptOrder = 6_022L;
        seed(payOrder, 7021L, NOW.minusMinutes(30), "PENDING_PAYMENT", null, "idem-close");
        seed(acceptOrder, 7022L, NOW.minusHours(60), "PENDING_ACCEPTANCE", NOW.minusHours(50), "idem-accept");

        OrderAutoFlowService service = service(policy);
        AutoFlowReport first = service.runOnce(NOW);
        AutoFlowReport second = service.runOnce(NOW);

        assertThat(first.closedCount()).isEqualTo(1);
        assertThat(first.confirmedCount()).isEqualTo(1);
        assertThat(second.changed()).as("第二轮什么都推不动").isFalse();
        assertThat(db.eventsOf(payOrder)).as("只多一条 CANCELLED").hasSize(2);
        assertThat(db.eventsOf(acceptOrder)).as("只多一条 ACCEPTED").hasSize(2);
        assertThat(backfillPort.callCount()).isEqualTo(1);
        assertThat(splitPort.commands()).hasSize(1);
    }

    @Test
    @DisplayName("5.4 两个实例并发扫到同一过期订单：只推进一次、只写一条事件、只触发一次回补")
    void twoInstancesScanningSameOrderAdvanceOnce() throws Exception {
        long orderId = 6_031L;
        seed(orderId, 7031L, NOW.minusMinutes(30), "PENDING_PAYMENT", null, "concurrent-close");

        // 两个「实例」各有自己的回补出口（进程内幂等标记不共享，靠条件更新兜底）
        RecordingStockBackfillPort portA = new RecordingStockBackfillPort();
        RecordingStockBackfillPort portB = new RecordingStockBackfillPort();
        OrderAutoFlowService instanceA = service(policy, new StockBackfillOutlet(portA));
        OrderAutoFlowService instanceB = service(policy, new StockBackfillOutlet(portB));

        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger closed = new AtomicInteger();
        List<Thread> threads = new ArrayList<>();
        for (OrderAutoFlowService instance : List.of(instanceA, instanceB)) {
            Thread thread = new Thread(() -> {
                try {
                    start.await(5, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return;
                }
                closed.addAndGet(instance.runOnce(NOW).closedCount());
            });
            threads.add(thread);
            thread.start();
        }
        start.countDown();
        for (Thread thread : threads) {
            thread.join(TimeUnit.SECONDS.toMillis(10));
        }

        assertThat(closed.get()).as("两个实例合计只推进一次").isEqualTo(1);
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("CLOSED");
        assertThat(db.eventsOf(orderId)).as("只多一条 CANCELLED（另一个实例条件更新 0 行）").hasSize(2);
        assertThat(portA.callCount() + portB.callCount()).as("回补出口合计只被调用一次").isEqualTo(1);
    }

    @Test
    @DisplayName("5.1/5.4 单轮扫描受 LIMIT 约束（batchSize=2 时三个过期订单只关前两个）")
    void batchSizeLimitsSingleScan() {
        seed(6_041L, 7041L, NOW.minusMinutes(40), "PENDING_PAYMENT", null, "batch-1");
        seed(6_042L, 7042L, NOW.minusMinutes(30), "PENDING_PAYMENT", null, "batch-2");
        seed(6_043L, 7043L, NOW.minusMinutes(20), "PENDING_PAYMENT", null, "batch-3");

        OrderAutoFlowService service = service(new OrderAutoFlowPolicy(Duration.ofMinutes(15),
                Duration.ofHours(48), 2));
        AutoFlowReport first = service.runOnce(NOW);
        AutoFlowReport second = service.runOnce(NOW);

        assertThat(first.closedCount()).as("单轮至多 batchSize 行（LIMIT）").isEqualTo(2);
        assertThat(second.closedCount()).as("下一轮消化剩余").isEqualTo(1);
        assertThat(backfillPort.callCount()).isEqualTo(3);
    }

    @Test
    @DisplayName("5.2/5.3 按现有月表逐月扫描（202610 + 202611 两张表的过期订单都能推进）")
    void scansEveryExistingMonthTable() {
        db = new InMemoryTradeDb(YearMonth.of(2026, 10), YearMonth.of(2026, 11));
        LocalDateTime lastMonth = LocalDateTime.of(2026, 10, 31, 9, 0);
        seedMonth(6_051L, 7051L, lastMonth, "PENDING_PAYMENT", null, "month-close");
        seed(6_052L, 7052L, NOW.minusMinutes(30), "PENDING_PAYMENT", null, "month-close-current");

        AutoFlowReport report = service(policy).runOnce(NOW);

        assertThat(report.closedCount()).as("上月表与当月表各一条").isEqualTo(2);
        assertThat(db.selectOrder(6_051L).getStatus()).isEqualTo("CLOSED");
        assertThat(db.selectOrder(6_052L).getStatus()).isEqualTo("CLOSED");
    }

    // ------------------------------------------------------------------
    // 策略与备注
    // ------------------------------------------------------------------

    @Test
    @DisplayName("阈值可配：pay-timeout=1m / acceptance-timeout=1h 时按新阈值判定（备注写明真实阈值）")
    void thresholdsAreConfigurable() {
        long payOrder = 6_061L;
        long acceptOrder = 6_062L;
        seed(payOrder, 7061L, NOW.minusMinutes(2), "PENDING_PAYMENT", null, "cfg-close");
        seed(acceptOrder, 7062L, NOW.minusMinutes(90), "PENDING_ACCEPTANCE", NOW.minusMinutes(90), "cfg-accept");

        OrderAutoFlowService service = service(new OrderAutoFlowPolicy(Duration.ofMinutes(1),
                Duration.ofHours(1), 100));
        AutoFlowReport report = service.runOnce(NOW);

        assertThat(report.closedCount()).isEqualTo(1);
        assertThat(report.confirmedCount()).isEqualTo(1);
        assertThat(db.firstEvent(payOrder, "CANCELLED").getNote()).contains("1 分钟");
        assertThat(db.firstEvent(acceptOrder, "ACCEPTED").getNote()).contains("1 小时");
    }

    @Test
    @DisplayName("阈值文案自适应单位且不出现 0：45s→「45 秒」、90s→「1 分钟」、15m→「15 分钟」、48h→「48 小时」")
    void thresholdTextUsesAdaptiveUnit() {
        assertThat(OrderAutoFlowService.thresholdText(Duration.ofSeconds(45))).isEqualTo("45 秒");
        // 90 秒仍按「分钟档」取整（不跨档降级成 90 秒），四档口径一致：秒 / 分钟 / 小时
        assertThat(OrderAutoFlowService.thresholdText(Duration.ofSeconds(90))).isEqualTo("1 分钟");
        assertThat(OrderAutoFlowService.thresholdText(Duration.ofMinutes(15))).isEqualTo("15 分钟");
        assertThat(OrderAutoFlowService.thresholdText(Duration.ofHours(48))).isEqualTo("48 小时");
        assertThat(OrderAutoFlowService.thresholdText(Duration.ofSeconds(59))).isEqualTo("59 秒");
        assertThat(OrderAutoFlowService.thresholdText(Duration.ofMinutes(59))).isEqualTo("59 分钟");
    }

    @Test
    @DisplayName("秒级阈值的事件 note 不出现「0 分钟 / 0 小时」：45s / 60s 的关单与自动确认文案")
    void secondLevelThresholdsProduceReadableNotes() {
        long payOrder = 6_071L;
        long acceptOrder = 6_072L;
        seed(payOrder, 7071L, NOW.minusMinutes(2), "PENDING_PAYMENT", null, "note-close");
        seed(acceptOrder, 7072L, NOW.minusMinutes(5), "PENDING_ACCEPTANCE", NOW.minusMinutes(5), "note-accept");

        OrderAutoFlowService service = service(new OrderAutoFlowPolicy(Duration.ofSeconds(45),
                Duration.ofSeconds(60), 100));
        AutoFlowReport report = service.runOnce(NOW);

        assertThat(report.closedCount()).isEqualTo(1);
        assertThat(report.confirmedCount()).isEqualTo(1);
        assertThat(db.firstEvent(payOrder, "CANCELLED").getNote())
                .isEqualTo("超时未支付，系统自动关闭（阈值 45 秒）").doesNotContain("0 分钟");
        assertThat(db.firstEvent(acceptOrder, "ACCEPTED").getNote())
                .isEqualTo("超期未验收，系统自动确认收货并放款给卖方（阈值 1 分钟）")
                .doesNotContain("0 小时");
    }

    @Test
    @DisplayName("策略归一化：null/0/负数一律回落 spec 默认（15 分钟 / 48 小时 / 100 行）")
    void policyFallsBackToSpecDefaults() {
        OrderAutoFlowPolicy fallback = new OrderAutoFlowPolicy(null, Duration.ZERO, 0);

        assertThat(fallback.payTimeout()).isEqualTo(Duration.ofMinutes(15));
        assertThat(fallback.acceptanceTimeout()).isEqualTo(Duration.ofHours(48));
        assertThat(fallback.batchSize()).isEqualTo(100);
        assertThat(OrderAutoFlowPolicy.defaults().payTimeout()).isEqualTo(Duration.ofMinutes(15));
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private OrderAutoFlowService service(OrderAutoFlowPolicy flowPolicy) {
        return service(flowPolicy, backfillOutlet);
    }

    private OrderAutoFlowService service(OrderAutoFlowPolicy flowPolicy, StockBackfillOutlet outlet) {
        return new OrderAutoFlowService(db.orderDao(), db, splitPort, outlet, new SequenceIdGenerator(), flowPolicy);
    }

    /** 造一条 2026-11 月表里的订单（含托管与 CREATED 首条事件）。 */
    private void seed(long orderId, long buyerId, LocalDateTime createdAt, String status,
                      LocalDateTime shippedAt, String idemKey) {
        seedMonth(orderId, buyerId, createdAt, status, shippedAt, idemKey);
    }

    /** 同上，但月份取自 {@code createdAt}（用于跨月用例）。 */
    private void seedMonth(long orderId, long buyerId, LocalDateTime createdAt, String status,
                           LocalDateTime shippedAt, String idemKey) {
        OrderEntity order = AutoFlowSeeds.order(orderId, buyerId, createdAt, status, shippedAt, idemKey);
        EscrowEntity escrow = AutoFlowSeeds.escrow(orderId + 1, orderId, buyerId, createdAt, "FROZEN");
        db.seed(order, escrow);
        db.appendEvent(AutoFlowSeeds.createdEvent(orderId + 2, orderId, buyerId, createdAt));
    }
}