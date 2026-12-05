package com.msz.delivery.domain.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 7.1 / 7.3 的距离算法验收：Haversine 球面距离（米）与「{@code <=} 半径即通过」的临界值口径。
 *
 * <p>父 agent 裁决原文：「临界值判定 {@code <= radius} 视为通过（正好等于阈值算成功）」。
 * 本类把「等于」「略小」「略大」三种取值逐一钉死，业务代码（{@code RiderOrderStatusService}）
 * 因此不再自己写比较。</p>
 */
class GeoDistanceTest {

    /** 取货点（test fixture，北京城区两点，与真库用例同一量级）。 */
    private static final BigDecimal PICKUP_LNG = new BigDecimal("116.397128");
    private static final BigDecimal PICKUP_LAT = new BigDecimal("39.916527");

    @Test
    @DisplayName("7.1 同一点距离为 0（球面算法退化正确）")
    void samePointIsZero() {
        assertThat(GeoDistance.meters(PICKUP_LNG, PICKUP_LAT, PICKUP_LNG, PICKUP_LAT)).isZero();
    }

    @Test
    @DisplayName("7.1 纬度 1 度的球面距离约 111.19km（6371km 球半径，Haversine 解析解）")
    void oneDegreeOfLatitude() {
        double meters = GeoDistance.meters(new BigDecimal("116.000000"), new BigDecimal("39.000000"),
                new BigDecimal("116.000000"), new BigDecimal("40.000000"));
        // 2πR/360 = 111194.93m；允许 0.5m 浮点误差
        assertThat(meters).isCloseTo(111_194.93d, org.assertj.core.data.Offset.offset(0.5d));
    }

    @Test
    @DisplayName("7.1 东西向距离随纬度收缩（球面算法，非平面近似）：北纬 60° 只有赤道的一半")
    void eastWestDistanceShrinksWithLatitude() {
        double equator = GeoDistance.meters(0.0d, 0.0d, 1.0d, 0.0d);
        double north60 = GeoDistance.meters(0.0d, 60.0d, 1.0d, 60.0d);
        assertThat(north60).isCloseTo(equator * 0.5d,
                org.assertj.core.data.Offset.offset(equator * 0.001d));
    }

    @Test
    @DisplayName("7.3 临界值口径：距离 == 半径通过；略小通过；略大拒绝（<= 的三种取值）")
    void boundaryIsInclusive() {
        double distance = 200.0d;
        assertThat(GeoDistance.within(distance, distance))
                .as("正好等于阈值算成功").isTrue();
        assertThat(GeoDistance.within(distance - 0.001d, distance))
                .as("围栏内").isTrue();
        assertThat(GeoDistance.within(distance + 0.001d, distance))
                .as("围栏外必须拒绝").isFalse();
    }

    @Test
    @DisplayName("7.3 半径 0 只允许同点：距离 0 通过、任何正距离拒绝")
    void zeroRadiusOnlyAcceptsExactPoint() {
        assertThat(GeoDistance.within(0.0d, 0.0d)).isTrue();
        assertThat(GeoDistance.within(GeoDistance.meters(PICKUP_LNG, PICKUP_LAT,
                new BigDecimal("116.397129"), PICKUP_LAT), 0.0d)).isFalse();
    }

    @Test
    @DisplayName("7.1 缺坐标入参直接拒绝（不给球面算法塞 null）")
    void nullCoordinateRejected() {
        assertThatThrownBy(() -> GeoDistance.meters(PICKUP_LNG, null, PICKUP_LNG, PICKUP_LAT))
                .isInstanceOf(NullPointerException.class);
    }
}