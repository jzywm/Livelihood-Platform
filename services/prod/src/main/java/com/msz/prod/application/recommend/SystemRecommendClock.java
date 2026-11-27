package com.msz.prod.application.recommend;

import java.time.LocalDate;
import java.time.ZoneId;
import org.springframework.stereotype.Component;

/**
 * {@link RecommendClock} 的生产实现：固定 {@code Asia/Shanghai}（与 {@code @Scheduled} 的
 * {@code zone} 同一口径，design D8 / spec「每日 02:00（Asia/Shanghai）」）。
 *
 * <p>时区写死在一个常量里，不在调用点各自 {@code ZoneId.of(...)}，避免刷新点与版本号取日用两个时区
 * 而出现「02:00 生成了昨天的快照」这类跨日错位。</p>
 */
@Component
public class SystemRecommendClock implements RecommendClock {

    /** 推荐快照的时区（与 {@code RecommendSnapshotTask} 的 {@code @Scheduled(zone)} 同值）。 */
    public static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    @Override
    public LocalDate today() {
        return LocalDate.now(ZONE);
    }
}