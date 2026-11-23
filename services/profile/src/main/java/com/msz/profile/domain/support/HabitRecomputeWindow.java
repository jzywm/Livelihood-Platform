package com.msz.profile.domain.support;

import java.time.LocalDate;

/**
 * 习惯重算的<b>滚动窗口纯函数</b>（design D3 / {@code er.md} §5.2「习惯重算窗口」）。
 *
 * <p><b>窗口口径</b>：{@code periodEnd} = 调度运行日的<b>前一天</b>（UTC 日历日，02:00 跑批时当天数据
 * 还没走完）；{@code periodStart} = {@code periodEnd} 往前 {@code windowDays - 1} 天，<b>含首尾两天</b>
 * ——与 AICORE 契约「90 天滚动窗口：含首尾两天，缺省起始日 = periodEnd 往前 89 天」逐字一致。</p>
 *
 * <p><b>窗口参数随请求下发</b>：{@code windowDays} 可配置（{@code profile.habit.window-days}，缺省 90），
 * 不在路由层写死（{@code er.md} §5.3）。</p>
 *
 * <p>纯 Java、无副作用、不依赖任何外层包（G-06：{@code domain/} 只能依赖 JDK）。</p>
 */
public final class HabitRecomputeWindow {

    private HabitRecomputeWindow() {
    }

    /**
     * 窗口结束日（含）= 运行日 - 1 天。
     *
     * @param runDate 调度运行日
     * @return 窗口结束日（UTC 日历日）
     */
    public static LocalDate periodEnd(LocalDate runDate) {
        if (runDate == null) {
            throw new IllegalArgumentException("习惯重算窗口缺少运行日");
        }
        return runDate.minusDays(1);
    }

    /**
     * 窗口起始日（含）= {@code periodEnd - (windowDays - 1)}。
     *
     * @param runDate    调度运行日
     * @param windowDays 滚动窗口天数（≥1）
     * @return 窗口起始日（UTC 日历日）
     */
    public static LocalDate periodStart(LocalDate runDate, int windowDays) {
        if (windowDays < 1) {
            throw new IllegalArgumentException("习惯重算窗口天数必须 ≥1，实际 " + windowDays);
        }
        return periodEnd(runDate).minusDays(windowDays - 1L);
    }
}