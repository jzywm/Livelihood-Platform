package com.msz.prod.pojo.bo;

/**
 * 秒杀凭证核销结果（用例输出，内部核销接口的应用层形态）。
 *
 * <p><b>三字段就是凭证 Hash 的三字段</b>：{@code actId} / {@code itemId} / {@code quantity}，
 * 与 {@code prod:seckill:voucher:{voucher}} 的字段名逐字一致（{@code er.md} §6.4、
 * {@code SeckillRedisKeys.FIELD_*}）。{@code issued_at} 不外传——调用方（TRADE）只需要
 * 「哪场活动、哪个商品、几件」，签发时间属 PROD 内部留痕。</p>
 *
 * <p><b>核销即失效</b>：本记录只在「一次性核销成功」的分支产生，取不到即抛 {@code 3007}，
 * 不存在「核销成功但返回空」的中间态（见 {@code SeckillVoucherConsumeFlow}）。</p>
 *
 * @param actId    活动编号（凭证 Hash {@code actId}）
 * @param itemId   活动关联商品（{@code item_} 前缀，调用方据此做 {@code itemId} 匹配校验）
 * @param quantity 凭证件数（≥1）
 */
public record SeckillVoucherConsumeOutcome(String actId, String itemId, int quantity) {
}