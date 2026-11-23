package com.msz.profile.repository;

import com.msz.profile.pojo.entity.ProfileHabitFactor;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code profile_habit_factor} 的读写 Mapper（任务 3.1；{@code er.md} §6.7 / §7.7，<b>不分片</b>）。
 *
 * <p><b>覆盖写（R1）</b>：唯一键 {@code uk_account_factor(account_id, factor_code)} 命中时
 * <b>覆盖原行</b>——同一账户重算后行数不变；{@code factor_id} 更新为 AICORE 本次下发值（design D4）。</p>
 *
 * <p><b>UPDATE 列白名单（R7，仅指 {@link #upsert}）</b>：只更新 {@code factor_id} / {@code weight} /
 * {@code sample_count} / {@code confidence} / {@code evidence} / {@code last_evidence_at} /
 * {@code updated_at}；<b>刻意不写</b> {@code status} / {@code deleted_at} / {@code cleanup_deadline}，
 * 重算不复活已停用/已删除的行。生命周期列只由 4.x 的四权语句改写：
 * {@link #updateStatusByAccount}（关闭/重新开启个性化）与 {@link #markDeletedByAccount}
 * （清除习惯 / 删除画像联动，{@code cleanup_deadline} 与画像本体一致）。</p>
 *
 * <p>{@code factors_json} 只在插入时按 {@code NULL} 落库（口径固定前可空，3.x 不臆造扩展维度）。</p>
 */
public interface ProfileHabitFactorMapper {

    /**
     * 读一个账户的全部因素行（含非 {@code ACTIVE}，由应用层决定哪些可覆盖）。
     *
     * @param accountId 账户 ID
     * @return 因素行（无数据返回空列表）
     */
    @Select("SELECT factor_id, account_id, factor_code, weight, sample_count, confidence, evidence, "
            + "factors_json, status, last_evidence_at, deleted_at, cleanup_deadline, updated_at "
            + "FROM profile_habit_factor WHERE account_id = #{accountId}")
    List<ProfileHabitFactor> selectByAccount(@Param("accountId") long accountId);

    /**
     * 按 {@code uk_account_factor} 覆盖写一行（不存在则插入）。
     *
     * @param factor 因素行（{@code factorId} 为 AICORE 本次下发值；{@code status} 恒 {@code ACTIVE}）
     * @return 受影响行数（新插入 1、同键覆盖 2；调用方不依赖该返回值）
     */
    @Insert("INSERT INTO profile_habit_factor (factor_id, account_id, factor_code, weight, sample_count, "
            + "confidence, evidence, factors_json, status, last_evidence_at, updated_at) VALUES ("
            + "#{factor.factorId}, #{factor.accountId}, #{factor.factorCode}, #{factor.weight}, "
            + "#{factor.sampleCount}, #{factor.confidence}, #{factor.evidence}, #{factor.factorsJson}, "
            + "#{factor.status}, #{factor.lastEvidenceAt}, #{factor.updatedAt}) "
            + "ON DUPLICATE KEY UPDATE factor_id = #{factor.factorId}, weight = #{factor.weight}, "
            + "sample_count = #{factor.sampleCount}, confidence = #{factor.confidence}, "
            + "evidence = #{factor.evidence}, last_evidence_at = #{factor.lastEvidenceAt}, "
            + "updated_at = #{factor.updatedAt}")
    int upsert(@Param("factor") ProfileHabitFactor factor);

    /**
     * 读一个账户「四权之查看」可见的因素行（排除已 {@code DELETED}；保留 {@code DISABLED}）。
     *
     * <p>关闭个性化后仍要返回上次结论（{@code personalized=false}），所以 {@code DISABLED} 可见；
     * 清除习惯与删除画像产生的 {@code DELETED} 行不可见（R3）。按 {@code weight} 降序（
     * {@code idx_account_weight} 口径）保证输出稳定。</p>
     *
     * @param accountId 账户 ID
     * @return 可见因素行（无数据返回空列表）
     */
    @Select("SELECT factor_id, account_id, factor_code, weight, sample_count, confidence, evidence, "
            + "factors_json, status, last_evidence_at, deleted_at, cleanup_deadline, updated_at "
            + "FROM profile_habit_factor WHERE account_id = #{accountId} AND status <> 'DELETED' "
            + "ORDER BY weight DESC")
    List<ProfileHabitFactor> selectVisibleByAccount(@Param("accountId") long accountId);

    /**
     * 读一个账户<b>仅 {@code ACTIVE}</b> 的因素行（内部读权重投影专用，任务 5.1；design D6 / 裁决 R4）。
     *
     * <p>与 {@link ProfileHabitMapper#selectActiveByAccount} 同口径：四权之查看保留 {@code DISABLED}，
     * 内部读投影只认 {@code ACTIVE}；{@code DISABLED} / {@code DELETED} 的行不得出现在
     * {@code weights[]}（R4 纵深防御，关闭个性化另由 {@code PersonalizationPolicy} 兜住）。</p>
     *
     * <p>按 {@code weight} 降序（{@code idx_account_weight} 口径）；全局排序与截断由应用层做。</p>
     *
     * @param accountId 账户 ID
     * @return 生效中的因素行（无数据返回空列表）
     */
    @Select("SELECT factor_id, account_id, factor_code, weight, sample_count, confidence, evidence, "
            + "factors_json, status, last_evidence_at, deleted_at, cleanup_deadline, updated_at "
            + "FROM profile_habit_factor WHERE account_id = #{accountId} AND status = 'ACTIVE' "
            + "ORDER BY weight DESC")
    List<ProfileHabitFactor> selectActiveByAccount(@Param("accountId") long accountId);

    /**
     * 关闭 / 重新开启个性化：把该账户未删除的因素行切到指定生命周期态（任务 4.3 / R4）。
     *
     * <p>不碰 {@code DELETED}（清除/删除画像后不得被改回 {@code DISABLED}），也不写
     * {@code deleted_at} / {@code cleanup_deadline}——停用不是删除。</p>
     *
     * @param accountId 账户 ID
     * @param status    目标状态（{@code DISABLED} 或 {@code ACTIVE}）
     * @param updatedAt 更新时间（UTC）
     * @return 受影响行数
     */
    @Update("UPDATE profile_habit_factor SET status = #{status}, updated_at = #{updatedAt} "
            + "WHERE account_id = #{accountId} AND status <> 'DELETED'")
    int updateStatusByAccount(@Param("accountId") long accountId,
                              @Param("status") String status,
                              @Param("updatedAt") LocalDateTime updatedAt);

    /**
     * 四权之删除 / 删除画像联动：整批软删该账户的因素行（任务 4.2 / 4.3 / R3 / R6）。
     *
     * <p>已 {@code DELETED} 的行不命中 {@code WHERE}，重复调用保留首次的
     * {@code deleted_at} / {@code cleanup_deadline}（不顺延 30 天）。</p>
     *
     * @param accountId       账户 ID
     * @param deletedAt       软删时间（R6：删除画像时传画像本体的 {@code deleted_at}）
     * @param cleanupDeadline 清理期限（R6：删除画像时传画像本体的 {@code cleanup_deadline}）
     * @param updatedAt       更新时间（UTC）
     * @return 受影响行数
     */
    @Update("UPDATE profile_habit_factor SET status = 'DELETED', deleted_at = #{deletedAt}, "
            + "cleanup_deadline = #{cleanupDeadline}, updated_at = #{updatedAt} "
            + "WHERE account_id = #{accountId} AND status <> 'DELETED'")
    int markDeletedByAccount(@Param("accountId") long accountId,
                             @Param("deletedAt") LocalDateTime deletedAt,
                             @Param("cleanupDeadline") LocalDateTime cleanupDeadline,
                             @Param("updatedAt") LocalDateTime updatedAt);
}