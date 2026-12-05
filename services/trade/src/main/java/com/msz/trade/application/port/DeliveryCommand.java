package com.msz.trade.application.port;

import java.util.List;

/**
 * 建配送单命令（{@link DeliveryPort#createForOrder(DeliveryCommand)} 的入参；design D3 / 口径 C-20）。
 *
 * <p><b>字段 = DELIVERY 建单契约的必填面</b>（{@code services/delivery/docs/openapi.yaml} 的
 * {@code x-external-interfaces} → {@code POST /delivery/internal/orders} → {@code InternalOrderCreateRequest}）：
 * {@code tradeOrderId} / {@code consumerId} / {@code merchantId} / {@code riderAccountId} /
 * {@code merchantPickup{detail,lng,lat}} / {@code address{detail,lng,lat}} / {@code items[{itemId,qty}]}，
 * 一一对应，<b>不多不少</b>：</p>
 * <ul>
 *   <li><b>不含</b> {@code totalAmount} / {@code deliveryFee}——DELIVERY 不计算、不结算金额（红线 R-01）；</li>
 *   <li>{@code merchantId} 由本侧拼 {@code m_} 前缀（{@code m_<sellerId>}，sellerId 取订单
 *       {@code seller_id}，即 PROD 权威映射出的 ACC 卖家账号）；</li>
 *   <li>{@code riderAccountId} 取配置 {@code TRADE_DELIVERY_RIDER_ACCOUNT_ID}（E-61，缺省
 *       {@value #DEFAULT_RIDER_ACCOUNT_ID}），本期无派单、是演示骑手（design D5）。</li>
 * </ul>
 *
 * <p><b>幂等锚点</b>：契约用 {@code tradeOrderId} 的唯一索引 {@code uk_trade_order} 做第二道保险，
 * 第一道是请求头 {@code Idempotency-Key: trade-delivery:<orderId>}（固定值，见
 * {@code infrastructure/client/HttpDeliveryPort}）。</p>
 *
 * @param orderId        交易订单号（{@code O-<雪花 id>}，同时作为 {@code tradeOrderId} 与幂等键后缀）
 * @param consumerId     买家账号（ACC {@code bigint} 账户号，实时位置/轨迹查询的授权依据）
 * @param merchantId     商户编号（{@code m_} + 卖家账号）
 * @param riderAccountId 演示骑手账号（E-61，缺省 20001）
 * @param merchantPickup 取货点（PROD {@code supplier_binding} 三列，未登记则为 {@code null} → 不建单）
 * @param address        收货点（详址取订单收货地址快照 + 请求携带的收货坐标）
 * @param items          商品清单（本期一单一行，仍按契约输出数组）
 */
public record DeliveryCommand(
        String orderId,
        long consumerId,
        String merchantId,
        long riderAccountId,
        DeliveryPoint merchantPickup,
        DeliveryPoint address,
        List<DeliveryItem> items) {

    /**
     * 演示骑手账号缺省值（E-61 `TRADE_DELIVERY_RIDER_ACCOUNT_ID` 的缺省；与
     * {@code scripts/delivery-rider-demo.mjs} 的演示骑手 {@code 20001} 一致）。
     */
    public static final long DEFAULT_RIDER_ACCOUNT_ID = 20001L;

    /** 防御性复制：命令是不可变快照，调用方之后改列表不影响已发出的请求。 */
    public DeliveryCommand {
        items = items == null ? List.of() : List.copyOf(items);
    }
}