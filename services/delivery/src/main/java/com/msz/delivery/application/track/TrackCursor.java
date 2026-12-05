package com.msz.delivery.application.track;

import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Base64;

/**
 * 轨迹分段游标编解码（任务 6.1，契约 {@code TrackResult.nextCursor} 的「服务端生成的 opaque 串」）。
 *
 * <p><b>编码什么</b>：本段最后一点的 {@code (at, track_id)}——服务端 UTC 毫秒时间 + 雪花轨迹 ID。
 * {@code delivery_track} 主键就是 {@code track_id}、排序键是 {@code (at, track_id)}（er.md §7.3
 * {@code idx_order_at}）；本表<b>没有 {@code seq}/{@code prev_hash} 列</b>（er.md §6.3 的列定义里没有，
 * 任务文本提到的 {@code seq} 按 {@code track_id} 落地，DEVIATION 已登记），故游标以二者作为稳定定位。</p>
 *
 * <p><b>为什么 base64url</b>：契约把 {@code nextCursor} 定义为 opaque 串（示例 {@code c_20260908_1230_200}），
 * 客户端只回传、不解析。base64url 让内部表名、月份与雪花 ID 不以可读形态出现在 URL 里；
 * 解码失败一律 {@code 400 + 1001}（契约 400 段只有 1001，见 {@code GlobalExceptionHandler} 类注释），
 * 不静默回退到首页——静默回退会让「翻页」在不知不觉中重复返回第一段。</p>
 *
 * <p><b>无状态</b>：纯函数工具，包内可见；不持有 Spring 依赖（07 号 G-05）。</p>
 */
final class TrackCursor {

    /** 游标格式版本；字段/编码方式升级时换版本号，旧游标即被拒绝而不是被误读。 */
    private static final String VERSION = "v1";

    /** 段分隔符：{@code v1:<at 毫秒>:<track_id>}（三段，无转义风险）。 */
    private static final String SEPARATOR = ":";

    /** 游标段数（版本 + at + track_id）。 */
    private static final int PART_COUNT = 3;

    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();

    private static final Base64.Decoder DECODER = Base64.getUrlDecoder();

    private TrackCursor() {
    }

    /**
     * 生成游标：上段最后一点的 {@code at} 与 {@code track_id}。
     *
     * @param at      上段末点的定位时间（服务端 UTC，毫秒精度）
     * @param trackId 上段末点的轨迹 ID
     * @return base64url（无填充）的不透明游标串
     */
    static String encode(LocalDateTime at, long trackId) {
        String raw = VERSION + SEPARATOR + at.toInstant(ZoneOffset.UTC).toEpochMilli()
                + SEPARATOR + trackId;
        return ENCODER.encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }

    /**
     * 解析游标。
     *
     * @param cursor 客户端回传的 {@code nextCursor}
     * @return 翻页定位点（{@code at} 已还原为 UTC 墙钟的毫秒时间，与 {@code DATETIME(3)} 对齐）
     * @throws DeliveryBusinessException 1001（游标非法：非 base64url、版本不符、字段缺失/非数字）
     */
    static Position decode(String cursor) {
        try {
            String raw = new String(DECODER.decode(cursor), StandardCharsets.UTF_8);
            String[] parts = raw.split(SEPARATOR, -1);
            if (parts.length != PART_COUNT || !VERSION.equals(parts[0])) {
                throw invalid(cursor);
            }
            long epochMilli = Long.parseLong(parts[1]);
            long trackId = Long.parseLong(parts[2]);
            if (trackId <= 0) {
                throw invalid(cursor);
            }
            return new Position(LocalDateTime.ofInstant(Instant.ofEpochMilli(epochMilli), ZoneOffset.UTC),
                    trackId);
        } catch (IllegalArgumentException failure) {
            // base64 解码失败 / 数字解析失败 / 版本段不符都归到同一业务出口（不泄漏内部细节）
            throw invalid(cursor);
        }
    }

    /** 非法游标的统一业务出口：400 + 1001，message 只进日志（响应体取平台默认文案）。 */
    private static DeliveryBusinessException invalid(String cursor) {
        return new DeliveryBusinessException(DeliveryErrorCode.PARAM_MISSING, null,
                "轨迹分段游标非法: " + cursor);
    }

    /**
     * 翻页定位点。
     *
     * @param at      上段末点的定位时间（UTC）
     * @param trackId 上段末点的轨迹 ID
     */
    record Position(LocalDateTime at, long trackId) {
    }
}