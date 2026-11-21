package com.msz.cred.pojo.dto;

import java.math.BigDecimal;

/**
 * 评分事件上报入参（服务端间，契约 {@code x-external-interfaces} 的
 * {@code POST /cred/score/events} requestBody，openapi.yaml:1185-1209）。
 *
 * <p><b>字段即契约</b>：{@code subjectId}/{@code subjectType}/{@code eventType}/{@code points}/
 * {@code source}/{@code bizId} 六个字段均 {@code required}；必填与格式校验在应用层
 * {@code ScoreEventService}（缺失 → 1001，非法 → 1002），本记录不含业务方法（G-08）。</p>
 *
 * <p><b>points</b>：分值变动（正负）。用 {@link BigDecimal} 与 {@code credit_score.score} 的
 * {@code decimal(5,2)} 对齐（er.md §6.7），不用 {@code double}/{@code int}，避免浮点误差与精度丢失。</p>
 *
 * <p><b>source + bizId</b>：二者共同构成服务端幂等键
 * （{@code cred:score:event:{source}:{bizId}}，design D7）。</p>
 */
public record ScoreEventRequest(
        String subjectId,
        String subjectType,
        String eventType,
        BigDecimal points,
        String source,
        String bizId) {
}