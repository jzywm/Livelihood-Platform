package com.msz.profile.application.profile;

import com.msz.common.api.ErrorCode;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAudit;
import com.msz.profile.pojo.vo.ProfileDeleteView;
import com.msz.profile.pojo.vo.ProfileOptOutView;
import com.msz.profile.repository.ProfileDao;
import com.msz.profile.repository.ProfileMapper;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import org.springframework.stereotype.Service;

/**
 * 画像四权之「关闭个性化 / 删除画像」用例（任务 4.1 / 4.2；契约
 * {@code POST /profile/me/opt-out}、{@code DELETE /profile/me}）。
 *
 * <p><b>状态机（design D5）</b>：{@code auth_status: ENABLED ↔ DISABLED}；
 * {@code status: ACTIVE → DELETED}（软删不物理删），
 * {@code cleanup_deadline = deleted_at + 30 天}。关闭/删除都<b>不</b>动标签快照本体，降级由
 * {@link ProfileInternalService} 在读取侧按状态判空权重（R4），避免「先删数据再补降级」的不一致。</p>
 *
 * <p><b>与习惯两张表的联动（任务 4.3 / design D8）</b>：关闭个性化时习惯与因素同事务置
 * {@code DISABLED}（{@link HabitLinkage#disable}）；删除画像时同批置 {@code DELETED}，且
 * {@code deleted_at} / {@code cleanup_deadline} <b>直接复用画像本体本次写入的值</b>
 * （{@link HabitLinkage#markDeleted}）——期限与画像完全一致，不另算 30 天。</p>
 *
 * <p><b>与审计同事务（design D5）</b>：每个用例只在 {@link ProfileDao#inTransaction} 里做
 * 「状态变更 + 写一条审计」，一次 {@code commit}；审计写失败则整体失败（不回 200），不出现
 * 「关闭成功但无留痕」。存在性判断一律<b>回读</b>（Mapper 的 insert 返回行数受
 * {@code CLIENT_FOUND_ROWS} 影响，不能当判据）。</p>
 *
 * <p><b>幂等（父 agent 要求写进 DEVIATION 的选择）</b>：</p>
 * <ul>
 *   <li>{@code opt-out}：已 {@code DISABLED} 时仍返回 {@code 200 + DISABLED}，并<b>再追加</b>一条
 *       {@code OPT_OUT} 审计（审计是「操作留痕」，每次操作都记；状态幂等）；</li>
 *   <li>{@code delete}：已 {@code DELETED} 时仍返回 {@code 200}，且<b>沿用</b>首次的
 *       {@code deleted_at} / {@code cleanup_deadline}（30 天期限<b>不因重复调用被顺延</b>），
 *       同样每次追加一条 {@code DELETE} 审计。</li>
 * </ul>
 *
 * <p><b>无画像行时</b>：先按四权留痕建档（{@code ACTIVE/ENABLED} 默认行），再切状态，保证
 * 「关闭/删除」在库内可查、可审计；建档后回读确认，回读不到即 5001。</p>
 */
@Service
public class ProfileRightsService {

    /** {@code profile.auth_status} 的关闭值（{@code OptOutResult.status} 的唯一枚举）。 */
    static final String AUTH_DISABLED = "DISABLED";

    /** {@code profile.auth_status} 的开启值（建档默认）。 */
    static final String AUTH_ENABLED = "ENABLED";

    /** {@code profile.status} 的已删除值（{@code ProfileDeleteResult.status}）。 */
    static final String STATUS_DELETED = "DELETED";

    /** {@code profile.status} 的正常值（建档默认）。 */
    static final String STATUS_ACTIVE = "ACTIVE";

    /** 审计动作：关闭个性化（{@code er.md} §6.3 {@code action} 枚举）。 */
    static final String ACTION_OPT_OUT = "OPT_OUT";

    /** 审计动作：删除画像。 */
    static final String ACTION_DELETE = "DELETE";

    /** {@code OPT_OUT} 审计明细（契约未定义文案，取操作的中文说明）。 */
    static final String DETAIL_OPT_OUT = "关闭个性化";

    /** {@code DELETE} 审计明细（同上）。 */
    static final String DETAIL_DELETE = "删除画像";

    /** 衍生数据清理期限（天）：{@code er.md} §6.1 / openapi {@code cleanupDays=30}。 */
    static final int CLEANUP_DAYS = 30;

    private final ProfileDao profileDao;

    private final ProfileAuditIdSource auditIdSource;

    public ProfileRightsService(ProfileDao profileDao, ProfileAuditIdSource auditIdSource) {
        this.profileDao = profileDao;
        this.auditIdSource = auditIdSource;
    }

    /**
     * 关闭个性化（四权之关闭，{@code POST /profile/me/opt-out}）：{@code auth_status} 切
     * {@code DISABLED}，停止行为采集与权重重算，并写一条 {@code OPT_OUT} 审计。
     *
     * @param accountId 本人账户号（由 {@code X-User-Id} 归一，越权已由接入层拒绝）
     * @return 契约结果 {@code {status: DISABLED}}
     * @throws ProfileBusinessException 建档后回读不到（5001）
     */
    public ProfileOptOutView optOut(long accountId) {
        return profileDao.inTransaction(mappers -> {
            LocalDateTime now = now();
            ensureProfileRow(mappers.profile(), accountId, now);
            mappers.profile().updateAuthStatus(accountId, AUTH_DISABLED, now);
            // 习惯联动（任务 4.3 / R4）：关闭个性化即停用习惯与因素（停止重算、保留上次结论），
            // 与画像开关、审计同一事务、同一时间戳（design D8；er.md §6.6 / §6.7 状态机）。
            HabitLinkage.disable(mappers, accountId, now);
            mappers.audit().insert(newAudit(accountId, ACTION_OPT_OUT, DETAIL_OPT_OUT, now));
            return new ProfileOptOutView(AUTH_DISABLED);
        });
    }

    /**
     * 删除画像（四权之删除，{@code DELETE /profile/me}）：软删 {@code status=DELETED}、写
     * {@code deleted_at} 与 {@code cleanup_deadline=deleted_at+30 天}，并写一条 {@code DELETE} 审计。
     *
     * @param accountId 本人账户号
     * @return 契约结果 {@code {status: DELETED, cleanupDays: 30}} + 附加的 {@code cleanupDeadline}
     * @throws ProfileBusinessException 建档后回读不到（5001）
     */
    public ProfileDeleteView delete(long accountId) {
        return profileDao.inTransaction(mappers -> {
            LocalDateTime now = now();
            Profile current = ensureProfileRow(mappers.profile(), accountId, now);
            boolean alreadyDeleted = STATUS_DELETED.equals(current.getStatus());
            // 幂等：已删除时沿用首次的删除时间与期限，不因重复调用顺延 30 天
            LocalDateTime deletedAt = alreadyDeleted && current.getDeletedAt() != null
                    ? current.getDeletedAt() : now;
            LocalDateTime cleanupDeadline = alreadyDeleted && current.getCleanupDeadline() != null
                    ? current.getCleanupDeadline() : deletedAt.plusDays(CLEANUP_DAYS);
            mappers.profile().softDelete(accountId, deletedAt, cleanupDeadline, now);
            // 习惯联动（任务 4.3 / R6）：习惯与因素同批置 DELETED，且 cleanup_deadline 与画像本体
            // **完全一致**（同一事务、同一时间戳来源，不另算 30 天）；重复删除沿用首次期限。
            HabitLinkage.markDeleted(mappers, accountId, deletedAt, cleanupDeadline, now);
            mappers.audit().insert(newAudit(accountId, ACTION_DELETE, DETAIL_DELETE, now));
            return new ProfileDeleteView(STATUS_DELETED, CLEANUP_DAYS,
                    ProfileViewAssembler.utcText(cleanupDeadline));
        });
    }

    /**
     * 保证画像行存在并返回当前行：无行时先按默认状态建档，再<b>回读</b>确认
     * （{@code insert} 返回值受 {@code CLIENT_FOUND_ROWS} 影响，不能当判据）。
     */
    private static Profile ensureProfileRow(ProfileMapper mapper, long accountId, LocalDateTime now) {
        Profile current = mapper.selectByAccountId(accountId);
        if (current != null) {
            return current;
        }
        mapper.insert(newProfile(accountId, now));
        Profile created = mapper.selectByAccountId(accountId);
        if (created == null) {
            throw new ProfileBusinessException(ErrorCode.DB_ERROR, "画像建档失败：插入后回读不存在");
        }
        return created;
    }

    /** 首次操作时的建档行：标签 / 来源快照留空，四权状态取列默认值。 */
    private static Profile newProfile(long accountId, LocalDateTime now) {
        Profile profile = new Profile();
        profile.setAccountId(accountId);
        profile.setAuthStatus(AUTH_ENABLED);
        profile.setStatus(STATUS_ACTIVE);
        profile.setCreatedAt(now);
        profile.setUpdatedAt(now);
        return profile;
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
}