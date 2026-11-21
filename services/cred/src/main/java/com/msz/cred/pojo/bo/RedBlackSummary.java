package com.msz.cred.pojo.bo;

import java.math.BigDecimal;

/**
 * 红黑榜单条（应用层结果，CRED-14）。
 *
 * <p><b>脱敏</b>：{@code name} / {@code reason} 均由刷新任务写入已脱敏文本（R-03）。
 * <b>口径 P-19</b>：不实现排队/分流字段（契约与 er.md 都没有这些列）。</p>
 *
 * @param subjectId   对外主体号
 * @param name        主体名称（已脱敏）
 * @param subjectType 主体类型字面量
 * @param score       上榜时分数快照
 * @param listType    RED / BLACK
 * @param reason      上榜原因（已脱敏）
 * @param updatedAt   更新时间（ISO-8601 instant 文本）
 */
public record RedBlackSummary(String subjectId, String name, String subjectType, BigDecimal score,
                              String listType, String reason, String updatedAt) {
}