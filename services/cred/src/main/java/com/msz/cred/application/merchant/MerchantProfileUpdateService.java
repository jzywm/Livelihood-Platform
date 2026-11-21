package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.CertType;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.service.CertificatePolicy;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantUpdateResult;
import com.msz.cred.pojo.dto.MerchantUpdateRequest;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.repository.CertificateDao;
import com.msz.cred.repository.MerchantArchiveDao;
import com.msz.cred.repository.MerchantDao;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * CRED-05 商户档案维护（{@code PUT /cred/merchants/{merchantId}}）。
 *
 * <p><b>授权</b>：仅商户本人（{@code X-User-Id} == {@code merchant.account_id}），否则 2002
 * 且<b>不触库</b>（design D6：业务级越权在应用层判定）；商户不存在 → 3005。</p>
 *
 * <p><b>写入范围</b>：{@code merchant.scope}/{@code contact}（{@code contact} 是 L2 密文列，由
 * {@code EncryptedStringTypeHandler} 加密）与证照图像对象键；{@code merchant_archive} 同步
 * {@code name}/{@code category}/销警后的 {@code anomaly_tags}/留痕时间。三处写入一个
 * {@code MerchantDao.updateProfile} 事务（design D3）。</p>
 *
 * <p><b>销警口径（TODO(P-xx)）</b>：{@code er.md} §7.2 只说「异常标记随档案维护自动销警」，未定义
 * 「哪类更新修复哪类标记」；本类按最保守方式：证照图像更新时只清证照类标记
 * （{@link MerchantRules#clearCertAnomalyTags}），投诉类标记保留。定档后只改 {@code MerchantRules}。</p>
 *
 * <p><b>PERMIT 证照</b>：入驻只落 LICENSE 一行证照；{@code permitImageKey} 仅在既有 PERMIT 行上替换
 * 对象键，没有既有行时不新增（{@code CertificateDao} 只提供更新入口，写域不含 repository）。<b>TODO(P-xx)</b>
 * 由父 agent 决定是否在入驻/维护时补 PERMIT 行。</p>
 */
@Service
public class MerchantProfileUpdateService {

    private static final Logger log = LoggerFactory.getLogger(MerchantProfileUpdateService.class);

    private final MerchantDao merchantDao;
    private final MerchantArchiveDao merchantArchiveDao;
    private final CertificateDao certificateDao;
    private final MerchantOcrPrecheck ocrPrecheck;

    public MerchantProfileUpdateService(MerchantDao merchantDao,
                                        MerchantArchiveDao merchantArchiveDao,
                                        CertificateDao certificateDao,
                                        MerchantOcrPrecheck ocrPrecheck) {
        this.merchantDao = merchantDao;
        this.merchantArchiveDao = merchantArchiveDao;
        this.certificateDao = certificateDao;
        this.ocrPrecheck = ocrPrecheck;
    }

    /**
     * 档案维护。
     *
     * @param auth    鉴权上下文（账户号用于本人判定）
     * @param request 维护入参（至少一项；全空 → 1001）
     * @param now     业务时间（留痕时间）
     * @throws CredBusinessException 1001 / 2002 / 3005 / 3006 / 3003
     */
    public MerchantUpdateResult update(AuthContext auth, long merchantId,
                                       MerchantUpdateRequest request, LocalDateTime now) {
        long accountId = MerchantSupport.parseAccountId(auth.accountId());
        Merchant merchant = merchantDao.selectById(merchantId);
        if (merchant == null) {
            throw new CredBusinessException(ErrorCode.MERCHANT_NOT_ONBOARDED, "商户未入驻（3005）");
        }
        if (merchant.getAccountId() != accountId) {
            throw new CredBusinessException(ErrorCode.FORBIDDEN, "仅商户本人可维护档案（2002）");
        }

        String licenseImageKey = MerchantSupport.optionalText(request.licenseImageKey());
        String permitImageKey = MerchantSupport.optionalText(request.permitImageKey());
        String scope = request.scope();
        String contact = request.contact();
        if (licenseImageKey == null && permitImageKey == null
                && scope == null && (contact == null || contact.isBlank())) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING,
                    "至少提交一个更新项（licenseImageKey/permitImageKey/scope/contact）");
        }

        merchant.setScope(scope == null ? merchant.getScope() : scope.trim());
        if (contact != null) {
            merchant.setContact(contact.trim());
        }
        merchant.setUpdatedAt(now);

        MerchantArchive archive = merchantArchiveDao.selectById(merchantId);
        if (archive == null) {
            throw new CredBusinessException(ErrorCode.OBJECT_NOT_FOUND, "商户一店一档不存在（3006）");
        }
        List<String> anomalyTags = MerchantJson.parseTags(archive.getAnomalyTags());
        if (licenseImageKey != null || permitImageKey != null) {
            anomalyTags = MerchantRules.clearCertAnomalyTags(anomalyTags);
        }
        archive.setAnomalyTags(MerchantJson.tagsJson(anomalyTags));
        archive.setUpdatedAt(now);

        List<Certificate> certificates = updateCertificates(
                merchantId, licenseImageKey, permitImageKey, now);

        merchantDao.updateProfile(merchant, archive, certificates);
        return new MerchantUpdateResult(BusinessNo.MERCHANT.format(merchantId), now);
    }

    private List<Certificate> updateCertificates(long merchantId, String licenseImageKey,
                                                 String permitImageKey, LocalDateTime now) {
        if (licenseImageKey == null && permitImageKey == null) {
            return List.of();
        }
        List<Certificate> existing = certificateDao.selectBySubject(
                SubjectType.MERCHANT.code(), merchantId);
        List<Certificate> updated = new ArrayList<>(2);
        if (licenseImageKey != null) {
            // 与入驻同一预审口径：图像不可解析/无预审结论 → 3003（不落库）。
            ocrPrecheck.precheckLicense(merchantId, licenseImageKey);
            Certificate license = find(existing, CertType.LICENSE);
            if (license == null) {
                log.warn("档案维护未找到 LICENSE 证照行，跳过证照更新 [merchantId={}]", merchantId);
            } else {
                license.setFileUrl(licenseImageKey);
                license.setCertStatus(CertificatePolicy.statusOf(license.getValidTo(), now.toLocalDate()).code());
                license.setUpdatedAt(now);
                updated.add(license);
            }
        }
        if (permitImageKey != null) {
            Certificate permit = find(existing, CertType.PERMIT);
            if (permit == null) {
                log.warn("档案维护未找到 PERMIT 证照行，跳过许可证更新 [merchantId={}]", merchantId);
            } else {
                permit.setFileUrl(permitImageKey);
                permit.setCertStatus(CertificatePolicy.statusOf(permit.getValidTo(), now.toLocalDate()).code());
                permit.setUpdatedAt(now);
                updated.add(permit);
            }
        }
        return updated;
    }

    private static Certificate find(List<Certificate> certificates, CertType certType) {
        for (Certificate certificate : certificates) {
            if (certType.code().equals(certificate.getCertType())) {
                return certificate;
            }
        }
        return null;
    }
}