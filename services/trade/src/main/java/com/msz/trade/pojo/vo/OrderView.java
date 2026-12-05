package com.msz.trade.pojo.vo;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * 订单视图（openapi.yaml {@code OrderView}，与 {@code OrderDetail} 同形）：取消成功时 {@code status}
 * 固定 {@code CLOSED}。字段一一对齐契约（订单号 / 商品 / 双方脱敏名 / 收货信息 / 数量 / 金额 /
 * 费率 / 状态 / 三个时刻），金额用 {@link BigDecimal} 直接序列化成 JSON number（design D13，
 * 不做 double 中转）。
 *
 * <p><b>收货信息三项（任务 3.2 / design D3 / R-03）</b>：{@code receiverName} /
 * {@code receiverPhone} / {@code receiverAddress} 随订单快照回显，<b>只有买家本人</b>能拿到——
 * 详情用例在组装本视图之前就做越权判定（非本人 {@code 403 + 2002}），本视图本身不做脱敏，
 * 也不存在「按角色少填几个字段」的分支（少一个分支就少一个漏出地址的可能）。</p>
 *
 * <p><b>不回补字段</b>：契约与 spec 都要求取消响应<b>不含</b>库存数字/回补结果，故本视图没有
 * {@code stock}/{@code restocked} 一类字段——不实现的部分不留在出参形状里（P-30）。</p>
 *
 * @param orderId         订单号（{@code O-<雪花 id>}）
 * @param itemId          商品编号
 * @param itemName        商品名称快照
 * @param buyerName       买方名称（脱敏快照）
 * @param sellerName      卖方名称（脱敏快照）
 * @param receiverName    收货人姓名（下单快照；历史订单可空）
 * @param receiverPhone   收货人联系电话（下单快照；R-03：仅买家本人可见）
 * @param receiverAddress 收货地址（下单快照；R-03：仅买家本人可见）
 * @param qty             数量
 * @param totalAmount     订单总额（元，含服务费）
 * @param feeRate         服务费率
 * @param status          订单状态（取消后 {@code CLOSED}）
 * @param createdAt       下单时间
 * @param shippedAt       发货时间（可空）
 * @param acceptedAt      验收时间（可空）
 * @param deliveryOrderId 配送单号（{@code D-} 前缀；<b>未建配送单为 {@code null}</b>，
 *                        不用交易单号或空串兜底 —— design D4 / {@code P-61}）
 */
public record OrderView(
        String orderId,
        String itemId,
        String itemName,
        String buyerName,
        String sellerName,
        String receiverName,
        String receiverPhone,
        String receiverAddress,
        Integer qty,
        BigDecimal totalAmount,
        BigDecimal feeRate,
        String status,
        LocalDateTime createdAt,
        LocalDateTime shippedAt,
        LocalDateTime acceptedAt,
        String deliveryOrderId) {
}