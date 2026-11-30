package com.msz.trade.application.port;

/**
 * 建配送单结果（{@link DeliveryPort#createForOrder(DeliveryCommand)} 的返回值）。
 *
 * <p>本期只有「建 / 未建」两态：桩永远返回 {@code created=false}，{@code reason} 是给日志与
 * 排查看的可辨识文本（含「配送单未建」、契约缺口 {@code P-34} 与 {@code P-30} 承接说明），
 * <b>不</b>对外暴露为业务错误，也不阻断下单。</p>
 *
 * @param created 是否已实际创建配送单（本期恒 {@code false}）
 * @param reason  未建 / 失败原因（可辨识文本，不对外暴露为业务错误）
 */
public record DeliveryResult(boolean created, String reason) {
}
