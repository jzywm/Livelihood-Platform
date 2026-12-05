package com.msz.delivery.domain.support;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 轨迹哈希链「行数据」口径（er.md §6.3 {@code hash} 说明：SHA-256(前链 hash + 行数据 + 时间戳)）。
 *
 * <p><b>为什么单独成类</b>：{@code com.msz.common.evidence.HashChainService} 只负责
 * 「前链 hash + 行数据 + 时间戳 → SHA-256」，<b>不感知业务字段</b>；参与哈希的「行数据」必须由本服务
 * 给出唯一、可独立重算的拼接口径。写链与校验链（真库用例、出证回捞）都必须调本类，禁止各自拼串，
 * 否则「存储的 hash 与重算值相等」这条断言会随实现细节漂移。</p>
 *
 * <p><b>口径</b>：{@code orderId|lng|lat}，经纬度先按 {@code decimal(10,6)} 归一
 * （{@link #COORDINATE_SCALE}，{@link RoundingMode#HALF_UP}，与 MySQL 对 {@code DECIMAL(10,6)}
 * 的舍入口径一致），再用 {@link BigDecimal#toPlainString()} 输出——避免 {@code 114.511} 与
 * {@code 114.511000} 在字符串层不等，导致「读回的行重算不过」。</p>
 *
 * <p>本类只有静态方法、无状态（07 号 G-08 只约束 pojo/，本类属 domain/support）。</p>
 */
public final class TrackRowData {

    /** 经纬度归一精度：与 {@code delivery_track.lng/lat decimal(10,6)} 一致（er.md §6.3）。 */
    public static final int COORDINATE_SCALE = 6;

    private TrackRowData() {
    }

    /**
     * 经纬度归一到数据库精度（6 位小数，HALF_UP）。
     *
     * <p>入参与落库值必须是同一个归一结果，否则哈希里的行数据与实际读回的行不一致。</p>
     *
     * @param value 原始经纬度（调用方保证非 {@code null}）
     * @return 6 位小数的经纬度
     */
    public static BigDecimal coordinate(BigDecimal value) {
        return value.setScale(COORDINATE_SCALE, RoundingMode.HALF_UP);
    }

    /**
     * 参与哈希的行数据：{@code orderId|lng|lat}（经纬度为 6 位小数的普通写法）。
     *
     * @param orderId 配送单号（与 {@code delivery_track.order_id} 一致）
     * @param lng     经度（内部会再归一到 6 位小数，幂等）
     * @param lat     纬度（同上）
     * @return 哈希输入的行数据摘要
     */
    public static String of(String orderId, BigDecimal lng, BigDecimal lat) {
        return orderId + "|" + coordinate(lng).toPlainString() + "|" + coordinate(lat).toPlainString();
    }
}