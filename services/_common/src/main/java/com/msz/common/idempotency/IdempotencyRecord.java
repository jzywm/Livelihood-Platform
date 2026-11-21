package com.msz.common.idempotency;

import com.msz.common.api.ErrorCode;

import java.time.Instant;

/**
 * 幂等记录模型（公共层）：一条幂等键从「已抢占槽位」到「已回填首次结果」的不可变快照。
 *
 * <p>只承载幂等语义自身需要的通用字段，不含任何业务域字段、表结构或状态枚举。
 * 场景 {@code bizScene} 由调用方以自有场景名传入（例如 {@code acc.recharge}），公共层不解析其取值，
 * 仅用于识别「同一幂等键被不同场景复用」的冲突。</p>
 */
public record IdempotencyRecord(
        String idempotencyKey,
        String bizScene,
        int responseCode,
        String responsePayload,
        Instant createdAt) {

    /** 占位记录：槽位刚刚抢占成功、首次结果尚未回填。 */
    public static IdempotencyRecord pending(String idempotencyKey, String bizScene) {
        return new IdempotencyRecord(idempotencyKey, bizScene, ErrorCode.OK, "", Instant.now());
    }

    /** 已完成记录：携带首次执行结果，同键重放时原样返回。 */
    public static IdempotencyRecord completed(String idempotencyKey, String bizScene, String responsePayload) {
        return new IdempotencyRecord(idempotencyKey, bizScene, ErrorCode.OK, responsePayload, Instant.now());
    }

    /** 首次结果是否尚未回填（占位态）。 */
    public boolean isPending() {
        return responsePayload == null || responsePayload.isEmpty();
    }
}
