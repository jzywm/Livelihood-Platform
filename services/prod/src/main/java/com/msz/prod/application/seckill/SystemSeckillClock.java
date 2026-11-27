package com.msz.prod.application.seckill;

import java.time.Instant;
import org.springframework.stereotype.Component;

/**
 * {@link SeckillClock} 的生产实现：直接取系统 UTC 时刻。
 *
 * <p>活动时间存库为 {@code datetime(3)} UTC（{@code er.md} §6 通用约定），状态派生只比较
 * {@link Instant}，不做本地时区换算——时区只在响应展示层由前端按 {@code Asia/Shanghai} 渲染。</p>
 */
@Component
public class SystemSeckillClock implements SeckillClock {

    @Override
    public Instant now() {
        return Instant.now();
    }
}