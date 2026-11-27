package com.msz.prod.application.recommend;

import java.time.LocalDate;

/**
 * 推荐快照的「今天」来源（design D8）：版本号取 {@code Asia/Shanghai} 的生成日，故时钟必须可注入，
 * 否则跨日 / 02:00 边界的用例只能等真实时间。
 *
 * <p>生产实现 {@link SystemRecommendClock}；测试注入 `com.msz.prod.support.MutableRecommendClock`
 * 把「今天」钉死，断言「今日缺失回退昨日」「跨日不混批」时无需 sleep。</p>
 *
 * <p>只声明一个方法：推荐链路不关心时分秒（刷新点由 {@code @Scheduled} 的 cron 表达）。</p>
 */
public interface RecommendClock {

    /**
     * 生成日 / 请求日（{@code Asia/Shanghai}）。
     *
     * @return 当前日期（不可为 {@code null}）
     */
    LocalDate today();
}