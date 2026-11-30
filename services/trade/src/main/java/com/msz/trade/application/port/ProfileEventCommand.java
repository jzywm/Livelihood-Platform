package com.msz.trade.application.port;

import java.time.Instant;

/**
 * 交易行为事件命令（{@link ProfileEventPort#publish(ProfileEventCommand)} 的入参）。
 *
 * <p><b>字段与 PROFILE 契约逐项对应</b>（{@code POST /profile/internal/events}，
 * {@code additionalProperties: false}）：{@code userId → accountId}、{@code eventType → eventType}、
 * {@code bizId → eventId}（幂等键）、{@code occurredAt → ts}、{@code topicKey → topicKey}（品类码，
 * 契约必填）、{@code objectId → objectId}（可选，标的号）。</p>
 *
 * <p><b>为什么不设自由 {@code payload}</b>：父 agent Ruling 1 的表述是「可选 payload」，但 PROFILE
 * 契约对未声明字段一律 {@code 400 + 1002}（R-06 要求携带对话原文必须失败而不是静默剥离），
 * 因此自由 payload <b>无法</b>进入请求体；品类标识与商品标识改为显式字段 {@code topicKey} /
 * {@code objectId}，既满足「载荷只含账户 / 行为类型 / 商品与品类 / 发生时刻」（spec），
 * 也不会被 PROFILE 拒收。该差异已回报父 agent。</p>
 *
 * @param userId     账户标识（→ {@code accountId}）
 * @param eventType  行为类型（脱敏、≤32；TRADE 取值随 {@code P-29} 收口，本类不设枚举）
 * @param bizId      幂等键 = 业务单号（→ {@code eventId}，≤64）
 * @param occurredAt 事件发生时刻（UTC；→ {@code ts}）
 * @param topicKey   品类码（→ {@code topicKey}，契约必填、≤32；无可归属品类时不得上报）
 * @param objectId   标的编号（→ {@code objectId}，商品号；可选、≤64）
 */
public record ProfileEventCommand(
        String userId,
        String eventType,
        String bizId,
        Instant occurredAt,
        String topicKey,
        String objectId) {
}
