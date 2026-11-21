package com.msz.cred.pojo.vo;

import java.math.BigDecimal;

/**
 * 评分事件上报响应（服务端间 {@code POST /cred/score/events} 的 {@code Envelope.data}）。
 *
 * <p><b>契约口径</b>：openapi 该 operation 的响应只声明 {@code Envelope}（data 未细分），本 View 只暴露
 * 「写后快照 + 是否受理成功」所需的最小字段：主体号、主体类型、新分、版本、更新时间。前端永不调用本接口
 * （{@code x-external-interfaces} 已注明），故不新增任何前端展示字段。</p>
 *
 * <p><b>G-09 / G-14</b>：Controller 返回 {@code Envelope<ScoreEventView>}，类型参数以 {@code View} 结尾。</p>
 */
public record ScoreEventView(
        String subjectId,
        String subjectType,
        BigDecimal score,
        int version,
        String updatedAt) {
}