package com.msz.delivery.pojo.vo;

import java.math.BigDecimal;

/**
 * 买家可见的骑手实时位置（契约 {@code RiderRealtimeLocation}）。
 *
 * <p><b>必填四项</b>：{@code orderId} / {@code lng} / {@code lat} / {@code updatedAt}。
 * {@code riderName}（可选）本期不返回：design D3 不建 {@code rider_profile}，没有「账号 → 骑手姓名」
 * 映射，父 agent 裁决 R11 要求「缺失按缺省文案，不显示占位假名」；{@code vehicleType}（可选）同样
 * 不返回，避免把订单的车型要求冒充骑手车辆档案。</p>
 *
 * <p><b>收货点与距离</b>（任务 3.1 / design D2、D3）：{@code dropoff} 与 {@code distanceMeters}
 * 都是可选字段，仅配送中组装；距离是服务端用 {@code GeoDistance.meters(...)} 算的球面直线距离、
 * {@code Math.round} 取整到米，前端不再重复实现 Haversine。订单离开 {@code DELIVERING} 时整体不返回
 * （送达即切断，design D6）——这不靠本视图置空，而是用例层直接 {@code 422 + 3007}。</p>
 *
 * <p><b>可空口径</b>：收货坐标（任一）或收货地址详情为空/blank 时 {@code dropoff} 与
 * {@code distanceMeters} 同时为 {@code null}，原有位置字段照常返回（design Risks：历史脏数据
 * 不抛 500；契约 {@code dropoff.required=[detail,lng,lat]} 不允许 {@code detail:null} 漏出）。</p>
 *
 * @param orderId        配送单号
 * @param lng            实时经度（6 位小数，与 {@code delivery_track} 同精度）
 * @param lat            实时纬度
 * @param updatedAt      位置更新时间（UTC，ISO-8601 带 {@code Z}）
 * @param dropoff        收货点（{@code detail}/{@code lng}/{@code lat}）；坐标或详情缺失时为 {@code null}
 * @param distanceMeters 骑手到收货点的直线距离（整数米）；收货点缺失时为 {@code null}
 */
public record RiderRealtimeLocationView(String orderId, BigDecimal lng, BigDecimal lat, String updatedAt,
                                        DropoffView dropoff, Long distanceMeters) {
}