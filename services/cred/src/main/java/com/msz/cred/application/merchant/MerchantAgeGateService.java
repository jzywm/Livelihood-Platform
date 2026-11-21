package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.AgeGateResult;
import com.msz.cred.pojo.dto.AgeGateRequest;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.repository.MerchantDao;
import java.time.LocalDateTime;
import org.springframework.stereotype.Service;

/**
 * CRED-09 未成年人禁购标记（{@code PUT /cred/merchants/{merchantId}/age-gate}）。
 *
 * <p><b>授权</b>：仅商户本人或 {@code REGULATOR}，其余 → 2002 且不触库；商户未入驻 → 3005。</p>
 *
 * <p><b>落库</b>：{@code merchant.age_gate_restricted} + {@code merchant.age_gate_updated_at}
 * （`er.md` §6.1），由 {@code MerchantDao.updateAgeGate} 一条 UPDATE 完成并同时回填
 * {@code updated_at}；响应 {@code AgeGateResult} 回显 {@code restricted} 与标记时间。</p>
 */
@Service
public class MerchantAgeGateService {

    private final MerchantDao merchantDao;

    public MerchantAgeGateService(MerchantDao merchantDao) {
        this.merchantDao = merchantDao;
    }

    /**
     * 打/移除禁购标记。
     *
     * @param auth    鉴权上下文（本人判定 + 监管豁免）
     * @param request {@code restricted=true} 打标记 / {@code false} 移除
     * @param now     业务时间（标记时间）
     * @throws CredBusinessException 1001 / 2002 / 3005
     */
    public AgeGateResult update(AuthContext auth, long merchantId,
                                AgeGateRequest request, LocalDateTime now) {
        long accountId = MerchantSupport.parseAccountId(auth.accountId());
        Merchant merchant = merchantDao.selectById(merchantId);
        if (merchant == null) {
            throw new CredBusinessException(ErrorCode.MERCHANT_NOT_ONBOARDED, "商户未入驻（3005）");
        }
        boolean regulator = auth.role() == Role.REGULATOR;
        if (merchant.getAccountId() != accountId && !regulator) {
            throw new CredBusinessException(ErrorCode.FORBIDDEN, "仅商户本人或监管可改禁购标记（2002）");
        }
        if (request.restricted() == null) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING, "缺少必填字段：restricted");
        }
        merchantDao.updateAgeGate(merchantId, request.restricted(), now);
        return new AgeGateResult(request.restricted(), now);
    }
}