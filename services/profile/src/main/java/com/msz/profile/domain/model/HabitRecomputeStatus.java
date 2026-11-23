package com.msz.profile.domain.model;

/**
 * 单账户一次重算的结局（{@code HabitRecomputeOutcome} 的状态位）。
 *
 * <p>四种结局互斥，且都能被调度侧计数（失败指标只统计 {@link #FAILED}）：</p>
 * <ul>
 *   <li>{@link #SUCCEEDED}：调通 AICORE 并完成覆盖写（可能 0 条结论，见 {@code isEmpty}）；</li>
 *   <li>{@link #SKIPPED_LEASE}：同账户同日期的租约已被别的实例/别的档位持有，后到者跳过（design Risks）；</li>
 *   <li>{@link #SKIPPED_NO_DATA}：窗口内没有 {@code behavior_daily_agg} 行，不调 AICORE、<b>不动既有结论</b>；</li>
 *   <li>{@link #FAILED}：AICORE 超时 / 5xx / 响应不可解析，<b>保留上一版结论</b>并记失败指标（spec「计算失败
 *       保留上一版结论」）。</li>
 * </ul>
 *
 * <p>纯 Java 枚举，无 Spring 依赖。</p>
 */
public enum HabitRecomputeStatus {

    /** 重算成功并完成覆盖写。 */
    SUCCEEDED,

    /** 租约竞争失败：同账户同日期已有执行者，后到者跳过。 */
    SKIPPED_LEASE,

    /** 窗口内无行为聚合数据：跳过，不调 AICORE、不动既有结论。 */
    SKIPPED_NO_DATA,

    /** AICORE 不可用或响应不合法：保留上一版结论，记失败指标。 */
    FAILED;

    /** 是否属于「本次没有写任何行」的跳过类结局。 */
    public boolean isSkipped() {
        return this == SKIPPED_LEASE || this == SKIPPED_NO_DATA;
    }
}