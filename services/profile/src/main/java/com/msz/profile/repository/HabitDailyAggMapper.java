package com.msz.profile.repository;

import com.msz.common.sharding.ShardingKey;
import com.msz.profile.pojo.entity.BehaviorDailyAgg;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code behavior_daily_agg} 的<b>只读</b>查询 Mapper（任务 3.1；{@code er.md} §6.5 / §7.5，
 * <b>按月分表</b>）：SQL 写裸表名 {@code behavior_daily_agg}，由 {@code _common} 的
 * {@code MonthlyShardingInterceptor} 按 {@code stat_date} 改写为 {@code behavior_daily_agg_YYYYMM}。
 *
 * <p><b>为什么不写进 2.2 的 {@code BehaviorDailyAggMapper}</b>：那是写入口（幂等 upsert）的 Mapper，
 * 2.x 已落且被 {@code BehaviorEventDao} 使用；习惯重算只需要两条读语句，单独一个 Mapper 不会让
 * 「写入口」与「重算读取」共享同一处 SQL 演进——两边改一处不影响另一处的可读性。</p>
 *
 * <p><b>为什么一条 SQL 查不了整段窗口</b>：一个月表一张物理表，拦截器一次只能改写成一个表名。
 * 因此调用方（{@code HabitRecomputeDao}）用 {@code MonthlyTableRoute.monthsInWindow} 枚举窗口内的
 * 年月，<b>逐月</b>调用本 Mapper，并把该月内的日期区间夹紧后传入——路由键 {@code statDate} 是
 * 「该月内某一天」的 UTC 零点，只用于选表、不出现在 SQL 里（与 2.2 的写入口同一手法）。</p>
 */
public interface HabitDailyAggMapper {

    /**
     * 读一个账户在同一张月表内的聚合行（{@code stat_date} 落在 {@code [from, to]}，闭区间）。
     *
     * @param accountId 账户 ID
     * @param from      起始统计日（含，已夹紧到该月）
     * @param to        结束统计日（含，已夹紧到该月）
     * @param statDate  路由专用参数：该月内某天的 UTC 零点（{@code MonthlyShardingInterceptor} 选月表用）
     * @return 聚合行（按 {@code stat_date} 升序；无数据返回空列表）
     */
    @ShardingKey(accountIdField = "accountId", businessKeyField = "eventType", createdAtField = "statDate")
    @Select("SELECT agg_id, account_id, stat_date, event_type, category_code, event_count, dwell_seconds, "
            + "price_sum, price_band, factor_snapshot, aggregated_at FROM behavior_daily_agg "
            + "WHERE account_id = #{accountId} AND stat_date BETWEEN #{from} AND #{to} "
            + "ORDER BY stat_date")
    List<BehaviorDailyAgg> selectWindow(@Param("accountId") long accountId,
                                        @Param("from") LocalDate from,
                                        @Param("to") LocalDate to,
                                        @Param("statDate") LocalDateTime statDate);

    /**
     * 读一张月表内「有聚合行的账户」清单（待重算账户来源；{@code er.md} §7.5 的聚合作业归 PROFILE）。
     *
     * @param from     起始统计日（含，已夹紧到该月）
     * @param to       结束统计日（含，已夹紧到该月）
     * @param statDate 路由专用参数：该月内某天的 UTC 零点
     * @return 去重后的账户 ID（升序；无数据返回空列表）
     */
    @ShardingKey(accountIdField = "accountId", businessKeyField = "eventType", createdAtField = "statDate")
    @Select("SELECT DISTINCT account_id FROM behavior_daily_agg "
            + "WHERE stat_date BETWEEN #{from} AND #{to} ORDER BY account_id")
    List<Long> selectAccounts(@Param("from") LocalDate from,
                              @Param("to") LocalDate to,
                              @Param("statDate") LocalDateTime statDate);
}