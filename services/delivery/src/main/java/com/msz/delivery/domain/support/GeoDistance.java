package com.msz.delivery.domain.support;

import java.math.BigDecimal;
import java.util.Objects;

/**
 * 经纬度球面距离与围栏判定（任务 7.1 / 7.3，纯函数、无状态）。
 *
 * <p><b>为什么是球面距离</b>：骑手取货/送达的围栏阈值是「米」，而经纬度是角度；在高纬度用
 * 平面近似（{@code Δlng × 常数}）会把东西向距离算大/算小，同一阈值在不同城市不等价。
 * 本类用 <b>Haversine</b> 按球面计算大圆距离（米），地球平均半径取
 * {@value #EARTH_RADIUS_M} 米（IUGG 平均半径 6371008.8 米取整到 6371km，误差 &lt; 0.002%，
 * 远小于 GPS 自身的米级误差）。</p>
 *
 * <p><b>临界值口径（父 agent 裁决）</b>：距离 {@code <=} 围栏半径即通过——<b>正好等于阈值算成功</b>。
 * 该判定唯一落在 {@link #within(double, double)}，用例在 {@code GeoDistanceTest} 里把
 * 「等于」「略小」「略大」三种取值逐一钉死，业务代码不得再写自己的比较。</p>
 *
 * <p><b>精度</b>：内部一律 {@code double}（三角函数的唯一可用类型）；入参 {@link BigDecimal}
 * 只做 {@link BigDecimal#doubleValue()} 转换，不参与金额类计算，不存在金额精度顾虑。</p>
 *
 * <p><b>分层</b>（07 号 G-06）：{@code domain/} 只依赖 JDK 与 {@code domain} 自身，不 import
 * {@code application}/{@code controller}/{@code repository}/{@code pojo}/{@code config}。</p>
 */
public final class GeoDistance {

    /** 地球平均半径（米）：Haversine 的球面半径，取 6371km。 */
    public static final double EARTH_RADIUS_M = 6_371_000.0d;

    private GeoDistance() {
    }

    /**
     * 两点的球面大圆距离（Haversine，米）。
     *
     * @param lng1 起点经度（度，{@code -180~180}）
     * @param lat1 起点纬度（度，{@code -90~90}）
     * @param lng2 终点经度
     * @param lat2 终点纬度
     * @return 距离（米，{@code >= 0}）；同点返回 {@code 0.0}
     */
    public static double meters(double lng1, double lat1, double lng2, double lat2) {
        double radLat1 = Math.toRadians(lat1);
        double radLat2 = Math.toRadians(lat2);
        double deltaLat = radLat2 - radLat1;
        double deltaLng = Math.toRadians(lng2 - lng1);
        double sinLat = Math.sin(deltaLat / 2.0d);
        double sinLng = Math.sin(deltaLng / 2.0d);
        double a = sinLat * sinLat + Math.cos(radLat1) * Math.cos(radLat2) * sinLng * sinLng;
        // asin 的入参必须夹到 [0,1]：对跖点浮点误差可能略大于 1，不夹会得到 NaN
        double normalized = Math.min(1.0d, Math.sqrt(a));
        return 2.0d * EARTH_RADIUS_M * Math.asin(normalized);
    }

    /**
     * 两点的球面大圆距离（{@link BigDecimal} 入口，围栏用）。
     *
     * @param lng1 起点经度
     * @param lat1 起点纬度
     * @param lng2 终点经度
     * @param lat2 终点纬度
     * @return 距离（米）
     */
    public static double meters(BigDecimal lng1, BigDecimal lat1, BigDecimal lng2, BigDecimal lat2) {
        Objects.requireNonNull(lng1, "lng1");
        Objects.requireNonNull(lat1, "lat1");
        Objects.requireNonNull(lng2, "lng2");
        Objects.requireNonNull(lat2, "lat2");
        return meters(lng1.doubleValue(), lat1.doubleValue(), lng2.doubleValue(), lat2.doubleValue());
    }

    /**
     * 围栏判定：距离<b>小于或等于</b>半径即通过（临界值口径：正好等于阈值算成功）。
     *
     * @param distanceMeters 已算好的距离（米）
     * @param radiusMeters   围栏半径（米，{@code delivery.geofence-radius-m}，0 合法）
     * @return {@code true} 表示在围栏内（含边界）
     */
    public static boolean within(double distanceMeters, double radiusMeters) {
        return distanceMeters <= radiusMeters;
    }
}