package com.msz.cred.application.score;

import java.time.LocalDateTime;
import java.time.ZoneId;

/**
 * 信用分/榜单时间对外格式（应用层私有工具）。
 *
 * <p>库内 {@code updated_at} 是 {@code datetime(3)}（无时区，er.md §6.7 / §6.8）。对外契约
 * {@code format: date-time} 要求 RFC 3339 带偏移，故统一按平台业务时区
 * {@code Asia/Shanghai}（design D8 已把每日刷新时点钉在该时区）解释为瞬时再输出。</p>
 */
final class ScoreTimes {

    /** 平台业务时区（design D8：每日 02:00 Asia/Shanghai）。 */
    private static final ZoneId BUSINESS_ZONE = ZoneId.of("Asia/Shanghai");

    private ScoreTimes() {
    }

    /**
     * {@code LocalDateTime} → ISO-8601 instant 文本（如 {@code 2026-01-15T10:30:00Z}）。
     *
     * @param time 库内时间（可空）
     * @return instant 文本；入参 {@code null} 返回 {@code null}
     */
    static String isoInstant(LocalDateTime time) {
        return time == null ? null : time.atZone(BUSINESS_ZONE).toInstant().toString();
    }
}