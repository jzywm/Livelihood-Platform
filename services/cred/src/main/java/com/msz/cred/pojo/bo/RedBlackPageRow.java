package com.msz.cred.pojo.bo;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * 红黑榜分页行：分页数据与同条件总数由窗口函数 {@code COUNT(*) OVER()} 一次查出。
 *
 * <p>只在列表接口的 SQL 投影中使用；实体 {@code RedBlack} 保持与表列 1:1。</p>
 */
public class RedBlackPageRow {

    private long redblackId;
    private String subjectType;
    private long subjectId;
    private String name;
    private String listType;
    private BigDecimal score;
    private String reason;
    private String category;
    private LocalDateTime effectiveAt;
    private LocalDateTime updatedAt;
    /** 同筛选条件、不受 LIMIT/OFFSET 影响的总行数。 */
    private long totalCount;

    public long getRedblackId() {
        return redblackId;
    }

    public void setRedblackId(long redblackId) {
        this.redblackId = redblackId;
    }

    public String getSubjectType() {
        return subjectType;
    }

    public void setSubjectType(String subjectType) {
        this.subjectType = subjectType;
    }

    public long getSubjectId() {
        return subjectId;
    }

    public void setSubjectId(long subjectId) {
        this.subjectId = subjectId;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getListType() {
        return listType;
    }

    public void setListType(String listType) {
        this.listType = listType;
    }

    public BigDecimal getScore() {
        return score;
    }

    public void setScore(BigDecimal score) {
        this.score = score;
    }

    public String getReason() {
        return reason;
    }

    public void setReason(String reason) {
        this.reason = reason;
    }

    public String getCategory() {
        return category;
    }

    public void setCategory(String category) {
        this.category = category;
    }

    public LocalDateTime getEffectiveAt() {
        return effectiveAt;
    }

    public void setEffectiveAt(LocalDateTime effectiveAt) {
        this.effectiveAt = effectiveAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }

    public long getTotalCount() {
        return totalCount;
    }

    public void setTotalCount(long totalCount) {
        this.totalCount = totalCount;
    }
}
