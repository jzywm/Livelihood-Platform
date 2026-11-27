package com.msz.prod.application.seckill;

import java.time.Instant;

/**
 * 秒杀链路的「当前时刻」来源：活动状态由 {@code now} 与 {@code start_at}/{@code end_at} 派生
 * （{@code er.md} §6.5），因此时钟必须可注入，否则开抢/结束边界的用例只能等真实时间。
 *
 * <p>生产实现 {@link SystemSeckillClock}；测试注入
 * {@code com.msz.prod.support.FakeSeckillClock} 把时刻钉死，断言
 * {@code UPCOMING → ONGOING → ENDED} 三态与 60s 校准任务时无需 sleep。</p>
 */
public interface SeckillClock {

    /**
     * 当前 UTC 时刻。
     *
     * @return 当前时刻（不可为 {@code null}）
     */
    Instant now();
}