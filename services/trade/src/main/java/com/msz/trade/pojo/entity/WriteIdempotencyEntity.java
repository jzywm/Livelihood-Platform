package com.msz.trade.pojo.entity;

import java.time.LocalDateTime;

/**
 * {@code trade_write_idempotency} 行载体（任务 4.1 / 4.2 / design D6 / Ruling G12）。
 *
 * <p><b>为什么落库而不是只靠 Redis</b>：本机与 CI 没有 Redis；「同键重放返回首次结果」若只建在
 * Redis 上，无 Redis 时只能 fail-open，重放会落到状态机返回 {@code 3007}，不满足 spec。
 * 本表是幂等记录的唯一事实源，Redis 若存在也只能做前置缓存。</p>
 *
 * <p><b>字段与 {@code _common} 幂等抽象的对应</b>：{@code idemKey} ↔
 * {@code IdempotencyRecord.idempotencyKey}；{@code operation} ↔ 场景名 {@code bizScene}；
 * {@code state=DONE} + 非空 {@code resultSnapshot} ↔ 已完成记录（重放原样返回）；
 * {@code state=IN_PROGRESS} ↔ 占位记录（{@code isPending()}）。</p>
 *
 * <p>本类只有属性访问器、无业务方法（07 号 G-08）。</p>
 */
public class WriteIdempotencyEntity {

    /** 幂等作用域键：{@code orderId:operation:客户端 Idempotency-Key}（主键）。 */
    private String idemKey;

    /** 订单 ID（作用域第一维）。 */
    private long orderId;

    /** 操作名：{@code cancel} / {@code accept} / {@code review}（作用域第二维 / 场景名）。 */
    private String operation;

    /** 执行状态：{@code IN_PROGRESS} 已抢占未完成 / {@code DONE} 已完成并回填结果。 */
    private String state;

    /** 首次结果快照（{@code DONE} 时非空；重放原样返回）。 */
    private String resultSnapshot;

    /** 抢占时刻（UTC 墙钟）。 */
    private LocalDateTime createdAt;

    /** 过期时刻（{@code created_at + trade.idempotency-ttl}）。 */
    private LocalDateTime expiresAt;

    public String getIdemKey() {
        return idemKey;
    }

    public void setIdemKey(String idemKey) {
        this.idemKey = idemKey;
    }

    public long getOrderId() {
        return orderId;
    }

    public void setOrderId(long orderId) {
        this.orderId = orderId;
    }

    public String getOperation() {
        return operation;
    }

    public void setOperation(String operation) {
        this.operation = operation;
    }

    public String getState() {
        return state;
    }

    public void setState(String state) {
        this.state = state;
    }

    public String getResultSnapshot() {
        return resultSnapshot;
    }

    public void setResultSnapshot(String resultSnapshot) {
        this.resultSnapshot = resultSnapshot;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getExpiresAt() {
        return expiresAt;
    }

    public void setExpiresAt(LocalDateTime expiresAt) {
        this.expiresAt = expiresAt;
    }
}