package com.msz.trade.pojo.vo;

/**
 * 订单详情聚合（openapi {@code OrderDetailResult}，PDD §6.4.8：order + escrow + split）。
 *
 * <p>三块字段齐全才符合契约形状；{@code order} 复用 {@link OrderView}（与 {@code OrderDetail}
 * 字段逐一相同，D3「不新建同形结构」）。</p>
 *
 * @param order  订单信息
 * @param escrow 托管信息
 * @param split  分账信息（本期 {@code status=PENDING} + 计算金额）
 */
public record OrderDetailResultView(OrderView order, EscrowInfoView escrow, SplitInfoView split) {
}