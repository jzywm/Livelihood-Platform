package com.msz.profile.application.port;

import com.msz.profile.pojo.bo.HabitSummaryResult;

/**
 * AICORE 习惯计算端口（服务端间 {@code POST /aicore/habit/summarize}，design D3）。
 *
 * <p><b>PROFILE 只存不算</b>：习惯与因素的全部算法（90 天滚动窗口、{@code 0.5 ** (daysAgo / 30)}
 * 衰减、最小样本量 20、十类因素码归一）都在 AICORE 侧；本端口只把 {@code behavior_daily_agg} 窗口行
 * 送过去、把结论搬回来。<b>PROFILE 不得在本地算一份</b>（本类没有、也不得添加任何计算逻辑）。</p>
 *
 * <p><b>失败语义</b>：AICORE 超时 / 5xx / 响应不满足契约 → {@link AicoreUnavailableException}。
 * 调用方（{@code HabitRecomputeService}）据此<b>保留上一版结论</b>并记失败指标，
 * <b>不降级为「用本地默认值伪造结论」</b>（spec「计算失败保留上一版结论」/「AICORE 不落库」）。</p>
 *
 * <p>真实实现：{@code infrastructure/client/AicoreHabitClient}；测试用桩实现替换，不需要起 AICORE。</p>
 */
public interface HabitSummaryPort {

    /**
     * 调 AICORE 计算一次习惯与因素结论。
     *
     * @param request 请求（窗口内 {@code behavior_daily_agg} 行 + 窗口/样本参数）
     * @return AICORE 结论（原样承载 AICORE 发号的 {@code habitId} / {@code factorId}）
     * @throws AicoreUnavailableException AICORE 超时 / 不可达 / 5xx / 响应不可解析或字段越界
     */
    HabitSummaryResult summarize(HabitSummaryCommand request);
}