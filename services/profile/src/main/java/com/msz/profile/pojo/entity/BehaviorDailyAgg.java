package com.msz.profile.pojo.entity;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * {@code behavior_daily_agg} 行载体（{@code er.md} §6.5，<b>按月分表</b>
 * {@code behavior_daily_agg_YYYYMM}）：11 列逐条对齐，字段名 = 列名 camelCase。
 *
 * <p><b>聚合粒度</b>：账户 × 统计日 × 行为类型 × 品类，唯一键
 * {@code uk_agg(account_id, stat_date, event_type, category_code)}——同一窗口重复聚合<b>覆盖原行</b>
 * （{@code event_count} 累加），不新增重复行（{@code er.md} §6.5 / §7.5）。本表是「可重算聚合」，
 * 是 {@code behavior_event} 只增不改语义的<b>唯一例外</b>（应用层显式声明同键覆盖）。</p>
 *
 * <p><b>路由键</b>：{@code stat_date}（UTC 日历日）→ 物理月表；{@code agg_id} 是雪花 ID，虽然内嵌
 * 时间戳但<b>不</b>参与路由（{@code er.md} §5.4）。</p>
 *
 * <p><b>不含对话原文</b>：{@code factor_snapshot} 只放聚合值；本变更不写价格/停留时长等明细
 * （{@code price_sum} / {@code price_band} / {@code factor_snapshot} 留空），
 * 因为它们来自尚未接入的采购/停留数据源，不臆造。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class BehaviorDailyAgg {

    /** {@code agg_id}：bigint UNSIGNED 主键，PROFILE 雪花 ID（内部，无 API 前缀输出）。 */
    private long aggId;
    /** {@code account_id}：所属账户，<b>分表键</b>（与 event_type 组合）。 */
    private long accountId;
    /** {@code stat_date}：统计日（UTC 日历日），<b>按月分表路由键</b>。 */
    private LocalDate statDate;
    /** {@code event_type}：行为类型（同 {@code behavior_event}），<b>分表键</b>。 */
    private String eventType;
    /** {@code category_code}：品类码（聚合键第四段；契约要求 topicKey 必填，故写入侧恒非空）。 */
    private String categoryCode;
    /** {@code event_count}：当日事件次数（同键累加）。 */
    private int eventCount;
    /** {@code dwell_seconds}：当日累计停留时长（秒）；无停留数据源，M1 恒 0。 */
    private int dwellSeconds;
    /** {@code price_sum}：当日浏览标的价合计（非交易金额）；无价格数据源，M1 为 null。 */
    private BigDecimal priceSum;
    /** {@code price_band}：当日价格带（LOW/MID/HIGH）；M1 为 null（阈值未定档）。 */
    private String priceBand;
    /** {@code factor_snapshot}：当日因素快照聚合 JSON；M1 为 null（不臆造因素值）。 */
    private String factorSnapshot;
    /** {@code aggregated_at}：聚合写入时间（UTC）。 */
    private LocalDateTime aggregatedAt;

    public long getAggId() {
        return aggId;
    }

    public void setAggId(long aggId) {
        this.aggId = aggId;
    }

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public LocalDate getStatDate() {
        return statDate;
    }

    public void setStatDate(LocalDate statDate) {
        this.statDate = statDate;
    }

    public String getEventType() {
        return eventType;
    }

    public void setEventType(String eventType) {
        this.eventType = eventType;
    }

    public String getCategoryCode() {
        return categoryCode;
    }

    public void setCategoryCode(String categoryCode) {
        this.categoryCode = categoryCode;
    }

    public int getEventCount() {
        return eventCount;
    }

    public void setEventCount(int eventCount) {
        this.eventCount = eventCount;
    }

    public int getDwellSeconds() {
        return dwellSeconds;
    }

    public void setDwellSeconds(int dwellSeconds) {
        this.dwellSeconds = dwellSeconds;
    }

    public BigDecimal getPriceSum() {
        return priceSum;
    }

    public void setPriceSum(BigDecimal priceSum) {
        this.priceSum = priceSum;
    }

    public String getPriceBand() {
        return priceBand;
    }

    public void setPriceBand(String priceBand) {
        this.priceBand = priceBand;
    }

    public String getFactorSnapshot() {
        return factorSnapshot;
    }

    public void setFactorSnapshot(String factorSnapshot) {
        this.factorSnapshot = factorSnapshot;
    }

    public LocalDateTime getAggregatedAt() {
        return aggregatedAt;
    }

    public void setAggregatedAt(LocalDateTime aggregatedAt) {
        this.aggregatedAt = aggregatedAt;
    }
}