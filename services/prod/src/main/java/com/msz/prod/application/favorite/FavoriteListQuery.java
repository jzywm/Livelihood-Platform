package com.msz.prod.application.favorite;

import com.msz.prod.application.support.PageWindows;
import com.msz.prod.pojo.bo.FavoritePage;
import com.msz.prod.pojo.bo.FavoriteSummary;
import com.msz.prod.pojo.entity.FavoriteEntity;
import com.msz.prod.repository.FavoriteMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 我的收藏列表用例（{@code GET /prod/favorites}，契约 {@code FavoritePage}）。
 *
 * <p><b>数据隔离（R-03）</b>：{@code account_id} 强制下推（取 {@code X-User-Id}，控制器不接收
 * 任何账户参数），响应只含本人行，他人收藏零返回。</p>
 *
 * <p><b>跨月归并</b>（design D4）：固定回看<b>当月 + 上月</b>两张热表，<b>逐表各一次单表查询</b>，
 * 在应用层按 {@code (created_at DESC, favorite_id DESC)} 归并、切页，{@code total} 为两次单表
 * {@code COUNT(*)} 之和；不生成跨月 UNION、不做跨表 JOIN/聚合。</p>
 *
 * <p><b>写后立即读</b>：{@code ProdDaoSupport} 已把 {@code LocalCacheScope} 设为
 * {@code STATEMENT} 且每次请求新开 session，收藏后立刻查列表能读到刚写入的行（{@code er.md} §5.5）。</p>
 */
@Service
public class FavoriteListQuery {

    private final SqlSessionFactory sessionFactory;

    /**
     * @param sessionFactory 6 表共享的 MyBatis 工厂
     */
    public FavoriteListQuery(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 查询本人收藏（时间窗口取当前时刻）。
     *
     * @param accountId  ACC 账户号（数据隔离下推键）
     * @param targetType 类型筛选（可空；契约枚举之外 → 1003）
     * @param page       页码（由 {@link PageWindows} 夹紧）
     * @param pageSize   每页条数（由 {@link PageWindows} 夹紧，上限 100）
     * @return 跨月归并后的分页
     */
    public FavoritePage list(long accountId, String targetType, Integer page, Integer pageSize) {
        return list(accountId, targetType, page, pageSize, Instant.now());
    }

    /**
     * 查询本人收藏（可注入时间窗口，供跨月归并测试使用）。
     *
     * @param accountId  ACC 账户号
     * @param targetType 类型筛选（可空）
     * @param page       页码
     * @param pageSize   每页条数
     * @param now        时间窗口基准（当月 + 上月的 UTC 月初）
     * @return 跨月归并后的分页
     */
    public FavoritePage list(long accountId, String targetType, Integer page, Integer pageSize,
                             Instant now) {
        String type = FavoriteRules.normalizeTypeFilter(targetType);
        int normalizedPage = PageWindows.page(page);
        int normalizedPageSize = PageWindows.pageSize(pageSize);
        int offset = PageWindows.offset(normalizedPage, normalizedPageSize);
        int fetch = fetchLimit(normalizedPage, normalizedPageSize);
        FavoriteRules.MonthWindow months = FavoriteRules.hotMonths(Objects.requireNonNull(now, "now"));

        try (SqlSession session = sessionFactory.openSession()) {
            FavoriteMapper mapper = session.getMapper(FavoriteMapper.class);
            long total = count(mapper, accountId, type, months.currentMonthStart())
                    + count(mapper, accountId, type, months.previousMonthStart());

            List<FavoriteEntity> rows = new ArrayList<>();
            rows.addAll(select(mapper, accountId, type, months.currentMonthStart(), fetch));
            rows.addAll(select(mapper, accountId, type, months.previousMonthStart(), fetch));
            rows.sort(newestFirst());

            List<FavoriteSummary> items = rows.stream()
                    .skip(Math.min(offset, rows.size()))
                    .limit(normalizedPageSize)
                    .map(FavoriteListQuery::toSummary)
                    .toList();
            return new FavoritePage(items, total, normalizedPage, normalizedPageSize);
        }
    }

    /** 每张月表取 {@code page*pageSize} 行（设计口径：上限 2×page*pageSize，合并后再切页）。 */
    private static int fetchLimit(int page, int pageSize) {
        long fetch = (long) page * pageSize;
        return fetch > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) fetch;
    }

    private static long count(FavoriteMapper mapper, long accountId, String type, Instant monthStart) {
        return type == null
                ? mapper.countByAccount(accountId, monthStart)
                : mapper.countByAccountAndType(accountId, type, monthStart);
    }

    private static List<FavoriteEntity> select(FavoriteMapper mapper, long accountId, String type,
                                               Instant monthStart, int limit) {
        return type == null
                ? mapper.selectByAccount(accountId, monthStart, limit, 0)
                : mapper.selectByAccountAndType(accountId, type, monthStart, limit, 0);
    }

    /** 契约排序：{@code created_at DESC, favorite_id DESC}（同毫秒并列也稳定）。 */
    private static Comparator<FavoriteEntity> newestFirst() {
        return Comparator
                .comparing(FavoriteEntity::getCreatedAt,
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(FavoriteEntity::getFavoriteId,
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .reversed();
    }

    private static FavoriteSummary toSummary(FavoriteEntity row) {
        return new FavoriteSummary(
                row.getFavoriteId(),
                row.getTargetType(),
                row.getTargetId(),
                row.getName(),
                row.getCreatedAt());
    }
}