package com.msz.profile.application.profile;

import com.msz.profile.application.port.MinorStatusPort;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAudit;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import com.msz.profile.pojo.vo.HabitPurgeResultView;
import com.msz.profile.pojo.vo.HabitResultView;
import com.msz.profile.repository.ProfileDao;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.springframework.stereotype.Service;

/**
 * 习惯与购买影响因素的四权用例（任务 4.1 / 4.2 / 4.3；契约
 * {@code GET|DELETE /profile/me/habits}，design D8）。
 *
 * <p><b>查看（4.1）</b>：返回 {@code habits} / {@code factors} / {@code personalized} /
 * {@code sampleSource} / {@code updatedAt}（契约 {@code HabitResult}），并写一条 {@code VIEW} 审计。
 * 可见口径：排除 {@code DELETED}、保留 {@code DISABLED}（关闭个性化后仍要返回上次结论，
 * {@code personalized=false}）。未成年人（{@link MinorStatusPort} 返回 {@code true}）返回空列表且不报错。</p>
 *
 * <p><b>清除（4.2 / R3）</b>：同一事务内把该账户 {@code profile_habit} 与 {@code profile_habit_factor}
 * 整批置 {@code DELETED} + {@code deleted_at} + {@code cleanup_deadline = now + 30 天}，并写一条
 * {@code DELETE} 审计；重复调用幂等（已 {@code DELETED} 的行不命中更新，期限不顺延），返回
 * {@code {status: PURGED, cleanupDays: 30}}。</p>
 *
 * <p><b>审计（R2）</b>：动作复用既有常量（{@link ProfileMeService#ACTION_VIEW} /
 * {@link ProfileRightsService#ACTION_DELETE}），明细按 {@code er.md} §6.3 / openapi 的定稿文案
 * 「查看习惯」「清除习惯与影响因素」；审计与状态变更<b>同一事务</b>，审计写失败整体失败
 * （不回「清除了但没留痕」的 200）。</p>
 *
 * <p><b>不做定价</b>：本用例只读权重并原样输出，不改价、不算价（spec「习惯权重只进排序不进定价」）。</p>
 *
 * <p><b>无 {@code @Transactional}</b>：本服务与仓内其余用例同口径，事务边界由
 * {@link ProfileDao#inTransaction}（同一 {@code SqlSession} 一次 {@code commit}）持有，
 * 不引 {@code mybatis-spring}。</p>
 */
@Service
public class HabitRightsService {

    /** 查看审计动作（{@code AuditItem.action} 枚举，复用 {@code GET /profile/me} 的既有常量）。 */
    static final String ACTION_VIEW = ProfileMeService.ACTION_VIEW;

    /** 清除审计动作（复用四权删除画像的既有常量；{@code er.md} §6.3「习惯查看/清除复用 VIEW/DELETE」）。 */
    static final String ACTION_DELETE = ProfileRightsService.ACTION_DELETE;

    /** {@code VIEW} 审计明细（{@code er.md} §6.3 定稿文案）。 */
    static final String DETAIL_VIEW = "查看习惯";

    /** {@code DELETE} 审计明细（openapi {@code DELETE /profile/me/habits} 定稿文案）。 */
    static final String DETAIL_PURGE = "清除习惯与影响因素";

    /** {@code HabitPurgeResult.status} 的唯一枚举值（幂等）。 */
    static final String STATUS_PURGED = "PURGED";

    /** 衍生数据清理期限（天）：{@code er.md} §6.6 / §6.7，与画像删除同口径。 */
    static final int CLEANUP_DAYS = HabitLinkage.CLEANUP_DAYS;

    private final ProfileDao profileDao;

    private final ProfileAuditIdSource auditIdSource;

    private final MinorStatusPort minorStatusPort;

    public HabitRightsService(ProfileDao profileDao, ProfileAuditIdSource auditIdSource,
                              MinorStatusPort minorStatusPort) {
        this.profileDao = profileDao;
        this.auditIdSource = auditIdSource;
        this.minorStatusPort = minorStatusPort;
    }

    /**
     * 查看本人习惯与购买影响因素（四权之查看）。
     *
     * @param accountId 本人账户号（由 {@code X-User-Id} 归一，越权已由接入层拒绝）
     * @return 契约视图 {@link HabitResultView}（无数据时两个列表为空、{@code personalized} 照实）
     */
    public HabitResultView view(long accountId) {
        return profileDao.inTransaction(mappers -> {
            LocalDateTime now = now();
            Profile profile = mappers.profile().selectByAccountId(accountId);
            // 未成年人：不建行为/购买画像（er.md §3），读路径返回空且不报错（spec「未成年人返回空」）
            boolean minor = minorStatusPort.isMinor(accountId);
            List<ProfileHabit> habits = minor
                    ? List.of() : mappers.habit().selectVisibleByAccount(accountId);
            List<ProfileHabitFactor> factors = minor
                    ? List.of() : mappers.factor().selectVisibleByAccount(accountId);
            // 先装配（证据列损坏在 5001 处失败），成功后才写 VIEW 审计——同一事务，审计失败整体失败
            HabitResultView view = HabitViewAssembler.assemble(habits, factors,
                    !minor && PersonalizationPolicy.isPersonalized(profile));
            mappers.audit().insert(newAudit(accountId, ACTION_VIEW, DETAIL_VIEW, now));
            return view;
        });
    }

    /**
     * 清除本人习惯与购买影响因素（四权之删除）。
     *
     * @param accountId 本人账户号
     * @return 契约结果 {@code {status: PURGED, cleanupDays: 30}}（幂等）
     */
    public HabitPurgeResultView purge(long accountId) {
        return profileDao.inTransaction(mappers -> {
            LocalDateTime now = now();
            // 清除是「本方发起的删除」：期限从本次操作时间起算 30 天（R3）
            LocalDateTime cleanupDeadline = now.plusDays(CLEANUP_DAYS);
            HabitLinkage.markDeleted(mappers, accountId, now, cleanupDeadline, now);
            mappers.audit().insert(newAudit(accountId, ACTION_DELETE, DETAIL_PURGE, now));
            return new HabitPurgeResultView(STATUS_PURGED, CLEANUP_DAYS);
        });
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