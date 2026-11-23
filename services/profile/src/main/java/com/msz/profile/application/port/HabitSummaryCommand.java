package com.msz.profile.application.port;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * {@code POST /aicore/habit/summarize} 的<b>出向请求</b>载体（{@link HabitSummaryPort} 的入参；字段逐个对齐
 * {@code services/aicore/docs/openapi.yaml} 的 {@code x-external-interfaces.endpoints} 那条契约；
 * 契约是唯一可手改源，本类不改字段名）。
 *
 * <p><b>为什么与端口同包（{@code application/port}）</b>：它是端口契约的入参，只在本端口与其实现之间
 * 流转，没有第二个使用方；与 ACC 的 {@code application/port/ChannelStatement} 等入参/出参载体同一
 * 落位方式（07 号 §3.2 走查：它不是 {@code @RequestBody}、不是 {@code Envelope<T>} 的 {@code T}，
 * 也不在应用层用例方法之间流转，停在第 2 步的「端口入参」这一变体）。</p>
 *
 * <p><b>只搬运不计算</b>：窗口、衰减、最小样本量都由 AICORE 算（design D3 / R5）；本类只把
 * {@code behavior_daily_agg} 的窗口行原样交出去（已脱敏、不含对话原文）。</p>
 *
 * @param accountId        账户（ACC 权威 ID 的对外形态，{@code acc_} 前缀）
 * @param periodStart      统计窗口起始日（含）
 * @param periodEnd        统计窗口结束日（含）；与 {@code accountId} 组成 AICORE 侧幂等键
 * @param sampleSource     样本来源诚信标记（M1 无交易数据 → {@code BEHAVIOR}）
 * @param windowDays       滚动窗口天数（缺省 90，随请求下发便于追溯）
 * @param minSampleCount   最小样本量（缺省 20，低于则置信度示弱）
 * @param behaviorDailyAgg 行为日聚合入参（窗口内逐行搬运）
 */
public record HabitSummaryCommand(
        String accountId,
        LocalDate periodStart,
        LocalDate periodEnd,
        String sampleSource,
        int windowDays,
        int minSampleCount,
        List<DailyAgg> behaviorDailyAgg) {

    /** 请求体恒用不可变副本，避免调用方后续改动影响已发出的报文。 */
    public HabitSummaryCommand {
        behaviorDailyAgg = behaviorDailyAgg == null ? List.of() : List.copyOf(behaviorDailyAgg);
    }

    /**
     * 一条行为日聚合入参（对应 {@code behavior_daily_agg} 一行；字段名必须保持 camelCase 以对齐契约）。
     *
     * @param statDate       统计日（UTC 日历日）
     * @param eventType      行为类型（浏览 / 搜索 / 会话）
     * @param categoryCode   品类码（非品类行为为空）
     * @param eventCount     当日事件次数
     * @param dwellSeconds   当日累计停留时长（秒）
     * @param priceBand      当日价格带（{@code LOW/MID/HIGH}，可空）
     * @param factorSnapshot 当日可观测因素快照（JSON 对象；M1 为空）
     */
    public record DailyAgg(
            LocalDate statDate,
            String eventType,
            String categoryCode,
            int eventCount,
            int dwellSeconds,
            String priceBand,
            Map<String, Object> factorSnapshot) {
    }
}