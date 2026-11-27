package com.msz.prod.application.recommend;

import com.msz.prod.application.support.PageWindows;
import com.msz.prod.pojo.bo.MarketItemSummary;
import com.msz.prod.pojo.bo.MarketSearchResult;
import com.msz.prod.pojo.bo.RecommendItem;
import com.msz.prod.pojo.bo.RecommendSnapshot;
import java.time.LocalDate;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 今日推荐读路径（任务 9.2 / 9.3，design D8）。
 *
 * <p><b>只读一个版本</b>：每次请求先解析出「唯一版本」再整页取数——今日键存在用今日；今日缺失
 * 回退昨日（02:00 才刷新，00:00~02:00 的自然日翻页不能读到空页）；两版皆缺时现场生成并
 * {@code setNx} 回写，随后用今天这个版本。整条路径<b>不会</b>把两个版本的行拼在一起
 * （跨日不混批）。</p>
 *
 * <p><b>排序与形状</b>（任务 9.3）：排序在快照生成时定稿（非竞价、信用加权，见
 * {@link RecommendSnapshotBuilder}），读路径只做 {@code category} 过滤与分页，<b>不再重排</b>——
 * 否则同一版本在不同请求参数下会得到不同顺序，P-12「页面结构不变」无从验证。输出复用
 * {@link MarketSearchResult} / {@link MarketItemSummary} 与 {@code MarketItemView}，<b>不建第二套 schema</b>，
 * 也不返回 {@code position} / 推荐位 / 画像理由等契约外字段（R-07：不做基于行为画像的个性化，
 * 本类不接收任何用户或画像入参）。</p>
 *
 * <p><b>数据不足即合法页</b>：快照为空（没有任何「在售 + 信用分可用」的候选）时返回
 * {@code list=[]} 的合法分页，HTTP 仍 200，不抛 500（P-12）。</p>
 */
@Service
public class RecommendQuery {

    private static final Logger log = LoggerFactory.getLogger(RecommendQuery.class);

    private final RecommendSnapshotStore store;

    private final RecommendSnapshotBuilder builder;

    private final RecommendClock clock;

    /**
     * @param store   快照读写（{@code get} 读、{@code setNx} 冷启动回写）
     * @param builder 冷启动兜底生成器（与定时任务同一口径）
     * @param clock   请求日来源（{@code Asia/Shanghai}）
     */
    public RecommendQuery(RecommendSnapshotStore store, RecommendSnapshotBuilder builder,
                          RecommendClock clock) {
        this.store = store;
        this.builder = builder;
        this.clock = clock;
    }

    /**
     * 查询今日推荐（{@code GET /prod/items/recommended}）。
     *
     * @param page     页码（缺省 1，见 {@link PageWindows}）
     * @param pageSize 每页条数（缺省 20，上限 100）
     * @param category 品类筛选（可空；空 = 全品类）
     * @return 单一快照版本过滤/分页后的结果（可能为空列表，但仍是合法分页）
     */
    public MarketSearchResult query(Integer page, Integer pageSize, String category) {
        int normalizedPage = PageWindows.page(page);
        int normalizedPageSize = PageWindows.pageSize(pageSize);

        RecommendSnapshot snapshot = resolveSnapshot();
        String wanted = trimToEmpty(category);
        List<MarketItemSummary> matched = snapshot.items().stream()
                .filter(item -> wanted.isEmpty() || wanted.equals(trimToEmpty(item.category())))
                .map(RecommendQuery::toSummary)
                .toList();

        long total = matched.size();
        int offset = PageWindows.offset(normalizedPage, normalizedPageSize);
        List<MarketItemSummary> pageItems = offset >= matched.size()
                ? List.of()
                : List.copyOf(matched.subList(offset, Math.min(offset + normalizedPageSize, matched.size())));
        return new MarketSearchResult(pageItems, total, normalizedPage, normalizedPageSize);
    }

    /**
     * 解析本次请求要读的唯一快照版本。
     *
     * <p>顺序固定为「今日 → 昨日 → 现场生成（{@code setNx}）→ 读今日」，每个分支返回后不再看其它版本。</p>
     */
    private RecommendSnapshot resolveSnapshot() {
        LocalDate today = clock.today();
        String todayVersion = RecommendSnapshotStore.versionOf(today);

        RecommendSnapshot todaySnapshot = store.read(todayVersion);
        if (todaySnapshot != null) {
            return todaySnapshot;
        }

        String yesterdayVersion = RecommendSnapshotStore.versionOf(today.minusDays(1));
        RecommendSnapshot yesterdaySnapshot = store.read(yesterdayVersion);
        if (yesterdaySnapshot != null) {
            log.info("今日快照尚未生成（02:00 刷新），沿用昨日版本 key={}",
                    RecommendSnapshotStore.keyOf(yesterdayVersion));
            return yesterdaySnapshot;
        }

        RecommendSnapshot generated = builder.build(todayVersion);
        if (store.writeIfAbsent(generated)) {
            log.info("两版快照皆缺（冷启动），已现场生成并回写 key={} 行数={}",
                    RecommendSnapshotStore.keyOf(todayVersion), generated.items().size());
            return generated;
        }
        // setNx 失败 = 并发请求已写入该版本：以先写者为准（读完即返回，不合并两份）
        RecommendSnapshot winner = store.read(todayVersion);
        if (winner != null) {
            return winner;
        }
        // 极端兜底（写入失败且读不到）：用本次生成结果作答，绝不让首页 500
        log.warn("今日快照回写失败且读不到，使用本次生成结果作答 key={}",
                RecommendSnapshotStore.keyOf(todayVersion));
        return generated;
    }

    /** 快照行 → 选品广场同构的用例输出（视图转换仍归 {@code controller/support}）。 */
    private static MarketItemSummary toSummary(RecommendItem item) {
        return new MarketItemSummary(
                item.itemId(),
                item.name(),
                item.category(),
                item.price(),
                item.unit(),
                item.supplierId(),
                item.supplierName(),
                item.creditScore(),
                item.imageKeys(),
                null);
    }

    private static String trimToEmpty(String value) {
        return value == null ? "" : value.trim();
    }
}