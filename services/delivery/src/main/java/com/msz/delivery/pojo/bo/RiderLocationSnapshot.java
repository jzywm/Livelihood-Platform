package com.msz.delivery.pojo.bo;

import java.math.BigDecimal;

/**
 * Redis {@code rider:loc:{rider_id}} 读回后的位置快照（er.md §6.6）。
 *
 * <p>只承载买家查询需要的三项：经纬度与位置更新时间。在线状态 / 车型 / 当前订单号仍在 Redis 值里
 * （er.md §6.6 的完整字段），但本视图不对外输出：{@code vehicle_type} 本期无骑手档案权威值，
 * {@code online_status} 属调度侧运行时态。</p>
 *
 * @param lng       实时经度
 * @param lat       实时纬度
 * @param updatedAt 位置更新时间（UTC，ISO-8601 带 {@code Z}）
 */
public record RiderLocationSnapshot(BigDecimal lng, BigDecimal lat, String updatedAt) {
}