package com.msz.profile.pojo.entity;

import java.time.LocalDateTime;

/**
 * {@code profile_audit} 行载体（{@code er.md} §6.3，不分片，只增不改）：6 列逐条对齐，
 * 字段名 = 列名 camelCase。
 *
 * <p><b>只增不改</b>：审计表没有 UPDATE / DELETE 路径（{@code er.md} §3 / §7.3），实体只承载
 * 插入与查询所需字段；{@code repository/ProfileAuditMapper} 也只声明 INSERT / SELECT。</p>
 *
 * <p><b>枚举列</b>：{@code action} 五类（{@code VIEW/UPDATE/AUTH/OPT_OUT/DELETE}）用
 * {@code String} 承载，对齐 {@code AuditItem.action}。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class ProfileAudit {

    /** {@code audit_id}：bigint UNSIGNED 主键，雪花 ID（API 输出 {@code aud_} 前缀）。 */
    private long auditId;
    /** {@code account_id}：所属账户（仅本人可见，越权 2002）。 */
    private long accountId;
    /** {@code action}：操作类型 {@code VIEW/UPDATE/AUTH/OPT_OUT/DELETE}。 */
    private String action;
    /** {@code detail}：操作明细（varchar(500)，不含敏感明文）。 */
    private String detail;
    /** {@code snapshot}：操作前后快照 JSON 文本（脱敏存储）。 */
    private String snapshot;
    /** {@code created_at}：操作时间。 */
    private LocalDateTime createdAt;

    public long getAuditId() {
        return auditId;
    }

    public void setAuditId(long auditId) {
        this.auditId = auditId;
    }

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public String getAction() {
        return action;
    }

    public void setAction(String action) {
        this.action = action;
    }

    public String getDetail() {
        return detail;
    }

    public void setDetail(String detail) {
        this.detail = detail;
    }

    public String getSnapshot() {
        return snapshot;
    }

    public void setSnapshot(String snapshot) {
        this.snapshot = snapshot;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }
}