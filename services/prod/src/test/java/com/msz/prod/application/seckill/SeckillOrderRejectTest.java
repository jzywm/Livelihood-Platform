package com.msz.prod.application.seckill;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.dto.SeckillOrderBody;
import com.msz.prod.support.SeckillFixture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 秒杀下单的<b>拒绝路径与库层竞态</b>（{@link SeckillOrderFlow}）。
 *
 * <p>{@code SeckillDeductTest} / {@code SeckillRedisGateTest} 覆盖正常扣减与闸门语义，
 * 本类补齐不靠真实并发也能稳定复现的分支：</p>
 * <ul>
 *   <li>参数面：{@code quantity} 缺失（请求体为 {@code null}）、{@code actId} 为 {@code null} / 纯空白；</li>
 *   <li>活动没有库存行（{@code seckill_sku} 查无）⇒ 闸门前就按 3007 拒绝，不占 Redis 键；</li>
 *   <li>闸门返回 {@code INVALID_QUANTITY} ⇒ {@code 1002}（脚本兜底，非静默放行）；</li>
 *   <li>DB 竞态：闸门放行后库层已被抢空 / 行被删除 ⇒ 回补 Redis（{@code INCR} + {@code DEL}）并 3007，
 *       <b>不签发凭证、不再扣一次</b>。</li>
 * </ul>
 *
 * <p>竞态用「闸门替身在 {@code acquire} 内推进库层」的方式构造——与真实并发等价，
 * 但结果确定，不需要 sleep 或线程编排。</p>
 */
class SeckillOrderRejectTest {

    private static final long ACCOUNT = 1001L;

    private SeckillFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new SeckillFixture().seedOngoingActivity();
    }

    @Test
    @DisplayName("quantity 缺失（请求体为 null）→ 1002，不读活动、不碰 Redis")
    void missingBodyIsRejectedWith1002() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.orderFlow().order(ACCOUNT, SeckillFixture.ACT_ID, null),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(1002);
        assertThat(failure.getMessage()).contains("缺少必填字段 quantity");
        assertThat(fixture.redis.evalCalls()).isEmpty();
        assertThat(fixture.skus.deductCalls()).isEmpty();
    }

    @Test
    @DisplayName("actId 为 null → 404 + 3006（不落到活动点查的空指针）")
    void nullActIdIsRejectedWith3006() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.orderFlow().order(ACCOUNT, null, new SeckillOrderBody(1)),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(3006);
        assertThat(failure.getMessage()).contains("actId 为空");
    }

    @Test
    @DisplayName("actId 纯空白 → 404 + 3006（trim 后为空与 null 同口径）")
    void blankActIdIsRejectedWith3006() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.orderFlow().order(ACCOUNT, "   ", new SeckillOrderBody(1)),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(3006);
    }

    @Test
    @DisplayName("活动没有库存行：闸门前按 3007 拒绝，不占用一人一单键")
    void activityWithoutSkuRowIsRejectedBeforeGate() {
        SeckillFixture orphan = new SeckillFixture();
        orphan.items.add(SeckillFixture.ITEM_ID, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                "2026-11-01T10:00:00Z");
        orphan.activities.add(SeckillFixture.ACT_ID, SeckillFixture.ITEM_TEXT, "99.00", 2, "ONGOING",
                SeckillFixture.START_AT, SeckillFixture.END_AT);

        ProdBusinessException failure = catchThrowableOfType(
                () -> orphan.orderFlow().order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1)),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(3007);
        assertThat(failure.getMessage()).contains("活动库存不足（售罄）");
        assertThat(orphan.redis.evalCalls()).as("没有库存行时连预热/闸门都不该执行").isEmpty();
        assertThat(orphan.redis.present(orphan.userKey(ACCOUNT))).isFalse();
    }

    @Test
    @DisplayName("闸门返回 INVALID_QUANTITY（脚本兜底）→ 1002，不动 DB 账本、不签凭证")
    void gateInvalidQuantityIsRejectedWith1002() {
        SeckillOrderFlow flow = flowWithGate(new SeckillStockGate(fixture.redis) {
            @Override
            public Result acquire(String actId, String spec, long accountId, int quantity,
                                  int purchaseLimit, long ttlSeconds) {
                return new Result(Outcome.INVALID_QUANTITY, -1L);
            }
        });

        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1)),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(1002);
        assertThat(failure.getMessage()).contains("quantity 必须 ≥ 1");
        assertThat(fixture.skus.deductCalls()).isEmpty();
        assertThat(fixture.redis.evalCount("seckill:voucher")).isZero();
    }

    @Test
    @DisplayName("DB 竞态（闸门放行后库层已被抢空）：回补 Redis + 3007，不签凭证")
    void dbSoldOutAfterGateRollsBackRedis() {
        SeckillOrderFlow flow = flowWithGate(new SeckillStockGate(fixture.redis) {
            @Override
            public Result acquire(String actId, String spec, long accountId, int quantity,
                                  int purchaseLimit, long ttlSeconds) {
                // 模拟另一实例在「Redis 放行」与「DB 对账」之间把库层 sold 推满。
                fixture.skus.spend(SeckillFixture.SKU_ID, 90);
                return new Result(Outcome.PASSED, 90L);
            }
        });

        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1)),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(3007);
        assertThat(failure.getMessage()).contains("DB 对账拒绝");
        assertThat(fixture.skus.row(SeckillFixture.SKU_ID).getSold())
                .as("库层已被别人推满，失败路径不得再扣").isEqualTo(100);
        assertThat(fixture.redis.evalCount("seckill:compensate"))
                .as("失败必须回补热点账").isEqualTo(1L);
        assertThat(fixture.redis.stockOf(fixture.stockKey()))
                .as("预热 90 + 回补 1 = 91").isEqualTo(91L);
        assertThat(fixture.redis.evalCount("seckill:voucher")).isZero();
    }

    @Test
    @DisplayName("DB 竞态（对账前行被删除）：selectById 返回 null 时同样回补 + 3007")
    void missingSkuRowAtDeductRollsBackRedis() {
        SeckillOrderFlow flow = flowWithGate(new SeckillStockGate(fixture.redis) {
            @Override
            public Result acquire(String actId, String spec, long accountId, int quantity,
                                  int purchaseLimit, long ttlSeconds) {
                fixture.skus.remove(SeckillFixture.SKU_ID);
                return new Result(Outcome.PASSED, 90L);
            }
        });

        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.order(ACCOUNT, SeckillFixture.ACT_ID, new SeckillOrderBody(1)),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(3007);
        assertThat(fixture.skus.deductCalls()).as("行都没了，不应再尝试扣减").isEmpty();
        assertThat(fixture.redis.evalCount("seckill:compensate")).isEqualTo(1L);
        assertThat(fixture.redis.evalCount("seckill:voucher")).isZero();
    }

    /** 用指定闸门替身装配下单用例（其余依赖仍走 fixture 的真实假件）。 */
    private SeckillOrderFlow flowWithGate(SeckillStockGate gate) {
        return new SeckillOrderFlow(fixture.sessionFactory(), gate, fixture.voucherStore(),
                fixture.clock, fixture.idGenerator);
    }
}