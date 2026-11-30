package com.msz.trade.pojo.vo;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * 订单列表行（openapi {@code OrderItem}）：买家视角与卖家视角共用同一形状。
 *
 * <p><b>{@code counterpartName} 是「对方名称」</b>：买家看到的是卖家脱敏名，卖家看到的是买家
 * 脱敏名；服务端按调用角色择一填充，前端不需要再判断视角。</p>
 *
 * <p>金额一律 {@link BigDecimal}，由 Jackson 直接序列化成 JSON number（design D13，禁 double 中转）。</p>
 *
 * @param orderId         订单号（{@code O-<雪花 id>}）
 * @param itemName        商品名称快照（可空）
 * @param counterpartName 对方名称（脱敏展示，可空）
 * @param totalAmount     订单总额（元，含服务费）
 * @param status          订单状态
 * @param createdAt       下单时间
 */
public record OrderItemView(
        String orderId,
        String itemName,
        String counterpartName,
        BigDecimal totalAmount,
        String status,
        LocalDateTime createdAt) {
}