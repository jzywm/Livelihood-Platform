package com.msz.trade.config;

import com.msz.trade.application.schedule.OrderAutoFlowPolicy;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 履约时效自动流转的属性绑定（{@code trade.schedule.*}；任务 5.1 ~ 5.4 / design D4）。
 *
 * <p><b>六个键</b>（全部在 {@code application.yml} 给出缺省值，可用同名环境变量覆盖，
 * 与 E-43 / E-46 / E-47 的写法同构）：</p>
 * <ul>
 *   <li>{@code trade.schedule.pay-timeout}：{@code PENDING_PAYMENT} 超时关单阈值，缺省 {@code 15m}；</li>
 *   <li>{@code trade.schedule.acceptance-timeout}：{@code PENDING_ACCEPTANCE} 自动确认阈值，缺省 {@code 48h}；</li>
 *   <li>{@code trade.schedule.scan-interval-ms}：两轮扫描的间隔（上一轮跑完再计时），缺省 {@code 60000}；</li>
 *   <li>{@code trade.schedule.initial-delay-ms}：启动后首次扫描的延迟，缺省 {@code 60000}
 *       （避开启动期迁移/预热；切片测试不会在断言期间被后台扫描打扰）；</li>
 *   <li>{@code trade.schedule.batch-size}：单张月表单轮扫描上限（{@code LIMIT}），缺省 {@code 100}；</li>
 *   <li>{@code trade.schedule.lease-ttl}：数据库租约存活时长，缺省 {@code 5m}
 *       （必须显著大于单轮扫描耗时；即使偶尔偏短，双执行也被条件更新挡住）。</li>
 * </ul>
 *
 * <p><b>为什么与 {@link TradeOrderProperties} 分成两个绑定类</b>：两者绑定 {@code trade.*} 下互不相交的
 * 子树（一个是费率/幂等/实例，一个是调度），{@code @ConfigurationProperties} 默认忽略未声明字段，
 * 同前缀多个绑定类是本仓库既有做法。</p>
 *
 * <p><b>缺省值放在访问器里</b>：{@code application.yml} 始终给出六个键；这里的兜底只为
 * 「切片测试未加载 yml」与「配置写成 0/负数」两种情况，不改变生产取值。</p>
 *
 * @param payTimeout        待支付超时阈值（缺省 15 分钟）
 * @param acceptanceTimeout 待验收超期阈值（缺省 48 小时）
 * @param scanIntervalMs    扫描间隔毫秒（缺省 60000）
 * @param initialDelayMs    首次扫描延迟毫秒（缺省 60000）
 * @param batchSize         单张月表单轮扫描上限（缺省 100）
 * @param leaseTtl          数据库租约存活时长（缺省 5 分钟）
 */
@ConfigurationProperties(prefix = "trade.schedule")
public record TradeScheduleProperties(
        Duration payTimeout,
        Duration acceptanceTimeout,
        Integer scanIntervalMs,
        Integer initialDelayMs,
        Integer batchSize,
        Duration leaseTtl) {

    /** 扫描间隔缺省 60s。 */
    public static final int DEFAULT_SCAN_INTERVAL_MS = 60_000;

    /** 首次扫描延迟缺省 60s。 */
    public static final int DEFAULT_INITIAL_DELAY_MS = 60_000;

    /** 租约存活时长缺省 5 分钟（远大于单轮扫描耗时）。 */
    public static final Duration DEFAULT_LEASE_TTL = Duration.ofMinutes(5);

    /**
     * 转成应用层的策略对象（时间阈值 + 单轮扫描量）；越界/缺失一律回落 spec 默认值。
     *
     * @return 归一化后的策略
     */
    public OrderAutoFlowPolicy toPolicy() {
        return new OrderAutoFlowPolicy(
                payTimeout == null ? OrderAutoFlowPolicy.DEFAULT_PAY_TIMEOUT : payTimeout,
                acceptanceTimeout == null
                        ? OrderAutoFlowPolicy.DEFAULT_ACCEPTANCE_TIMEOUT : acceptanceTimeout,
                batchSize == null ? OrderAutoFlowPolicy.DEFAULT_BATCH_SIZE : batchSize);
    }

    /** 扫描间隔（缺失/非正 → {@value #DEFAULT_SCAN_INTERVAL_MS} 毫秒）。 */
    public int effectiveScanIntervalMs() {
        return scanIntervalMs == null || scanIntervalMs <= 0 ? DEFAULT_SCAN_INTERVAL_MS : scanIntervalMs;
    }

    /** 首次扫描延迟（缺失/负数 → {@value #DEFAULT_INITIAL_DELAY_MS} 毫秒；0 允许 = 启动即扫）。 */
    public int effectiveInitialDelayMs() {
        return initialDelayMs == null || initialDelayMs < 0 ? DEFAULT_INITIAL_DELAY_MS : initialDelayMs;
    }

    /** 租约存活时长（缺失/非正 → {@value #DEFAULT_LEASE_TTL}）。 */
    public Duration effectiveLeaseTtl() {
        return leaseTtl == null || leaseTtl.isNegative() || leaseTtl.isZero() ? DEFAULT_LEASE_TTL : leaseTtl;
    }
}