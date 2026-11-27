package com.msz.prod.application.market;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.support.CreditScores;
import com.msz.prod.application.support.ItemPaging;
import com.msz.prod.application.support.JsonColumnValues;
import com.msz.prod.application.support.PageWindows;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierNames;
import com.msz.prod.pojo.bo.MarketItemSummary;
import com.msz.prod.pojo.bo.MarketSearchResult;
import com.msz.prod.pojo.dto.MarketSearchCriteria;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;

/**
 * 选品广场检索用例（{@code GET /prod/items}，契约 {@code MarketPage}）。
 *
 * <p><b>筛选</b>：只取 {@code status=LISTED}；{@code category} 精确匹配、{@code creditMin}
 * 按 CRED 信用分下限、{@code priceMin}/{@code priceMax} 按 {@link BigDecimal} 比较
 * （{@code decimal(18,2)}，<b>不按字符串字典序</b>、不转 {@code double}）、{@code keyword}
 * 按商品名包含（大小写不敏感）。</p>
 *
 * <p><b>{@code traceFull} 的取舍</b>：C-09 裁剪后 {@code traceComplete} 恒 {@code false}
 * （design D6 第 1 条），故契约语义「仅溯源完整」在 {@code traceFull=true} 时只能返回空页；
 * 本用例在入口直接返回空结果并记 INFO 日志（不查库、不调 CRED），<b>不按 {@code traceComplete}
 * 过滤</b>常规列表（否则列表恒空）。契约没有「提示」字段，说明写在本 Javadoc 与日志里。</p>
 *
 * <p><b>排序非竞价</b>（P-01）：只按白名单维度单键排序（CREDIT 信用分 / TRACE 溯源完整度 /
 * PRICE 价格 / PRAISE 好评率），同值按 {@code itemId} 升序稳定；价格永远不参与 CREDIT 等维度的
 * 加权，也不存在广告位。{@code TRACE}（恒 false）与 {@code PRAISE}（CRED 端口无好评率）同值，
 * 等价于按 {@code itemId} 稳定排序。缺省排序为新→旧（{@code createdAt}）。</p>
 *
 * <p><b>数据访问取舍</b>：组 6 的写域不含 {@code repository/**}，无法新增带筛选/排序的检索 SQL；
 * 本用例用既有 {@code ItemMapper.selectByStatus} 分页扫描全部在售行后在应用层完成筛选、排序与
 * 分页（见 {@link ItemPaging}）。这是本组的已知交付取舍，检索下推 SQL 需由后续允许改
 * {@code repository/} 的变更补齐。</p>
 */
@Service
public class MarketSearchQuery {

    private static final Logger log = LoggerFactory.getLogger(MarketSearchQuery.class);

    /** 契约 {@code sortBy} 白名单（顺序即契约枚举顺序）。 */
    public static final List<String> SORT_BY_VALUES = List.of("CREDIT", "TRACE", "PRICE", "PRAISE");

    /** 契约 {@code sortOrder} 白名单。 */
    public static final List<String> SORT_ORDER_VALUES = List.of("ASC", "DESC");

    /** 契约缺省排序方向。 */
    public static final String DEFAULT_SORT_ORDER = "DESC";

    private final SqlSessionFactory sessionFactory;

    private final CreditReadPort creditReadPort;

    /**
     * @param sessionFactory  6 表共享的 MyBatis 工厂（由 {@code config/ShardingConfiguration} 装配）
     * @param creditReadPort  CRED 只读端口（真实实现落任务 10.1；本组测试注入 {@code FakeCreditReadPort}）
     */
    public MarketSearchQuery(SqlSessionFactory sessionFactory, @Lazy CreditReadPort creditReadPort) {
        this.sessionFactory = sessionFactory;
        this.creditReadPort = creditReadPort;
    }

    /**
     * 执行选品检索。
     *
     * @param criteria 查询条件（允许 {@code null} 字段；{@code page}/{@code pageSize} 由本用例夹紧）
     * @return 过滤后的分页结果（价格仍为 {@link BigDecimal}，字符串化在视图映射层）
     * @throws ReadFailureException 排序/状态白名单越界（1003）、价格不是合法小数（1002）、
     *                             价格区间下界大于上界（1003）、信用分下限越界（1003）
     */
    public MarketSearchResult search(MarketSearchCriteria criteria) {
        MarketSearchCriteria query = criteria == null
                ? new MarketSearchCriteria(null, null, null, null, null, null, null, null, null, null,
                        null, null, null)
                : criteria;

        String sortBy = normalizeSortBy(query.sortBy());
        String sortOrder = normalizeSortOrder(query.sortOrder());
        BigDecimal priceMin = parsePrice(query.priceMin(), "priceMin");
        BigDecimal priceMax = parsePrice(query.priceMax(), "priceMax");
        if (priceMin != null && priceMax != null && priceMin.compareTo(priceMax) > 0) {
            throw ReadFailureException.paramRange("priceMin 不得大于 priceMax");
        }
        double creditMin = normalizeCreditMin(query.creditMin());

        int page = PageWindows.page(query.page());
        int pageSize = PageWindows.pageSize(query.pageSize());

        if (Boolean.TRUE.equals(query.traceFull())) {
            log.info("traceFull=true 但 C-09 裁剪后 traceComplete 恒 false，按契约「仅溯源完整」返回空页");
            return new MarketSearchResult(List.of(), 0L, page, pageSize);
        }

        List<ItemEntity> rows;
        try (SqlSession session = sessionFactory.openSession()) {
            rows = ItemPaging.allListed(session.getMapper(ItemMapper.class));
        }

        Map<String, Double> creditCache = new HashMap<>();
        List<MarketItemSummary> matched = new ArrayList<>();
        for (ItemEntity row : rows) {
            String supplierId = trimToEmpty(row.getSupplierId());
            double creditScore = creditCache.computeIfAbsent(supplierId,
                    id -> CreditScores.scoreOf(creditReadPort.findCreditProfile(id)));
            if (!matches(row, creditScore, query.category(), creditMin, priceMin, priceMax, query.keyword())) {
                continue;
            }
            matched.add(toSummary(row, supplierId, creditScore));
        }

        matched.sort(comparatorFor(sortBy, sortOrder));
        long total = matched.size();
        int offset = PageWindows.offset(page, pageSize);
        List<MarketItemSummary> pageItems = offset >= matched.size()
                ? List.of()
                : List.copyOf(matched.subList(offset, Math.min(offset + pageSize, matched.size())));
        return new MarketSearchResult(pageItems, total, page, pageSize);
    }

    private static boolean matches(ItemEntity row, double creditScore, String category, double creditMin,
                                   BigDecimal priceMin, BigDecimal priceMax, String keyword) {
        if (category != null && !category.isBlank()
                && !category.trim().equals(row.getCategory())) {
            return false;
        }
        if (creditMin > 0 && creditScore < creditMin) {
            return false;
        }
        BigDecimal price = row.getPrice();
        if (priceMin != null && (price == null || price.compareTo(priceMin) < 0)) {
            return false;
        }
        if (priceMax != null && (price == null || price.compareTo(priceMax) > 0)) {
            return false;
        }
        if (keyword != null && !keyword.isBlank()) {
            String name = row.getName() == null ? "" : row.getName();
            if (!name.toLowerCase(Locale.ROOT).contains(keyword.trim().toLowerCase(Locale.ROOT))) {
                return false;
            }
        }
        return true;
    }

    private static MarketItemSummary toSummary(ItemEntity row, String supplierId, double creditScore) {
        return new MarketItemSummary(
                itemIdOf(row.getItemId()),
                row.getName(),
                row.getCategory(),
                row.getPrice(),
                row.getUnit(),
                supplierId,
                SupplierNames.masked(supplierId),
                creditScore,
                JsonColumnValues.imageKeys(row.getImageKeys()),
                row.getCreatedAt());
    }

    private static String itemIdOf(long itemId) {
        return "item_" + itemId;
    }

    private static Comparator<MarketItemSummary> comparatorFor(String sortBy, String sortOrder) {
        Comparator<MarketItemSummary> base;
        if ("CREDIT".equals(sortBy)) {
            base = Comparator.comparingDouble(MarketItemSummary::creditScore);
        } else if ("PRICE".equals(sortBy)) {
            base = Comparator.comparing(MarketItemSummary::price,
                    Comparator.nullsLast(Comparator.naturalOrder()));
        } else if ("TRACE".equals(sortBy) || "PRAISE".equals(sortBy)) {
            // 两者都无可用差异数据：TRACE 恒 false；PRAISE 无好评率数据源（CRED 端口不提供）。
            base = (left, right) -> 0;
        } else {
            base = Comparator.comparing(MarketItemSummary::createdAt,
                    Comparator.nullsLast(Comparator.naturalOrder()));
        }
        Comparator<MarketItemSummary> tieById = Comparator.comparing(MarketItemSummary::itemId,
                Comparator.nullsLast(Comparator.naturalOrder()));
        return "DESC".equals(sortOrder) ? base.reversed().thenComparing(tieById) : base.thenComparing(tieById);
    }

    private static String normalizeSortBy(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String value = raw.trim();
        if (!SORT_BY_VALUES.contains(value)) {
            throw ReadFailureException.paramRange("sortBy 只接受 " + SORT_BY_VALUES + "，实际=" + raw);
        }
        return value;
    }

    private static String normalizeSortOrder(String raw) {
        if (raw == null || raw.isBlank()) {
            return DEFAULT_SORT_ORDER;
        }
        String value = raw.trim();
        if (!SORT_ORDER_VALUES.contains(value)) {
            throw ReadFailureException.paramRange("sortOrder 只接受 " + SORT_ORDER_VALUES + "，实际=" + raw);
        }
        return value;
    }

    private static double normalizeCreditMin(Double raw) {
        if (raw == null) {
            return 0.0d;
        }
        if (raw.isNaN() || raw < 0.0d || raw > 100.0d) {
            throw ReadFailureException.paramRange("creditMin 必须在 0~100");
        }
        return raw;
    }

    private static BigDecimal parsePrice(String raw, String label) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return new BigDecimal(raw.trim());
        } catch (NumberFormatException e) {
            throw new ReadFailureException(ErrorCode.PARAM_FORMAT, label + " 不是合法小数：" + raw);
        }
    }

    private static String trimToEmpty(String value) {
        return value == null ? "" : value.trim();
    }
}