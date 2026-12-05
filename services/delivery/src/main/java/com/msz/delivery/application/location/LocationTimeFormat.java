package com.msz.delivery.application.location;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;

/**
 * 实时位置链路的时间输出口径：服务端 UTC 时刻 → ISO-8601 带 {@code Z}
 * （契约示例 {@code 2026-09-08T12:30:00Z}）。
 *
 * <p>包内工具，只服务 {@link RiderLocationService} / {@link RiderLocationQueryService}；
 * 不做时区换算（DB 以 UTC 墙钟存储，er.md §6 通用约定）。</p>
 */
final class LocationTimeFormat {

    private static final DateTimeFormatter ISO_INSTANT = DateTimeFormatter.ISO_INSTANT;

    private LocationTimeFormat() {
    }

    static String isoUtc(LocalDateTime value) {
        return ISO_INSTANT.format(value.toInstant(ZoneOffset.UTC));
    }
}