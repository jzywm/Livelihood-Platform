package com.msz.profile.application.profile;

import com.msz.profile.domain.model.HabitStatus;
import com.msz.profile.repository.ProfileMappers;
import java.time.LocalDateTime;

/**
 * 习惯与影响因素的生命周期联动写入（任务 4.3；design D8；{@code er.md} §3 / §7.6 / §7.7）。
 *
 * <p><b>为什么是「调用方事务内的静态写入」而不是一个独立服务</b>：关闭个性化与删除画像的
 * 「画像状态 + 习惯状态 + 审计」必须<b>同一事务、同一时间戳来源</b>（R6）。因此本类只接收调用方
 * 已经打开的 {@link ProfileMappers}（同一 {@code SqlSession}），不自己开事务、不自己发号、不写审计——
 * 审计由调用方按既有口径一起写。</p>
 *
 * <p><b>状态机（{@code ACTIVE ↔ DISABLED → DELETED}）</b></p>
 * <ul>
 *   <li>关闭个性化 → {@link #disable}：习惯与因素置 {@code DISABLED}（不写删除时间/期限）；</li>
 *   <li>重新开启个性化 → {@link #enable}：把 {@code DISABLED} 恢复为 {@code ACTIVE}
 *       （{@code er.md} §3 的双向箭头；{@code DELETED} 不复活）；</li>
 *   <li>清除习惯 / 删除画像 → {@link #markDeleted}：整批置 {@code DELETED} +
 *       {@code deleted_at} + {@code cleanup_deadline}（不物理删除，30 天内清理）。</li>
 * </ul>
 *
 * <p><b>删除画像的期限一致（R6）</b>：{@link #markDeleted} 的 {@code deletedAt} / {@code cleanupDeadline}
 * 必须由调用方传入<b>画像本体</b>本次写入的那两个值，<b>不得</b>在这里另取 {@code now()} 再算 30 天——
 * 否则两张表与画像会出现毫秒级或跨日期的期限漂移。</p>
 */
final class HabitLinkage {

    /** 衍生数据清理期限（天）：{@code er.md} §6.6 / §6.7，与 {@code profile.cleanup_deadline} 同口径。 */
    static final int CLEANUP_DAYS = 30;

    private HabitLinkage() {
    }

    /**
     * 关闭个性化：该账户未删除的习惯与因素置 {@code DISABLED}（停止重算、保留上次结论）。
     *
     * @param mappers   调用方事务内的 Mapper 视图
     * @param accountId 账户 ID
     * @param at        本次操作时间（UTC；与画像 {@code updated_at}、审计同一时间戳）
     */
    static void disable(ProfileMappers mappers, long accountId, LocalDateTime at) {
        String status = HabitStatus.DISABLED.name();
        mappers.habit().updateStatusByAccount(accountId, status, at);
        mappers.factor().updateStatusByAccount(accountId, status, at);
    }

    /**
     * 重新开启个性化：把 {@code DISABLED} 的习惯与因素恢复为 {@code ACTIVE}（{@code DELETED} 不复活）。
     *
     * @param mappers   调用方事务内的 Mapper 视图
     * @param accountId 账户 ID
     * @param at        本次操作时间（UTC）
     */
    static void enable(ProfileMappers mappers, long accountId, LocalDateTime at) {
        String status = HabitStatus.ACTIVE.name();
        mappers.habit().updateStatusByAccount(accountId, status, at);
        mappers.factor().updateStatusByAccount(accountId, status, at);
    }

    /**
     * 清除习惯 / 删除画像联动：该账户习惯与因素<b>同批</b>软删。
     *
     * @param mappers         调用方事务内的 Mapper 视图
     * @param accountId       账户 ID
     * @param deletedAt       软删时间（删除画像时必须等于画像本体的 {@code deleted_at}）
     * @param cleanupDeadline 清理期限（删除画像时必须等于画像本体的 {@code cleanup_deadline}）
     * @param at              本次操作时间（UTC；写 {@code updated_at}）
     */
    static void markDeleted(ProfileMappers mappers, long accountId, LocalDateTime deletedAt,
                            LocalDateTime cleanupDeadline, LocalDateTime at) {
        mappers.habit().markDeletedByAccount(accountId, deletedAt, cleanupDeadline, at);
        mappers.factor().markDeletedByAccount(accountId, deletedAt, cleanupDeadline, at);
    }
}