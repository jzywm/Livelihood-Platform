package com.msz.cred.pojo.entity;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * {@code credit_score} 行载体（`er.md` §6.7，信用分唯一权威存储、不分片）：9 列逐条对齐，
 * 字段名 = 列名 camelCase。
 *
 * <p><b>联合主键</b>：本表没有单列 {@code id}，主键是 {@code (subject_type, subject_id)}
 * （`er.md` §5.4、§6.7），故实体用这两个字段共同标识一行，不额外造 {@code id}。</p>
 *
 * <p><b>JSON 列</b>：{@code dims}/{@code deductions} 以 {@link String} 承载 JSON 文本
 * （design「JSON 列在 MyBatis 中按字符串往返」）：{@code dims} = {@code [{name, weight, score}]}，
 * {@code deductions} = {@code [{reason, points, at, appealable}]}；解析失败按 5001 处理。</p>
 *
 * <p><b>无密文列</b>：信用分为 L3 脱敏公示数据，`er.md` §6.7/§7.7 未标注「密文」，
 * 故无 {@link Encrypted} 标注。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径），夹紧/阈值逻辑在 domain。</p>
 */
public class CreditScore {

    /** {@code subject_type}：联合主键之一，{@code SubjectType} 字面量 {@code MERCHANT/PERSON/SUPPLIER}。 */
    private String subjectType;
    /** {@code subject_id}：联合主键之一，主体编号（SUPPLIER 引用 TRACE supplier_id）。 */
    private long subjectId;
    /** {@code score}：信用分 0~100（decimal(5,2)）。 */
    private BigDecimal score;
    /** {@code dims}：维度构成数组，JSON 文本。 */
    private String dims;
    /** {@code deductions}：扣分明细数组，JSON 文本。 */
    private String deductions;
    /** {@code trusted}：放心供应商标识（tinyint(1)，仅 SUPPLIER，默认 false）。 */
    private boolean trusted;
    /** {@code version}：乐观锁版本号（int UNSIGNED）。 */
    private Integer version;
    /** {@code updated_source}：最近更新来源服务（EMP/TRADE/TICKET/AICORE/TRACE）。 */
    private String updatedSource;
    /** {@code updated_at}：更新时间。 */
    private LocalDateTime updatedAt;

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

    public BigDecimal getScore() {
        return score;
    }

    public void setScore(BigDecimal score) {
        this.score = score;
    }

    public String getDims() {
        return dims;
    }

    public void setDims(String dims) {
        this.dims = dims;
    }

    public String getDeductions() {
        return deductions;
    }

    public void setDeductions(String deductions) {
        this.deductions = deductions;
    }

    public boolean isTrusted() {
        return trusted;
    }

    public void setTrusted(boolean trusted) {
        this.trusted = trusted;
    }

    public Integer getVersion() {
        return version;
    }

    public void setVersion(Integer version) {
        this.version = version;
    }

    public String getUpdatedSource() {
        return updatedSource;
    }

    public void setUpdatedSource(String updatedSource) {
        this.updatedSource = updatedSource;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}