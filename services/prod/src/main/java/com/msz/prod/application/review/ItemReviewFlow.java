package com.msz.prod.application.review;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.item.ItemIdText;
import com.msz.prod.application.port.ItemEvidencePort;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.domain.ItemStatus;
import com.msz.prod.domain.ItemStatusMachine;
import com.msz.prod.domain.ReviewAction;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.ItemReviewOutcome;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.time.Instant;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 审核动作用例（{@code POST /prod/items/{itemId}/review}，契约 {@code ReviewResult}）。
 *
 * <p><b>通过</b>：{@code REVIEWING → LISTED}，回填 {@code reviewed_at} / {@code reviewed_by}（脱敏），
 * 留痕 1 条。<b>驳回</b>：{@code REVIEWING → DRAFT}（退回草稿，可修改后重新提交），
 * 驳回理由写入 {@code delist_reason}（复用该列，<b>不新增第六个枚举值</b>），
 * 同时回填 {@code reviewed_at} / {@code reviewed_by}（审核动作同样留痕），并留痕 1 条。</p>
 *
 * <p><b>越权（{@code 2002}）的判定面</b>：</p>
 * <ul>
 *   <li>审核是平台侧动作，角色 fail-closed：{@code X-User-Role} <b>必须</b>是
 *       {@code OPERATOR} / {@code REGULATOR}；头缺失、空值或其它取值一律拒绝（不得
 *       「无角色信息就放行」——那是失败放行）；</li>
 *   <li>供应商账号不得审核（含自己的商品）：{@link SupplierBindingResolver#resolve(long)}
 *       命中绑定 → 拒绝。</li>
 * </ul>
 *
 * <p><b>留痕与一致性</b>：业务行更新后、提交前追加存证（{@link ItemEvidencePort}）；
 * 存证失败即不提交，避免「有行无痕」。</p>
 */
@Service
public class ItemReviewFlow {

    /** 平台侧审核角色（网关 {@code X-User-Role} 取值，与 ACC/CRED 角色码表一致）。 */
    public static final Set<String> REVIEWER_ROLES = Set.of("OPERATOR", "REGULATOR");

    /** 驳回理由列宽（{@code item.delist_reason varchar(255)}）。 */
    public static final int MAX_REASON_LENGTH = 255;

    private final SqlSessionFactory sessionFactory;

    private final SupplierBindingResolver ownershipResolver;

    private final ItemEvidencePort evidencePort;

    /**
     * @param sessionFactory    6 表共享的 MyBatis 工厂
     * @param ownershipResolver 归属解析链（用于「供应商账号不得审核」判定）
     * @param evidencePort      留痕端口（生产实现为 {@code infrastructure/evidence/ItemEvidenceAdapter}）
     */
    public ItemReviewFlow(SqlSessionFactory sessionFactory,
                          SupplierBindingResolver ownershipResolver,
                          ItemEvidencePort evidencePort) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
        this.ownershipResolver = Objects.requireNonNull(ownershipResolver, "ownershipResolver");
        this.evidencePort = Objects.requireNonNull(evidencePort, "evidencePort");
    }

    /**
     * 执行审核动作。
     *
     * @param accountId    ACC 账户号（审核人身份来源）
     * @param reviewerRole 网关注入的 {@code X-User-Role}（必须显式声明 OPERATOR/REGULATOR）
     * @param rawItemId    路径参数（{@code item_<雪花>}）
     * @param rawAction    {@code APPROVE} / {@code REJECT}
     * @param reason       驳回理由（{@code REJECT} 时必填、1~255 字）
     * @return 审核结果（目标状态、回填时间、脱敏审核人、驳回理由）
     * @throws ProdBusinessException 2002 越权 / 1002 参数 / 3006 不存在 / 3007 状态不允许
     */
    public ItemReviewOutcome review(long accountId, String reviewerRole, String rawItemId,
                                    String rawAction, String reason) {
        requirePlatformReviewer(accountId, reviewerRole);
        long itemId = ItemIdText.parse(rawItemId);
        ReviewAction action = ReviewAction.parse(rawAction);
        String cleanedReason = action == ReviewAction.REJECT
                ? requireReason(reason)
                : null;
        Instant now = Instant.now();
        String reviewedBy = ReviewerMask.of(accountId);
        String itemIdText = ItemIdText.of(itemId);

        try (SqlSession session = sessionFactory.openSession()) {
            ItemMapper mapper = session.getMapper(ItemMapper.class);
            ItemEntity row = mapper.selectById(itemId);
            if (row == null) {
                throw new ProdBusinessException(ErrorCode.OBJECT_NOT_FOUND,
                        "商品不存在：" + rawItemId);
            }
            ItemStatus current = ItemStatus.parseStored(row.getStatus());
            ItemStatus target = ItemStatusMachine.transit(current, action.target());

            int affected = action == ReviewAction.APPROVE
                    ? mapper.approve(itemId, now, reviewedBy, now)
                    : mapper.reject(itemId, cleanedReason, now, reviewedBy, now);
            if (affected != 1) {
                throw new ProdBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                        "商品不在 REVIEWING，审核未生效：" + rawItemId);
            }

            // 通过 → 理由沿用库内既有值（不改写）；驳回 → 本次驳回理由
            String evidenceReason = action == ReviewAction.REJECT ? cleanedReason : row.getDelistReason();
            evidencePort.append(new ItemEvidencePort.EvidenceRecord(
                    itemIdText,
                    target.name(),
                    now,
                    reviewedBy,
                    row.getDelistedAt(),
                    evidenceReason), now);
            session.commit();

            return new ItemReviewOutcome(itemIdText, target.name(), now, reviewedBy,
                    action == ReviewAction.REJECT ? cleanedReason : null);
        }
    }

    /**
     * 审核角色校验（fail-closed）：平台侧角色必须显式声明，且账号不得是供应商。
     *
     * <p>{@code X-User-Role} 缺失/空值/不在 {@link #REVIEWER_ROLES} 内 → {@code 403 + 2002}；
     * 角色合法但账户命中 {@code supplier_binding}（供应商账号不得自审/审他人）→
     * {@code 403 + 2002}。审核是监管动作，角色缺失不能默认放行。</p>
     */
    private void requirePlatformReviewer(long accountId, String reviewerRole) {
        String role = reviewerRole == null ? "" : reviewerRole.trim().toUpperCase(Locale.ROOT);
        if (!REVIEWER_ROLES.contains(role)) {
            throw new ProdBusinessException(ErrorCode.FORBIDDEN,
                    "越权：审核需要平台角色（OPERATOR/REGULATOR），实际角色="
                            + (reviewerRole == null ? "<缺失>" : reviewerRole));
        }
        if (ownershipResolver.resolve(accountId).isPresent()) {
            throw new ProdBusinessException(ErrorCode.FORBIDDEN,
                    "越权：供应商账号不得执行审核动作");
        }
    }

    /** 驳回理由：缺失/空白或超过 255 字 → {@code 1002}。 */
    static String requireReason(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT,
                    "action=REJECT 时 reason 必填");
        }
        if (value.length() > MAX_REASON_LENGTH) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT,
                    "reason 超过 " + MAX_REASON_LENGTH + " 字（实际 " + value.length() + "）");
        }
        return value;
    }
}