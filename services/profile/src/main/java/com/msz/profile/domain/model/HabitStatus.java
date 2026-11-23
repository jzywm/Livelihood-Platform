package com.msz.profile.domain.model;

/**
 * 习惯与因素结论的生命周期三态（与 {@code er.md} §6.6 / §6.7 的 {@code status} 列逐字一致）。
 *
 * <p><b>3.x 的重算只写 {@link #ACTIVE} 行</b>：已 {@link #DISABLED}（关闭个性化）与
 * {@link #DELETED}（删除画像）的行<b>不参与覆盖写、也不会被改回 {@code ACTIVE}</b>——复活语义属 4.x 的
 * 四权与联动，3.x 只保证「不复活」（R7）。</p>
 *
 * <p>纯 Java 枚举，无 Spring 依赖。</p>
 */
public enum HabitStatus {

    /** 正常生效（重算覆盖写的唯一目标态）。 */
    ACTIVE,

    /** 关闭个性化后停用（停止重算、保留上次结论）。 */
    DISABLED,

    /** 删除画像后软删（{@code deleted_at} + {@code cleanup_deadline} 由 4.x 写）。 */
    DELETED;

    /**
     * 是否为重算可以覆盖的状态。
     *
     * @param status 库内状态文本（可空；未知值按「不可覆盖」处理，绝不复活）
     * @return 仅 {@code ACTIVE} 返回 {@code true}
     */
    public static boolean overwritable(String status) {
        return ACTIVE.name().equals(status);
    }
}