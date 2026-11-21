package com.msz.common.idempotency;

import com.msz.common.api.ErrorCode;

import java.util.Objects;
import java.util.function.Supplier;

/**
 * 幂等键执行器（公共能力，design D4）：把「首次结果回放 vs 冲突拒绝」的唯一口径收敛到公共层。
 *
 * <p>流程：抢占槽位（{@link IdempotencyStore#claim}）成功即首次——执行 {@code action} 并回填结果；
 * 抢占失败即重复——读首次结果原样返回。同一键被其它场景复用、或首次执行未在等待窗内完成时，
 * 抛 {@link IdempotencyException}（业务码 3008 幂等冲突）；缺键抛 1001 参数缺失。</p>
 *
 * <p>本类只依赖 {@link IdempotencyStore} 抽象，不含任何业务域字段与 Mapper 依赖，资金类服务直接复用。</p>
 */
public final class IdempotencyExecutor {

    /** 默认幂等记录保留时长：24 小时。 */
    public static final long DEFAULT_TTL_SECONDS = 86_400L;

    private static final long AWAIT_TIMEOUT_NANOS = 2_000_000_000L;
    private static final long POLL_INTERVAL_MILLIS = 5L;

    private final IdempotencyStore store;
    private final long ttlSeconds;

    public IdempotencyExecutor(IdempotencyStore store) {
        this(store, DEFAULT_TTL_SECONDS);
    }

    public IdempotencyExecutor(IdempotencyStore store, long ttlSeconds) {
        this.store = Objects.requireNonNull(store, "store");
        if (ttlSeconds <= 0) {
            throw new IllegalArgumentException("ttlSeconds must be positive: " + ttlSeconds);
        }
        this.ttlSeconds = ttlSeconds;
    }

    /**
     * 幂等执行：首次执行 {@code action} 并回填结果，同键重放返回首次结果。
     *
     * @param scene  业务场景名（仅用于识别跨场景复用同一键，不参与结果判定）
     * @param key    客户端提交的 Idempotency-Key 取值
     * @param action 首次执行的实际业务动作，其返回值即首次结果
     * @return 首次结果（首次执行的原值，或重放时读到的首次结果）
     */
    public String execute(String scene, String key, Supplier<String> action) {
        String checkedScene = requireText(scene, "bizScene");
        String checkedKey = requireText(key, "idempotencyKey");
        Objects.requireNonNull(action, "action");

        if (store.claim(IdempotencyRecord.pending(checkedKey, checkedScene), ttlSeconds)) {
            return runFirst(checkedKey, checkedScene, action);
        }
        return replay(checkedKey, checkedScene);
    }

    private String runFirst(String key, String scene, Supplier<String> action) {
        String payload;
        try {
            payload = action.get();
        } catch (RuntimeException e) {
            store.release(key);
            throw e;
        }
        if (payload == null) {
            store.release(key);
            throw new IdempotencyException(ErrorCode.INTERNAL_ERROR, "幂等动作未返回首次结果: " + key);
        }
        store.complete(IdempotencyRecord.completed(key, scene, payload), ttlSeconds);
        return payload;
    }

    private String replay(String key, String scene) {
        IdempotencyRecord record = requireOwned(key, scene);
        long deadline = System.nanoTime() + AWAIT_TIMEOUT_NANOS;
        while (record.isPending() && System.nanoTime() < deadline) {
            sleep(POLL_INTERVAL_MILLIS);
            record = requireOwned(key, scene);
        }
        if (record.isPending()) {
            throw conflict(key, "首次执行未在等待窗内完成");
        }
        return record.responsePayload();
    }

    private IdempotencyRecord requireOwned(String key, String scene) {
        IdempotencyRecord record = store.find(key);
        if (record == null) {
            throw conflict(key, "占位记录已过期");
        }
        if (!scene.equals(record.bizScene())) {
            throw conflict(key, "键已被场景 " + record.bizScene() + " 占用");
        }
        return record;
    }

    private static String requireText(String value, String name) {
        if (value == null || value.isBlank()) {
            throw new IdempotencyException(ErrorCode.PARAM_MISSING, "缺少 " + name);
        }
        return value;
    }

    private static IdempotencyException conflict(String key, String detail) {
        return new IdempotencyException(ErrorCode.IDEMPOTENCY_CONFLICT,
                ErrorCode.message(ErrorCode.IDEMPOTENCY_CONFLICT) + ": " + key + "（" + detail + "）");
    }

    private static void sleep(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
