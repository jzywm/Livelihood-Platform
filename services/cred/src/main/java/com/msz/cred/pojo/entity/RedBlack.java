package com.msz.cred.pojo.entity;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * {@code redblack} 行载体（`er.md` §6.8，红黑榜脱敏公示、不分片）：10 列逐条对齐，
 * 字段名 = 列名 camelCase。
 *
 * <p><b>脱敏快照</b>：{@code name}/{@code reason} 是已脱敏的公示文本（R-03），
 * 本表不再承载 L1/L2 明文，故无 {@link Encrypted} 标注。</p>
 *
 * <p><b>榜单语义</b>：{@code list_type} 为 {@code RED/BLACK}，同一主体至多一榜
 * （{@code uk(subject_type, subject_id)}）；{@code score} 是上榜时快照。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径），阈值判定在 domain。</p>
 */
public class RedBlack {

    /** {@code redblack_id}：bigint UNSIGNED 主键，雪花 ID。 */
    private long redblackId;
    /** {@code subject_type}：{@code SubjectType} 字面量 {@code MERCHANT/PERSON/SUPPLIER}。 */
    private String subjectType;
    /** {@code subject_id}：上榜主体编号。 */
    private long subjectId;
    /** {@code name}：主体名称（脱敏公示，如 张*饭馆）。 */
    private String name;
    /** {@code list_type}：{@code ListType} 字面量 {@code RED/BLACK}。 */
    private String listType;
    /** {@code score}：信用分 0~100（上榜时快照，decimal(5,2)）。 */
    private BigDecimal score;
    /** {@code reason}：上榜原因（脱敏）。 */
    private String reason;
    /** {@code category}：品类（商户榜筛选）。 */
    private String category;
    /** {@code effective_at}：生效时间。 */
    private LocalDateTime effectiveAt;
    /** {@code updated_at}：更新时间。 */
    private LocalDateTime updatedAt;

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
}