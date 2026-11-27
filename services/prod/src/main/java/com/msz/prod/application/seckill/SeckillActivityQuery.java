package com.msz.prod.application.seckill;

import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.support.CreditScores;
import com.msz.prod.application.support.JsonColumnValues;
import com.msz.prod.application.support.PageWindows;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierNames;
import com.msz.prod.pojo.bo.MarketItemSummary;
import com.msz.prod.pojo.bo.SeckillActivityDetail;
import com.msz.prod.pojo.bo.SeckillActivityPage;
import com.msz.prod.pojo.bo.SeckillActivitySummary;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.pojo.entity.SeckillActivityEntity;
import com.msz.prod.pojo.entity.SeckillSkuEntity;
import com.msz.prod.repository.ItemMapper;
import com.msz.prod.repository.SeckillActivityMapper;
import com.msz.prod.repository.SeckillSkuMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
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
 * 秒杀会场查询用例（任务 11.2：{@code GET /prod/seckill/activities}、
 * {@code GET /prod/seckill/activities/{actId}}）。
 *
 * <p><b>列表</b>：{@code status} 缺省返回「进行中 + 预告」（{@code ENDED} 需显式指定）；排序为
 * 进行中在前、同状态按开抢时间升序（{@code er.md} §7.5 {@code idx_status_start} 的用途，P-01 非竞价）；
 * 元素是活动（不是商品）——{@code item} 字段复用 {@link MarketItemSummary}（D3）。</p>
 *
 * <p><b>库存派生（D22 两套账）</b>：{@code totalStock} = Σ{@code seckill_sku.stock}、
 * {@code remainingStock} = Σ({@code stock} - {@code sold})、{@code soldRatio} 按
 * {@link SeckillStatusDeriver#soldRatio} 算；活动表<b>没有</b>库存列，不读第二份口径。</p>
 *
 * <p><b>状态派生</b>：响应 {@code status} 由 {@code now} 与 {@code start_at}/{@code end_at} 派生，
 * 不直接透传库内 {@code status} 列（该列由 60s 校准任务用同一函数回写，两者不会出现两套口径）。
 * 筛选与排序仍走 {@code status} 列（索引 {@code idx_status_start}），因此列表在 60s 间隙内也稳定分页。</p>
 *
 * <p><b>错误</b>：活动不存在 → {@code 404 + 3006}；{@code status} 不在三值内 → {@code 400 + 1003}。
 * 活动已结束仍可查详情（{@code ENDED} 可查不可下单，下单由 {@link SeckillOrderFlow} 拦截）。</p>
 */
@Service
public class SeckillActivityQuery {

    private static final Logger log = LoggerFactory.getLogger(SeckillActivityQuery.class);

    /** 契约 {@code SeckillActivityStatus} 三值（顺序即契约枚举顺序）。 */
    public static final List<String> STATUS_VALUES = List.of(
            SeckillStatusDeriver.UPCOMING, SeckillStatusDeriver.ONGOING, SeckillStatusDeriver.ENDED);

    /** 缺省筛选：进行中 + 预告（{@code ENDED} 需显式指定）。 */
    public static final List<String> DEFAULT_STATUSES = List.of(
            SeckillStatusDeriver.ONGOING, SeckillStatusDeriver.UPCOMING);

    private final SqlSessionFactory sessionFactory;

    private final CreditReadPort creditReadPort;

    private final SeckillStockGate stockGate;

    private final SeckillClock clock;

    /**
     * @param sessionFactory  6 表共享的 MyBatis 工厂
     * @param creditReadPort  CRED 只读端口（商品卡 {@code creditScore}，无记录降级 0.0）
     * @param stockGate       Redis 闸门（详情读本账号已抢件数；读路径失败降级 0）
     * @param clock           活动状态派生用的当前时刻
     */
    public SeckillActivityQuery(SqlSessionFactory sessionFactory,
                                @Lazy CreditReadPort creditReadPort,
                                SeckillStockGate stockGate,
                                SeckillClock clock) {
        this.sessionFactory = sessionFactory;
        this.creditReadPort = creditReadPort;
        this.stockGate = stockGate;
        this.clock = clock;
    }

    /**
     * 会场列表（进行中 / 预告 / 指定状态）。
     *
     * @param status   契约 {@code SeckillActivityStatus}；{@code null}/空白取「进行中 + 预告」
     * @param page     页码（{@code null}/&lt;1 → 1）
     * @param pageSize 每页条数（{@code null}/&lt;1 → 20，&gt;100 → 100）
     * @return 分页结果（已排序、已派生库存与状态）
     * @throws ReadFailureException {@code status} 越界（{@code 1003}）
     */
    public SeckillActivityPage list(String status, Integer page, Integer pageSize) {
        List<String> statuses = resolveStatuses(status);
        int normalizedPage = PageWindows.page(page);
        int normalizedPageSize = PageWindows.pageSize(pageSize);
        int offset = PageWindows.offset(normalizedPage, normalizedPageSize);

        List<SeckillActivityEntity> rows;
        long total;
        Map<String, long[]> stockTotals;
        Map<String, ItemEntity> items;
        try (SqlSession session = sessionFactory.openSession()) {
            SeckillActivityMapper activities = session.getMapper(SeckillActivityMapper.class);
            SeckillSkuMapper skus = session.getMapper(SeckillSkuMapper.class);
            if (statuses.size() == 1) {
                total = activities.countByStatus(statuses.get(0));
                rows = offset >= total
                        ? List.of()
                        : activities.selectByStatus(statuses.get(0), normalizedPageSize, offset);
            } else {
                total = activities.countByStatuses(statuses);
                rows = offset >= total
                        ? List.of()
                        : activities.selectByStatuses(statuses, normalizedPageSize, offset);
            }
            if (rows.isEmpty()) {
                return new SeckillActivityPage(List.of(), total, normalizedPage, normalizedPageSize);
            }
            stockTotals = stockTotals(skus, rows);
            items = items(session.getMapper(ItemMapper.class), rows);
        }

        Instant now = clock.now();
        Map<String, Double> creditCache = new HashMap<>();
        List<SeckillActivitySummary> summaries = new ArrayList<>(rows.size());
        for (SeckillActivityEntity row : rows) {
            ItemEntity item = items.get(row.getActivityId());
            if (item == null) {
                log.warn("秒杀活动的商品不存在，跳过该行（活动不物理删除，需运维核对）actId={} itemId={}",
                        row.getActivityId(), row.getItemId());
                continue;
            }
            double creditScore = creditCache.computeIfAbsent(trimToEmpty(item.getSupplierId()),
                    supplierId -> CreditScores.scoreOf(creditReadPort.findCreditProfile(supplierId)));
            summaries.add(toSummary(row, item, stockTotals.get(row.getActivityId()), creditScore, now));
        }
        return new SeckillActivityPage(summaries, total, normalizedPage, normalizedPageSize);
    }

    /**
     * 活动详情（{@code serverTime} / {@code soldRatio} / {@code purchaseLimit} / {@code myPurchasedQuantity}）。
     *
     * @param accountId ACC 账户号（取 Redis 一人一单记录，未参与为 0）
     * @param rawActId  活动编号
     * @return 活动详情聚合
     * @throws ReadFailureException 活动或活动商品不存在（{@code 404 + 3006}）
     */
    public SeckillActivityDetail detail(long accountId, String rawActId) {
        String actId = trimToEmpty(rawActId);
        if (actId.isEmpty()) {
            throw ReadFailureException.notFound("actId 为空");
        }

        SeckillActivityEntity activity;
        List<SeckillSkuEntity> skuRows;
        ItemEntity item;
        try (SqlSession session = sessionFactory.openSession()) {
            activity = session.getMapper(SeckillActivityMapper.class).selectById(actId);
            if (activity == null) {
                throw ReadFailureException.notFound("秒杀活动不存在：" + actId);
            }
            skuRows = session.getMapper(SeckillSkuMapper.class).selectByActivity(actId);
            item = itemOf(session.getMapper(ItemMapper.class), activity.getItemId());
            if (item == null) {
                throw ReadFailureException.notFound("秒杀活动关联的商品不存在：actId=" + actId);
            }
        }

        Instant now = clock.now();
        double creditScore = CreditScores.scoreOf(
                creditReadPort.findCreditProfile(trimToEmpty(item.getSupplierId())));
        SeckillActivitySummary summary = toSummary(activity, item, totalsOf(skuRows), creditScore, now);
        int purchased = stockGate.purchasedQuantity(actId, accountId);
        return new SeckillActivityDetail(summary, now, purchased);
    }

    /** {@code status} 参数归一：空白取缺省双态，越界 → {@code 1003}。 */
    static List<String> resolveStatuses(String status) {
        String value = trimToEmpty(status);
        if (value.isEmpty()) {
            return DEFAULT_STATUSES;
        }
        String normalized = value.toUpperCase(Locale.ROOT);
        if (!STATUS_VALUES.contains(normalized)) {
            throw ReadFailureException.paramRange(
                    "status 只允许 " + STATUS_VALUES + "，实际=" + status);
        }
        return List.of(normalized);
    }

    private static Map<String, long[]> stockTotals(SeckillSkuMapper skus, List<SeckillActivityEntity> rows) {
        List<String> actIds = rows.stream().map(SeckillActivityEntity::getActivityId).toList();
        Map<String, long[]> totals = new LinkedHashMap<>();
        for (SeckillActivityEntity row : rows) {
            totals.put(row.getActivityId(), new long[] {0L, 0L});
        }
        for (SeckillSkuEntity sku : skus.selectByActivities(actIds)) {
            long[] total = totals.get(sku.getActivityId());
            if (total == null) {
                continue;
            }
            total[0] += sku.getStock();
            total[1] += sku.getStock() - (long) sku.getSold();
        }
        return totals;
    }

    /** 活动的商品行（{@code item_id} 存 {@code item_} 前缀串，解析失败按缺失处理）。 */
    private static Map<String, ItemEntity> items(ItemMapper itemMapper, List<SeckillActivityEntity> rows) {
        Map<String, ItemEntity> items = new HashMap<>();
        for (SeckillActivityEntity row : rows) {
            ItemEntity item = itemOf(itemMapper, row.getItemId());
            if (item != null) {
                items.put(row.getActivityId(), item);
            }
        }
        return items;
    }

    private static ItemEntity itemOf(ItemMapper itemMapper, String rawItemId) {
        String value = trimToEmpty(rawItemId);
        if (value.isEmpty()) {
            return null;
        }
        if (value.startsWith("item_")) {
            value = value.substring("item_".length());
        }
        try {
            return itemMapper.selectById(Long.parseLong(value));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static long[] totalsOf(List<SeckillSkuEntity> skuRows) {
        long total = 0L;
        long remaining = 0L;
        for (SeckillSkuEntity sku : skuRows) {
            total += sku.getStock();
            remaining += sku.getStock() - (long) sku.getSold();
        }
        return new long[] {total, remaining};
    }

    private static SeckillActivitySummary toSummary(SeckillActivityEntity row, ItemEntity item,
                                                    long[] totals, double creditScore, Instant now) {
        long totalStock = totals == null ? 0L : totals[0];
        long remainingStock = Math.max(totals == null ? 0L : totals[1], 0L);
        String supplierId = trimToEmpty(item.getSupplierId());
        MarketItemSummary card = new MarketItemSummary(
                "item_" + item.getItemId(),
                item.getName(),
                item.getCategory(),
                item.getPrice(),
                item.getUnit(),
                supplierId,
                SupplierNames.masked(supplierId),
                creditScore,
                JsonColumnValues.imageKeys(item.getImageKeys()),
                item.getCreatedAt());
        return new SeckillActivitySummary(
                row.getActivityId(),
                card,
                row.getSeckillPrice(),
                totalStock,
                remainingStock,
                SeckillStatusDeriver.soldRatio(totalStock, remainingStock),
                row.getPurchaseLimit(),
                SeckillStatusDeriver.derive(row.getStartAt(), row.getEndAt(), now),
                row.getStartAt(),
                row.getEndAt());
    }

    private static String trimToEmpty(String value) {
        return value == null ? "" : value.trim();
    }
}