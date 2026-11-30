package com.msz.trade.config;

import java.math.BigDecimal;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * TRADE 订单写用例的属性绑定（{@code trade.fee-rate} / {@code trade.idempotency-ttl} /
 * {@code trade.instance-id} / {@code trade.worker-id}；键均已在 {@code application.yml} 与
 * {@code docs/联调口径/env.md} 登记，本类不新增键、不改键名）。
 *
 * <p><b>为什么与 {@link TradeOutboundProperties} 分两个类绑同一前缀</b>：两者绑定的是
 * {@code trade.*} 下互不相交的子树；{@code @ConfigurationProperties} 默认忽略未声明字段，
 * 同一前缀允许多个绑定类（既有 {@code TradeOutboundProperties} 已按此方式只声明出向键）。</p>
 *
 * <p><b>缺省值放在访问器里</b>：{@code application.yml} 始终给出四个键；缺省值只为
 * 「切片测试未加载 yml」时兜底，不改变生产取值。</p>
 *
 * @param feeRate        服务费率（0.5%~1% 区间取 {@code 0.01}，design Open Questions 单一常量）
 * @param idempotencyTtl 下单幂等键存活期（缺省 24h）
 * @param instanceId     实例标识（E-47；L2 号段领取的租约持有者）
 * @param workerId       雪花 worker 号（E-47）
 */
@ConfigurationProperties(prefix = "trade")
public record TradeOrderProperties(
        BigDecimal feeRate,
        Duration idempotencyTtl,
        String instanceId,
        Integer workerId) {

    /** 费率缺省 {@code 0.01}（design 裁决的区间取值，不下沉到业务代码）。 */
    public static final BigDecimal DEFAULT_FEE_RATE = new BigDecimal("0.01");

    /** 契约 P-01 的费率下界 0.5%（含）。 */
    public static final BigDecimal MIN_FEE_RATE = new BigDecimal("0.005");

    /** 契约 P-01 的费率上界 1%（含）。 */
    public static final BigDecimal MAX_FEE_RATE = new BigDecimal("0.01");

    /** 幂等 TTL 缺省 24h（{@code IdempotencyExecutor.DEFAULT_TTL_SECONDS} 同值）。 */
    public static final Duration DEFAULT_IDEMPOTENCY_TTL = Duration.ofHours(24);

    /** 实例标识缺省。 */
    public static final String DEFAULT_INSTANCE_ID = "trade-local";

    /** worker 号缺省。 */
    public static final int DEFAULT_WORKER_ID = 1;

    /**
     * 服务费率（缺失时取 {@link #DEFAULT_FEE_RATE}），并做契约区间的 <b>启动期 fail-fast</b> 校验
     * （父验收 GAP7）：P-01 要求费率落在 0.5%~1%，越界配置直接让容器启动失败，而不是带着
     * 越界费率上线（费率会写进每一张订单，事后无法用一次配置修正）。
     *
     * @return 已校验的费率
     * @throws IllegalStateException 越界（启动失败；按品类定档仍归 P-01，本类只守区间）
     */
    public BigDecimal effectiveFeeRate() {
        BigDecimal value = feeRate == null ? DEFAULT_FEE_RATE : feeRate;
        if (value.compareTo(MIN_FEE_RATE) < 0 || value.compareTo(MAX_FEE_RATE) > 0) {
            throw new IllegalStateException("trade.fee-rate 越界：实际=" + value.toPlainString()
                    + "，契约 P-01 要求 [" + MIN_FEE_RATE.toPlainString() + ", "
                    + MAX_FEE_RATE.toPlainString() + "]（0.5%~1%）");
        }
        return value;
    }

    /** 幂等 TTL（缺失或非正时取 {@link #DEFAULT_IDEMPOTENCY_TTL}）。 */
    public Duration effectiveIdempotencyTtl() {
        return idempotencyTtl == null || idempotencyTtl.isNegative() || idempotencyTtl.isZero()
                ? DEFAULT_IDEMPOTENCY_TTL
                : idempotencyTtl;
    }

    /** 实例标识（缺失/空白时取缺省）。 */
    public String effectiveInstanceId() {
        return instanceId == null || instanceId.isBlank() ? DEFAULT_INSTANCE_ID : instanceId.trim();
    }

    /** worker 号（缺失/越界时取缺省；{@code SnowflakeIdGenerator} 会再校验一次）。 */
    public int effectiveWorkerId() {
        return workerId == null || workerId < 0 ? DEFAULT_WORKER_ID : workerId;
    }
}