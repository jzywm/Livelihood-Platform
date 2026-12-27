package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantPageResult;
import com.msz.cred.pojo.bo.MerchantArchivePageRow;
import com.msz.cred.pojo.bo.MerchantSummaryResult;
import com.msz.cred.repository.MerchantArchiveDao;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.stereotype.Service;

/**
 * CRED-02 找好店列表（{@code GET /cred/merchants}）。
 *
 * <p><b>实现范围（design D12 / 口径 P-18）</b>：只实现契约已有的
 * {@code page/pageSize/category/keyword/minScore} 筛选与「按信用分降序」排序；<b>不实现</b>
 * 商品卡、位置（经纬度/区域）与 {@code sort} 自定义排序——这些字段在契约里不存在，补字段等于改
 * 「接口唯一可手改源」（{@code openapi.yaml} 只读）。调用方不得以「缺字段」判定 CRED 未实现。</p>
 *
 * <p><b>稳定排序</b>：排序完全下推给 {@code MerchantArchiveMapper.selectPage}
 * （{@code ORDER BY credit_score DESC, merchant_id ASC}），应用层不重排、不二次过滤，
 * 因此同一筛选条件下翻页不重不漏（{@code merchant_id} 是主键，构成全序）。</p>
 *
 * <p><b>分页归一（design D10 / R-15）</b>：{@code page}/{@code pageSize} 的最终取值只由接入层
 * {@code controller/support/CredRequests#normalizePage}（内部即公共层 {@code PageResult} 构造器）决定，
 * 本层原样下推：不出现 {@code PageResult}、不做任何本地 min/max 或二次夹紧。</p>
 *
 * <p><b>越界页码口径</b>：offset 一律用 {@code long} 计算；当 offset 超出 DAO 入参 {@code int} 可表示范围时
 * <b>不查分页查询</b>、直接返回空页（{@code total} 仍取同条件 count）。理由：{@code page} 已被接入层归一为
 * ≥1，越界只意味着「翻过了数据末尾」，空页与真实空页同义；若强转成 {@code int} 会得到负 offset 并变成
 * {@code LIMIT 100 OFFSET -200} 的 SQL 语法错（HTTP 500）。</p>
 */
@Service
public class MerchantDirectoryService {

    /** 契约 {@code minScore} 的取值区间（openapi.yaml:106-114 {@code minimum: 0 / maximum: 100}）。 */
    private static final BigDecimal MIN_SCORE_FLOOR = BigDecimal.ZERO;
    private static final BigDecimal MIN_SCORE_CEILING = new BigDecimal("100");

    private final MerchantArchiveDao merchantArchiveDao;

    public MerchantDirectoryService(MerchantArchiveDao merchantArchiveDao) {
        this.merchantArchiveDao = merchantArchiveDao;
    }

    /**
     * 找好店分页查询。
     *
     * @param category 品类（空白 = 不过滤）
     * @param keyword  商户名关键词（空白 = 不过滤；{@code LIKE} 元字符由应用层转义）
     * @param minScore 信用分下限（空 = 不过滤；超出契约 0~100 → 1003）
     * @param page     已归一的页码
     * @param pageSize 已归一的每页条数（≤100）
     */
    public MerchantPageResult list(String category, String keyword, BigDecimal minScore,
                                   int page, int pageSize) {
        BigDecimal score = validateMinScore(minScore);
        String categoryFilter = MerchantSupport.optionalText(category);
        String pattern = MerchantSupport.likePattern(keyword);
        // design D10 / R-15：page/pageSize 的归一与夹紧只发生在接入层 CredRequests（内部即
        // PageResult 构造器），应用层原样使用，不出现 PageResult、不二次夹紧。
        // offset 用 long 计算：int 版 (page-1)*pageSize 在 page 接近 Integer.MAX_VALUE 时溢出成负数，
        // 下推即变成 LIMIT n OFFSET -x 的 SQL 语法错。
        long offset = offsetOf(page, pageSize);
        List<MerchantSummaryResult> rows = List.of();
        long total = 0L;
        if (offset <= Integer.MAX_VALUE) {
            // 分页与同条件总数一次窗口函数查询完成；仅「非首页且空页」时窗口函数无行，回退 count。
            List<MerchantArchivePageRow> pageRows = merchantArchiveDao
                    .selectPageWithTotal(categoryFilter, pattern, score, (int) offset, pageSize);
            if (!pageRows.isEmpty()) {
                total = pageRows.get(0).getTotalCount();
            } else if (offset > 0L) {
                total = merchantArchiveDao.count(categoryFilter, pattern, score);
            }
            rows = pageRows
                    .stream()
                    .map(MerchantDirectoryService::toSummary)
                    .toList();
        } else {
            total = merchantArchiveDao.count(categoryFilter, pattern, score);
        }

        return new MerchantPageResult(rows, total, page, pageSize);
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

    private static BigDecimal validateMinScore(BigDecimal minScore) {
        if (minScore == null) {
            return null;
        }
        if (minScore.compareTo(MIN_SCORE_FLOOR) < 0 || minScore.compareTo(MIN_SCORE_CEILING) > 0) {
            throw new CredBusinessException(ErrorCode.PARAM_RANGE, "minScore 超出契约区间 0~100");
        }
        return minScore;
    }

    /**
     * 一店一档快照行 → 列表项结果。
     *
     * <p>{@code name} 直接取快照（入驻/维护时已按 R-03 脱敏写入），<b>不</b>二次脱敏——二次脱敏会把
     * 已脱敏的 {@code 张*} 之外的形态改坏（如 {@code 张*饭馆} 变成 {@code 张**馆}）。</p>
     */
    private static MerchantSummaryResult toSummary(MerchantArchivePageRow archive) {
        return new MerchantSummaryResult(
                BusinessNo.MERCHANT.format(archive.getMerchantId()),
                archive.getName(),
                archive.getCategory(),
                archive.getCreditScore(),
                archive.getReviewRate(),
                archive.getComplaintRate());
    }
}
