package com.msz.profile.pojo.entity;

import java.time.LocalDateTime;

/**
 * {@code profile_auth} 行载体（{@code er.md} §6.2，不分片）：7 列逐条对齐，字段名 = 列名 camelCase。
 *
 * <p><b>一行一（账户 × 数据源）</b>：{@code uk_account_source(account_id, source_type)} 幂等复用，
 * 授权/撤回复用原行（撤回置 {@code authorized=false} + {@code revokedAt}），不新增、不删行。</p>
 *
 * <p><b>枚举列</b>：{@code source_type} 六类（{@code REALNAME/RESUME/BEHAVIOR/REVIEW/PURCHASE/MANUAL}）
 * 用 {@code String} 承载，枚举本体在 domain/model。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class ProfileAuth {

    /** {@code auth_id}：bigint UNSIGNED 主键，雪花 ID（内部，无 API 前缀输出）。 */
    private long authId;
    /** {@code account_id}：所属账户（引用 ACC account_id）。 */
    private long accountId;
    /** {@code source_type}：数据源类型，六类之一。 */
    private String sourceType;
    /** {@code authorized}：授权状态（true 授权 / false 撤回），tinyint(1)。 */
    private boolean authorized;
    /** {@code revoked_at}：撤回时间（未撤回为 null）。 */
    private LocalDateTime revokedAt;
    /** {@code created_at}：首次授权时间。 */
    private LocalDateTime createdAt;
    /** {@code updated_at}：最近授权变更时间。 */
    private LocalDateTime updatedAt;

    public long getAuthId() {
        return authId;
    }

    public void setAuthId(long authId) {
        this.authId = authId;
    }

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public String getSourceType() {
        return sourceType;
    }

    public void setSourceType(String sourceType) {
        this.sourceType = sourceType;
    }

    public boolean isAuthorized() {
        return authorized;
    }

    public void setAuthorized(boolean authorized) {
        this.authorized = authorized;
    }

    public LocalDateTime getRevokedAt() {
        return revokedAt;
    }

    public void setRevokedAt(LocalDateTime revokedAt) {
        this.revokedAt = revokedAt;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}