package com.msz.trade.application.port;

/**
 * 秒杀凭证核销命令（{@link SeckillVoucherPort#consume(SeckillVoucherCommand)} 的入参）。
 *
 * <p><b>为什么只有凭证号</b>：被调方的核销 operation 入参只有路径参数 {@code voucher}
 * （{@code services/prod/docs/openapi.yaml} 的
 * {@code POST /prod/internal/seckill/vouchers/{voucher}/consume}，联调口径 C-18）；
 * 「凭证商品是否等于下单商品」由 PROD 返回 {@code itemId}、本服务自校验（C-16/C-18），
 * 因此<b>不</b>把 {@code itemId} 拼进核销请求，避免契约外参数。
 *
 * @param voucher 凭证号（{@code skv_} 前缀，{@code maxLength: 64}）
 */
public record SeckillVoucherCommand(String voucher) {
}