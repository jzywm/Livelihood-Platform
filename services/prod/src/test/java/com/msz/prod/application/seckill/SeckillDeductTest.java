package com.msz.prod.application.seckill;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.SeckillOrderOutcome;
import com.msz.prod.pojo.dto.SeckillOrderBody;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.support.SeckillFixture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 11.4 验收：DB 最终对账（{@code sold} 按 {@code version} 乐观锁推进）。
 *
 * <p>覆盖：{@code WHERE version = ? AND sold + qty <= stock} 的冲突重读重算、重试耗尽后
 * 回补 Redis（{@code INCR} 库存 + {@code DEL} 一人一单键）并返回 {@code 3007}、
 * 响应 {@code remainingStock} 取 DB 的 {@code stock - sold}、以及
 * <b>只扣活动账本、{@code item} 任何字段不变（D22）</b>。</p>
 */
class SeckillDeductTest {

    private static final long ACCOUNT = 1001L;

    private static final long OTHER_ACCOUNT = 1002L;

    private SeckillFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new SeckillFixture().seedOngoingActivity();
    }

    @Test
    @DisplayName("11.4 乐观锁冲突：重读重算后成功，余量取 DB 的 stock - sold")
    void versionConflictIsRetriedAndThenSucceeds() {
        fixture.skus.failNextDeducts(1);

        SeckillOrderOutcome outcome = fixture.orderFlow()
                .order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(2));

        assertThat(fixture.skus.deductCalls()).as("冲突一次 → 重读重算一次").hasSize(2);
        assertThat(fixture.skus.row(SeckillFixture.SKU_ID).getSold())
                .as("乐观锁推进：10 + 2").isEqualTo(12);
        assertThat(fixture.skus.row(SeckillFixture.SKU_ID).getVersion()).isEqualTo(1L);
        assertThat(outcome.remainingStock()).as("DB stock - sold = 100 - 12").isEqualTo(88L);
    }

    @Test
    @DisplayName("11.4 重试耗尽：回补 Redis（INCR 库存 + DEL 一人一单键）并返回 3007")
    void exhaustedRetriesCompensateRedisAndReject() {
        fixture.skus.failNextDeducts(99);

        ProdBusinessException rejected = catchThrowableOfType(
                () -> fixture.orderFlow().order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1)),
                ProdBusinessException.class);

        assertThat(rejected).isNotNull();
        assertThat(rejected.code()).isEqualTo(3007);
        assertThat(fixture.skus.deductCalls())
                .as("有限次重读重算：恰好 %s 次", SeckillOrderFlow.MAX_DEDUCT_ATTEMPTS)
                .hasSize(SeckillOrderFlow.MAX_DEDUCT_ATTEMPTS);
        assertThat(fixture.redis.evalCount("seckill:compensate"))
                .as("回补脚本恰好执行一次").isEqualTo(1L);
        assertThat(fixture.redis.stockOf(fixture.stockKey()))
                .as("INCR 回补：89 → 90").isEqualTo(90L);
        assertThat(fixture.redis.present(fixture.userKey(ACCOUNT)))
                .as("DEL 一人一单键：失败后可重试").isFalse();
        assertThat(fixture.skus.row(SeckillFixture.SKU_ID).getSold()).isEqualTo(10);
        assertThat(fixture.redis.evalCount("seckill:voucher"))
                .as("对账失败不得签发凭证").isZero();
    }

    @Test
    @DisplayName("11.4 余量取 DB：连续两单后 remainingStock = 100 - 12")
    void remainingStockReflectsDbLedger() {
        SeckillOrderOutcome first = fixture.orderFlow()
                .order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1));
        SeckillOrderOutcome second = fixture.orderFlow()
                .order(OTHER_ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1));

        assertThat(first.remainingStock()).isEqualTo(89L);
        assertThat(second.remainingStock()).isEqualTo(88L);
        assertThat(fixture.redis.stockOf(fixture.stockKey()))
                .as("热点余量与 DB 对账结果一致").isEqualTo(88L);
    }

    @Test
    @DisplayName("11.4 只扣活动账本：item 行任何字段不变（D22 两套账）")
    void itemRowIsUntouched() {
        fixture.items.details(SeckillFixture.ITEM_ID, "b_20261101001", "50kg/袋",
                "[\"oss/seed.jpg\"]", "[\"oss/report.pdf\"]");
        ItemEntity before = fixture.items.row(SeckillFixture.ITEM_ID);

        fixture.orderFlow().order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1));

        ItemEntity after = fixture.items.row(SeckillFixture.ITEM_ID);
        assertThat(after.getStatus()).isEqualTo(before.getStatus());
        assertThat(after.getPrice()).isEqualByComparingTo(before.getPrice());
        assertThat(after.getSpec()).isEqualTo(before.getSpec());
        assertThat(after.getImageKeys()).isEqualTo(before.getImageKeys());
        assertThat(after.getReportKeys()).isEqualTo(before.getReportKeys());
        assertThat(after.getUpdatedAt()).isEqualTo(before.getUpdatedAt());
        assertThat(after.getBatchId()).isEqualTo(before.getBatchId());
        assertThat(fixture.items.rowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("11.4 DB 已售罄时在闸门前拒绝：3007 且不占用 Redis 一人一单键")
    void databaseSoldOutIsRejectedBeforeGate() {
        fixture.skus.add(SeckillFixture.SKU_ID, SeckillFixture.ACT_ID, "", 10, 10);

        ProdBusinessException rejected = catchThrowableOfType(
                () -> fixture.orderFlow().order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1)),
                ProdBusinessException.class);

        assertThat(rejected).isNotNull();
        assertThat(rejected.code()).isEqualTo(3007);
        assertThat(fixture.redis.evalCount("seckill:gate")).isZero();
        assertThat(fixture.redis.present(fixture.userKey(ACCOUNT))).isFalse();
    }
}