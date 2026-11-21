package com.msz.cred.pojo.vo;

import java.math.BigDecimal;

/**
 * 红黑榜单条响应（契约 {@code RedBlackItem}，openapi.yaml:1127）。
 *
 * <p><b>口径 P-19</b>：不返回排队/分流字段（契约与 er.md 均无）。</p>
 *
 * @param subjectId   对外主体号
 * @param name        主体名称（脱敏公示，R-03）
 * @param subjectType 主体类型
 * @param score       上榜时分数
 * @param listType    RED / BLACK
 * @param reason      上榜原因（脱敏）
 * @param updatedAt   更新时间（ISO-8601 instant）
 */
public record RedBlackItemView(String subjectId, String name, String subjectType, BigDecimal score,
                               String listType, String reason, String updatedAt) {
}