package com.msz.delivery.application.track;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;

/**
 * 轨迹时间输出口径：服务端 UTC 墙钟 → ISO-8601 带 {@code Z}（契约 {@code TrackPoint.at} 示例
 * {@code 2026-09-08T12:30:00Z}，{@code format: date-time}）。
 *
 * <p>与 {@code application/location/LocationTimeFormat} 同口径但独立成包内工具：轨迹查询与实时位置
 * 属两个用例，互不引用对方的包内类（07 号 §5 的分层边界）；本类不做时区换算——DB 以 UTC 墙钟存储
 * （er.md §6 通用约定），格式化只负责补 {@code Z}。</p>
 */
final class TrackTimeFormat {

    private static final DateTimeFormatter ISO_INSTANT = DateTimeFormatter.ISO_INSTANT;

    private TrackTimeFormat() {
    }

    /**
     * 服务端 UTC 时间 → ISO-8601 带 {@code Z} 的字符串。
     *
     * @param value UTC 墙钟时间（DB {@code DATETIME(3)} 语义）
     * @return 例：{@code 2026-11-30T12:00:00Z}；毫秒非零时带小数秒
     */
    static String isoUtc(LocalDateTime value) {
        return ISO_INSTANT.format(value.toInstant(ZoneOffset.UTC));
    }
}