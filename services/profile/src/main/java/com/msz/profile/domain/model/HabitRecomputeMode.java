package com.msz.profile.domain.model;

/**
 * 习惯重算任务的两档模式（design D7：每日 02:00 增量 + 每周日全量）。
 *
 * <p><b>两档的差别只在「取哪些账户」</b>（{@code HabitRecomputeBatch}）：</p>
 * <ul>
 *   <li>{@link #DAILY_INCREMENTAL}：候选 = 最近一日在 {@code behavior_daily_agg} 有新聚合行的账户；</li>
 *   <li>{@link #WEEKLY_FULL}：候选 = 整个滚动窗口内有聚合行的账户（纠正漂移）。</li>
 * </ul>
 *
 * <p>两档<b>送给 AICORE 的计算窗口是同一个</b>滚动窗口（默认 90 天）：算法口径由 AICORE 与
 * {@code er.md} §5.7 定死，增量/全量只是触发范围，不是算法参数——把增量做成「短窗口」会让同一天
 * 的两档跑出两套结论，违反「PROFILE 只存不算」（design D3）。</p>
 *
 * <p>纯 Java 枚举，无 Spring / JDBC 依赖（{@code domain/} 包边界）。</p>
 */
public enum HabitRecomputeMode {

    /** 每日增量：只重算窗口内最近有新增行为聚合的账户。 */
    DAILY_INCREMENTAL("DAILY_INCREMENTAL", "每日增量"),

    /** 每周全量：重算窗口内全部有行为聚合的账户，用于纠正漂移。 */
    WEEKLY_FULL("WEEKLY_FULL", "每周全量");

    private final String code;

    private final String label;

    HabitRecomputeMode(String code, String label) {
        this.code = code;
        this.label = label;
    }

    /** 契约/日志用的稳定码值（{@code DAILY_INCREMENTAL} / {@code WEEKLY_FULL}）。 */
    public String code() {
        return code;
    }

    /** 中文名（只进日志）。 */
    public String label() {
        return label;
    }
}