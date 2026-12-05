package com.msz.delivery.pojo.vo;

import java.math.BigDecimal;

/**
 * 单个轨迹点（契约 {@code TrackPoint}，{@code services/delivery/docs/openapi.yaml} 约 2313 行）。
 *
 * <p><b>字段面照契约</b>：{@code lng} / {@code lat} / {@code at} 为必填，{@code hash} 可空（契约
 * {@code nullable: true}）。本服务 {@code delivery_track.hash} 是 {@code NOT NULL}（er.md §6.3），
 * 因此正常数据下 {@code hash} 恒有值；只有历史脏行才可能为空。</p>
 *
 * <p><b>at 的形态</b>：服务端 UTC 时刻格式化为 ISO-8601 带 {@code Z}（契约示例
 * {@code 2026-09-08T12:30:00Z}），在用例层完成格式化，VO 只承载字符串——pojo 不放时间换算逻辑
 * （07 号 G-08）。</p>
 *
 * <p>本类只有组件访问器、无业务方法（07 号 G-08）。</p>
 *
 * @param lng  轨迹经度（{@code decimal(10,6)}，JSON number）
 * @param lat  轨迹纬度
 * @param at   定位时间戳（服务端 UTC，ISO-8601 带 {@code Z}）
 * @param hash 该轨迹点的存证哈希（哈希链一行，P-02）
 */
public record TrackPointView(BigDecimal lng, BigDecimal lat, String at, String hash) {
}