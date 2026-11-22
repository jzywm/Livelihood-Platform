package com.msz.profile.application.profile;

import com.msz.common.api.ErrorCode;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.dto.AuthUpdateRequest;
import com.msz.profile.pojo.entity.ProfileAudit;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.pojo.vo.AuthUpdateView;
import com.msz.profile.repository.ProfileAuthMapper;
import com.msz.profile.repository.ProfileDao;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * 数据源授权切换用例（任务 5.1；契约 {@code PUT /profile/auth}）。
 *
 * <p><b>六类来源与可切换子集（{@code er.md} §6.2 / {@code AuthUpdateRequest.source}）</b>：
 * 授权表按「一行一（账户 × 数据源）」记录 {@code REALNAME} / {@code RESUME} / {@code BEHAVIOR} /
 * {@code REVIEW} / {@code PURCHASE} / {@code MANUAL} 六类状态；其中 <b>只有 {@code RESUME} /
 * {@code BEHAVIOR} / {@code REVIEW} 可在此切换</b>，其余三类（实名按注册协议、购买按交易协议、
 * 主动完善为自愿自述）不在此处切换，尝试切换按契约的 {@code 400} + {@code 1003}
 * （{@code ErrorCode.PARAM_RANGE}「枚举/范围非法」）拒绝，并说明「不可在此处切换」——
 * 不新增错误码（{@code _common/openapi.yaml} 的 {@code ErrorCode} 是码值权威源）。</p>
 *
 * <p><b>幂等（{@code uk_account_source}）</b>：同一（账户 × 数据源）重复提交<b>复用原记录</b>——
 * 行数不变、{@code auth_id} 与 {@code created_at} 不变，只更新 {@code authorized} / {@code revokedAt}
 * / {@code updatedAt}；每次提交各追加一条 {@code AUTH} 审计（审计是"操作留痕"，状态幂等而留痕不合并）。
 * 已撤回后重复撤回<b>沿用首次</b>的 {@code revoked_at}，不因重复调用漂移。</p>
 *
 * <p><b>六类来源落库</b>：每次调用先把该账户缺失的来源行按 {@code er.md} §6.2 与 G3 装配口径补齐
 * （{@code REALNAME} / {@code MANUAL} 为按协议/自愿授权，{@code PURCHASE} 在 M1 未授权，
 * {@code RESUME} / {@code BEHAVIOR} / {@code REVIEW} 需用户授权），再切换本次请求的来源，
 * 从而保证「六类来源的授权状态」在库内始终齐全、可读（{@code GET /profile/me} 的 {@code sources[]}
 * 与读路径过滤都依赖这份实时授权行）。</p>
 *
 * <p><b>同事务（design D5）</b>：补齐 + 切换 + 写一条 {@code AUTH} 审计都在
 * {@link ProfileDao#inTransaction} 的同一个 session 内，一次 {@code commit}；审计写失败整体失败，
 * 不出现「授权成功但无留痕」。</p>
 *
 * <p><b>未授权字段不得进入画像</b>：撤回只改授权状态、不删历史行；读路径（
 * {@link ProfileFeedService}）按本表与 {@code profile.sources} 快照的实时授权状态过滤标签，
 * 未授权来源的字段不参与画像排序。</p>
 */
@Service
public class ProfileAuthService {

    /** 可切换授权的三类来源（契约 {@code AuthUpdateRequest.source} 的枚举）。 */
    static final List<String> SWITCHABLE_SOURCES = List.of("RESUME", "BEHAVIOR", "REVIEW");

    /** 全部六类来源（{@code er.md} §6.2 的 {@code source_type} 枚举，按契约声明顺序）。 */
    static final List<String> ALL_SOURCES =
            List.of("REALNAME", "RESUME", "BEHAVIOR", "REVIEW", "PURCHASE", "MANUAL");

    /** 无授权行时按协议 / 自愿语义视为已授权的来源（与 G3 {@code ProfileViewAssembler} 同口径）。 */
    static final Set<String> AGREEMENT_AUTHORIZED = Set.of("REALNAME", "MANUAL");

    /** 审计动作：授权变更（{@code er.md} §6.3 {@code action} 枚举）。 */
    static final String ACTION_AUTH = "AUTH";

    private final ProfileDao profileDao;

    private final ProfileAuditIdSource auditIdSource;

    public ProfileAuthService(ProfileDao profileDao, ProfileAuditIdSource auditIdSource) {
        this.profileDao = profileDao;
        this.auditIdSource = auditIdSource;
    }

    /**
     * 切换本人的某一类数据源授权（授权 / 撤回），写一条 {@code AUTH} 审计。
     *
     * @param accountId 本人账户号（由 {@code X-User-Id} 归一，越权已由接入层拒绝）
     * @param request   入参（{@code source} 六类之一且必须可切换；{@code authorized} 必填）
     * @return 契约结果 {@code {source, authorized, updatedAt}}
     * @throws ProfileBusinessException 请求体/字段缺失（1001）、来源非法或不可切换（1003）
     */
    public AuthUpdateView update(long accountId, AuthUpdateRequest request) {
        String source = requireSwitchableSource(request);
        boolean authorized = requireAuthorized(request);
        return profileDao.inTransaction(mappers -> {
            LocalDateTime now = now();
            // 六类来源落库：先把缺失的来源行按默认授权口径补齐（本次来源在下一步单独处理）
            ensureDefaultRows(mappers.auth(), accountId, source, now);
            ProfileAuth existing = mappers.auth().selectByAccountAndSource(accountId, source);
            LocalDateTime revokedAt = revokedAtOf(existing, authorized, now);
            if (existing == null) {
                mappers.auth().insert(newAuth(accountId, source, authorized, revokedAt, now));
            } else {
                // 幂等复用：只改状态与时间，不新增行、不换 auth_id / created_at
                mappers.auth().updateAuthorization(accountId, source, authorized, revokedAt, now);
            }
            mappers.audit().insert(newAudit(accountId, detailOf(source, authorized), now));
            return new AuthUpdateView(source, authorized, ProfileViewAssembler.utcText(now));
        });
    }

    /**
     * 校验来源：必填（1001）、六类之一（1003）、且属可切换三类（1003，说明不可在此处切换）。
     *
     * @throws ProfileBusinessException 缺失 1001 / 非法或不可切换 1003
     */
    private static String requireSwitchableSource(AuthUpdateRequest request) {
        if (request == null || request.source() == null || request.source().isBlank()) {
            throw new ProfileBusinessException(ErrorCode.PARAM_MISSING,
                    "请求体缺少必填字段 source（RESUME / BEHAVIOR / REVIEW）");
        }
        String source = request.source().trim().toUpperCase(Locale.ROOT);
        if (!ALL_SOURCES.contains(source)) {
            throw new ProfileBusinessException(ErrorCode.PARAM_RANGE,
                    "source 不是契约六类数据源之一：" + request.source().trim());
        }
        if (!SWITCHABLE_SOURCES.contains(source)) {
            throw new ProfileBusinessException(ErrorCode.PARAM_RANGE,
                    "数据源 " + source + " 不可在此处切换："
                            + "实名按注册协议、购买按交易协议、主动完善为自愿自述；"
                            + "本接口只切换 RESUME / BEHAVIOR / REVIEW");
        }
        return source;
    }

    /** 校验 {@code authorized} 必填（缺字段 → 1001，不静默当成撤回）。 */
    private static boolean requireAuthorized(AuthUpdateRequest request) {
        if (request == null || request.authorized() == null) {
            throw new ProfileBusinessException(ErrorCode.PARAM_MISSING,
                    "请求体缺少必填字段 authorized（true 授权 / false 撤回）");
        }
        return request.authorized();
    }

    /**
     * 补齐该账户缺失的来源行（六类覆盖）：已存在的来源不动，缺失的按默认授权口径插入。
     *
     * @param authMapper 授权 Mapper（同一事务）
     * @param accountId  本人账户号
     * @param skipSource 本次请求的来源（由调用方按 insert/update 分支处理，避免重复写）
     * @param now        当前 UTC 时刻
     */
    private void ensureDefaultRows(ProfileAuthMapper authMapper, long accountId,
                                   String skipSource, LocalDateTime now) {
        for (String source : ALL_SOURCES) {
            if (source.equals(skipSource)) {
                continue;
            }
            if (authMapper.selectByAccountAndSource(accountId, source) != null) {
                continue;
            }
            boolean authorized = AGREEMENT_AUTHORIZED.contains(source);
            authMapper.insert(newAuth(accountId, source, authorized, null, now));
        }
    }

    /**
     * 撤回时间：授权 → {@code null}（清掉历史撤回时间）；撤回 → 首次撤回时间（重复撤回不顺延）。
     */
    private static LocalDateTime revokedAtOf(ProfileAuth existing, boolean authorized, LocalDateTime now) {
        if (authorized) {
            return null;
        }
        if (existing != null && !existing.isAuthorized() && existing.getRevokedAt() != null) {
            return existing.getRevokedAt();
        }
        return now;
    }

    /** 审计明细：授权「授权行为数据」/ 撤回「撤回行为数据授权」（契约示例即此形态）。 */
    private static String detailOf(String source, boolean authorized) {
        String label = labelOf(source);
        return authorized ? "授权" + label + "数据" : "撤回" + label + "数据授权";
    }

    /** 来源的中文名（只用于审计明细，不参与判定）。 */
    private static String labelOf(String source) {
        return switch (source) {
            case "REALNAME" -> "实名";
            case "RESUME" -> "履历";
            case "BEHAVIOR" -> "行为";
            case "REVIEW" -> "评论";
            case "PURCHASE" -> "购买";
            case "MANUAL" -> "主动完善";
            default -> source;
        };
    }

    /**
     * 新的授权行载体（{@code auth_id} 用本服务唯一雪花源发号）。
     *
     * <p>{@code auth_id} 与 {@code audit_id} 共用 {@link ProfileAuditIdSource} 的<b>同一个</b>雪花实例：
     * 全服务只允许一个发号器（两个实例同 workerId 会在同毫秒发出重复 ID），因此不为 {@code auth_id}
     * 新建第二个生成器。</p>
     */
    private ProfileAuth newAuth(long accountId, String source, boolean authorized,
                                LocalDateTime revokedAt, LocalDateTime now) {
        ProfileAuth auth = new ProfileAuth();
        auth.setAuthId(auditIdSource.nextAuditId());
        auth.setAccountId(accountId);
        auth.setSourceType(source);
        auth.setAuthorized(authorized);
        auth.setRevokedAt(revokedAt);
        auth.setCreatedAt(now);
        auth.setUpdatedAt(now);
        return auth;
    }

    /** 追加一条审计（只增不改；审计失败由事务抛出，整体失败）。 */
    private ProfileAudit newAudit(long accountId, String detail, LocalDateTime at) {
        ProfileAudit audit = new ProfileAudit();
        audit.setAuditId(auditIdSource.nextAuditId());
        audit.setAccountId(accountId);
        audit.setAction(ACTION_AUTH);
        audit.setDetail(detail);
        audit.setCreatedAt(at);
        return audit;
    }

    /** 当前 UTC 时刻（{@code er.md} §6：时间列 UTC 存储）。 */
    private static LocalDateTime now() {
        return LocalDateTime.now(ZoneOffset.UTC);
    }
}