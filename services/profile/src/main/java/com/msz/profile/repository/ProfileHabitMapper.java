package com.msz.profile.repository;

import com.msz.profile.pojo.entity.ProfileHabit;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code profile_habit} 的读写 Mapper（任务 3.1；{@code er.md} §6.6 / §7.6，<b>不分片</b>）。
 *
 * <p><b>覆盖写（R1）</b>：唯一键 {@code uk_account_habit(account_id, habit_type, topic_key)} 命中时
 * <b>覆盖原行</b>——同一账户重算后行数不变；{@code habit_id} 更新为 AICORE 本次下发值（design D4：
 * 不重新发号、不保留多版本历史）。</p>
 *
 * <p><b>UPDATE 列白名单（R7，仅指 {@link #upsert}）</b>：只更新 {@code habit_id} / {@code weight} /
 * {@code confidence} / {@code sample_count} / {@code sample_source} / {@code evidence} /
 * {@code last_seen_at} / {@code updated_at}；<b>刻意不写</b> {@code status} / {@code deleted_at} /
 * {@code cleanup_deadline} / {@code first_seen_at}——重算不复活已停用/已删除的行。生命周期列只由
 * 4.x 的四权语句改写：{@link #updateStatusByAccount}（关闭/重新开启个性化）与
 * {@link #markDeletedByAccount}（清除习惯 / 删除画像联动）。</p>
 *
 * <p>{@code VALUES} 不用 MySQL 的 {@code VALUES()} 函数（8.0.20 起弃用），改用入参表达式，
 * 与 2.2 的 {@code BehaviorDailyAggMapper} 同一写法。</p>
 */
public interface ProfileHabitMapper {

    /**
     * 读一个账户的全部习惯行（含非 {@code ACTIVE}，由应用层决定哪些可覆盖）。
     *
     * @param accountId 账户 ID
     * @return 习惯行（无数据返回空列表）
     */
    @Select("SELECT habit_id, account_id, habit_type, topic_key, weight, confidence, sample_count, "
            + "sample_source, evidence, status, first_seen_at, last_seen_at, deleted_at, cleanup_deadline, "
            + "updated_at FROM profile_habit WHERE account_id = #{accountId}")
    List<ProfileHabit> selectByAccount(@Param("accountId") long accountId);

    /**
     * 按 {@code uk_account_habit} 覆盖写一行（不存在则插入）。
     *
     * @param habit 习惯行（{@code habitId} 为 AICORE 本次下发值；{@code status} 恒 {@code ACTIVE}）
     * @return 受影响行数（新插入 1、同键覆盖 2；调用方不依赖该返回值）
     */
    @Insert("INSERT INTO profile_habit (habit_id, account_id, habit_type, topic_key, weight, confidence, "
            + "sample_count, sample_source, evidence, status, first_seen_at, last_seen_at, updated_at) VALUES ("
            + "#{habit.habitId}, #{habit.accountId}, #{habit.habitType}, #{habit.topicKey}, #{habit.weight}, "
            + "#{habit.confidence}, #{habit.sampleCount}, #{habit.sampleSource}, #{habit.evidence}, "
            + "#{habit.status}, #{habit.firstSeenAt}, #{habit.lastSeenAt}, #{habit.updatedAt}) "
            + "ON DUPLICATE KEY UPDATE habit_id = #{habit.habitId}, weight = #{habit.weight}, "
            + "confidence = #{habit.confidence}, sample_count = #{habit.sampleCount}, "
            + "sample_source = #{habit.sampleSource}, evidence = #{habit.evidence}, "
            + "last_seen_at = #{habit.lastSeenAt}, updated_at = #{habit.updatedAt}")
    int upsert(@Param("habit") ProfileHabit habit);

    /**
     * 读一个账户「四权之查看」可见的习惯行（排除已 {@code DELETED}；保留 {@code DISABLED}）。
     *
     * <p><b>为什么保留 {@code DISABLED}</b>：关闭个性化后仍要「返回上次结论且
     * {@code personalized=false}」（spec「关闭个性化」/ design D8）；只有清除习惯或删除画像产生的
     * {@code DELETED} 行才不可见（R3：清除后列表为空）。</p>
     *
     * <p>排序取 {@code idx_account_type_weight} 的口径（{@code habit_type} 升序、同类型内
     * {@code weight} 降序），保证同一份数据每次输出稳定。</p>
     *
     * @param accountId 账户 ID
     * @return 可见习惯行（无数据返回空列表）
     */
    @Select("SELECT habit_id, account_id, habit_type, topic_key, weight, confidence, sample_count, "
            + "sample_source, evidence, status, first_seen_at, last_seen_at, deleted_at, cleanup_deadline, "
            + "updated_at FROM profile_habit WHERE account_id = #{accountId} AND status <> 'DELETED' "
            + "ORDER BY habit_type ASC, weight DESC")
    List<ProfileHabit> selectVisibleByAccount(@Param("accountId") long accountId);

    /**
     * 读一个账户<b>仅 {@code ACTIVE}</b> 的习惯行（内部读权重投影专用，任务 5.1；design D6 / 裁决 R4）。
     *
     * <p><b>为什么不让内部读复用 {@link #selectVisibleByAccount}</b>：四权之查看要保留 {@code DISABLED}
     * 行（关闭个性化后仍返回上次结论），而内部读投影只认 {@code ACTIVE}——关闭个性化已由
     * {@code PersonalizationPolicy} 整体兜住（R3），这里是纵深防御：{@code DISABLED} / {@code DELETED}
     * 的行<b>一律不进</b> {@code weights[]}。因此本方法在 SQL 里就过滤掉非 {@code ACTIVE}，
     * 应用层再滤一次（R4 的两道口子）。</p>
     *
     * <p>按 {@code weight} 降序（{@code idx_account_type_weight} 的排序能力），应用层仍会做全局排序，
     * 这里只保证同权重的输出顺序稳定。</p>
     *
     * @param accountId 账户 ID
     * @return 生效中的习惯行（无数据返回空列表）
     */
    @Select("SELECT habit_id, account_id, habit_type, topic_key, weight, confidence, sample_count, "
            + "sample_source, evidence, status, first_seen_at, last_seen_at, deleted_at, cleanup_deadline, "
            + "updated_at FROM profile_habit WHERE account_id = #{accountId} AND status = 'ACTIVE' "
            + "ORDER BY habit_type ASC, weight DESC")
    List<ProfileHabit> selectActiveByAccount(@Param("accountId") long accountId);

    /**
     * 关闭 / 重新开启个性化：把该账户未删除的习惯行切到指定生命周期态（任务 4.3 / R4）。
     *
     * <p><b>不碰 {@code DELETED}</b>：清除习惯或删除画像后不得被「关闭个性化」改回
     * {@code DISABLED}（{@code er.md} §6.6 状态机 {@code ACTIVE ↔ DISABLED → DELETED}）。
     * 也不写 {@code deleted_at} / {@code cleanup_deadline}——停用不是删除。</p>
     *
     * @param accountId 账户 ID
     * @param status    目标状态（{@code DISABLED} 或 {@code ACTIVE}）
     * @param updatedAt 更新时间（UTC）
     * @return 受影响行数
     */
    @Update("UPDATE profile_habit SET status = #{status}, updated_at = #{updatedAt} "
            + "WHERE account_id = #{accountId} AND status <> 'DELETED'")
    int updateStatusByAccount(@Param("accountId") long accountId,
                              @Param("status") String status,
                              @Param("updatedAt") LocalDateTime updatedAt);

    /**
     * 四权之删除 / 删除画像联动：整批软删该账户的习惯行（任务 4.2 / 4.3 / R3 / R6）。
     *
     * <p><b>幂等不顺延</b>：已 {@code DELETED} 的行不再命中 {@code WHERE}，因此重复清除 / 重复删除画像
     * 都保留首次的 {@code deleted_at} 与 {@code cleanup_deadline}（与 {@code profile} 的软删口径一致）。</p>
     *
     * @param accountId       账户 ID
     * @param deletedAt       软删时间（R6：删除画像时必须传入画像本体的 {@code deleted_at}）
     * @param cleanupDeadline 清理期限（R6：删除画像时必须传入画像本体的 {@code cleanup_deadline}）
     * @param updatedAt       更新时间（UTC）
     * @return 受影响行数
     */
    @Update("UPDATE profile_habit SET status = 'DELETED', deleted_at = #{deletedAt}, "
            + "cleanup_deadline = #{cleanupDeadline}, updated_at = #{updatedAt} "
            + "WHERE account_id = #{accountId} AND status <> 'DELETED'")
    int markDeletedByAccount(@Param("accountId") long accountId,
                             @Param("deletedAt") LocalDateTime deletedAt,
                             @Param("cleanupDeadline") LocalDateTime cleanupDeadline,
                             @Param("updatedAt") LocalDateTime updatedAt);
}