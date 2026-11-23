package com.msz.profile.repository;

import com.msz.common.sharding.ShardingKey;
import com.msz.profile.pojo.entity.BehaviorEvent;
import java.time.LocalDateTime;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code behavior_event} 表注解式 Mapper（{@code er.md} §6.4 / §7.4，<b>按月分表</b>）：
 * SQL 写<b>裸表名</b> {@code behavior_event}，由 {@code _common} 的 {@code MonthlyShardingInterceptor}
 * 按 {@code created_at}（UTC）改写为 {@code behavior_event_YYYYMM}；显式列清单、无 {@code SELECT *}、
 * 不跨表 JOIN。
 *
 * <p><b>分片键声明</b>：{@link ShardingKey} 挂在 Mapper 方法上（与 ACC 的
 * {@code WalletFlowMapper} 同款；{@code _common} 的注解 {@code @Target(METHOD)}），
 * {@code accountIdField=accountId} + {@code businessKeyField=eventType} 声明分片键
 * （{@code er.md} §5.2 已定，不得改），{@code createdAtField=createdAt} 是路由键——路由口径始终是
 * 该字段的 UTC 月份，业务键只用于「声明得出来、评审读得到」。</p>
 *
 * <p><b>幂等查询</b>：{@link #selectBySourceEventId} 按 {@code uk_account_source_event} 点查「这个调用方
 * 事件号是否写过」。查的是 {@code created_at} 路由到的<b>同一张月表</b>——幂等窗口等于月表窗口：
 * 调用方重试必须沿用同一 {@code ts}（事件发生时间不是「当前时间」），跨月重放会被视作新事件；
 * 唯一键也是<b>每张月表一条</b>，这是按月分表下 DB 级幂等的固有边界（已在 DEVIATION 记录）。</p>
 *
 * <p><b>只增不改</b>：本 Mapper 没有 UPDATE / DELETE，库层另回收写权限（{@code er.md} §7.4）。</p>
 */
public interface BehaviorEventMapper {

    /**
     * 按（账户 × 调用方事件号）点查，用于写入前判重（月表由 {@code createdAt} 路由）。
     *
     * @param accountId     账户
     * @param sourceEventId 调用方幂等键（{@code POST /profile/internal/events} 的 {@code eventId}）
     * @param createdAt     事件时间（UTC），仅用于路由到月表
     * @return 已写入的事件行；未写过返回 null
     */
    @ShardingKey(accountIdField = "accountId", businessKeyField = "eventType", createdAtField = "createdAt")
    @Select("SELECT event_id, account_id, source_event_id, event_type, payload, created_at "
            + "FROM behavior_event WHERE account_id = #{accountId} AND source_event_id = #{sourceEventId}")
    BehaviorEvent selectBySourceEventId(@Param("accountId") long accountId,
                                        @Param("sourceEventId") String sourceEventId,
                                        @Param("createdAt") LocalDateTime createdAt);

    /**
     * 写入一条行为事件（只增不改）。
     *
     * @param event 事件行（{@code createdAt} 同时是路由键）
     * @return 受影响行数（1 = 新增；唯一键命中会抛 {@code PersistenceException}，
     *         由应用层按「并发重试」处理成去重结果）
     */
    @ShardingKey(accountIdField = "accountId", businessKeyField = "eventType", createdAtField = "createdAt")
    @Insert("INSERT INTO behavior_event (event_id, account_id, source_event_id, event_type, payload, created_at) "
            + "VALUES (#{eventId}, #{accountId}, #{sourceEventId}, #{eventType}, #{payload}, #{createdAt})")
    int insert(BehaviorEvent event);
}