package com.msz.profile.application.profile;

import com.msz.profile.pojo.entity.Profile;

/**
 * 个性化开关的统一判据（{@code er.md} §6.1 {@code auth_status} / §6.6 习惯状态机）。
 *
 * <p><b>唯一实现点</b>：习惯四权读路径（{@code GET /profile/me/habits} 的 {@code personalized}）与
 * 重算候选过滤（关闭个性化后跳过重算，任务 4.3 / R4）必须用同一判据，否则会出现「读说已关闭、
 * 任务还在重算」或相反的不一致。</p>
 *
 * <p><b>无画像行 = 默认开启</b>：{@code profile} 行由四权操作按需建档，列默认
 * {@code auth_status=ENABLED} / {@code status=ACTIVE}（{@code er.md} §6.1）；没有行意味着用户从未关闭过
 * 个性化，与 {@code GET /profile/me} 在无画像时返回 {@code authStatus=ENABLED} 的口径一致。</p>
 *
 * <p>纯 Java 静态判定：不查库、无状态、无 Spring 依赖。</p>
 */
final class PersonalizationPolicy {

    /** {@code profile.auth_status} 的开启值。 */
    static final String AUTH_ENABLED = "ENABLED";

    /** {@code profile.status} 的正常值（仅 {@code ACTIVE} 参与个性化）。 */
    static final String STATUS_ACTIVE = "ACTIVE";

    private PersonalizationPolicy() {
    }

    /**
     * 该画像当前是否处于「个性化生效」状态。
     *
     * @param profile 画像行（{@code null} = 尚未建档，按列默认视为生效）
     * @return {@code status=ACTIVE} 且 {@code auth_status=ENABLED} 时 {@code true}
     */
    static boolean isPersonalized(Profile profile) {
        if (profile == null) {
            return true;
        }
        // 列默认值兜底：库内 NOT NULL，替身/历史数据可能为 null，按默认 ENABLED/ACTIVE 处理
        boolean enabled = profile.getAuthStatus() == null
                || AUTH_ENABLED.equals(profile.getAuthStatus());
        boolean active = profile.getStatus() == null || STATUS_ACTIVE.equals(profile.getStatus());
        return enabled && active;
    }
}