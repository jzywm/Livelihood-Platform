package com.msz.delivery.pojo.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

/**
 * 内部建单的「点」入参：取货点 {@code merchantPickup} 与收货点 {@code address} 共用同一形状
 * （契约 {@code InternalOrderCreateRequest.merchantPickup} / {@code .address}，三个字段全必填）。
 *
 * <p><b>为什么坐标必填</b>（design D2）：{@code er.md} §6.1 的 {@code merchant_pickup_lng/lat} 与
 * {@code address_lng/lat} 都是 {@code NOT NULL}，DELIVERY 侧不伪造坐标；缺任一经纬度即
 * {@code 400 + 1001} 且不落单（spec「缺坐标被拒绝」）。</p>
 *
 * <p><b>越界口径</b>（契约同段）：经度 {@code -180~180}、纬度 {@code -90~90}，越界一律按缺参处理
 * （{@code 400 + 1001}），由 Bean Validation 在 {@code @Valid} 阶段挡下，业务层再兜一次。</p>
 *
 * <p>本类只有访问器（record 派生），无业务方法（07 号 G-08）。</p>
 *
 * @param detail 地址详情（脱敏存储；{@code er.md} 列长 varchar(200)）
 * @param lng    经度（decimal(10,6) ↔ {@link BigDecimal}，禁用 double 中转）
 * @param lat    纬度（decimal(10,6) ↔ {@link BigDecimal}）
 */
public record DeliveryPointRequest(
        @NotBlank @Size(max = 200) String detail,
        @NotNull @DecimalMin(value = "-180") @DecimalMax(value = "180") BigDecimal lng,
        @NotNull @DecimalMin(value = "-90") @DecimalMax(value = "90") BigDecimal lat) {
}