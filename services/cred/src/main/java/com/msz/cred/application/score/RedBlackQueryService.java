package com.msz.cred.application.score;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.model.ListType;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.RedBlackPageSummary;
import com.msz.cred.pojo.bo.RedBlackPageRow;
import com.msz.cred.pojo.bo.RedBlackSummary;
import com.msz.cred.repository.RedBlackDao;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * 红黑榜公示查询用例（CRED-14：{@code GET /cred/redblack}）。
 *
 * <p><b>筛选</b>：{@code type}（主体类型）/ {@code listType}（红/黑榜）/ {@code category}（品类）三者可任意
 * 组合，空值表示不过滤；取值大小写不敏感（{@link SubjectType#from} / {@link ListType#from}），
 * 非法枚举值 → <b>1002</b>（参数格式，不新增码）。</p>
 *
 * <p><b>分页</b>：{@code page}/{@code pageSize} 已由接入层经公共 {@code PageResult} 构造器归一
 * （{@code pageSize} 上限 100，design D10），本类只把页码换算成 offset，<b>不</b>二次夹紧或改写。</p>
 *
 * <p><b>越界页码口径</b>：offset 一律用 {@code long} 换算；当 offset 超出 DAO 入参 {@code int} 可表示范围时
 * <b>不查分页查询</b>、直接返回空页（{@code total} 仍取同条件 count）。理由：{@code page} 已被接入层归一为
 * ≥1，越界只意味着「翻过了数据末尾」，空页与真实空页同义；若用 {@code int} 计算会溢出成负 offset，
 * 变成 {@code LIMIT 100 OFFSET -200} 的 SQL 语法错（HTTP 500）。</p>
 *
 * <p><b>口径 P-19 / P-14（design D12）</b>：不返回排队/分流字段（契约与 er.md 都没有这些列）；
 * 不接受时间窗参数（{@code from}/{@code to} 不在契约 parameters 中，接入层也不声明、不读取）。</p>
 */
public class RedBlackQueryService {

    private final RedBlackDao redBlackDao;

    public RedBlackQueryService(RedBlackDao redBlackDao) {
        this.redBlackDao = Objects.requireNonNull(redBlackDao, "redBlackDao");
    }

    /**
     * 分页查询红黑榜。
     *
     * @param type     主体类型筛选（可空）
     * @param listType 红/黑榜筛选（可空）
     * @param category 品类筛选（可空）
     * @param page     归一后页码（≥1）
     * @param pageSize 归一后每页条数（1~100）
     * @return 扁平分页结果
     * @throws CredBusinessException {@code type} / {@code listType} 取值非法（1002）
     */
    public RedBlackPageSummary page(String type, String listType, String category,
                                    int page, int pageSize) {
        String subjectType = normalizeSubjectType(type);
        String normalizedListType = normalizeListType(listType);
        String normalizedCategory = normalizeCategory(category);
        // offset 用 long 计算：int 版 (page-1)*pageSize 在 page 接近 Integer.MAX_VALUE 时溢出成负数，
        // 下推即变成 LIMIT n OFFSET -x 的 SQL 语法错。
        long offset = offsetOf(page, pageSize);

        List<RedBlackPageRow> rows = List.of();
        long total = 0L;
        if (offset <= Integer.MAX_VALUE) {
            // 分页与同条件总数一次窗口函数查询完成；仅「非首页且空页」时窗口函数无行，回退 count。
            rows = redBlackDao.selectPageWithTotal(
                    subjectType, normalizedListType, normalizedCategory, (int) offset, pageSize);
            if (!rows.isEmpty()) {
                total = rows.get(0).getTotalCount();
            } else if (offset > 0L) {
                total = redBlackDao.count(subjectType, normalizedListType, normalizedCategory);
            }
        } else {
            total = redBlackDao.count(subjectType, normalizedListType, normalizedCategory);
        }

        List<RedBlackSummary> items = new ArrayList<>(rows.size());
        for (RedBlackPageRow row : rows) {
            items.add(toSummary(row));
        }
        return new RedBlackPageSummary(List.copyOf(items), total, page, pageSize);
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

    private static String normalizeSubjectType(String type) {
        if (type == null || type.isBlank()) {
            return null;
        }
        return SubjectType.from(type)
                .orElseThrow(() -> new CredBusinessException(ErrorCode.PARAM_FORMAT,
                        "主体类型筛选值非法（期望 MERCHANT/PERSON/SUPPLIER）：" + type))
                .code();
    }

    private static String normalizeListType(String listType) {
        if (listType == null || listType.isBlank()) {
            return null;
        }
        return ListType.from(listType)
                .orElseThrow(() -> new CredBusinessException(ErrorCode.PARAM_FORMAT,
                        "榜单类型筛选值非法（期望 RED/BLACK）：" + listType))
                .code();
    }

    private static String normalizeCategory(String category) {
        return category == null || category.isBlank() ? null : category.trim();
    }

    private static RedBlackSummary toSummary(RedBlackPageRow row) {
        SubjectType type = SubjectType.from(row.getSubjectType()).orElse(null);
        return new RedBlackSummary(
                ScoreSubjects.format(type, row.getSubjectId()),
                row.getName(),
                row.getSubjectType(),
                row.getScore(),
                row.getListType(),
                row.getReason(),
                ScoreTimes.isoInstant(row.getUpdatedAt()));
    }
}
