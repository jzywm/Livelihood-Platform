package com.msz.delivery.pojo.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;

/**
 * 骑手位置心跳入参（契约 {@code RiderLocationReport}，
 * {@code services/delivery/docs/openapi.yaml} → {@code POST /delivery/rider/location}）。
 *
 * <p><b>必填面逐字照契约</b>：{@code orderId} / {@code lng} / {@code lat}；{@code at} 可选。
 * 缺任一必填 → {@code 400 + 1001}（由 {@code @Valid} 交
 * {@code controller/GlobalExceptionHandler} 统一翻译）。</p>
 *
 * <p><b>{@code at} 不参与哈希链与去重</b>（契约描述 + design「客户端 at 可伪造」风险条：
 * 哈希链与去重一律用服务端时间）。{@code delivery_track} 没有「客户端定位时间」列，
 * 轨迹行的 {@code at} 即服务端受理时刻；本字段仅为契约兼容而接收，<b>不落库</b>。</p>
 *
 * <p><b>经纬度范围</b>：与同服务 {@link DeliveryPointRequest} 同口径——经度 {@code -180~180}、
 * 纬度 {@code -90~90}，越界按参数非法处理（{@code 400 + 1001}），由 Bean Validation 在
 * {@code @Valid} 阶段挡下，<b>不入链、不写 Redis</b>。没有这道闸时 {@code lng=999/lat=999}
 * 会被当成合法坐标写进轨迹并原样回给买家（验收实测），属数据污染。</p>
 *
 * <p>本类只有访问器（record 派生），无业务方法（07 号 G-08）；类名以 {@code Request} 结尾
 * （G-10）。</p>
 *
 * @param orderId 当前配送单号（{@code D-} 前缀）
 * @param lng     实时经度（{@code -180~180}）
 * @param lat     实时纬度（{@code -90~90}）
 * @param at      客户端定位时间（可选，仅记录用途；服务端不采用）
 */
public record RiderLocationRequest(
        @NotBlank String orderId,
        @NotNull @DecimalMin(value = "-180", message = "经度必须在 -180 ~ 180 之间")
        @DecimalMax(value = "180", message = "经度必须在 -180 ~ 180 之间") BigDecimal lng,
        @NotNull @DecimalMin(value = "-90", message = "纬度必须在 -90 ~ 90 之间")
        @DecimalMax(value = "90", message = "纬度必须在 -90 ~ 90 之间") BigDecimal lat,
        String at) {
}