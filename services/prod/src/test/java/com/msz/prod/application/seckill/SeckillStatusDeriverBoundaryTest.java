package com.msz.prod.application.seckill;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 秒杀状态派生（{@link SeckillStatusDeriver}）的<b>缺字段边界</b>。
 *
 * <p>主路径（开抢前 / 开抢瞬间 / 区间内 / 结束瞬间）已由 {@code SeckillDeriveTest} 覆盖；
 * 本类补 {@code start_at} / {@code end_at} 为 {@code null} 的两种残缺配置，口径来自生产代码注释：</p>
 * <ul>
 *   <li>{@code start_at} 缺失 ⇒ 视为尚未配置 ⇒ {@code UPCOMING}（可查不可下单）；</li>
 *   <li>{@code end_at} 缺失 ⇒ 无法判定结束时间 ⇒ {@code ENDED}（宁可不放单，也不无限开抢）；</li>
 *   <li>TTL 计算缺任一时刻 ⇒ 最小 1 秒（不能让键 TTL=0 立即过期）。</li>
 * </ul>
 */
class SeckillStatusDeriverBoundaryTest {

    private static final Instant START = Instant.parse("2026-11-11T00:00:00Z");

    private static final Instant END = Instant.parse("2026-11-11T02:00:00Z");

    private static final Instant NOW = Instant.parse("2026-11-11T00:30:00Z");

    @Test
    @DisplayName("start_at 缺失：按「尚未配置」派生 UPCOMING，不当作已开抢")
    void missingStartAtIsUpcoming() {
        assertThat(SeckillStatusDeriver.derive(null, END, NOW))
                .isEqualTo(SeckillStatusDeriver.UPCOMING);
        assertThat(SeckillStatusDeriver.derive(null, null, NOW))
                .isEqualTo(SeckillStatusDeriver.UPCOMING);
    }

    @Test
    @DisplayName("end_at 缺失：按「无法判定结束」派生 ENDED，不可下单")
    void missingEndAtIsEnded() {
        String derived = SeckillStatusDeriver.derive(START, null, NOW);

        assertThat(derived).isEqualTo(SeckillStatusDeriver.ENDED);
        assertThat(SeckillStatusDeriver.orderable(derived)).isFalse();
    }

    @Test
    @DisplayName("TTL 计算缺 end_at 或缺 now：最小 1 秒，绝不产生 TTL=0 的立即过期键")
    void secondsUntilFallsBackToOneWhenEitherInstantIsMissing() {
        assertThat(SeckillStatusDeriver.secondsUntil(null, NOW)).isEqualTo(1L);
        assertThat(SeckillStatusDeriver.secondsUntil(END, null)).isEqualTo(1L);
        assertThat(SeckillStatusDeriver.secondsUntil(null, null)).isEqualTo(1L);
    }
}