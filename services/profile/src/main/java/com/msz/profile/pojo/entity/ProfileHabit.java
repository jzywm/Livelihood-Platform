package com.msz.profile.pojo.entity;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * {@code profile_habit} 行载体（{@code er.md} §6.6 / §7.6，<b>不分片</b>）：14 列逐条对齐，字段名 = 列名
 * camelCase。
 *
 * <p><b>业务号来自 AICORE</b>：{@code habit_id} 是 {@code hab_} + UUID 的 varchar(32)，由 AICORE 计算
 * 产出，PROFILE <b>原样落库、不重新发号</b>（design D4；{@code er.md} §5.4 跨语言 ID 边界）。</p>
 *
 * <p><b>覆盖写</b>：{@code uk_account_habit(account_id, habit_type, topic_key)} 承重算覆盖——同一账户
 * 重算后行数不变，{@code habit_id} 换成 AICORE 本次下发值（不保留多版本历史，design D4）。</p>
 *
 * <p><b>状态机</b>：{@code status} 三态（{@code ACTIVE / DISABLED / DELETED}）由 4.x 的四权与联动
 * 维护；3.x 的重算只写 {@code ACTIVE} 行，<b>不改</b>已停用/已删除行（R7）。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class ProfileHabit {

    /** {@code habit_id}：varchar(32) 业务号 {@code hab_} + UUID，由 AICORE 发号。 */
    private String habitId;
    /** {@code account_id}：所属账户，<b>唯一键成员</b>。 */
    private long accountId;
    /** {@code habit_type}：习惯类型六类之一（{@code HabitType}）。 */
    private String habitType;
    /** {@code topic_key}：习惯主题键（品类码 / 价格带 / 时段 / 供应商 / 渠道），<b>唯一键成员</b>。 */
    private String topicKey;
    /** {@code weight}：习惯权重 0~1（同 habit_type 内归一化），明文存、需参与 SQL 排序。 */
    private BigDecimal weight;
    /** {@code confidence}：置信度 0~1（样本不足示弱）。 */
    private BigDecimal confidence;
    /** {@code sample_count}：支撑样本量（决策事件条数）。 */
    private int sampleCount;
    /** {@code sample_source}：样本来源诚信标记 {@code BEHAVIOR / PURCHASE / MIXED}。 */
    private String sampleSource;
    /** {@code evidence}：典型证据 JSON（1~3 条 {@code {summary, occurredAt}}，可解释、不含人格标签）。 */
    private String evidence;
    /** {@code status}：生命周期 {@code ACTIVE / DISABLED / DELETED}。 */
    private String status;
    /** {@code first_seen_at}：首次观测时间（覆盖写不改它）。 */
    private LocalDateTime firstSeenAt;
    /** {@code last_seen_at}：最近观测时间（滚动窗口内）。 */
    private LocalDateTime lastSeenAt;
    /** {@code deleted_at}：软删时间（随画像删除；3.x 不写）。 */
    private LocalDateTime deletedAt;
    /** {@code cleanup_deadline}：衍生数据清理期限（= 画像删除日 + 30 天；3.x 不写）。 */
    private LocalDateTime cleanupDeadline;
    /** {@code updated_at}：最近重算时间。 */
    private LocalDateTime updatedAt;

    public String getHabitId() {
        return habitId;
    }

    public void setHabitId(String habitId) {
        this.habitId = habitId;
    }

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public String getHabitType() {
        return habitType;
    }

    public void setHabitType(String habitType) {
        this.habitType = habitType;
    }

    public String getTopicKey() {
        return topicKey;
    }

    public void setTopicKey(String topicKey) {
        this.topicKey = topicKey;
    }

    public BigDecimal getWeight() {
        return weight;
    }

    public void setWeight(BigDecimal weight) {
        this.weight = weight;
    }

    public BigDecimal getConfidence() {
        return confidence;
    }

    public void setConfidence(BigDecimal confidence) {
        this.confidence = confidence;
    }

    public int getSampleCount() {
        return sampleCount;
    }

    public void setSampleCount(int sampleCount) {
        this.sampleCount = sampleCount;
    }

    public String getSampleSource() {
        return sampleSource;
    }

    public void setSampleSource(String sampleSource) {
        this.sampleSource = sampleSource;
    }

    public String getEvidence() {
        return evidence;
    }

    public void setEvidence(String evidence) {
        this.evidence = evidence;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public LocalDateTime getFirstSeenAt() {
        return firstSeenAt;
    }

    public void setFirstSeenAt(LocalDateTime firstSeenAt) {
        this.firstSeenAt = firstSeenAt;
    }

    public LocalDateTime getLastSeenAt() {
        return lastSeenAt;
    }

    public void setLastSeenAt(LocalDateTime lastSeenAt) {
        this.lastSeenAt = lastSeenAt;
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

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}