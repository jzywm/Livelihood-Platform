package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.model.CertStatus;
import com.msz.cred.domain.service.CertificatePolicy;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantAuditItemResult;
import com.msz.cred.pojo.bo.MerchantAuditPageResult;
import com.msz.cred.pojo.bo.MerchantLicenseInfo;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.repository.MerchantArchiveDao;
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
 * <p><b>数据来源（`er.md` §7.2 接口映射）</b>：列表项全部取自一店一档快照
 * {@code merchant_archive}（{@code name/category/credit_score/anomaly_tags/updated_at} +
 * {@code license_json.validTo}）；{@code industry} 同义复用 {@code category}；{@code certStatus}
 * 按 design D9 由营业执照有效期 {@code valid_to} 推导（{@link CertificatePolicy}，30 天常量），
 * 不额外查 {@code certificate} 表（避免 N+1，且契约要求的是「公示快照的证照状态」）。</p>
 *
 * <p><b>certStatus 筛选的已知缺口（TODO(P-xx)）</b>：{@code certStatus} 不是表列，仓库层没有下推
 * 条件（{@code MerchantArchiveDao} 只有 category/keyword/minScore 三个下推条件，本组写域不含
 * {@code repository}），故带 {@code certStatus} 时按 {@link #CERT_STATUS_SCAN_LIMIT} 行窗口读取后在
 * 应用层过滤与计数。窗口外的匹配行会漏计——定档方案二选一：① 由父 agent 授权在
 * {@code MerchantArchiveMapper} 增加带 {@code valid_to} 条件的审计分页查询（推荐）；
 * ② 接受当前窗口口径并登记上限。不带 {@code certStatus} 时走原生分页，无此限制。</p>
 *
 * <p><b>越界页码口径</b>：offset 一律用 {@code long} 换算；原生分页下当 offset 超出 DAO 入参
 * {@code int} 可表示范围时<b>不查分页查询</b>、直接返回空页（{@code total} 仍取同条件 count）；
 * {@code certStatus} 分支的窗口切片同样用 {@code long} 计算后再夹到扫描结果长度。理由：{@code page}
 * 已被接入层归一为 ≥1，越界只意味着「翻过了数据末尾」，空页与真实空页同义；若用 {@code int} 计算会溢出成
 * 负 offset，变成 {@code LIMIT 100 OFFSET -200} 的 SQL 语法错（HTTP 500）或负下标越界。</p>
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

    public MerchantAuditService(MerchantArchiveDao merchantArchiveDao) {
        this.merchantArchiveDao = merchantArchiveDao;
    }

    /**
     * 监管核验列表分页查询。
     *
     * @param industry     行业筛选（空白 = 不过滤；同义复用 {@code category}）
     * @param certStatus   证照状态筛选（空白 = 不过滤；非法枚举值 → 1003）
     * @param keyword      商户名/编号关键词（空白 = 不过滤；{@code LIKE} 元字符由应用层转义）
     * @param page         已归一的页码
     * @param pageSize     已归一的每页条数（≤100）
     * @param today        证照状态判定基准日（由接入层传入，便于重放与测试）
     */
    public MerchantAuditPageResult audit(String industry, String certStatus, String keyword,
                                         int page, int pageSize, LocalDate today) {
        CertStatus statusFilter = parseCertStatus(certStatus);
        String categoryFilter = MerchantSupport.optionalText(industry);
        String pattern = MerchantSupport.likePattern(keyword);
        // design D10 / R-15：归一与夹紧只在接入层 CredRequests 完成，本层原样使用。
        List<MerchantAuditItemResult> items;
        long total;
        if (statusFilter == null) {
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
                archive.getUpdatedAt());
    }
}