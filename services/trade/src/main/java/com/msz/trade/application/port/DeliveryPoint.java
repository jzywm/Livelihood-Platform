package com.msz.trade.application.port;

import java.math.BigDecimal;

/**
 * 配送点位（取货点 / 收货点）：{@link DeliveryCommand} 的组成部分。
 *
 * <p><b>为什么独立成类型</b>：DELIVERY 的建单契约（{@code InternalOrderCreateRequest}）里
 * {@code merchantPickup} 与 {@code address} 是<b>同形对象</b>（{@code detail} / {@code lng} / {@code lat}
 * 三项必填），交易侧用同一个 record 承载两处，避免「取货点漏传经度」这类形状漂移。</p>
 *
 * <p><b>三项都不可空</b>：DELIVERY 侧缺任一即 {@code 400 + 1001}；本侧在组装命令前就判「三字段齐备」
 * （design D3），缺任何一项<b>不发起调用</b>、只记 WARN 并跳过建单——不补 0 坐标、不做地理编码
 * （{@code P-63}：未登记 = 不建配送单，绝不造假坐标）。</p>
 *
 * @param detail 详址（取货点来自 PROD {@code supplier_binding.pickup_detail}；收货点取订单收货地址快照；
 *               契约 maxLength 200）
 * @param lng    经度（{@code -180~180}，库列 {@code decimal(10,6)}，6 位小数原样传递）
 * @param lat    纬度（{@code -90~90}，同上）
 */
public record DeliveryPoint(String detail, BigDecimal lng, BigDecimal lat) {

    /** 契约 maxLength（DELIVERY {@code merchantPickup.detail} / {@code address.detail}）。 */
    public static final int MAX_DETAIL_LENGTH = 200;

    /**
     * 三字段是否齐备（详址非空白 + 经纬度都在范围内）。
     *
     * <p>这是「能不能发起建单」的<b>唯一判据</b>：部分登记（只有经纬度没有详址、或只有详址没有坐标）
     * 一律按「缺坐标」处理并跳过建单（design D1 / D3）。</p>
     *
     * @return 三字段齐备且有值返回 {@code true}
     */
    public boolean isComplete() {
        return detail != null && !detail.isBlank()
                && lng != null && lat != null
                && lng.compareTo(BigDecimal.valueOf(-180)) >= 0
                && lng.compareTo(BigDecimal.valueOf(180)) <= 0
                && lat.compareTo(BigDecimal.valueOf(-90)) >= 0
                && lat.compareTo(BigDecimal.valueOf(90)) <= 0;
    }
}