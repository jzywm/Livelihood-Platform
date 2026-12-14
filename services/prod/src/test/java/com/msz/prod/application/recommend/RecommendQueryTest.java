package com.msz.prod.application.recommend;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.pojo.bo.MarketItemSummary;
import com.msz.prod.pojo.bo.MarketSearchResult;
import com.msz.prod.pojo.bo.RecommendItem;
import com.msz.prod.pojo.bo.RecommendSnapshot;
import com.msz.prod.support.RecommendFixture;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 9.2 验收：推荐读路径「每次请求只读一个版本」。
 *
 * <p>规则（design D8）：今日键存在 → 用今日；今日缺失 → 回退昨日（02:00 才刷新，00:00~02:00
 * 不能读到空页）；两版皆缺 → 懒加载生成 + {@code setNx} 回写；<b>任何路径都只读一个版本</b>，
 * 跨日不混批。断言靠 {@code RecordingStringRedisOps.reads()} 给出「读了哪些键」的直接证据，
 * 而不是只看结果集合。</p>
 *
 * <p><b>两套装配，各证一件事，不得互相替代</b>（design D3）：</p>
 * <ul>
 *   <li><b>【规则组】</b>用 {@code fixture.queryAssumingCredit()}（端口级替身，假设权威映射已定档）：
 *       证明「版本回退 / 冷启动回写 / 分页归一 / 同版本内品类筛选」这些<b>规则</b>；</li>
 *   <li><b>【无信用分口径】</b>用 {@code fixture.query()}（生产装配，带主体号解析装饰器）：证明
 *       {@code s_} 号解析不出主体号时，冷启动生成的是<b>空快照</b>、仍只读一个版本、仍回写、且
 *       <b>零 CRED 请求</b>。</li>
 * </ul>
 */
class RecommendQueryTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 11, 26);

    private static final LocalDate YESTERDAY = TODAY.minusDays(1);

    private RecommendFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new RecommendFixture();
        fixture.clock.moveTo(TODAY);
        fixture.credit.withProfile("s_1", 92.0d)
                .withProfile("s_2", 70.0d)
                .withProfile("s_3", 88.0d);
        fixture.items
                .add(9101L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED", "2026-11-20T10:00:00Z")
                .add(9102L, "s_2", "食材", "土鸡蛋", "9.50", "盒", "LISTED", "2026-11-20T11:00:00Z")
                .add(9103L, "s_3", "农资", "良种玉米", "88.88", "袋", "LISTED", "2026-11-20T12:00:00Z");
    }

    @Test
    @DisplayName("【规则组】9.2 今日键存在：整页读今日版本，不读昨日")
    void readsTodayVersionOnlyWhenPresent() {
        seedSnapshot(YESTERDAY, List.of(9101L));
        seedSnapshot(TODAY, List.of(9101L, 9102L));
        fixture.redis.clearCalls();

        MarketSearchResult result = fixture.queryAssumingCredit().query(1, 20, null);

        assertThat(ids(result)).containsExactly("item_9101", "item_9102");
        assertThat(fixture.redis.reads())
                .as("整页只读一个版本：读完今日即定版，不回看昨日")
                .containsExactly(RecommendFixture.keyOf(TODAY));
        assertThat(fixture.redis.written()).isEmpty();
    }

    @Test
    @DisplayName("【规则组】9.2 今日缺失：回退昨日版本（00:00~02:00 不返回空页），不写任何键")
    void fallsBackToYesterdayWhenTodayMissing() {
        seedSnapshot(YESTERDAY, List.of(9101L));
        fixture.redis.clearCalls();

        MarketSearchResult result = fixture.queryAssumingCredit().query(1, 20, null);

        assertThat(ids(result)).containsExactly("item_9101");
        assertThat(fixture.redis.reads())
                .as("顺序固定：今日键 → 昨日键；读到第一个存在的版本后不再读其它版本")
                .containsExactly(RecommendFixture.keyOf(TODAY), RecommendFixture.keyOf(YESTERDAY));
        assertThat(fixture.redis.written()).as("回退不是生成，不写 Redis").isEmpty();
    }

    @Test
    @DisplayName("【规则组】9.2 两版皆缺：懒加载生成 + setNx 回写今日版本，随后请求直接命中")
    void lazilyGeneratesAndWritesBothMissingVersions() {
        MarketSearchResult first = fixture.queryAssumingCredit().query(1, 20, null);

        assertThat(ids(first)).containsExactly("item_9101", "item_9103", "item_9102");
        assertThat(fixture.redis.written()).containsExactly(RecommendFixture.keyOf(TODAY));
        assertThat(fixture.redis.ttlOf(RecommendFixture.keyOf(TODAY)))
                .isEqualTo(2L * 24L * 60L * 60L);

        fixture.redis.clearCalls();
        MarketSearchResult second = fixture.queryAssumingCredit().query(1, 20, null);

        assertThat(ids(second)).isEqualTo(ids(first));
        assertThat(fixture.redis.reads()).containsExactly(RecommendFixture.keyOf(TODAY));
        assertThat(fixture.redis.written()).as("第二次请求不再生成").isEmpty();
    }

    @Test
    @DisplayName("【规则组】9.2 跨日不混批：换日后昨日批次整体退出，结果只来自生效的那一个版本")
    void neverMixesVersionsAcrossDayBoundary() {
        seedSnapshot(YESTERDAY, List.of(9101L));

        MarketSearchResult beforeRefresh = fixture.queryAssumingCredit().query(1, 20, null);
        assertThat(ids(beforeRefresh))
                .as("02:00 之前：整页仍来自昨日版本（不混今日新行）")
                .containsExactly("item_9101");

        // 02:00 定时任务生成今日快照后，页面整体切到今日批次
        fixture.taskAssumingCredit().generateFor(TODAY);
        fixture.redis.clearCalls();
        MarketSearchResult afterRefresh = fixture.queryAssumingCredit().query(1, 20, null);

        assertThat(ids(afterRefresh)).containsExactly("item_9101", "item_9103", "item_9102");
        assertThat(fixture.redis.reads())
                .as("刷新后只读今日版本，昨日版本不再参与拼接")
                .containsExactly(RecommendFixture.keyOf(TODAY));

        // 次日：今日快照变成「昨日」，仍然只读一个版本
        fixture.clock.moveTo(TODAY.plusDays(1));
        fixture.redis.clearCalls();
        MarketSearchResult nextDay = fixture.queryAssumingCredit().query(1, 20, null);

        assertThat(ids(nextDay)).isEqualTo(ids(afterRefresh));
        assertThat(fixture.redis.reads())
                .as("次日：新今日缺失 → 回退到今天的版本，仍只有一个版本")
                .containsExactly(RecommendFixture.keyOf(TODAY.plusDays(1)), RecommendFixture.keyOf(TODAY));
    }

    @Test
    @DisplayName("【规则组】9.2/9.3 品类筛选与分页都在同一个版本内完成")
    void filtersAndPagesWithinOneVersion() {
        seedSnapshot(TODAY, List.of(9101L, 9102L, 9103L));
        fixture.redis.clearCalls();

        MarketSearchResult agriculturalFirstPage = fixture.queryAssumingCredit().query(1, 1, "农资");
        assertThat(agriculturalFirstPage.total()).isEqualTo(2L);
        assertThat(ids(agriculturalFirstPage)).containsExactly("item_9101");
        assertThat(agriculturalFirstPage.page()).isEqualTo(1);
        assertThat(agriculturalFirstPage.pageSize()).isEqualTo(1);

        MarketSearchResult agriculturalSecondPage = fixture.queryAssumingCredit().query(2, 1, "农资");
        assertThat(ids(agriculturalSecondPage)).containsExactly("item_9103");

        assertThat(fixture.queryAssumingCredit().query(1, 0, null).pageSize())
                .as("pageSize 归一：0 → 缺省 20").isEqualTo(20);
        assertThat(fixture.queryAssumingCredit().query(1, 999, null).pageSize())
                .as("pageSize 归一：超限 → 100").isEqualTo(100);
        assertThat(fixture.queryAssumingCredit().query(1, 20, "不存在的品类").total()).isZero();
        assertThat(fixture.redis.reads())
                .as("多次请求各自只读一个版本，且始终是同一个版本键")
                .containsOnly(RecommendFixture.keyOf(TODAY));
    }

    // ───────────────────── 【无信用分口径】生产链路（带主体号解析装饰器） ─────────────────────

    @Test
    @DisplayName("【无信用分口径】9.2 两版皆缺 + 供应商号无权威主体号：冷启动生成空快照并回写，"
            + "仍只读一个版本、零 CRED 请求（P-66）")
    void productionChainColdStartWritesEmptySnapshotWithoutCredCall() {
        MarketSearchResult result = fixture.query().query(1, 20, null);

        assertThat(result.items())
                .as("s_ 号解析不出主体号 → 所有供应商「无信用分」→ 没有候选行；"
                        + "MUST NOT 用账户号加前缀换分数来凑满首页")
                .isEmpty();
        assertThat(result.total()).isZero();
        assertThat(result.page()).isEqualTo(1);
        assertThat(result.pageSize()).isEqualTo(20);
        assertThat(fixture.redis.reads())
                .as("降级不改变「只读一个版本」：两版皆缺时先读今日、再读昨日，之后直接生成")
                .containsExactly(RecommendFixture.keyOf(TODAY), RecommendFixture.keyOf(YESTERDAY));
        assertThat(fixture.redis.written())
                .as("空快照同样 setNx 回写今日版本（否则每次请求都要重新生成）")
                .containsExactly(RecommendFixture.keyOf(TODAY));
        assertThat(fixture.credit.profileReads())
                .as("解析不出主体号 → MUST NOT 发 CRED 请求；若实现退回「透传/拼接 s_ 号」，这里会大于 0")
                .isZero();

        fixture.redis.clearCalls();
        MarketSearchResult second = fixture.query().query(1, 20, null);

        assertThat(second.items()).as("第二次请求命中已写入的空快照，结果一致").isEmpty();
        assertThat(fixture.redis.written()).as("第二次不再生成").isEmpty();
        assertThat(fixture.credit.profileReads()).as("命中快照时同样不发 CRED 请求").isZero();
    }

    @Test
    @DisplayName("【无信用分口径】9.2 昨日版本仍可读：昨日快照里的行照常返回（降级只影响新生批次）")
    void productionChainStillServesYesterdaySnapshot() {
        seedSnapshot(YESTERDAY, List.of(9101L));
        fixture.redis.clearCalls();
        // 落快照时夹具自己读过一次假件（造数据用），这里的基线把它排除在外，只看请求本身
        int readsBeforeQuery = fixture.credit.profileReads();

        MarketSearchResult result = fixture.query().query(1, 20, null);

        assertThat(ids(result))
                .as("昨日快照是已定稿的数据，回退读它不重新取信用分")
                .containsExactly("item_9101");
        assertThat(fixture.redis.written()).as("回退不是生成，不写 Redis").isEmpty();
        assertThat(fixture.credit.profileReads())
                .as("命中快照的请求完全不碰 CRED（读路径只读快照，不重新取分）")
                .isEqualTo(readsBeforeQuery);
    }

    /** 直接落一份指定版本的快照（内容由真实生成器产出，保证与生产格式一致）。 */
    private void seedSnapshot(LocalDate day, List<Long> itemIds) {
        RecommendSnapshot snapshot = new RecommendSnapshot(
                RecommendSnapshotStore.versionOf(day),
                itemIds.stream().map(this::itemOf).toList());
        assertThat(fixture.store().writeIfAbsent(snapshot)).isTrue();
    }

    /** 用内存商品行的字段造一条快照行（避免为「指定版本内容」再写一套夹具）。 */
    private RecommendItem itemOf(long itemId) {
        var row = fixture.items.row(itemId);
        return new RecommendItem(
                "item_" + itemId,
                row.getName(),
                row.getCategory(),
                row.getPrice(),
                row.getUnit(),
                row.getSupplierId(),
                "供应商***" + row.getSupplierId().substring(row.getSupplierId().length() - 1),
                fixture.credit.findCreditProfile(row.getSupplierId())
                        .map(CreditProfile::creditScore)
                        .orElse(0.0d),
                List.of());
    }

    private static List<String> ids(MarketSearchResult result) {
        return result.items().stream().map(MarketItemSummary::itemId).toList();
    }
}