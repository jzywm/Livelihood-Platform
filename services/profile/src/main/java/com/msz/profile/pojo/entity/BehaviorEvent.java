package com.msz.profile.pojo.entity;

import java.time.LocalDateTime;

/**
 * {@code behavior_event} 行载体（{@code er.md} §6.4，<b>按月分表</b> {@code behavior_event_YYYYMM}）：
 * 6 列逐条对齐，字段名 = 列名 camelCase。
 *
 * <p><b>只增不改</b>：本表是行为事件流水，应用层不得 UPDATE / DELETE（{@code er.md} §7.4；库层回收写权限）。</p>
 *
 * <p><b>幂等（{@code uk_account_source_event}）</b>：{@code (account_id, source_event_id)} 唯一，
 * 其中 {@code source_event_id} 是<b>调用方幂等键</b>（{@code POST /profile/internal/events} 的
 * {@code eventId}，或 MQ 生产方消息 id），与 PROFILE 自发号的雪花 {@code event_id} 分离
 * （{@code er.md} §5.4 / §6.4）。重试命中唯一键即返回、不改计数。</p>
 *
 * <p><b>脱敏（R-06 / spec「对话原文不入库」）</b>：{@code payload} 只放白名单字段的规范化结果
 * （事件类型 / 品类码 / 标的号 / 时间），<b>不含任何自由文本与对话原文</b>；写入前由
 * {@code application/profile/BehaviorEventService} 组装，调用方无自由文本字段可传。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class BehaviorEvent {

    /** {@code event_id}：bigint UNSIGNED 主键，PROFILE 雪花 ID（内部，无 API 前缀输出）。 */
    private long eventId;
    /** {@code account_id}：所属账户，<b>分表键</b>（与 event_type 组合）。 */
    private long accountId;
    /** {@code source_event_id}：调用方幂等键（eventId / MQ 消息 id），唯一键成员。 */
    private String sourceEventId;
    /** {@code event_type}：行为类型（脱敏，不含对话原文），<b>分表键</b>。 */
    private String eventType;
    /** {@code payload}：事件载荷 JSON（脱敏，只含白名单字段）。 */
    private String payload;
    /** {@code created_at}：事件时间（UTC），<b>按月分表路由键</b>。 */
    private LocalDateTime createdAt;

    public long getEventId() {
        return eventId;
    }

    public void setEventId(long eventId) {
        this.eventId = eventId;
    }

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public String getSourceEventId() {
        return sourceEventId;
    }

    public void setSourceEventId(String sourceEventId) {
        this.sourceEventId = sourceEventId;
    }

    public String getEventType() {
        return eventType;
    }

    public void setEventType(String eventType) {
        this.eventType = eventType;
    }

    public String getPayload() {
        return payload;
    }

    public void setPayload(String payload) {
        this.payload = payload;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }
}