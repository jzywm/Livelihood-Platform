package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.service.MaskingPolicy;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.AgeGateResult;
import com.msz.cred.pojo.bo.CommitmentResult;
import com.msz.cred.pojo.bo.MerchantArchiveResult;
import com.msz.cred.pojo.bo.MerchantDetailResult;
import com.msz.cred.pojo.bo.MerchantLicenseInfo;
import com.msz.cred.pojo.bo.PriceListResult;
import com.msz.cred.pojo.entity.Commitment;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.pojo.entity.PriceList;
import com.msz.cred.repository.CommitmentDao;
import com.msz.cred.repository.MerchantArchiveDao;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PriceListDao;
import java.util.List;
import org.springframework.stereotype.Service;

/**
 * CRED-04 一店一档聚合（{@code GET /cred/merchants/{merchantId}}）。
 *
 * <p><b>固定四块（design D12 / 口径 P-20）</b>：{@code archive} + {@code priceList} + {@code commitment}
 * + {@code ageGate}。契约没有「本人视图」分叉字段，也没有溯源/后厨入口标识，故本接口<b>不</b>按
 * 登录身份返回不同结构、不加入口字段（入口路由由前端拼接）。</p>
 *
 * <p><b>脱敏硬口径（R-03 / design D5）</b>：聚合结果不含 {@code legal_person}、{@code license_no_hash}
 * 与任何明文证件号；证照号只以「写入快照时已脱敏」的 {@code license_json.licenseNo} 输出（缺失时回落为
 * {@code MaskingPolicy} 对 {@code merchant.license_no} 的脱敏形态）。</p>
 *
 * <p><b>不存在</b>：{@code merchant} 或 1:1 的 {@code merchant_archive} 缺失 → 3006（HTTP 404）。</p>
 */
@Service
public class MerchantArchiveQueryService {

    private final MerchantDao merchantDao;
    private final MerchantArchiveDao merchantArchiveDao;
    private final PriceListDao priceListDao;
    private final CommitmentDao commitmentDao;

    public MerchantArchiveQueryService(MerchantDao merchantDao,
                                       MerchantArchiveDao merchantArchiveDao,
                                       PriceListDao priceListDao,
                                       CommitmentDao commitmentDao) {
        this.merchantDao = merchantDao;
        this.merchantArchiveDao = merchantArchiveDao;
        this.priceListDao = priceListDao;
        this.commitmentDao = commitmentDao;
    }

    /**
     * 聚合查询。
     *
     * @param merchantId 库内商户号（已剥 {@code m_} 前缀）
     * @throws CredBusinessException 商户/档案不存在（3006 {@code OBJECT_NOT_FOUND}）
     */
    public MerchantDetailResult detail(long merchantId) {
        Merchant merchant = merchantDao.selectById(merchantId);
        if (merchant == null) {
            throw new CredBusinessException(ErrorCode.OBJECT_NOT_FOUND, "商户不存在（3006）");
        }
        MerchantArchive archive = merchantArchiveDao.selectById(merchantId);
        if (archive == null) {
            throw new CredBusinessException(ErrorCode.OBJECT_NOT_FOUND, "商户一店一档不存在（3006）");
        }
        return new MerchantDetailResult(
                toArchive(archive, merchant),
                priceList(merchantId, archive),
                commitment(merchantId),
                new AgeGateResult(merchant.isAgeGateRestricted(), merchant.getAgeGateUpdatedAt()));
    }

    private static MerchantArchiveResult toArchive(MerchantArchive archive, Merchant merchant) {
        MerchantLicenseInfo license = MerchantJson.parseLicense(archive.getLicenseJson());
        String maskedLicenseNo = license == null || license.licenseNo() == null
                ? MaskingPolicy.maskCredentialNo(merchant.getLicenseNo())
                : license.licenseNo();
        return new MerchantArchiveResult(
                BusinessNo.MERCHANT.format(archive.getMerchantId()),
                archive.getName(),
                archive.getCategory(),
                new MerchantLicenseInfo(maskedLicenseNo, license == null ? null : license.validTo()),
                MerchantJson.parseTags(archive.getPunishments()),
                MerchantJson.parseTags(archive.getInspections()),
                archive.getComplaintRate(),
                archive.getReviewRate(),
                archive.getCreditScore(),
                MerchantJson.parseTags(archive.getAnomalyTags()));
    }

    /**
     * 价目块：有版本行时取 {@code max(version)}；无版本行时按「未维护」口径回空 {@code items} +
     * {@code version=archive.price_version}（默认 0）+ 快照时间——契约把 {@code version}/{@code updatedAt}
     * 列为 required，故不返回 null 缺省（口径固定在 {@code MerchantPriceService#query}，两处一致）。
     */
    private PriceListResult priceList(long merchantId, MerchantArchive archive) {
        PriceList latest = priceListDao.selectLatest(merchantId);
        if (latest == null) {
            int version = archive.getPriceVersion() == null ? 0 : archive.getPriceVersion();
            return new PriceListResult(List.of(), version, archive.getUpdatedAt());
        }
        return new PriceListResult(
                MerchantJson.parseItems(latest.getItems()),
                latest.getVersion(),
                latest.getUpdatedAt());
    }

    /**
     * 承诺块：从未标注 → {@code null}（契约 {@code MerchantDetail.commitment} 非 required，
     * 不臆造 {@code COMMITTED}/{@code REVOKED} 之外的第三态）。
     */
    private CommitmentResult commitment(long merchantId) {
        Commitment commitment = commitmentDao.selectByMerchantId(merchantId);
        if (commitment == null) {
            return null;
        }
        return new CommitmentResult(commitment.getStatus(), commitment.getUpdatedAt());
    }
}