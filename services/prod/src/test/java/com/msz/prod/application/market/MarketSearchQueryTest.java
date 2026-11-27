package com.msz.prod.application.market;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.pojo.bo.MarketItemSummary;
import com.msz.prod.pojo.bo.MarketSearchResult;
import com.msz.prod.pojo.dto.MarketSearchCriteria;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.support.ReadFixture;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 选品广场检索（{@link MarketSearchQuery}）的筛选、排序与参数白名单分支。
 *
 * <p>本类覆盖 {@code MarketSearchTest} 之外的分支：全空条件（{@code criteria == null}）、
 * 价格列 {@code null} 与 {@code null} 时间/名称/供应商行、{@code sortBy} 四维（CREDIT / TRACE /
 * PRICE / PRAISE）与缺省排序、{@code priceMin}/{@code priceMax} 单边缺省、{@code creditMin}
 * 的三档越界（{@code NaN} / 负数 / 大于 100）、以及空白参数按「未提供」处理。</p>
 *
 * <p>断言对象是「返回哪几行、顺序如何、越界抛哪个业务码」——筛选与排序口径错了会直接改变
 * 采购方看到的市场列表，属于业务行为而非实现细节。</p>
 */
class MarketSearchQueryTest {

    private static final String LISTED = "LISTED";

    private ReadFixture fixture;

    private MarketSearchQuery query;

    @BeforeEach
    void setUp() {
        fixture = new ReadFixture();
        fixture.credit.withProfile("s_1", 90.0d)
                .withProfile("s_2", 60.0d)
                .withProfile("s_3", 95.0d);
        fixture.items.add(9401L, "s_1", "农资", "小麦种子", "128.00", "袋", LISTED,
                        "2026-11-20T10:00:00Z")
                .add(9402L, "s_2", "农资", "玉米种子", "98.00", "袋", LISTED,
                        "2026-11-21T10:00:00Z")
                .add(9403L, "s_3", "农机", "喷雾器", "256.00", "台", LISTED,
                        "2026-11-22T10:00:00Z")
                .add(9404L, "s_1", "农资", "草稿商品", "1.00", "袋", "DRAFT",
                        "2026-11-23T10:00:00Z");
        // 边界行：供应商、名称、价格、创建时间全为 null 的存量行（读接口不得整页失败）
        fixture.items.add(nullSupplierRow());
        query = fixture.marketSearch();
    }

    @Test
    @DisplayName("criteria 为 null：等价于「全部条件未提供」，仍返回在售全量")
    void nullCriteriaMeansNoFilter() {
        MarketSearchResult result = query.search(null);

        assertThat(result.total()).as("只取 status=LISTED（草稿行不计入）").isEqualTo(4L);
        assertThat(result.items()).hasSize(4);
        assertThat(result.page()).isEqualTo(1);
        assertThat(result.pageSize()).isEqualTo(20);
        assertThat(result.items()).allSatisfy(row -> assertThat(row.itemId()).startsWith("item_"));
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("category：精确匹配；纯空白视为未提供（不过滤）")
    void categoryFilterAndBlankTolerance() {
        assertThat(codes(query.search(criteria(null, null, "农资", null, null, null, null, null, null, null))))
                .containsExactlyInAnyOrder("item_9401", "item_9402");

        assertThat(query.search(criteria(null, null, "   ", null, null, null, null, null, null, null)).total())
                .as("空白 category 不当作筛选值")
                .isEqualTo(4L);
    }

    @Test
    @DisplayName("creditMin：按 CRED 信用分下限过滤，无画像的供应商按 0 分档")
    void creditMinFiltersByScore() {
        MarketSearchResult result = query.search(
                criteria(null, null, null, 80.0d, null, null, null, null, null, null));

        assertThat(codes(result)).containsExactlyInAnyOrder("item_9401", "item_9403");
    }

    @Test
    @DisplayName("价格区间：单边缺省可用，价格列为 null 的行在任一边界下都被排除")
    void priceRangeFiltersNullPriceRows() {
        MarketSearchResult minOnly = query.search(
                criteria(null, null, null, null, null, "100.00", null, null, null, null));
        assertThat(codes(minOnly)).as("priceMin 只留 ≥100 的行（null 价无值可比）")
                .containsExactlyInAnyOrder("item_9401", "item_9403");

        MarketSearchResult maxOnly = query.search(
                criteria(null, null, null, null, null, null, "100.00", null, null, null));
        assertThat(codes(maxOnly)).as("priceMax 只留 ≤100 的行（null 价无值可比）")
                .containsExactly("item_9402");
    }

    @Test
    @DisplayName("keyword：大小写不敏感的名字包含；名字为 null 的行不命中")
    void keywordMatchesNameOnly() {
        assertThat(codes(query.search(
                criteria(null, null, null, null, null, null, null, "种子", null, null))))
                .containsExactlyInAnyOrder("item_9401", "item_9402");

        assertThat(query.search(
                        criteria(null, null, null, null, null, null, null, "不存在的关键词", null, null))
                .total())
                .isZero();
    }

    @Test
    @DisplayName("traceFull=true：C-09 裁剪后 traceComplete 恒 false，直接空页且不查库")
    void traceFullReturnsEmptyPage() {
        MarketSearchResult result = query.search(
                criteria(null, null, null, null, Boolean.TRUE, null, null, null, null, null));

        assertThat(result.items()).isEmpty();
        assertThat(result.total()).isZero();
        assertThat(result.page()).isEqualTo(1);
    }

    @Test
    @DisplayName("sortBy=CREDIT：按信用分排序，同分按 itemId 稳定")
    void sortByCredit() {
        MarketSearchResult desc = query.search(
                criteria(null, null, null, null, null, null, null, null, "CREDIT", "DESC"));
        assertThat(codes(desc)).containsExactly("item_9403", "item_9401", "item_9402", "item_9405");

        MarketSearchResult asc = query.search(
                criteria(null, null, null, null, null, null, null, null, "CREDIT", "ASC"));
        assertThat(codes(asc)).containsExactly("item_9405", "item_9402", "item_9401", "item_9403");
    }

    @Test
    @DisplayName("sortBy=PRICE：按 BigDecimal 数值排序（不是字符串字典序），null 价排最后")
    void sortByPrice() {
        MarketSearchResult asc = query.search(
                criteria(null, null, null, null, null, null, null, null, "PRICE", "ASC"));
        assertThat(codes(asc)).as("98 < 128 < 256，null 价置末").containsExactly(
                "item_9402", "item_9401", "item_9403", "item_9405");
    }

    @Test
    @DisplayName("sortBy=TRACE / PRAISE：无差异数据源，等价于按 itemId 稳定排序")
    void sortByTraceAndPraiseAreStableById() {
        assertThat(codes(query.search(
                        criteria(null, null, null, null, null, null, null, null, "TRACE", "ASC"))))
                .containsExactly("item_9401", "item_9402", "item_9403", "item_9405");
        assertThat(codes(query.search(
                        criteria(null, null, null, null, null, null, null, null, "PRAISE", "DESC"))))
                .containsExactly("item_9401", "item_9402", "item_9403", "item_9405");
    }

    @Test
    @DisplayName("sortBy / sortOrder 缺省（含纯空白）走缺省：新→旧")
    void defaultSortWhenBlank() {
        MarketSearchResult result = query.search(
                criteria(null, null, null, null, null, null, null, null, "   ", "   "));

        assertThat(result.total()).isEqualTo(4L);
        assertThat(result.page()).isEqualTo(1);
    }

    @Test
    @DisplayName("分页：页码越界返回空页但 total 仍为过滤后总数")
    void pageBeyondRangeReturnsEmptyPage() {
        MarketSearchResult result = query.search(
                criteria(9, 2, null, null, null, null, null, null, null, null));

        assertThat(result.items()).isEmpty();
        assertThat(result.total()).isEqualTo(4L);
        assertThat(result.page()).isEqualTo(9);
        assertThat(result.pageSize()).isEqualTo(2);
    }

    @Test
    @DisplayName("参数白名单：sortBy / sortOrder / 价格 / 信用分越界各自对应 1003 / 1002")
    void invalidParametersAreRejected() {
        ReadFailureException badSortBy = catchThrowableOfType(
                () -> query.search(criteria(null, null, null, null, null, null, null, null, "SALES", null)),
                ReadFailureException.class);
        assertThat(badSortBy).isNotNull();
        assertThat(badSortBy.code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(badSortBy.getMessage()).contains("sortBy 只接受");

        ReadFailureException badSortOrder = catchThrowableOfType(
                () -> query.search(criteria(null, null, null, null, null, null, null, null, null, "UP")),
                ReadFailureException.class);
        assertThat(badSortOrder).isNotNull();
        assertThat(badSortOrder.code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(badSortOrder.getMessage()).contains("sortOrder 只接受");

        ReadFailureException badPrice = catchThrowableOfType(
                () -> query.search(criteria(null, null, null, null, null, "not-a-price", null, null, null, null)),
                ReadFailureException.class);
        assertThat(badPrice).isNotNull();
        assertThat(badPrice.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(badPrice.getMessage()).contains("priceMin 不是合法小数");

        ReadFailureException invertedRange = catchThrowableOfType(
                () -> query.search(criteria(null, null, null, null, null, "9.00", "1.00", null, null, null)),
                ReadFailureException.class);
        assertThat(invertedRange).isNotNull();
        assertThat(invertedRange.code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(invertedRange.getMessage()).contains("priceMin 不得大于 priceMax");
    }

    @Test
    @DisplayName("creditMin 三档越界（NaN / 负数 / 大于 100）一律 1003")
    void creditMinOutOfRangeIsRejected() {
        for (double bad : new double[] {Double.NaN, -1.0d, 100.5d}) {
            ReadFailureException failure = catchThrowableOfType(
                    () -> query.search(criteria(null, null, null, bad, null, null, null, null, null, null)),
                    ReadFailureException.class);
            assertThat(failure).as("creditMin=%s 必须被拒绝", bad).isNotNull();
            assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_RANGE);
            assertThat(failure.getMessage()).contains("creditMin 必须在 0~100");
        }
    }

    @Test
    @DisplayName("空白价格参数按未提供处理（不当作 0，也不报 1002）")
    void blankPriceIsTreatedAsAbsent() {
        MarketSearchResult result = query.search(
                criteria(null, null, null, null, null, "   ", "   ", null, null, null));

        assertThat(result.total()).isEqualTo(4L);
    }

    @Test
    @DisplayName("超过一批（100 行）的在售池：分页扫描会继续取下一页，结果不丢行")
    void batchesBeyondOnePageAreScanned() {
        ReadFixture large = new ReadFixture();
        large.credit.withProfile("s_1", 90.0d);
        for (int index = 0; index < 150; index++) {
            large.items.add(10_000L + index, "s_1", "农资", "批量商品" + index, "10.00", "袋", LISTED,
                    String.format("2026-10-01T%02d:%02d:00Z", index % 24, index % 60));
        }

        MarketSearchResult result = large.marketSearch().search(null);

        assertThat(result.total()).as("150 行跨越两批（BATCH_SIZE=100）").isEqualTo(150L);
        assertThat(result.items()).hasSize(20);
    }

    private static ItemEntity nullSupplierRow() {
        ItemEntity row = new ItemEntity();
        row.setItemId(9405L);
        row.setStatus(LISTED);
        row.setPrice(null);
        row.setCreatedAt(null);
        row.setUpdatedAt(null);
        return row;
    }

    private static MarketSearchCriteria criteria(Integer page, Integer pageSize, String category,
                                                 Double creditMin, Boolean traceFull, String priceMin,
                                                 String priceMax, String keyword, String sortBy,
                                                 String sortOrder) {
        return new MarketSearchCriteria(page, pageSize, category, creditMin, traceFull, priceMin,
                priceMax, keyword, sortBy, sortOrder, null, null, null);
    }

    private static java.util.List<String> codes(MarketSearchResult result) {
        return result.items().stream().map(MarketItemSummary::itemId).toList();
    }
}