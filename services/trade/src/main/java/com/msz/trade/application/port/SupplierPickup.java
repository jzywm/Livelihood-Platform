package com.msz.trade.application.port;

import java.math.BigDecimal;

/**
 * 供应商取货点（PROD {@code supplier_binding} 的 {@code pickup_detail} / {@code pickup_lng} /
 * {@code pickup_lat} 三列，design D1 / 口径 C-21）。
 *
 * <p><b>权威在 PROD</b>：取货点属于供应商主数据，TRADE 只经内部读接口取快照，<b>不</b>读他人库、
 * <b>不</b>按文本地址地理编码、<b>不</b>设默认坐标（{@code P-63}：未登记 = 不建配送单）。</p>
 *
 * <p><b>空值与「坐标为 0」严格区分</b>：未登记 / 部分登记时调用方拿到的是 {@code null}
 * （{@link SupplierPickupPort#fetch(String)} 的约定），而不是「三项都为 0 的对象」——
 * 后者会被当作「坐标齐备」建出一张取货点在几内亚湾的配送单。</p>
 *
 * @param detail 取货点详址（{@code pickup_detail varchar(200)}）
 * @param lng    取货点经度（{@code pickup_lng decimal(10,6)}，{@code -180~180}）
 * @param lat    取货点纬度（{@code pickup_lat decimal(10,6)}，{@code -90~90}）
 */
public record SupplierPickup(String detail, BigDecimal lng, BigDecimal lat) {

    /** 三字段是否齐备（详址非空白 + 经纬度有值）；部分登记一律按「未登记」处理。 */
    public boolean isComplete() {
        return detail != null && !detail.isBlank() && lng != null && lat != null;
    }

    /** 转成建单命令里的取货点（调用方须先确认 {@link #isComplete()}）。 */
    public DeliveryPoint toDeliveryPoint() {
        return new DeliveryPoint(detail, lng, lat);
    }
}