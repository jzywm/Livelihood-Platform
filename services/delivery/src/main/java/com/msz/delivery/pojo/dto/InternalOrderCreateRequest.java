package com.msz.delivery.pojo.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * 内部建单入参（契约 {@code InternalOrderCreateRequest}，
 * {@code services/delivery/docs/openapi.yaml} 的 {@code x-external-interfaces.endpoints}
 * → {@code POST /delivery/internal/orders}）。
 *
 * <p><b>必填面逐字照契约</b>（父 agent 裁决 R4）：{@code tradeOrderId} / {@code consumerId} /
 * {@code merchantId} / {@code riderAccountId} / {@code merchantPickup{detail,lng,lat}} /
 * {@code address{detail,lng,lat}} / {@code items[{itemId,qty}]}。<b>没有</b>
 * {@code totalAmount} / {@code deliveryFee}——本期 DELIVERY 不计算、不结算金额（红线 R-01），
 * 两列由库默认 {@code 0.00} 占位。</p>
 *
 * <p><b>错误码</b>：缺任一必填项或坐标越界 → {@code 400 + 1001}（spec「缺坐标被拒绝」），
 * 由 {@code @Valid} 交 {@code controller/GlobalExceptionHandler} 统一翻译，不自行造码。</p>
 *
 * <p>本类只有访问器（record 派生），无业务方法（07 号 G-08）；{@code @RequestBody} 类型名以
 * {@code Request} 结尾（G-10 / 07 号 §6.1 C-3）。</p>
 *
 * @param tradeOrderId    交易单号（幂等锚点，{@code uk_trade_order}；契约 maxLength 64）
 * @param consumerId      下单买家账号（ACC 内部 bigint；本人可见 + 越权 2002 的授权依据）
 * @param merchantId      商户编号（{@code m_} 前缀，契约 maxLength 32）
 * @param riderAccountId  演示骑手账号（{@code delivery_order.rider_account_id}，design D3）
 * @param merchantPickup  取货点（商铺坐标，L-08 骑手导航）
 * @param address         收货点（买家坐标 + 地址详情）
 * @param items           商品清单（落 {@code delivery_order.items} JSON，至少 1 条）
 */
public record InternalOrderCreateRequest(
        @NotBlank @Size(max = 64) String tradeOrderId,
        @NotNull Long consumerId,
        @NotBlank @Size(max = 32) String merchantId,
        @NotNull Long riderAccountId,
        @NotNull @Valid DeliveryPointRequest merchantPickup,
        @NotNull @Valid DeliveryPointRequest address,
        @NotEmpty @Valid List<DeliveryItemRequest> items) {
}