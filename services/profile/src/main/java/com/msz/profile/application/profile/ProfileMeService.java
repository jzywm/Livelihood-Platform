package com.msz.profile.application.profile;

import com.msz.common.api.ErrorCode;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.dto.ProfileUpdateRequest;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAudit;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.pojo.vo.ProfileMeView;
import com.msz.profile.pojo.vo.ProfileUpdateView;
import com.msz.profile.repository.ProfileDao;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Service;

/**
 * 画像查看与主动完善用例（任务 3.1 / 3.2 / 3.3；契约 {@code GET|PUT /profile/me}）。
 *
 * <p><b>事务口径（design D5「审计与状态变更同事务写入」）</b>：两个用例都只在
 * {@link ProfileDao#inTransaction} 里做读写——</p>
 * <ul>
 *   <li>{@code GET}：同一 session 内「读 {@code profile} + 读 {@code profile_auth} + 写一条
 *       {@code VIEW} 审计」，一次 {@code commit}；<b>审计写失败则整体失败</b>（不回 200），
 *       不出现「看过了但没留痕」；</li>
 *   <li>{@code PUT}：同一 session 内「必要时建档 + 更新三列 +（可选）切换个性化开关 + 写一条审计」，
 *       一次 {@code commit}；任一步失败都不落半成品。</li>
 * </ul>
 *
 * <p><b>存在性判断一律回读</b>：{@code ProfileMapper.insert} 是幂等插入，返回行数受 Connector/J
 * {@code CLIENT_FOUND_ROWS} 影响、不能当判据（G2 已在 Mapper / Dao 的 Javadoc 写明），因此建档后
 * 必须再 {@code selectByAccountId} 确认。</p>
 *
 * <p><b>只写三列 + 可选开关列</b>：{@code interests} / {@code occupation} / {@code city}
 * （{@code er.md} §6.1 主动完善字段）；{@code personalized} 显式提交时再写 {@code auth_status}
 * （{@code ENABLED} ↔ {@code DISABLED}，spec「关闭或重新开启个性化」），并<b>联动习惯状态</b>
 * （任务 4.3 / R4：关闭 → 习惯与因素 {@code DISABLED}；重新开启 → 恢复 {@code ACTIVE}，
 * 见 {@link HabitLinkage}，与开关、审计同一事务）。更新语句同时整列写回
 * {@code tags}，所以这里必须把既有标签快照原样带回，否则一次主动完善会把标签清空。</p>
 *
 * <p><b>时间</b>：{@code updated_at} / 审计 {@code created_at} 一律取 UTC（{@code er.md} §6
 * 「时间 datetime(3)、UTC 存储」）。</p>
 */
@Service
public class ProfileMeService {

    /** 审计动作：查看（{@code AuditItem.action} 枚举，只增不改）。 */
    static final String ACTION_VIEW = "VIEW";

    /** 审计动作：修改（主动完善 / 重新开启个性化）。 */
    static final String ACTION_UPDATE = "UPDATE";

    /** 审计动作：关闭个性化（与 {@link ProfileRightsService} 的 opt-out 同口径）。 */
    static final String ACTION_OPT_OUT = ProfileRightsService.ACTION_OPT_OUT;

    /** {@code UPDATE} 审计明细（契约未定义文案，取「操作类型的中文说明」，见交付的 NEEDS）。 */
    static final String DETAIL_UPDATE = "修改主动完善信息";

    /** 重新开启个性化的 {@code UPDATE} 审计明细（区别于内容修改，便于审计追溯开关轨迹）。 */
    static final String DETAIL_REENABLE = "重新开启个性化";

    /** 关闭个性化的 {@code OPT_OUT} 审计明细（与 opt-out 端点同一文案）。 */
    static final String DETAIL_OPT_OUT = ProfileRightsService.DETAIL_OPT_OUT;

    /** {@code VIEW} 审计明细（同上）。 */
    static final String DETAIL_VIEW = "查看画像";

    /** {@code ProfileUpdateResult.status} 的唯一枚举值。 */
    static final String STATUS_UPDATED = "UPDATED";

    /** {@code profile.auth_status} 的开启值（{@code personalized=true} → 重新开启个性化）。 */
    static final String AUTH_ENABLED = "ENABLED";

    /** {@code profile.auth_status} 的关闭值（{@code personalized=false} → 关闭个性化）。 */
    static final String AUTH_DISABLED = "DISABLED";

    /** 主动完善文本字段的契约上限（{@code openapi.yaml} {@code maxLength: 50}）。 */
    static final int MAX_TEXT_LENGTH = 50;

    private final ProfileDao profileDao;

    private final ProfileAuditIdSource auditIdSource;

    public ProfileMeService(ProfileDao profileDao, ProfileAuditIdSource auditIdSource) {
        this.profileDao = profileDao;
        this.auditIdSource = auditIdSource;
    }

    /**
     * 查看本人画像（四权之查看）：读标签 / 六类来源 / 开关 / 自述 / 更新时间，并写 {@code VIEW} 审计。
     *
     * @param accountId 本人账户号（由 {@code X-User-Id} 归一，越权已由接入层拒绝）
     * @return 脱敏后的画像视图
     */
    public ProfileMeView view(long accountId) {
        return profileDao.inTransaction(mappers -> {
            Profile profile = mappers.profile().selectByAccountId(accountId);
            List<ProfileAuth> auths = mappers.auth().selectByAccountId(accountId);
            // 先装配（列损坏在 5001 处失败），成功后才写 VIEW 审计——两者仍同一事务，
            // 审计写失败同样整体失败（design D5）。
            ProfileMeView view = ProfileViewAssembler.assemble(profile, auths);
            mappers.audit().insert(newAudit(accountId, ACTION_VIEW, DETAIL_VIEW, now()));
            return view;
        });
    }

    /**
     * 主动完善本人画像 + 可选开关个性化（四权之修改）：写兴趣 / 职业 / 城市与
     * {@code auth_status}，写入后按语义写一条审计。
     *
     * <p><b>个性化开关（spec「关闭或重新开启个性化」）</b>：请求体可选 {@code personalized}——
     * {@code false} → {@code auth_status=DISABLED} 并写 {@code OPT_OUT} 审计；{@code true} →
     * {@code auth_status=ENABLED} 并写 {@code UPDATE} 审计（{@code DETAIL_REENABLE}）；缺省不改状态
     * （保持既有行为）。开关与三项自述可同时提交，全部在同一事务内生效。</p>
     *
     * @param accountId 本人账户号
     * @param request   入参（三项自述与 {@code personalized} 均可选；全部缺省视为参数缺失）
     * @return 契约结果 {@code {status: UPDATED, updatedAt}}
     * @throws ProfileBusinessException 全部字段缺省（1001）、自述超长（1003）、画像列损坏（5001）
     */
    public ProfileUpdateView update(long accountId, ProfileUpdateRequest request) {
        NormalizedUpdate normalized = normalize(request);
        return profileDao.inTransaction(mappers -> {
            LocalDateTime now = now();
            Profile current = mappers.profile().selectByAccountId(accountId);
            if (current == null) {
                mappers.profile().insert(newProfile(accountId, now));
                // 存在性只认回读（insert 行数受 CLIENT_FOUND_ROWS 影响）
                current = mappers.profile().selectByAccountId(accountId);
                if (current == null) {
                    throw new ProfileBusinessException(ErrorCode.DB_ERROR,
                            "画像建档失败：插入后回读不存在");
                }
            }
            if (normalized.hasContent()) {
                mappers.profile().updateProfile(merged(accountId, current, normalized, now));
            }
            if (normalized.personalized() != null) {
                mappers.profile().updateAuthStatus(accountId,
                        normalized.personalized() ? AUTH_ENABLED : AUTH_DISABLED, now);
                // 习惯联动（任务 4.3 / R4）：关闭 → 习惯与因素 DISABLED（停止重算、保留上次结论）；
                // 重新开启 → DISABLED 恢复 ACTIVE（er.md §3 状态机 ACTIVE ↔ DISABLED，DELETED 不复活）。
                // 与画像开关、审计同一事务、同一时间戳。
                if (normalized.personalized()) {
                    HabitLinkage.enable(mappers, accountId, now);
                } else {
                    HabitLinkage.disable(mappers, accountId, now);
                }
            }
            mappers.audit().insert(newAudit(accountId, auditAction(normalized),
                    auditDetail(normalized), now));
            return new ProfileUpdateView(STATUS_UPDATED, ProfileViewAssembler.utcText(now));
        });
    }

    /** 入参归一与校验：空白视为未提供，数组元素去空白并丢空项；{@code personalized} 可空。 */
    private static NormalizedUpdate normalize(ProfileUpdateRequest request) {
        if (request == null) {
            throw new ProfileBusinessException(ErrorCode.PARAM_MISSING,
                    "请求体缺失：需要 interests / occupation / city / personalized 任一项");
        }
        List<String> interests = null;
        if (request.interests() != null) {
            List<String> cleaned = new ArrayList<>(request.interests().size());
            for (String interest : request.interests()) {
                if (interest == null || interest.isBlank()) {
                    continue;
                }
                cleaned.add(interest.trim());
            }
            interests = List.copyOf(cleaned);
        }
        String occupation = requireWithinLimit(request.occupation(), "occupation");
        String city = requireWithinLimit(request.city(), "city");
        if (interests == null && occupation == null && city == null
                && request.personalized() == null) {
            throw new ProfileBusinessException(ErrorCode.PARAM_MISSING,
                    "请求体未提供有效字段：需要 interests / occupation / city / personalized 任一项");
        }
        return new NormalizedUpdate(interests, occupation, city, request.personalized());
    }

    /** 自述文本：空白 = 未提供；超过契约 {@code maxLength} → 1003。 */
    private static String requireWithinLimit(String raw, String field) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String text = raw.trim();
        if (text.length() > MAX_TEXT_LENGTH) {
            throw new ProfileBusinessException(ErrorCode.PARAM_RANGE,
                    field + " 超过契约上限 " + MAX_TEXT_LENGTH + " 字符");
        }
        return text;
    }

    /** 组装更新载荷：只带「更新语句会写的列」，未提供的自述沿用原值，标签快照原样带回。 */
    private static Profile merged(long accountId, Profile current,
                                  NormalizedUpdate update, LocalDateTime now) {
        Profile merged = new Profile();
        merged.setAccountId(accountId);
        merged.setTags(current.getTags());
        merged.setInterests(update.interests() != null
                ? ProfileJson.interestsJson(update.interests()) : current.getInterests());
        merged.setOccupation(update.occupation() != null
                ? update.occupation() : current.getOccupation());
        merged.setCity(update.city() != null ? update.city() : current.getCity());
        merged.setUpdatedAt(now);
        return merged;
    }

    /** 首次主动完善时的建档行：标签 / 来源快照留空，四权状态取列默认值。 */
    private static Profile newProfile(long accountId, LocalDateTime now) {
        Profile profile = new Profile();
        profile.setAccountId(accountId);
        profile.setAuthStatus(AUTH_ENABLED);
        profile.setStatus("ACTIVE");
        profile.setCreatedAt(now);
        profile.setUpdatedAt(now);
        return profile;
    }

    /** 本次请求的审计动作：关闭个性化 → {@code OPT_OUT}，其余（含重新开启）→ {@code UPDATE}。 */
    private static String auditAction(NormalizedUpdate update) {
        return Boolean.FALSE.equals(update.personalized()) ? ACTION_OPT_OUT : ACTION_UPDATE;
    }

    /** 本次请求的审计明细（开关轨迹与内容修改可区分）。 */
    private static String auditDetail(NormalizedUpdate update) {
        if (Boolean.FALSE.equals(update.personalized())) {
            return DETAIL_OPT_OUT;
        }
        if (Boolean.TRUE.equals(update.personalized())) {
            return DETAIL_REENABLE;
        }
        return DETAIL_UPDATE;
    }

    /** 追加一条审计（只增不改；审计失败由事务抛出，整体失败）。 */
    private ProfileAudit newAudit(long accountId, String action, String detail, LocalDateTime at) {
        ProfileAudit audit = new ProfileAudit();
        audit.setAuditId(auditIdSource.nextAuditId());
        audit.setAccountId(accountId);
        audit.setAction(action);
        audit.setDetail(detail);
        audit.setCreatedAt(at);
        return audit;
    }

    /** 当前 UTC 时刻（{@code er.md} §6：时间列 UTC 存储）。 */
    private static LocalDateTime now() {
        return LocalDateTime.now(ZoneOffset.UTC);
    }

    /**
     * 归一后的主动完善入参。
     *
     * @param interests    兴趣列表（{@code null} = 不修改；空列表 = 清空）
     * @param occupation   职业（{@code null} = 不修改）
     * @param city         城市（{@code null} = 不修改）
     * @param personalized 个性化开关（{@code null} = 不修改；{@code true/false} = 开启/关闭）
     */
    private record NormalizedUpdate(List<String> interests, String occupation, String city,
                                    Boolean personalized) {

        /** 是否带自述修改（决定是否需要 {@code updateProfile}）。 */
        boolean hasContent() {
            return interests != null || occupation != null || city != null;
        }
    }
}