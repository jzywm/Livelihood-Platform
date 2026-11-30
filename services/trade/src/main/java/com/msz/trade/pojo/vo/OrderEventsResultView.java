package com.msz.trade.pojo.vo;

import java.util.List;

/**
 * 订单时间轴出参（openapi {@code OrderEventsResult}）：{@code events} 按 {@code occurredAt} 升序，
 * <b>无事件时为空数组而不是 {@code 404}</b>（spec「无事件返回空数组」）。
 *
 * <p>调用方（{@code OrderQueryService}）负责把 {@code null} 归一为空列表：契约要求数组，
 * 任何「返回 null 让前端判空」的写法都算走样；本类只承载形状（07 号 G-08）。</p>
 *
 * @param orderId 订单号
 * @param events  状态事件列表（升序；无事件为空数组）
 */
public record OrderEventsResultView(String orderId, List<OrderEventView> events) {
}