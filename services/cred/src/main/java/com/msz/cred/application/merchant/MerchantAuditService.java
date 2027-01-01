package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.model.AuditStatus;
import com.msz.cred.domain.model.CertStatus;
import com.msz.cred.domain.service.CertificatePolicy;
import com.msz.cred.domain.service.MaskingPolicy;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantAuditItemResult;
import com.msz.cred.pojo.bo.MerchantAuditPageResult;
import com.msz.cred.pojo.bo.MerchantLicenseInfo;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.repository.MerchantArchiveDao;
import com.msz.cred.repository.MerchantDao;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Service;

/**
 * CRED-03 监管全量档案核验列表（{@code GET /cred/merchants/audit}）。
 *
 * <p><b>权限</b>：仅 {@code REGULATOR}（否则 2002）——由接入层 {@code CredRequests.requireRegulator}
 * 判定（design D6：业务级越权在应用/接入层抛 2002），本类不重复判权。</p>
 *
 * <p><b>两条数据源路径（design D2）</b>：</p>
 * <ul>
 *   <li>{@code auditStatus} 缺省：保持既有 {@code merchant_archive} 路径与投影不变（{@code certStatus}
 *       按 {@code license_json.validTo} 推导，{@code certStatus} 筛选走内存窗口扫描）；</li>
 *   <li>{@code auditStatus} 有值（PENDING/APPROVED/REJECTED）：按 3.1 新增的
 *       {@code merchant} 分页查询（{@code WHERE audit_status = ? ORDER BY created_at ASC, merchant_id ASC}）
 *       取行，{@code license_no}/{@code legal_person} 解密后经 {@link MaskingPolicy} 输出脱敏值，
 *       {@code submittedAt} 取 {@code merchant.created_at}；契约其余必填投影字段（{@code certStatus}/
 *       {@code creditScore}/{@code anomalyTags}/{@code updatedAt}）沿用该商户的一店一档快照补齐，
 *       两条路径共用一个投影 record，前端不感知数据源差异。核验状态与证照有效性是两个域
 *       （design D3），互不映射。</li>
 * </ul>
 *
 * <p><b>{@code auditStatus} 枚举口径</b>：{@code merchant.audit_status} 仅 PENDING/APPROVED/REJECTED
 * 三值；{@code EXPIRED} 只属 {@code certificate.audit_status}，传入按非法枚举值处理 → 1003。</p>
 *
 * <p><b>certStatus 筛选的已知缺口（TODO(P-xx)）</b>：{@code certStatus} 不是表列，仓库层没有下推
 * 条件（{@code MerchantArchiveDao} 只有 category/keyword/minScore 三个下推条件，本组写域不含
 * {@code repository}），故带 {@code certStatus} 时按 {@link #CERT_STATUS_SCAN_LIMIT} 行窗口读取后在
 * 应用层过滤与计数。窗口外的匹配行会漏计。</p>
 *
 * <p><b>越界页码口径</b>：offset 一律用 {@code long} 换算；原生分页下当 offset 超出 DAO 入参
 * {@code int} 可表示范围时<b>不查分页查询</b>、直接返回空页（{@code total} 仍取同条件 count）；
 * {@code certStatus} 分支的窗口切片同样用 {@code long} 计算后再夹到扫描结果长度。</p>
 */
@Service
public class MerchantAuditService {

    /**
     * 带 {@code certStatus} 筛选时的扫描窗口（行数）。
     *
     * <p>TODO(P-xx)：仓库层缺条件下推时的保守上限（避免全表载入内存）；定档后删除本常量。</p>
     */
    static final int CERT_STATUS_SCAN_LIMIT = 1000;

    private final MerchantArchiveDao merchantArchiveDao;
    private final MerchantDao merchantDao;

    public MerchantAuditService(MerchantArchiveDao merchantArchiveDao, MerchantDao merchantDao) {
        this.merchantArchiveDao = merchantArchiveDao;
        this.merchantDao = merchantDao;
    }

    /**
     * 监管核验列表分页查询。
     *
     * @param industry     行业筛选（空白 = 不过滤；同义复用 {@code category}）
     * @param certStatus   证照状态筛选（空白 = 不过滤；非法枚举值 → 1003）
     * @param auditStatus  核验状态筛选（空白 = 走既有 {@code merchant_archive} 路径；非法值或
     *                     {@code EXPIRED} → 1003）
     * @param keyword      商户名/编号关键词（空白 = 不过滤；{@code LIKE} 元字符由应用层转义）
     * @param page         已归一的页码
     * @param pageSize     已归一的每页条数（≤100）
     * @param today        证照状态判定基准日（由接入层传入，便于重放与测试）
     */
    public MerchantAuditPageResult audit(String industry, String certStatus, String auditStatus,
                                         String keyword, int page, int pageSize, LocalDate today) {
        AuditStatus auditStatusFilter = parseAuditStatus(auditStatus);
        CertStatus statusFilter = parseCertStatus(certStatus);
        String categoryFilter = MerchantSupport.optionalText(industry);
        String pattern = MerchantSupport.likePattern(keyword);
        // design D10 / R-15：归一与夹紧只在接入层 CredRequests 完成，本层原样使用。
        List<MerchantAuditItemResult> items;
        long total;
        if (auditStatusFilter != null) {
            // 3.1 新增路径：按核验状态分页（offset 用 long 换算，越界不查分页查询）。
            long offset = offsetOf(page, pageSize);
            if (offset <= Integer.MAX_VALUE) {
                items = merchantDao
                        .selectByAuditStatus(auditStatusFilter.code(), (int) offset, pageSize)
                        .stream()
                        .map(row -> toItem(row, today))
                        .toList();
            } else {
                items = List.of();
            }
            total = merchantDao.countByAuditStatus(auditStatusFilter.code());
        } else if (statusFilter == null) {
            // offset 用 long 计算：int 版 (page-1)*pageSize 在 page 接近 Integer.MAX_VALUE 时溢出成负数。
            long offset = offsetOf(page, pageSize);
            if (offset <= Integer.MAX_VALUE) {
                items = merchantArchiveDao.selectPage(categoryFilter, pattern, null,
                                (int) offset, pageSize)
                        .stream()
                        .map(row -> toItem(row, today))
                        .toList();
            } else {
                items = List.of();
            }
            total = merchantArchiveDao.count(categoryFilter, pattern, null);
        } else {
            List<MerchantAuditItemResult> matched = new ArrayList<>();
            for (MerchantArchive row : merchantArchiveDao
                    .selectPage(categoryFilter, pattern, null, 0, CERT_STATUS_SCAN_LIMIT)) {
                MerchantAuditItemResult item = toItem(row, today);
                if (statusFilter.code().equals(item.certStatus())) {
                    matched.add(item);
                }
            }
            total = matched.size();
            items = slice(matched, page, pageSize);
        }

        return new MerchantAuditPageResult(items, total, page, pageSize);
    }

    private static List<MerchantAuditItemResult> slice(List<MerchantAuditItemResult> matched,
                                                       int page, int pageSize) {
        // 窗口切片同样用 long 换算：page=Integer.MAX_VALUE 时 int 版会溢出成负下标。
        long offset = offsetOf(page, pageSize);
        int from = (int) Math.min(offset, matched.size());
        int to = (int) Math.min(offset + pageSize, matched.size());
        return List.copyOf(matched.subList(from, to));
    }

    /**
     * 分页 offset：一律用 {@code long} 计算，避免 {@code (page-1)*pageSize} 的 {@code int} 溢出。
     *
     * <p>{@code page}/{@code pageSize} 已由接入层归一（{@code page >= 1}、{@code pageSize >= 1}）；
     * 这里的 {@code max} 只防御直调方传入的非正页码，不改变归一后的取值。</p>
     */
    private static long offsetOf(int page, int pageSize) {
        return Math.max((long) page - 1L, 0L) * (long) pageSize;
    }

    private static CertStatus parseCertStatus(String raw) {
        String text = MerchantSupport.optionalText(raw);
        if (text == null) {
            return null;
        }
        return CertStatus.from(text).orElseThrow(() -> new CredBusinessException(
                ErrorCode.PARAM_RANGE, "certStatus 不是合法枚举值：" + text));
    }

    private static AuditStatus parseAuditStatus(String raw) {
        String text = MerchantSupport.optionalText(raw);
        if (text == null) {
            return null;
        }
        AuditStatus parsed = AuditStatus.from(text).orElse(null);
        if (parsed == null || parsed == AuditStatus.EXPIRED) {
            // merchant.audit_status 仅 PENDING/APPROVED/REJECTED；EXPIRED 只属 certificate 列。
            throw new CredBusinessException(
                    ErrorCode.PARAM_RANGE, "auditStatus 不是合法枚举值：" + text);
        }
        return parsed;
    }

    private static MerchantAuditItemResult toItem(MerchantArchive archive, LocalDate today) {
        MerchantLicenseInfo license = MerchantJson.parseLicense(archive.getLicenseJson());
        CertStatus certStatus = CertificatePolicy.statusOf(
                license == null ? null : license.validTo(), today);
        return new MerchantAuditItemResult(
                BusinessNo.MERCHANT.format(archive.getMerchantId()),
                archive.getName(),
                archive.getCategory(),
                certStatus.code(),
                archive.getCreditScore(),
                MerchantJson.parseTags(archive.getAnomalyTags()),
                archive.getUpdatedAt(),
                null,
                null,
                null,
                null);
    }

    /**
     * {@code auditStatus} 路径的投影：四字段取 {@code merchant} 行（执照号/法人经脱敏），
     * 其余契约必填字段取该商户的一店一档快照；快照缺失时按保守值回落（不臆造信用分）。
     */
    private MerchantAuditItemResult toItem(Merchant merchant, LocalDate today) {
        MerchantArchive archive = merchantArchiveDao.selectById(merchant.getMerchantId());
        MerchantLicenseInfo license = archive == null
                ? null : MerchantJson.parseLicense(archive.getLicenseJson());
        CertStatus certStatus = CertificatePolicy.statusOf(
                license == null ? null : license.validTo(), today);
        return new MerchantAuditItemResult(
                BusinessNo.MERCHANT.format(merchant.getMerchantId()),
                merchant.getName(),
                merchant.getCategory(),
                certStatus.code(),
                archive == null ? null : archive.getCreditScore(),
                archive == null ? List.of() : MerchantJson.parseTags(archive.getAnomalyTags()),
                archive == null ? merchant.getUpdatedAt() : archive.getUpdatedAt(),
                merchant.getAuditStatus(),
                MaskingPolicy.maskCredentialNo(merchant.getLicenseNo()),
                MaskingPolicy.maskName(merchant.getLegalPerson()),
                merchant.getCreatedAt());
    }
}
