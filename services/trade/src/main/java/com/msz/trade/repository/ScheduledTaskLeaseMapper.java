package com.msz.trade.repository;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code scheduled_task_lease} 表的注解式 Mapper（design D4；表由 V2 migration 建好，本类只读写）。
 *
 * <p><b>表口径</b>（V2 §三）：{@code task_name} 是主键（同一任务全局至多一行）、{@code holder}
 * 是实例标识（{@code trade.instance-id}，E-47）、{@code expires_at} 是租约到期时刻（UTC 墙钟），
 * <b>行存在且 {@code expires_at > NOW(3)} 即「被占用」</b>。本表<b>不分片</b>，故不带
 * {@code @ShardingKey}，也不进任何月表拦截器的改写面。</p>
 *
 * <p><b>为什么不用 {@code INSERT ... ON DUPLICATE KEY UPDATE} 的 affectedRows 判「抢到」</b>
 * （父裁决 G5）：MySQL 对同一语句的 affectedRows 有 0 / 1 / 2 三态（插入=1、更新=2、值未变=0），
 * 用三态反推「是否抢到」在「持有者就是自己但租约未过期」这类分支上不可靠。本类把判定彻底拆开：
 * 抢租约只做「条件更新 + 必要插入」，<b>是不是自己的租约一律由
 * {@link #countHeld(String, String)} 回读确认</b> —— 它的 WHERE 就是裁决原文
 * 「行存在且 {@code holder = 自己} 且 {@code expires_at > NOW(3)}」。</p>
 *
 * <p><b>过期接管显式写进 SQL</b>：{@link #takeOver} 的 WHERE 是
 * {@code expires_at <= NOW(3) OR holder = #{holder}} —— 只有「租约已过期」或「持有者是自己」两种
 * 情况才允许覆盖，崩溃实例留下的过期租约因此能被下一个实例接管，未过期的他人租约不会被抢走。</p>
 *
 * <p><b>时间来源统一取库钟 {@code NOW(3)}</b>：多副本的 JVM 时钟可能互有偏差，租约是跨进程的互斥，
 * 只能由同一个时钟（数据库）判定；Java 侧只传「租约时长」这一个相对量。</p>
 */
public interface ScheduledTaskLeaseMapper {

    /**
     * 接管/续租：仅当租约已过期、或当前持有者就是自己时，把持有者改成自己并顺延到期时刻。
     *
     * <p>行不存在时影响 0 行（由调用方紧接着尝试 {@link #insert}）；影响行数<b>不</b>作为
     * 「是否抢到」的判据（见类注释 G5）。</p>
     *
     * @param taskName    任务名（主键）
     * @param holder      实例标识（{@code trade.instance-id}）
     * @param leaseMicros 租约时长（微秒；与 {@code NOW(3)} 的毫秒精度对齐）
     * @return 影响行数（仅用于日志/诊断，不参与判定）
     */
    @Update("UPDATE scheduled_task_lease "
            + "SET holder = #{holder}, updated_at = NOW(3), "
            + "expires_at = TIMESTAMPADD(MICROSECOND, #{leaseMicros}, NOW(3)) "
            + "WHERE task_name = #{taskName} AND (expires_at <= NOW(3) OR holder = #{holder})")
    int takeOver(@Param("taskName") String taskName,
                 @Param("holder") String holder,
                 @Param("leaseMicros") long leaseMicros);

    /**
     * 首次抢占：租约行不存在时插入一行（{@code expires_at = NOW(3) + 租约时长}）。
     *
     * <p>并发下可能撞主键（{@code task_name} 是 PRIMARY）——那是「别人刚抢到」的事实，
     * 由 {@code ScheduledTaskLeaseDao} 吞掉并按未抢到处理，不影响后续回读判定。</p>
     *
     * @param taskName    任务名
     * @param holder      实例标识
     * @param leaseMicros 租约时长（微秒）
     * @return 影响行数（1 = 本次插入成功）
     */
    @Insert("INSERT INTO scheduled_task_lease (task_name, holder, expires_at, updated_at) "
            + "VALUES (#{taskName}, #{holder}, TIMESTAMPADD(MICROSECOND, #{leaseMicros}, NOW(3)), NOW(3))")
    int insert(@Param("taskName") String taskName,
               @Param("holder") String holder,
               @Param("leaseMicros") long leaseMicros);

    /** 该任务是否已有租约行（不论是否过期）；用于区分「行不存在」与「他人未过期」。 */
    @Select("SELECT COUNT(*) FROM scheduled_task_lease WHERE task_name = #{taskName}")
    int countByTaskName(@Param("taskName") String taskName);

    /**
     * 租约是否是「我此刻持有」：<b>行存在且 {@code holder = 自己} 且 {@code expires_at > NOW(3)}</b>
     * （父裁决 G5 的判定条件原文）。返回 1 = 抢到，0 = 没抢到。
     */
    @Select("SELECT COUNT(*) FROM scheduled_task_lease "
            + "WHERE task_name = #{taskName} AND holder = #{holder} AND expires_at > NOW(3)")
    int countHeld(@Param("taskName") String taskName, @Param("holder") String holder);

    /**
     * 释放租约（跑完即删行，让下一个实例/下一轮立刻可抢）。
     *
     * <p>带 {@code holder = #{holder}}：只删自己的租约，绝不误删已被他人接管的行。</p>
     *
     * @return 影响行数（1 = 释放成功；0 = 租约已不属于自己/已过期被接管）
     */
    @Delete("DELETE FROM scheduled_task_lease WHERE task_name = #{taskName} AND holder = #{holder}")
    int release(@Param("taskName") String taskName, @Param("holder") String holder);
}