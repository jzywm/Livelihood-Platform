package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.common.idgen.IdGenerator;
import com.msz.cred.application.port.AccPort;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.AuditStatus;
import com.msz.cred.domain.model.CertType;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.service.CertificatePolicy;
import com.msz.cred.domain.service.MaskingPolicy;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantSubmitResult;
import com.msz.cred.pojo.dto.MerchantOnboardRequest;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.repository.MerchantDao;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * CRED-01 商户入驻与证照核验建档（{@code POST /cred/merchant}）。
 *
 * <p><b>闸门顺序（与 spec/契约逐条对应）</b></p>
 * <ol>
 *   <li>契约 {@code required} 五项缺失 → 1001（不落库）；</li>
 *   <li>实名未完成（{@code AccPort} 的 {@code state != VERIFIED}，含 {@code UNKNOWN}）→ 3001
 *       （design D11；ACC 真实接口未定档，本变更只有 stub 与单测桩）；</li>
 *   <li>{@code license_no_hash} 命中既有行 → 3008（幂等键冲突，不新增行）；</li>
 *   <li>OCR 预审失败 → 3003（{@link MerchantOcrPrecheck}，不落库；AICORE 调用异常只 WARN 不阻断）；</li>
 *   <li>以上全过后一次性写 {@code merchant} + {@code merchant_archive} + {@code certificate}
 *       （原子性由 {@link MerchantDao#onboard} 的单 session 一次 commit 承载，design D3）。</li>
 * </ol>
 *
 * <p><b>商户名称的来源（DEVIATION）</b>：契约 {@code MerchantOnboardRequest} 与
 * {@code MerchantOnboardResponse} 都没有 {@code name} 字段，而 {@code merchant.name} /
 * {@code merchant_archive.name} 是 NOT NULL；设计说名称由「证照 OCR（AICORE K-01）/实名回传回填」，
 * 但这两条在 M1 都是 stub（{@code StubAicorePort} 只回任务号、{@code AccPort.RealnameProfile}
 * 只有实名状态与生日）。故本变更按最保守方式落「法人姓名的脱敏形态」（{@code 张*}），
 * <b>TODO(P-xx)</b>：待 AICORE OCR 返回真实证照字段后改为 OCR 提取的商户名称，本方法单点修改。</p>
 *
 * <p><b>{@code ocr_result} 留 NULL</b>（裁决 R-13）：任务号不是 JSON，只记日志。</p>
 */
@Service
public class MerchantOnboardService {

    private static final Logger log = LoggerFactory.getLogger(MerchantOnboardService.class);

    /** 空数组列的初始值（`er.md` §6.2：{@code punishments}/{@code inspections}/{@code anomaly_tags}）。 */
    private static final String EMPTY_JSON_ARRAY = "[]";

    private final MerchantDao merchantDao;
    private final IdGenerator idGenerator;
    private final MerchantLicenseFingerprint licenseFingerprint;
    private final AccPort accPort;
    private final MerchantOcrPrecheck ocrPrecheck;

    public MerchantOnboardService(MerchantDao merchantDao,
                                  IdGenerator idGenerator,
                                  MerchantLicenseFingerprint licenseFingerprint,
                                  AccPort accPort,
                                  MerchantOcrPrecheck ocrPrecheck) {
        this.merchantDao = merchantDao;
        this.idGenerator = idGenerator;
        this.licenseFingerprint = licenseFingerprint;
        this.accPort = accPort;
        this.ocrPrecheck = ocrPrecheck;
    }

    /**
     * 入驻建档。
     *
     * @param auth    鉴权上下文（{@code X-User-Id} 是 ACC 账户号，不是商户号）
     * @param request 入驻入参
     * @param now     业务时间（由接入层传入，便于重放与测试；落库前已具毫秒精度）
     * @return 带 {@code m_} 前缀的商户号与 {@code PENDING} 核验状态
     */
    public MerchantSubmitResult onboard(AuthContext auth, MerchantOnboardRequest request, LocalDateTime now) {
        String licenseNo = MerchantSupport.requireText(request.licenseNo(), "licenseNo");
        String licenseImageKey = MerchantSupport.requireText(request.licenseImageKey(), "licenseImageKey");
        String legalPerson = MerchantSupport.requireText(request.legalPerson(), "legalPerson");
        String scope = MerchantSupport.requireText(request.scope(), "scope");
        String category = MerchantSupport.requireText(request.category(), "category");

        long accountId = MerchantSupport.parseAccountId(auth.accountId());
        AccPort.RealnameProfile realname = accPort.realnameProfile(auth.accountId());
        if (realname == null || !realname.verified()) {
            throw new CredBusinessException(ErrorCode.REALNAME_INCOMPLETE,
                    "实名未完成，无法入驻建档（3001）");
        }

        String licenseNoHash = licenseFingerprint.fingerprint(licenseNo);
        if (merchantDao.selectByLicenseNoHash(licenseNoHash) != null) {
            throw new CredBusinessException(ErrorCode.IDEMPOTENCY_CONFLICT,
                    "同一营业执照已入驻，重复入驻被拒（3008）");
        }

        long merchantId = idGenerator.nextId();
        String ocrTaskId = ocrPrecheck.precheckLicense(merchantId, licenseImageKey);

        String maskedName = MaskingPolicy.maskName(legalPerson);
        Merchant merchant = newMerchant(merchantId, accountId, maskedName, category, licenseNo,
                licenseNoHash, legalPerson, scope, now);
        MerchantArchive archive = newArchive(merchantId, maskedName, category, licenseNo, now);
        Certificate license = newLicenseCertificate(merchantId, licenseImageKey, now);

        merchantDao.onboard(merchant, archive, license);
        log.info("商户入驻受理 [merchantId={} auditStatus={} ocrTaskId={}]",
                merchantId, merchant.getAuditStatus(), ocrTaskId);
        return new MerchantSubmitResult(
                BusinessNo.MERCHANT.format(merchantId), AuditStatus.PENDING.code());
    }

    private Merchant newMerchant(long merchantId, long accountId, String name, String category,
                                 String licenseNo, String licenseNoHash, String legalPerson,
                                 String scope, LocalDateTime now) {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(merchantId);
        merchant.setAccountId(accountId);
        merchant.setName(name);
        merchant.setCategory(category);
        // L1/L2 密文列：这里放明文，Mapper 的 typeHandler 负责 AES-256-GCM 加密（design D5）。
        merchant.setLicenseNo(licenseNo);
        merchant.setLicenseNoHash(licenseNoHash);
        merchant.setLegalPerson(legalPerson);
        merchant.setScope(scope);
        merchant.setContact(null);
        merchant.setAuditStatus(AuditStatus.PENDING.code());
        merchant.setAgeGateRestricted(false);
        merchant.setAgeGateUpdatedAt(null);
        merchant.setCreatedAt(now);
        merchant.setUpdatedAt(now);
        return merchant;
    }

    private MerchantArchive newArchive(long merchantId, String name, String category,
                                       String licenseNo, LocalDateTime now) {
        MerchantArchive archive = new MerchantArchive();
        archive.setMerchantId(merchantId);
        archive.setName(name);
        archive.setCategory(category);
        // license_json 只存脱敏证照号（R-03）；validTo 待 OCR/证照核验回填，当前为 null。
        archive.setLicenseJson(MerchantJson.licenseJson(MaskingPolicy.maskCredentialNo(licenseNo), null));
        archive.setPunishments(EMPTY_JSON_ARRAY);
        archive.setInspections(EMPTY_JSON_ARRAY);
        archive.setComplaintRate(BigDecimal.ZERO);
        archive.setReviewRate(BigDecimal.ZERO);
        archive.setCreditScore(BigDecimal.ZERO);
        archive.setAnomalyTags(EMPTY_JSON_ARRAY);
        archive.setPriceVersion(0);
        archive.setUpdatedAt(now);
        return archive;
    }

    private Certificate newLicenseCertificate(long merchantId, String licenseImageKey, LocalDateTime now) {
        Certificate license = new Certificate();
        license.setCertificateId(idGenerator.nextId());
        license.setSubjectType(SubjectType.MERCHANT.code());
        license.setSubjectId(merchantId);
        license.setCertType(CertType.LICENSE.code());
        license.setCertName(null);
        license.setFileUrl(licenseImageKey);
        // R-13：AICORE 任务号不是 JSON，不写 ocr_result（留 NULL）。
        license.setOcrResult(null);
        license.setAuditStatus(AuditStatus.PENDING.code());
        // design D9：valid_to 为空 → VALID（无到期日无从判定临期/过期）。
        license.setCertStatus(CertificatePolicy.statusOf(null, now.toLocalDate()).code());
        license.setValidTo(null);
        license.setCreatedAt(now);
        license.setUpdatedAt(now);
        return license;
    }
}