package com.msz.prod.support;

import com.msz.prod.application.recommend.RecommendClock;
import java.time.LocalDate;

/**
 * {@link RecommendClock} 的测试替身：把「今天」钉死在指定日期，跨日 / 02:00 边界的用例
 * 不需要 sleep，也不依赖真实时钟。
 *
 * <p>只改日期、不改时区语义：生产实现的时区常量是 {@code Asia/Shanghai}，本替身直接给出
 * 该时区下的 {@link LocalDate}，因此「版本号 = 生成日」的口径在测试里与生产一致。</p>
 */
public final class MutableRecommendClock implements RecommendClock {

    private LocalDate today;

    /**
     * @param today 初始「今天」
     */
    public MutableRecommendClock(LocalDate today) {
        this.today = today;
    }

    /** 把「今天」改到指定日期（模拟跨自然日）。 */
    public MutableRecommendClock moveTo(LocalDate date) {
        this.today = date;
        return this;
    }

    @Override
    public LocalDate today() {
        return today;
    }
}