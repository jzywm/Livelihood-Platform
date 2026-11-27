package com.msz.prod.support;

import com.msz.prod.application.seckill.SeckillClock;
import java.time.Instant;

/**
 * {@link SeckillClock} 的测试替身：把「当前时刻」钉死，开抢/结束边界与 60s 校准任务无需 sleep。
 */
public final class FakeSeckillClock implements SeckillClock {

    private Instant now;

    /** @param nowIso 初始时刻（ISO-8601 UTC，如 {@code 2026-11-11T00:30:00Z}） */
    public FakeSeckillClock(String nowIso) {
        this.now = Instant.parse(nowIso);
    }

    /** 拨到新时刻（不推进真实时间）。 */
    public FakeSeckillClock moveTo(String nowIso) {
        this.now = Instant.parse(nowIso);
        return this;
    }

    @Override
    public Instant now() {
        return now;
    }
}