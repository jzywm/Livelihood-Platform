package com.msz.profile.domain.support;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;

/**
 * 重算任务租约键的<b>纯函数</b>（design D7 / Risks）。
 *
 * <p><b>维度 = 账户 + 日期</b>：同一账户同一天重复触发（每日增量与每周全量重叠、多副本重复触发）
 * 时后到者跳过；不同账户、不同日期互不影响（{@code 跨日不会互相跳过}）。</p>
 *
 * <p><b>键形态</b>：{@code <前缀>:<accountId>:<yyyyMMdd>}，前缀缺省
 * {@link #DEFAULT_PREFIX}（{@code profile:habit:recompute}）。日期取<b>调度运行日</b>（UTC 或配置时区
 * 的当天），不是数据日——同一天的两档任务必须互相排斥，正是这条维度要保证的。</p>
 *
 * <p>纯 Java、无副作用、不依赖任何外层包（G-06：{@code domain/} 只能依赖 JDK）。</p>
 */
public final class HabitRecomputeLeaseKey {

    /** 缺省租约键前缀（可用 {@code profile.habit.lease-key-prefix} 覆盖）。 */
    public static final String DEFAULT_PREFIX = "profile:habit:recompute";

    /** 日期段格式：与「账户 + 日期」维度逐字一致。 */
    private static final DateTimeFormatter DAY_FORMAT = DateTimeFormatter.BASIC_ISO_DATE;

    private HabitRecomputeLeaseKey() {
    }

    /**
     * 租约键：{@code profile:habit:recompute:{accountId}:{yyyyMMdd}}。
     *
     * @param prefix    键前缀（空白时回落 {@link #DEFAULT_PREFIX}）
     * @param accountId 账户 ID
     * @param runDate   调度运行日
     * @return 租约键
     */
    public static String of(String prefix, long accountId, LocalDate runDate) {
        if (runDate == null) {
            throw new IllegalArgumentException("重算租约缺少运行日");
        }
        String normalizedPrefix = prefix == null || prefix.isBlank() ? DEFAULT_PREFIX : prefix.trim();
        return normalizedPrefix + ":" + accountId + ":" + runDate.format(DAY_FORMAT);
    }

    /**
     * 持有者标识：{@code <instanceId>:<nonce>}。
     *
     * <p>必须带 nonce（不是纯实例号）：同一实例的两次执行也要能互相区分，否则前一次执行的收尾会
     * 误删后一次执行的租约（R3「释放校验持有者」）。</p>
     *
     * @param instanceId 实例标识（同一副本内稳定）
     * @param nonce      本次执行的唯一后缀（调用方生成）
     * @return 持有者标识
     */
    public static String owner(String instanceId, String nonce) {
        String base = instanceId == null || instanceId.isBlank() ? "profile" : instanceId.trim();
        return base + ":" + nonce;
    }
}