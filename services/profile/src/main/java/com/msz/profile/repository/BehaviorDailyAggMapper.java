package com.msz.profile.repository;

import com.msz.common.sharding.ShardingKey;
import com.msz.profile.pojo.entity.BehaviorDailyAgg;
import java.time.LocalDateTime;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;

/**
 * {@code behavior_daily_agg} 表注解式 Mapper（{@code er.md} §6.5 / §7.5，<b>按月分表</b>）：
 * SQL 写<b>裸表名</b> {@code behavior_daily_agg}，由 {@code _common} 的
 * {@code MonthlyShardingInterceptor} 按 {@code stat_date}（UTC 日历日）改写为
 * {@code behavior_daily_agg_YYYYMM}。
 *
 * <p><b>幂等 upsert（{@code uk_agg}）</b>：唯一键
 * {@code (account_id, stat_date, event_type, category_code)} 命中时<b>覆盖原行</b>：
 * {@code event_count} 累加、{@code aggregated_at} 刷新，不新增重复行（spec「同一窗口重复聚合只有一行」）。
 * 这是 {@code behavior_event} 只增不改语义的<b>唯一例外</b>（可重算聚合，{@code er.md} §7.5）。</p>
 *
 * <p><b>为什么多一个路由参数 {@code statDate}</b>：{@code MonthlyShardingInterceptor} 只接受
 * {@code Instant} / {@code LocalDateTime} 作为路由值，而 {@code stat_date} 是 DATE 列（实体里是
 * {@link java.time.LocalDate}）。因此本方法把「同一天的 UTC 零点」作为<b>路由专用</b>参数传给拦截器
 * （{@code @ShardingKey(createdAtField = "statDate")}）：它<b>不</b>出现在 SQL 里，只用于选月表；
 * 真正落库的 {@code stat_date} 仍是实体里的 {@code LocalDate}（{@code #{agg.statDate}}）。</p>
 */
public interface BehaviorDailyAggMapper {

    /**
     * 按 账户 × 日 × 类型 × 品类 幂等累加一行日聚合。
     *
     * @param agg      聚合行（{@code statDate} 落 DATE 列；{@code eventCount} 为本次增量）
     * @param statDate 路由专用参数：同日 UTC 零点（{@code LocalDateTime}），仅用于按月选表
     * @return 受影响行数（MySQL：新插入 1、同键覆盖 2；调用方不依赖该返回值）
     */
    @ShardingKey(accountIdField = "accountId", businessKeyField = "eventType", createdAtField = "statDate")
    @Insert("INSERT INTO behavior_daily_agg (agg_id, account_id, stat_date, event_type, category_code, "
            + "event_count, dwell_seconds, price_sum, price_band, factor_snapshot, aggregated_at) VALUES ("
            + "#{agg.aggId}, #{agg.accountId}, #{agg.statDate}, #{agg.eventType}, #{agg.categoryCode}, "
            + "#{agg.eventCount}, #{agg.dwellSeconds}, #{agg.priceSum}, #{agg.priceBand}, "
            + "#{agg.factorSnapshot}, #{agg.aggregatedAt}) "
            + "ON DUPLICATE KEY UPDATE event_count = event_count + #{agg.eventCount}, "
            + "aggregated_at = #{agg.aggregatedAt}")
    int upsert(@Param("agg") BehaviorDailyAgg agg, @Param("statDate") LocalDateTime statDate);
}