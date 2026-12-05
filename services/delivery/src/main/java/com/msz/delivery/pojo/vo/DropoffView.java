package com.msz.delivery.pojo.vo;

import java.math.BigDecimal;

/**
 * 买家实时位置响应中的收货点（契约 {@code RiderRealtimeLocation.dropoff}）。
 *
 * <p><b>形状与内部建单的 {@code address} 对齐</b>：{@code detail} / {@code lng} / {@code lat}
 * （design D3）。{@code detail} 是本单买家自己的收货地址，回给本单买家不越权；非本单买家在
 * {@code RiderLocationQueryService} 的鉴权分支就 {@code 403 + 2002}，走不到字段组装。</p>
 *
 * <p><b>可空口径</b>：契约 {@code RiderRealtimeLocation.dropoff} 的 {@code required} 是
 * {@code [detail, lng, lat]}，因此本视图一旦出现三项必须齐全。收货坐标或 {@code detail} 在 DB 是
 * {@code NOT NULL}（er.md §6.1），但历史脏数据若为空/blank，用例层整组降级为 {@code dropoff=null}
 * 且不返回距离（design Risks + 契约 required：不输出 {@code detail:null}，不抛 500）。</p>
 *
 * @param detail 收货地址详情（脱敏存储 R-07）
 * @param lng    收货点经度（decimal(10,6) ↔ BigDecimal）
 * @param lat    收货点纬度
 */
public record DropoffView(String detail, BigDecimal lng, BigDecimal lat) {
}