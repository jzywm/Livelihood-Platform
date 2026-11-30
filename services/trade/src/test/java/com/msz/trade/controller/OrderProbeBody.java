package com.msz.trade.controller;

import java.math.BigDecimal;

/**
 * 测试专用入参：<b>不含 {@code createdAt}</b>（故意缺分表路由键，用来验证「400 + 1003 且不落库」）。
 *
 * <p>只存在于 {@code src/test/**}（父 agent Ruling 3：业务 controller 属后续组，本组的 HTTP 断言
 * 用测试专用 controller 局部装配）。</p>
 */
public record OrderProbeBody(long buyerId, long sellerId, String itemId, int qty, BigDecimal totalAmount) {
}