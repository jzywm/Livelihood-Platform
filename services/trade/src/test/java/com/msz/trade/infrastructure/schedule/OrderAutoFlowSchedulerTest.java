package com.msz.trade.infrastructure.schedule;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.trade.application.order.StockBackfillOutlet;
import com.msz.trade.application.schedule.AutoFlowReport;
import com.msz.trade.application.schedule.OrderAutoFlowPolicy;
import com.msz.trade.application.schedule.OrderAutoFlowService;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.testsupport.AutoFlowSeeds;
import com.msz.trade.testsupport.InMemoryTaskLease;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.RecordingStockBackfillPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 5.1 的调度骨架验收：{@code @Scheduled} 触发点 + 租约闸门（抢到才跑、跑完释放、异常也释放）。
 *
 * <p><b>租约用内存替身</b>（{@link InMemoryTaskLease}）：本类验证的是「调度骨架把租约当闸门用」——
 * 没抢到就一行不扫、抢到才执行、{@code finally} 一定释放。租约本身在 MySQL 上的并发正确性
 * （条件更新 + 回读、过期接管）由 {@code ScheduledTaskLeaseMysqlTest} 用真库证明，
 * 两者分工明确，不互相冒充。</p>
 *
 * <p><b>为什么用闩而非 {@code sleep}</b>：并发用例要让「实例 A 正在扫描（持有租约）」这件事
 * 成为确定状态，再让实例 B 去抢；用固定 sleep 会在慢机器上偶发。这里用
 * {@code scanStarted} + {@code allowFinish} 两个闩把时序钉死，跑多久都稳定。</p>
 */
@DisplayName("任务 5.1：调度骨架（@Scheduled + 数据库租约闸门）")
class OrderAutoFlowSchedulerTest {

    private static final Duration LEASE_TTL = Duration.ofMinutes(5);

    private InMemoryTradeDb db;

    private InMemoryTaskLease lease;

    private RecordingSplitPort splitPort;

    private RecordingStockBackfillPort backfillPort;

    private StockBackfillOutlet backfillOutlet;

    private OrderAutoFlowPolicy policy;

    @BeforeEach
    void setUp() {
        // 月表目录取「当前 UTC 月」：本类种子用真实墙钟相对「现在」造（见 seedExpiredPendingPayment），
        // 若沿用 InMemoryTradeDb 的缺省 2026-11，跨月后 inMonth 判 false、候选 0 行，用例会随日历腐烂。
        db = new InMemoryTradeDb(java.time.YearMonth.now(java.time.ZoneOffset.UTC));
        lease = new InMemoryTaskLease();
        splitPort = new RecordingSplitPort();
        backfillPort = new RecordingStockBackfillPort();
        backfillOutlet = new StockBackfillOutlet(backfillPort);
        policy = new OrderAutoFlowPolicy(Duration.ofMinutes(15), Duration.ofHours(48), 100);
    }

    @Test
    @DisplayName("两实例并发：A 持有租约期间 B 抢不到 → 只有 A 扫描（B 一行不动、返回 null）")
    void twoInstancesRaceOnlyOneAcquiresLease() throws Exception {
        long orderId = 6_101L;
        seedExpiredPendingPayment(orderId, 7_101L);

        CountDownLatch scanStarted = new CountDownLatch(1);
        CountDownLatch allowFinish = new CountDownLatch(1);
        OrderAutoFlowService blocking = blockingService(scanStarted, allowFinish);

        OrderAutoFlowScheduler instanceA = new OrderAutoFlowScheduler(lease, blocking, "instance-a", LEASE_TTL);
        OrderAutoFlowScheduler instanceB = new OrderAutoFlowScheduler(lease, blocking, "instance-b", LEASE_TTL);

        AtomicReference<AutoFlowReport> reportA = new AtomicReference<>();
        Thread threadA = new Thread(() -> reportA.set(instanceA.runOnce()), "instance-a");
        threadA.start();
        assertThat(scanStarted.await(5, TimeUnit.SECONDS)).as("实例 A 已进入扫描").isTrue();
        assertThat(lease.holderOf(OrderAutoFlowScheduler.LEASE_TASK_NAME)).isEqualTo("instance-a");

        // 同一时刻的第二个实例：租约被 A 持有 → 抢不到 → 不扫描
        AutoFlowReport reportB = instanceB.runOnce();
        assertThat(reportB).as("没抢到租约的实例本轮什么都不做").isNull();
        assertThat(db.selectOrder(orderId).getStatus()).as("B 没推进任何订单").isEqualTo("PENDING_PAYMENT");
        assertThat(db.eventsOf(orderId)).hasSize(1);

        allowFinish.countDown();
        threadA.join(TimeUnit.SECONDS.toMillis(10));

        assertThat(reportA.get()).isNotNull();
        assertThat(reportA.get().closedCount()).isEqualTo(1);
        assertThat(lease.acquireSuccesses()).as("两个实例里只有一个抢到").isEqualTo(1);
        assertThat(lease.acquireAttempts()).isEqualTo(2);
        assertThat(lease.isFree(OrderAutoFlowScheduler.LEASE_TASK_NAME)).as("跑完释放").isTrue();
        assertThat(lease.releaseCount()).isEqualTo(1);
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("CLOSED");
    }

    @Test
    @DisplayName("跑完释放：上一轮结束后，下一个实例/下一轮能立刻抢到租约（不必等 TTL）")
    void releaseAfterRunLetsNextInstanceAcquire() {
        seedExpiredPendingPayment(6_111L, 7_111L);
        OrderAutoFlowService service = service();
        OrderAutoFlowScheduler instanceA = new OrderAutoFlowScheduler(lease, service, "instance-a", LEASE_TTL);
        OrderAutoFlowScheduler instanceB = new OrderAutoFlowScheduler(lease, service, "instance-b", LEASE_TTL);

        assertThat(instanceA.runOnce().closedCount()).isEqualTo(1);
        assertThat(lease.isFree(OrderAutoFlowScheduler.LEASE_TASK_NAME)).isTrue();

        AutoFlowReport second = instanceB.runOnce();
        assertThat(second).as("第二轮/另一个实例抢得到，只是没有可推进的订单").isNotNull();
        assertThat(second.changed()).isFalse();
        assertThat(lease.acquireSuccesses()).as("两次都抢到（前一次已释放）").isEqualTo(2);
        assertThat(lease.releaseCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("没抢到租约：不扫描、不写事件、不释放别人的租约")
    void notAcquiredRunsNothingAndKeepsOtherLease() {
        seedExpiredPendingPayment(6_121L, 7_121L);
        assertThat(lease.tryAcquire(OrderAutoFlowScheduler.LEASE_TASK_NAME, "another-instance", LEASE_TTL))
                .as("别的实例先持有").isTrue();

        OrderAutoFlowScheduler scheduler = new OrderAutoFlowScheduler(lease, service(), "instance-a", LEASE_TTL);

        assertThat(scheduler.runOnce()).isNull();
        assertThat(db.selectOrder(6_121L).getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(backfillPort.callCount()).isZero();
        assertThat(lease.holderOf(OrderAutoFlowScheduler.LEASE_TASK_NAME))
                .as("不释放别人的租约").isEqualTo("another-instance");
    }

    @Test
    @DisplayName("扫描抛异常：租约照样释放（不把租约锁死到 TTL），异常上抛给定时入口")
    void scanFailureStillReleasesLease() {
        OrderAutoFlowService exploding = new OrderAutoFlowService(db.orderDao(), db, splitPort,
                backfillOutlet, new SequenceIdGenerator(), policy) {
            @Override
            public AutoFlowReport runOnce(LocalDateTime now) {
                throw new IllegalStateException("模拟扫描失败（测试替身）");
            }
        };
        OrderAutoFlowScheduler scheduler = new OrderAutoFlowScheduler(lease, exploding, "instance-x", LEASE_TTL);

        assertThatThrownBy(scheduler::runOnce).isInstanceOf(IllegalStateException.class);
        assertThat(lease.isFree(OrderAutoFlowScheduler.LEASE_TASK_NAME)).as("finally 里释放").isTrue();
        assertThat(lease.releaseCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("@Scheduled 入口吞掉扫描异常（只记 ERROR），不让异常回卷调度线程")
    void scheduledScanSwallowsException() {
        OrderAutoFlowService exploding = new OrderAutoFlowService(db.orderDao(), db, splitPort,
                backfillOutlet, new SequenceIdGenerator(), policy) {
            @Override
            public AutoFlowReport runOnce(LocalDateTime now) {
                throw new IllegalStateException("模拟扫描失败（测试替身）");
            }
        };
        OrderAutoFlowScheduler scheduler = new OrderAutoFlowScheduler(lease, exploding, "instance-x", LEASE_TTL);

        assertThatCode(scheduler::scheduledScan).doesNotThrowAnyException();
        assertThat(lease.isFree(OrderAutoFlowScheduler.LEASE_TASK_NAME)).isTrue();
    }

    @Test
    @DisplayName("租约时长取配置值（trade.schedule.lease-ttl）；缺省/非法回落 5 分钟")
    void passesConfiguredLeaseTtl() {
        seedExpiredPendingPayment(6_131L, 7_131L);
        OrderAutoFlowScheduler configured = new OrderAutoFlowScheduler(lease, service(), "instance-a",
                Duration.ofSeconds(90));
        configured.runOnce();
        assertThat(lease.lastTtl()).isEqualTo(Duration.ofSeconds(90));

        seedExpiredPendingPayment(6_132L, 7_132L);
        OrderAutoFlowScheduler fallback = new OrderAutoFlowScheduler(lease, service(), "instance-a", null);
        fallback.runOnce();
        assertThat(lease.lastTtl()).as("缺省 5 分钟").isEqualTo(Duration.ofMinutes(5));
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private OrderAutoFlowService service() {
        return new OrderAutoFlowService(db.orderDao(), db, splitPort, backfillOutlet,
                new SequenceIdGenerator(), policy);
    }

    /** 进入扫描时报警、并等外部放行的替身（把「A 持有租约且正在跑」这段时序钉死）。 */
    private OrderAutoFlowService blockingService(CountDownLatch started, CountDownLatch allowFinish) {
        OrderAutoFlowService delegate = service();
        return new OrderAutoFlowService(db.orderDao(), db, splitPort, backfillOutlet,
                new SequenceIdGenerator(), policy) {
            @Override
            public AutoFlowReport runOnce(LocalDateTime now) {
                started.countDown();
                try {
                    if (!allowFinish.await(10, TimeUnit.SECONDS)) {
                        throw new IllegalStateException("用例未放行（测试替身超时）");
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException("用例被中断（测试替身）", e);
                }
                return delegate.runOnce(now);
            }
        };
    }

    private void seedExpiredPendingPayment(long orderId, long buyerId) {
        // 调度器用的是真实 UTC 墙钟（@Scheduled 入口不接受注入时刻），故种子也相对「现在」造
        LocalDateTime createdAt = LocalDateTime.now(java.time.ZoneOffset.UTC)
                .truncatedTo(java.time.temporal.ChronoUnit.MILLIS).minusMinutes(30);
        OrderEntity order = AutoFlowSeeds.order(orderId, buyerId, createdAt, "PENDING_PAYMENT", null,
                "scheduler-" + orderId);
        EscrowEntity escrow = AutoFlowSeeds.escrow(orderId + 1, orderId, buyerId, createdAt, "FROZEN");
        db.seed(order, escrow);
        db.appendEvent(AutoFlowSeeds.createdEvent(orderId + 2, orderId, buyerId, createdAt));
    }
}