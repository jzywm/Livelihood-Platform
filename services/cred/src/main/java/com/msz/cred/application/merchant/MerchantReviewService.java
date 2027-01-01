package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.model.AuditStatus;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantReviewResult;
import com.msz.cred.pojo.dto.MerchantReviewRequest;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.repository.MerchantDao;
import java.time.LocalDateTime;
import java.util.Locale;
import org.springframework.stereotype.Service;

/**
 * 商户核验审核（CRED-10 {@code POST /cred/merchants/{merchantId}/review}）。
 *
 * <p><b>状态机</b>：只允许 {@code PENDING → APPROVED}（{@code action=APPROVE}）或
 * {@code PENDING → REJECTED}（{@code action=REJECT}）；条件更新的期望态恒为 {@code PENDING}，
 * 并发两个请求只有一个能命中行，另一个由 {@link MerchantDao#updateAuditStatus} 的 0 行判定
 * 抛 3007（依赖数据库行锁与 {@code WHERE audit_status = 'PENDING'}，不引入应用层锁）。</p>
 *
 * <p><b>权限</b>：仅 {@code REGULATOR}（契约 403+2002「越权（非监管/审核角色）」）——由接入层
 * {@code CredRequests.requireRegulator} 判定，本类不重复判权。</p>
 *
 * <p><b>reason</b>：仅 {@code action=REJECT} 时校验非空且 ≤255 字（缺失/超长 → 1002
 * {@code PARAM_FORMAT}）；{@code merchant} 表与响应契约均无驳回理由列/字段，故 reason 只做入参校验、
 * 不落库、不回显。{@code action=APPROVE} 时忽略 reason。</p>
 *
 * <p><b>错误码顺序</b>：action/reason 入参错误（1002）→ 商户不存在（3006，{@code selectById} 为
 * null）→ 当前非 {@code PENDING}（3007，预检；并发下仍以条件更新的 0 行为准）。</p>
 */
@Service
public class MerchantReviewService {

    private static final int MAX_REASON_LENGTH = 255;

    private final MerchantDao merchantDao;

    public MerchantReviewService(MerchantDao merchantDao) {
        this.merchantDao = merchantDao;
    }

    /**
     * 执行审核状态迁移。
     *
     * @param merchantId 库内商户主键（接入层已按 {@code m_} 前缀解析）
     * @param request    审核请求（action 必填）
     * @param now        本次审核落库时间（由接入层传入，便于测试）
     * @return 迁移后的商户号 / 核验状态 / 审核时间
     * @throws CredBusinessException 1002 入参非法；3006 商户不存在；3007 状态不允许/并发状态冲突
     */
    public MerchantReviewResult review(long merchantId, MerchantReviewRequest request, LocalDateTime now) {
        String action = request == null || request.action() == null
                ? "" : request.action().trim().toUpperCase(Locale.ROOT);
        String target;
        if ("APPROVE".equals(action)) {
            target = AuditStatus.APPROVED.code();
        } else if ("REJECT".equals(action)) {
            requireReason(request.reason());
            target = AuditStatus.REJECTED.code();
        } else {
            throw new CredBusinessException(
                    ErrorCode.PARAM_FORMAT, "action 取值非法，必须是 APPROVE 或 REJECT（1002）");
        }

        Merchant merchant = merchantDao.selectById(merchantId);
        if (merchant == null) {
            throw new CredBusinessException(ErrorCode.OBJECT_NOT_FOUND, "商户不存在（3006）");
        }
        if (!AuditStatus.PENDING.code().equals(merchant.getAuditStatus())) {
            throw new CredBusinessException(
                    ErrorCode.STATUS_NOT_ALLOWED, "商户核验状态已变更，本次迁移不成立（3007）");
        }
        // 条件更新：WHERE merchant_id = ? AND audit_status = 'PENDING'；0 行由 DAO 抛 3007。
        merchantDao.updateAuditStatus(merchantId, AuditStatus.PENDING.code(), target, now);
        return new MerchantReviewResult(BusinessNo.MERCHANT.format(merchantId), target, now);
    }

    private static void requireReason(String raw) {
        String reason = raw == null ? null : raw.trim();
        if (reason == null || reason.isEmpty()) {
            throw new CredBusinessException(
                    ErrorCode.PARAM_FORMAT, "action=REJECT 时驳回理由 reason 必填（1002）");
        }
        if (reason.length() > MAX_REASON_LENGTH) {
            throw new CredBusinessException(
                    ErrorCode.PARAM_FORMAT, "驳回理由 reason 超过 255 字（1002）");
        }
    }
}
