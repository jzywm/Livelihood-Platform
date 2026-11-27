package com.msz.prod.application.seckill;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.pojo.bo.SeckillActivityPage;
import com.msz.prod.pojo.bo.SeckillActivitySummary;
import com.msz.prod.support.SeckillFixture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 秒杀会场查询（{@link SeckillActivityQuery}）的存量脏数据与分页边界。
 *
 * <p>覆盖 {@code SeckillActivityQueryTest} 之外的路径：</p>
 * <ul>
 *   <li>页码越界（单状态与缺省双状态两条分支）→ 空页但 {@code total} 不变；</li>
 *   <li>活动关联的商品缺失 / 编号为空 / 无 {@code item_} 前缀 / 非数字 → 列表<b>跳过该行</b>
 *       而不是整页 500（活动不物理删除，需运维核对）；</li>
 *   <li>库存行属于未出现在本页的活动 → 不参与合计（不串账）；</li>
 *   <li>详情：{@code actId} 为空、活动在但商品缺失 → {@code 404 + 3006}。</li>
 * </ul>
 */
class ActivityQueryGuardTest {

    private static final String ONGOING = "ONGOING";

    private static final String START_AT = "2026-11-11T00:00:00Z";

    private static final String END_AT = "2026-11-11T02:00:00Z";

    private SeckillFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new SeckillFixture();
        fixture.seedOngoingActivity();
    }

    @Test
    @DisplayName("单状态筛选：页码越界返回空页，total 仍为命中总数")
    void singleStatusPageBeyondRangeIsEmpty() {
        SeckillActivityPage page = fixture.query().list(ONGOING, 5, 20);

        assertThat(page.items()).isEmpty();
        assertThat(page.total()).isEqualTo(1L);
        assertThat(page.page()).isEqualTo(5);
    }

    @Test
    @DisplayName("缺省双状态筛选：页码越界同样返回空页（多状态分支）")
    void multiStatusPageBeyondRangeIsEmpty() {
        SeckillActivityPage page = fixture.query().list(null, 9, 20);

        assertThat(page.items()).isEmpty();
        assertThat(page.total()).isEqualTo(1L);
        assertThat(page.page()).isEqualTo(9);
    }

    @Test
    @DisplayName("活动关联的商品缺失：列表跳过该行并继续返回其它活动（不整页失败）")
    void activityWithMissingItemIsSkipped() {
        fixture.activities.add("act_orphan", "item_999999", "88.00", 1, "UPCOMING", START_AT, END_AT);

        SeckillActivityPage page = fixture.query().list(null, 1, 20);

        assertThat(page.items()).extracting(SeckillActivitySummary::actId)
                .as("孤儿活动被跳过，正常活动照常返回")
                .containsExactly(SeckillFixture.ACT_ID);
        assertThat(page.total()).as("total 仍按库内命中数（跳行只影响当页元素）").isEqualTo(2L);
    }

    @Test
    @DisplayName("商品编号形态：空白跳过、无前缀可解析、非数字跳过")
    void itemIdFormsOfActivityAreTolerated() {
        fixture.activities
                .add("act_blank", "   ", "88.00", 1, ONGOING, START_AT, END_AT)
                .add("act_bare", "9001", "77.00", 1, ONGOING, START_AT, END_AT)
                .add("act_bad", "item_abc", "66.00", 1, ONGOING, START_AT, END_AT);

        SeckillActivityPage page = fixture.query().list(ONGOING, 1, 20);

        assertThat(page.items()).extracting(SeckillActivitySummary::actId)
                .as("空白与非数字编号按「商品缺失」跳过；无前缀的裸数字仍能解析到商品")
                .containsExactlyInAnyOrder(SeckillFixture.ACT_ID, "act_bare");
    }

    @Test
    @DisplayName("库存行属于未在本页的活动：不参与合计，也不影响本页库存派生")
    void skuOfUnlistedActivityDoesNotLeak() {
        fixture.skus.add(11099L, "act_not_listed", "", 500, 400);

        SeckillActivityPage page = fixture.query().list(ONGOING, 1, 20);

        assertThat(page.items()).hasSize(1);
        SeckillActivitySummary summary = page.items().get(0);
        assertThat(summary.totalStock()).as("只合计本页活动的库存").isEqualTo(100L);
        assertThat(summary.remainingStock()).isEqualTo(90L);
    }

    @Test
    @DisplayName("详情：actId 为空按 404 + 3006 拒绝")
    void detailRejectsBlankActId() {
        ReadFailureException failure = catchThrowableOfType(
                () -> fixture.query().detail(100001L, "   "), ReadFailureException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(failure.getMessage()).contains("actId 为空");
    }

    @Test
    @DisplayName("详情：活动存在但关联商品缺失，按 404 + 3006 拒绝（不返回半截聚合）")
    void detailRejectsActivityWithMissingItem() {
        fixture.activities.add("act_orphan", "item_999999", "88.00", 1, ONGOING, START_AT, END_AT);

        ReadFailureException failure = catchThrowableOfType(
                () -> fixture.query().detail(100001L, "act_orphan"), ReadFailureException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(failure.getMessage()).contains("关联的商品不存在");
    }

    @Test
    @DisplayName("详情：活动本身不存在按 404 + 3006 拒绝")
    void detailRejectsUnknownActivity() {
        ReadFailureException failure = catchThrowableOfType(
                () -> fixture.query().detail(100001L, "act_missing"), ReadFailureException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(failure.getMessage()).contains("秒杀活动不存在");
    }
}