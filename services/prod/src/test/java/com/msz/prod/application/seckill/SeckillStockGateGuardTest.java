package com.msz.prod.application.seckill;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.common.redis.StringRedisOps;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.support.SeckillFixture;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 秒杀 Redis 热点半边的<b>失败与降级分支</b>（{@link SeckillStockGate} /
 * {@link SeckillVoucherStore} / {@link SeckillRedisKeys}）。
 *
 * <p>{@code SeckillRedisGateTest} 覆盖的是正常闸门语义；本类补的是同一套类的另一侧：</p>
 * <ul>
 *   <li>写路径（预热 / 闸门）Redis 不可用 ⇒ {@code 504 + 5002}，<b>不降级为无限购</b>；</li>
 *   <li>回补（{@code release}）失败只记 ERROR，不上抛（此时闸门已经扣过，上抛只会误导成依赖超时）；</li>
 *   <li>读路径（详情 {@code myPurchasedQuantity}）Redis 不可用 / 值不是整数 ⇒ 降级 {@code 0}，不阻断详情；</li>
 *   <li>脚本返回不可识别的值 ⇒ {@code 5002}（不把未知返回值当成功）；</li>
 *   <li>契约边界：{@code spec} 为空、预热余量为负、TTL 为 0 时的夹紧。</li>
 * </ul>
 *
 * <p>不连真实 Redis：正常路径用 {@link SeckillFixture#redis}；异常路径用
 * {@code fixture.redis.unavailable()} 与 Mockito 返回值替身。</p>
 */
class SeckillStockGateGuardTest {

    private static final long ACCOUNT = 1001L;

    private SeckillFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new SeckillFixture().seedOngoingActivity();
    }

    @Test
    @DisplayName("写路径 Redis 不可用：闸门按 504 + 5002 拒绝，不放行到 DB（不降级为无限购）")
    void acquireFailsClosedWhenRedisIsUnavailable() {
        fixture.redis.unavailable();

        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.gate().acquire(SeckillFixture.ACT_ID, "", ACCOUNT, 1, 2, 5_400L),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(5002);
        assertThat(failure.getMessage()).contains("秒杀闸门不可用");
        assertThat(fixture.skus.row(SeckillFixture.SKU_ID).getSold())
                .as("闸门失败不推进 DB 账本").isEqualTo(10);
    }

    @Test
    @DisplayName("写路径 Redis 不可用：预热同样 5002，不把「没有热点余量」当成可开抢")
    void warmUpFailsClosedWhenRedisIsUnavailable() {
        fixture.redis.unavailable();

        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.gate().warmUp(SeckillFixture.ACT_ID, "", 90L, 5_400L),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(5002);
        assertThat(failure.getMessage()).contains("预热秒杀库存失败");
    }

    @Test
    @DisplayName("回补失败只记 ERROR 不上抛：DB 对账失败的原因不能被说成依赖超时")
    void releaseSwallowsRedisFailure() {
        fixture.redis.unavailable();

        assertThatCode(() -> fixture.gate().release(
                SeckillFixture.ACT_ID, "", ACCOUNT, 1))
                .as("release 失败不得改变调用方已经判定的 3007")
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("详情读路径 Redis 不可用：myPurchasedQuantity 降级 0，不阻断活动详情")
    void purchasedQuantityDegradesToZeroWhenRedisIsUnavailable() {
        fixture.redis.unavailable();

        assertThat(fixture.gate().purchasedQuantity(SeckillFixture.ACT_ID, ACCOUNT)).isZero();
    }

    @Test
    @DisplayName("详情读路径值不是整数：降级 0（脏值不冒泡成 500）")
    void purchasedQuantityDegradesToZeroWhenValueIsNotNumeric() {
        fixture.redis.setNx(fixture.userKey(ACCOUNT), "一堆非数字", 5_400L);

        assertThat(fixture.gate().purchasedQuantity(SeckillFixture.ACT_ID, ACCOUNT)).isZero();
    }

    @Test
    @DisplayName("详情读路径正常值：按已抢件数返回")
    void purchasedQuantityReadsBackWhatGateWrote() {
        fixture.redis.setNx(fixture.userKey(ACCOUNT), "2", 5_400L);

        assertThat(fixture.gate().purchasedQuantity(SeckillFixture.ACT_ID, ACCOUNT)).isEqualTo(2);
    }

    @Test
    @DisplayName("脚本返回不可识别值：按 5002 拒绝，不把未知返回当成功")
    void acquireRejectsUnrecognisedScriptResult() {
        StringRedisOps redisOps = mock(StringRedisOps.class);
        when(redisOps.evalInteger(anyString(), anyList(), anyList())).thenReturn("unexpected");

        SeckillStockGate gate = new SeckillStockGate(redisOps);
        ProdBusinessException failure = catchThrowableOfType(
                () -> gate.acquire(SeckillFixture.ACT_ID, "", ACCOUNT, 1, 2, 5_400L),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(5002);
        assertThat(failure.getMessage()).contains("返回值不可识别");
    }

    @Test
    @DisplayName("预热夹紧：负余量按 0 写、TTL 最小 1 秒（避免立即过期的键）")
    void warmUpClampsNegativeRemainingAndZeroTtl() {
        assertThat(fixture.gate().warmUp(SeckillFixture.ACT_ID, "50kg", -5L, 0L)).isTrue();

        String key = SeckillRedisKeys.stockKey(SeckillFixture.ACT_ID, "50kg");
        assertThat(fixture.redis.stockOf(key)).isZero();
        assertThat(fixture.redis.ttlOf(key)).isEqualTo(1L);
    }

    @Test
    @DisplayName("库存键口径：spec 为空串与 null 都收敛为同一形态 {actId}:{spec}，不同规格互不串键")
    void stockKeyNormalisesNullSpec() {
        assertThat(SeckillRedisKeys.stockKey("act_1", null)).isEqualTo("prod:seckill:stock:act_1:");
        assertThat(SeckillRedisKeys.stockKey("act_1", "")).isEqualTo("prod:seckill:stock:act_1:");
        assertThat(SeckillRedisKeys.stockKey("act_1", "50kg"))
                .isEqualTo("prod:seckill:stock:act_1:50kg")
                .isNotEqualTo(SeckillRedisKeys.stockKey("act_1", ""));
    }

    @Test
    @DisplayName("闸门结果 passed()：只有 PASSED 为真，其余判定一律为假")
    void resultPassedReflectsOutcome() {
        assertThat(new SeckillStockGate.Result(SeckillStockGate.Outcome.PASSED, 8L).passed()).isTrue();
        assertThat(new SeckillStockGate.Result(SeckillStockGate.Outcome.SOLD_OUT, -1L).passed()).isFalse();
        assertThat(new SeckillStockGate.Result(SeckillStockGate.Outcome.ALREADY_ORDERED, -1L).passed())
                .isFalse();
        assertThat(new SeckillStockGate.Result(SeckillStockGate.Outcome.LIMIT_EXCEEDED, -1L).passed())
                .isFalse();
        assertThat(new SeckillStockGate.Result(SeckillStockGate.Outcome.INVALID_QUANTITY, -1L).passed())
                .isFalse();
    }

    @Test
    @DisplayName("系统时钟：SystemSeckillClock 返回真实 UTC 时刻（活动状态派生的缺省时钟）")
    void systemSeckillClockReturnsCurrentInstant() {
        SeckillClock clock = new SystemSeckillClock();
        Instant before = Instant.now();
        Instant now = clock.now();
        Instant after = Instant.now();

        assertThat(now).isBetween(before, after);
    }
}