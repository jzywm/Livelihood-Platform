package com.msz.trade.application.schedule;

import java.time.Duration;
import java.time.LocalDateTime;

/**
 * 履约时效的阈值与单次扫描量（任务 5.1 ~ 5.4；父裁决「时间阈值与扫描量都要可配」）。
 *
 * <p><b>三个数</b>：{@code payTimeout} = {@code PENDING_PAYMENT} 停留多久后自动关单（spec 默认
 * 15 分钟）、{@code acceptanceTimeout} = {@code PENDING_ACCEPTANCE} 停留多久后自动确认放款
 * （spec 默认 48 小时）、{@code batchSize} = 单张月表单轮最多处理多少行（
 * {@code SELECT ... LIMIT}，父裁决「必须分批扫描、不得全表扫」）。</p>
 *
 * <p><b>缺省值放在本记录里</b>：{@code application.yml} 的 {@code trade.schedule.*} 始终给出三个键，
 * 本记录的兜底只为「切片测试未加载 yml」与「配置写成 0 / 负数」这两种情况，
 * 不改变生产取值。<b>不接受</b>非正阈值与 {@code batchSize < 1}——那会让扫描要么关掉全部订单、
 * 要么一条也扫不出，属于静默失效，必须回落到缺省而不是照单执行。</p>
 *
 * <p><b>为什么在 application 而不是 config</b>：业务阈值是应用层知识，config 只负责把 yml
 * 翻译成它（07 号：application 不得 import config，装配方向只能 config → application）。</p>
 *
 * @param payTimeout        待支付超时阈值（缺省 15 分钟）
 * @param acceptanceTimeout 待验收超期阈值（缺省 48 小时）
 * @param batchSize         单张月表单轮扫描上限（缺省 100）
 */
public record OrderAutoFlowPolicy(Duration payTimeout, Duration acceptanceTimeout, int batchSize) {

    /** spec「超时未支付自动关单」的阈值：15 分钟。 */
    public static final Duration DEFAULT_PAY_TIMEOUT = Duration.ofMinutes(15);

    /** spec「超期未验收自动确认」的阈值：48 小时。 */
    public static final Duration DEFAULT_ACCEPTANCE_TIMEOUT = Duration.ofHours(48);

    /** 单轮扫描缺省上限：100 行（够一轮消化积压，又不至于让一次扫描长时间占着租约）。 */
    public static final int DEFAULT_BATCH_SIZE = 100;

    /**
     * 归一化：任一阈值为 {@code null}/0/负数 → 回落缺省；{@code batchSize < 1} → 回落缺省。
     *
     * <p>不抛异常：调度是后台任务，配置写错就<b>按 spec 默认值继续跑</b>比「整个服务起不来」
     * 更符合「自动流转不得依赖人工」的要求；真正越界的配置由 {@code TradeScheduleProperties}
     * 的启动期日志提示。</p>
     */
    public OrderAutoFlowPolicy {
        payTimeout = payTimeout == null || payTimeout.isNegative() || payTimeout.isZero()
                ? DEFAULT_PAY_TIMEOUT : payTimeout;
        acceptanceTimeout = acceptanceTimeout == null || acceptanceTimeout.isNegative()
                || acceptanceTimeout.isZero() ? DEFAULT_ACCEPTANCE_TIMEOUT : acceptanceTimeout;
        batchSize = batchSize < 1 ? DEFAULT_BATCH_SIZE : batchSize;
    }

    /** 缺省口径（15 分钟 / 48 小时 / 100 行），供装配与用例兜底。 */
    public static OrderAutoFlowPolicy defaults() {
        return new OrderAutoFlowPolicy(null, null, 0);
    }

    /**
     * 待支付扫描的截止时刻：{@code created_at <= now - payTimeout} 的订单算超时。
     *
     * @param now 本轮扫描的「现在」（UTC 墙钟，由调度方给，便于用例注入）
     * @return 截止时刻
     */
    public LocalDateTime payDeadline(LocalDateTime now) {
        return now.minus(payTimeout);
    }

    /**
     * 待验收扫描的截止时刻：进入待验收的时刻（见 {@code OrderAutoFlowService} 的
     * {@code COALESCE(shipped_at, created_at)} 口径）{@code <= now - acceptanceTimeout} 算超期。
     *
     * @param now 本轮扫描的「现在」
     * @return 截止时刻
     */
    public LocalDateTime acceptanceDeadline(LocalDateTime now) {
        return now.minus(acceptanceTimeout);
    }
}