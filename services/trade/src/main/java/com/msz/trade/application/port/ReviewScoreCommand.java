package com.msz.trade.application.port;

import java.math.BigDecimal;

/**
 * 交易互评评分事件命令（{@link CredScorePort#publishReviewScore(ReviewScoreCommand)} 的入参）。
 *
 * <p><b>为什么 {@code source} / {@code eventType} 不在命令里</b>：它们是 TRADE 的固定口径
 * （C-13：{@code source=TRADE}、{@code eventType=TRADE_REVIEW}），由客户端写死，避免调用方
 * 传错来源或事件类型；{@code bizId} 按 Ruling 1 由调用方给（互评号，CRED 的幂等键）。</p>
 *
 * <p><b>{@code points} 的口径</b>：C-13 只定「整数分、带符号」，量纲与上限仍待 CRED 确认
 * （{@code P-25} ③）。本类<b>不自拟</b>换算规则，由互评用例按已定口径传入
 * （{@code BigDecimal} 与 CRED 契约的 {@code type: number} 对齐）。</p>
 *
 * @param subjectId   被评主体编号（被评方是买家 → {@code PERSON}，卖家 → {@code MERCHANT}）
 * @param subjectType CRED {@code ScoreSubjectType}：{@code MERCHANT} / {@code PERSON} / {@code SUPPLIER}
 * @param points      分值变动（整数分，带符号；量纲待 {@code P-25} ③ 收口）
 * @param bizId       来源业务单号 = 互评号（幂等键，CRED 重复 {@code bizId} 不二次计分）
 */
public record ReviewScoreCommand(
        String subjectId,
        String subjectType,
        BigDecimal points,
        String bizId) {
}
