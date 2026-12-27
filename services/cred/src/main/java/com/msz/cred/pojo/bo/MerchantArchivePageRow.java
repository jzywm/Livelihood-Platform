package com.msz.cred.pojo.bo;

import java.math.BigDecimal;

/**
 * 找好店分页行：分页数据与同条件总数由窗口函数 {@code COUNT(*) OVER()} 一次查出。
 *
 * <p>只在列表接口的 SQL 投影中使用；实体 {@code MerchantArchive} 保持与表列 1:1。</p>
 */
public class MerchantArchivePageRow {

    private long merchantId;
    private String name;
    private String category;
    private BigDecimal creditScore;
    private BigDecimal reviewRate;
    private BigDecimal complaintRate;
    /** 同筛选条件、不受 LIMIT/OFFSET 影响的总行数。 */
    private long totalCount;

    public long getMerchantId() {
        return merchantId;
    }

    public void setMerchantId(long merchantId) {
        this.merchantId = merchantId;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getCategory() {
        return category;
    }

    public void setCategory(String category) {
        this.category = category;
    }

    public BigDecimal getCreditScore() {
        return creditScore;
    }

    public void setCreditScore(BigDecimal creditScore) {
        this.creditScore = creditScore;
    }

    public BigDecimal getReviewRate() {
        return reviewRate;
    }

    public void setReviewRate(BigDecimal reviewRate) {
        this.reviewRate = reviewRate;
    }

    public BigDecimal getComplaintRate() {
        return complaintRate;
    }

    public void setComplaintRate(BigDecimal complaintRate) {
        this.complaintRate = complaintRate;
    }

    public long getTotalCount() {
        return totalCount;
    }

    public void setTotalCount(long totalCount) {
        this.totalCount = totalCount;
    }
}
