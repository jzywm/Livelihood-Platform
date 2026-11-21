package com.msz.cred.pojo.bo;

import java.math.BigDecimal;

/**
 * 评分事件受理结果（应用层流转，{@code ScoreEventService} → {@code ScoreEventController}）。
 *
 * <p>首次上报与同键重放返回<b>同一份</b>首次结果（{@code IdempotencyExecutor} 回放语义）：
 * {@code score}/{@code version} 是首次写入后的快照，重放不会重新读库、也不会再次变更分数。</p>
 *
 * <p><b>字段口径</b>：</p>
 * <ul>
 *   <li>{@code subjectId}：对外主体号（{@code MERCHANT} → {@code m_}、{@code PERSON} → {@code p_}，
 *       供应商为裸十进制；{@code domain/support/BusinessNo} 唯一出处）；</li>
 *   <li>{@code subjectType}：{@code MERCHANT}/{@code PERSON}/{@code SUPPLIER}；</li>
 *   <li>{@code score}：夹紧到 {@code [0,100]} 后的新分；</li>
 *   <li>{@code version}：写入后的版本号（首次建行 = 1，既有行 = 旧版本 + 1）；</li>
 *   <li>{@code updatedAt}：本次写入的 {@code updated_at}（ISO-8601 instant 文本）。</li>
 * </ul>
 */
public record ScoreEventResult(
        String subjectId,
        String subjectType,
        BigDecimal score,
        int version,
        String updatedAt) {
}