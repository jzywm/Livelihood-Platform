package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.CommitmentStatus;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.CommitmentResult;
import com.msz.cred.pojo.dto.CommitmentUpdateRequest;
import com.msz.cred.pojo.entity.Commitment;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.repository.CommitmentDao;
import com.msz.cred.repository.MerchantDao;
import java.time.LocalDateTime;
import org.springframework.stereotype.Service;

/**
 * CRED-08 未成年人禁入承诺标注（{@code PUT /cred/merchants/{merchantId}/commitment}）。
 *
 * <p><b>类目闸门</b>：仅娱乐/网吧类目可标注，其余 → 3007 且不新增行；类目关键词表未定档
 * （口径 P-21 自由文本），按 {@link MerchantRules#isEntertainment} 的保守初值判定，TODO(P-xx) 待定档。</p>
 *
 * <p><b>状态机</b>：{@code COMMITTED ⇄ REVOKED}（`er.md` §6.4 / §7.4）。首次标注走 INSERT；已有行走带
 * 当前状态锁的条件 UPDATE（{@code CommitmentDao.save}），迁移未命中 → 3007。撤销必须带 {@code reason}
 * （缺失 → 1001），原因与状态同一条 UPDATE 落库留痕，不出现「状态已变、原因未留」的半更新。</p>
 *
 * <p><b>授权</b>：仅商户本人或 {@code REGULATOR}（`er.md` §7.4「仅本人/监管可改（2002）」），
 * 其余 → 2002 且不触库。</p>
 *
 * <p><b>契约边界</b>：{@code CommitmentResult} 只含 {@code status}/{@code updatedAt}，
 * 撤销原因虽落库（{@code commitment.reason}）但不进响应。</p>
 */
@Service
public class MerchantCommitmentService {

    /** M1 固定承诺类型（`er.md` §6.4 {@code commit_type}：「M1 固定『未成年人禁入』」）。 */
    static final String COMMIT_TYPE_MINOR_ENTRY = "未成年人禁入";

    private final MerchantDao merchantDao;
    private final CommitmentDao commitmentDao;

    public MerchantCommitmentService(MerchantDao merchantDao, CommitmentDao commitmentDao) {
        this.merchantDao = merchantDao;
        this.commitmentDao = commitmentDao;
    }

    /**
     * 标注或撤销禁入承诺。
     *
     * @param auth    鉴权上下文（本人判定 + 监管豁免）
     * @param request {@code commit=true} 标注 / {@code false} 撤销（必带 {@code reason}）
     * @param now     业务时间（留痕时间）
     * @throws CredBusinessException 1001 / 2002 / 3005 / 3007
     */
    public CommitmentResult update(AuthContext auth, long merchantId,
                                   CommitmentUpdateRequest request, LocalDateTime now) {
        long accountId = MerchantSupport.parseAccountId(auth.accountId());
        Merchant merchant = merchantDao.selectById(merchantId);
        if (merchant == null) {
            throw new CredBusinessException(ErrorCode.MERCHANT_NOT_ONBOARDED, "商户未入驻（3005）");
        }
        boolean regulator = auth.role() == Role.REGULATOR;
        if (merchant.getAccountId() != accountId && !regulator) {
            throw new CredBusinessException(ErrorCode.FORBIDDEN, "仅商户本人或监管可标注承诺（2002）");
        }
        if (request.commit() == null) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING, "缺少必填字段：commit");
        }
        if (!MerchantRules.isEntertainment(merchant.getCategory())) {
            throw new CredBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                    "非娱乐/网吧类目不可标注（3007）");
        }

        boolean commit = request.commit();
        String reason = commit ? null : MerchantSupport.requireText(request.reason(), "reason");
        CommitmentStatus target = commit ? CommitmentStatus.COMMITTED : CommitmentStatus.REVOKED;

        Commitment existing = commitmentDao.selectByMerchantId(merchantId);
        if (existing == null && !commit) {
            // 没有既有标注就无从撤销：状态机 COMMITTED ⇄ REVOKED 不允许凭空进入 REVOKED。
            throw new CredBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                    "无既有禁入承诺可撤销（3007）");
        }

        Commitment row = new Commitment();
        row.setMerchantId(merchantId);
        row.setCommitType(COMMIT_TYPE_MINOR_ENTRY);
        row.setStatus(target.code());
        row.setReason(reason);
        // 首次标注时间只写一次；后续迁移由 updateStatus 保留原值（SQL 不更新 committed_at）。
        row.setCommittedAt(existing == null ? now : existing.getCommittedAt());
        row.setUpdatedAt(now);

        commitmentDao.save(row, existing == null ? null : existing.getStatus());
        return new CommitmentResult(target.code(), now);
    }
}