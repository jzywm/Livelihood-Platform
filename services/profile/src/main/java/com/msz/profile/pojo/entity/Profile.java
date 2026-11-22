package com.msz.profile.pojo.entity;

import java.time.LocalDateTime;

/**
 * {@code profile} 行载体（{@code er.md} §6.1，共享主库不分片，1:1 账户）：12 列与 §6.1 数据字典
 * 逐条对齐，字段名 = 列名 camelCase（{@code mapUnderscoreToCamelCase}，见 design D2）。
 *
 * <p><b>JSON 列</b>：{@code tags} / {@code sources} / {@code interests} 一律以 {@link String}
 * 承载 JSON 文本（与 CRED 同口径，JSON 解析在应用层完成）。其中 {@code tags} 是 L1 高敏感标签
 * 快照、{@code sources} 是来源与授权快照，两者经 {@code EncryptedStringTypeHandler}
 * 以 AES-256-GCM 密文落库（{@code er.md} §6.1 / §7.1）；{@code interests} 是用户自愿自述，
 * 明文 JSON。</p>
 *
 * <p><b>枚举列</b>：{@code auth_status}（{@code ENABLED/DISABLED}）与 {@code status}
 * （{@code ACTIVE/DELETED}）用 {@code String} 承载，枚举本体在 domain/model，实体不依赖 domain。</p>
 *
 * <p><b>时间</b>：{@code datetime(3)} 统一 {@link LocalDateTime}（UTC 语义、毫秒精度，
 * 输出时区转换在 vo/application）。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class Profile {

    /** {@code account_id}：bigint UNSIGNED 主键，只读引用 ACC account_id（1:1，不重新发号）。 */
    private long accountId;
    /** {@code tags}：维度标签快照 JSON 文本，L1 密文（AES-256-GCM），脱敏输出。 */
    private String tags;
    /** {@code sources}：数据来源与授权状态快照 JSON 文本，密文落库、脱敏输出。 */
    private String sources;
    /** {@code auth_status}：个性化开关 {@code ENABLED/DISABLED}（关闭 → 推荐回退通用规则）。 */
    private String authStatus;
    /** {@code interests}：主动完善——兴趣/偏好自述 JSON 文本（自愿、可随时修改）。 */
    private String interests;
    /** {@code occupation}：主动完善——职业自述（varchar(50)）。 */
    private String occupation;
    /** {@code city}：主动完善——城市（varchar(50)）。 */
    private String city;
    /** {@code status}：画像生命周期 {@code ACTIVE/DELETED}（删除为软关闭）。 */
    private String status;
    /** {@code deleted_at}：删除时间（软关闭留痕）。 */
    private LocalDateTime deletedAt;
    /** {@code cleanup_deadline}：衍生数据清理期限（删除日 + 30 天）。 */
    private LocalDateTime cleanupDeadline;
    /** {@code created_at}：画像构建时间。 */
    private LocalDateTime createdAt;
    /** {@code updated_at}：最近更新时间（标签重算/主动完善/四权操作）。 */
    private LocalDateTime updatedAt;

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public String getTags() {
        return tags;
    }

    public void setTags(String tags) {
        this.tags = tags;
    }

    public String getSources() {
        return sources;
    }

    public void setSources(String sources) {
        this.sources = sources;
    }

    public String getAuthStatus() {
        return authStatus;
    }

    public void setAuthStatus(String authStatus) {
        this.authStatus = authStatus;
    }

    public String getInterests() {
        return interests;
    }

    public void setInterests(String interests) {
        this.interests = interests;
    }

    public String getOccupation() {
        return occupation;
    }

    public void setOccupation(String occupation) {
        this.occupation = occupation;
    }

    public String getCity() {
        return city;
    }

    public void setCity(String city) {
        this.city = city;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public LocalDateTime getDeletedAt() {
        return deletedAt;
    }

    public void setDeletedAt(LocalDateTime deletedAt) {
        this.deletedAt = deletedAt;
    }

    public LocalDateTime getCleanupDeadline() {
        return cleanupDeadline;
    }

    public void setCleanupDeadline(LocalDateTime cleanupDeadline) {
        this.cleanupDeadline = cleanupDeadline;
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