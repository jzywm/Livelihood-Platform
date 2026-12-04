package com.msz.trade.infrastructure.schedule;

import com.msz.trade.application.schedule.AutoFlowReport;
import com.msz.trade.application.schedule.OrderAutoFlowService;
import com.msz.trade.application.schedule.TaskLease;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * 履约时效扫描的 {@code @Scheduled} 触发点（任务 5.1 / design D4）。
 *
 * <p><b>一条链路</b>：定时触发 → 抢数据库租约（{@link TaskLease}）→ 抢到才跑
 * {@link OrderAutoFlowService#runOnce} → {@code finally} 释放租约。抢不到只记一条 INFO 就返回，
 * 不扫库、不写任何数据。</p>
 *
 * <p><b>多副本为什么安全</b>：租约保证「同一时刻至多一个实例在跑」（互斥），条件更新保证
 * 「即使两个实例都跑了，状态也只推进一次」（幂等，任务 5.4）。两层都在，任何一层失效都不会产生
 * 重复事件或重复放款（design Risks：「DB 租约在极端并发下可能双执行 → 状态推进走条件更新，
 * 双执行只会影响 0 行」）。</p>
 *
 * <p><b>频率可配、默认开启</b>：本变更是「一次性做完」，不设开关；频率与首次延迟都进
 * {@code application.yml}（{@code trade.schedule.scan-interval-ms} /
 * {@code trade.schedule.initial-delay-ms}，缺省 60 秒）。用 {@code fixedDelay}（上一轮跑完再计时）
 * 而不是 {@code fixedRate}：扫描耗时波动时不会堆积任务。首次延迟 60 秒，避免与启动期迁移/预热抢数据库。</p>
 *
 * <p><b>异常绝不外泄</b>：{@link #scheduledScan()} 捕获所有 {@link RuntimeException} 只记 ERROR
 * ——定时任务抛异常会被 Spring 记成「Unexpected error occurred in scheduled task」，但不该让调度
 * 线程带着未处理异常回卷；下一轮照常重试（状态没变的订单仍满足扫描条件）。</p>
 */
public class OrderAutoFlowScheduler {

    /** 租约任务名（{@code scheduled_task_lease.task_name}）：同一任务全局一行，多副本共用同名。 */
    public static final String LEASE_TASK_NAME = "trade.order-auto-flow";

    private static final Logger log = LoggerFactory.getLogger(OrderAutoFlowScheduler.class);

    private final TaskLease taskLease;
    private final OrderAutoFlowService autoFlowService;
    private final String holder;
    private final Duration leaseTtl;

    /**
     * @param taskLease       任务租约（生产实现 {@link JdbcTaskLease}；用例可注入内存替身）
     * @param autoFlowService 扫描用例（给定 now 推进超时关单 / 超期自动确认）
     * @param holder          持有者标识（{@code trade.instance-id}，E-47：多副本必须互不相同）
     * @param leaseTtl        租约存活时长（{@code trade.schedule.lease-ttl}，缺省 5 分钟）
     */
    public OrderAutoFlowScheduler(TaskLease taskLease,
                                  OrderAutoFlowService autoFlowService,
                                  String holder,
                                  Duration leaseTtl) {
        this.taskLease = Objects.requireNonNull(taskLease, "taskLease");
        this.autoFlowService = Objects.requireNonNull(autoFlowService, "autoFlowService");
        this.holder = Objects.requireNonNull(holder, "holder");
        this.leaseTtl = leaseTtl == null || leaseTtl.isNegative() || leaseTtl.isZero()
                ? Duration.ofMinutes(5) : leaseTtl;
    }

    /**
     * 定时入口：抢到租约才扫描。
     *
     * <p>频率与首次延迟取 {@code trade.schedule.*}（缺省 60s / 60s）；异常只记 ERROR，不向调度线程抛。</p>
     */
    @Scheduled(fixedDelayString = "${trade.schedule.scan-interval-ms:60000}",
            initialDelayString = "${trade.schedule.initial-delay-ms:60000}")
    public void scheduledScan() {
        try {
            runOnce();
        } catch (RuntimeException e) {
            log.error("履约时效扫描异常（本轮放弃，下一轮重试）holder={} cause={}", holder, e.toString());
        }
    }

    /**
     * 跑一轮（不含定时器）：<b>抢到租约才执行</b>，无论成功失败都释放租约。
     *
     * <p>供 {@link #scheduledScan()} 与用例直接调用——用例因此能确定性地验证
     * 「两实例并发只有一个抢到」「跑完释放」「扫描异常也释放」。</p>
     *
     * @return 本轮统计；<b>没抢到租约时返回 {@code null}</b>（本轮什么都没做）
     * @throws RuntimeException 扫描用例抛出的异常原样上抛（{@code finally} 已释放租约）
     */
    public AutoFlowReport runOnce() {
        if (!taskLease.tryAcquire(LEASE_TASK_NAME, holder, leaseTtl)) {
            return null;
        }
        try {
            LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
            AutoFlowReport report = autoFlowService.runOnce(now);
            log.info("履约时效扫描完成 holder={} closed={} confirmed={}", holder,
                    report.closedCount(), report.confirmedCount());
            return report;
        } finally {
            // 跑完即释放（成功/失败都释放）：让下一轮/其它实例立刻可抢，不必等 TTL
            taskLease.release(LEASE_TASK_NAME, holder);
        }
    }

    /** 持有者标识（只读视图，供日志/用例断言）。 */
    public String holder() {
        return holder;
    }
}