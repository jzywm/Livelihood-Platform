package com.msz.acc.application;

import com.msz.acc.domain.support.AccBusinessException;
import com.msz.common.idempotency.IdempotencyException;
import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.common.idempotency.IdempotencyStore;

import java.util.Objects;
import java.util.function.Supplier;

/**
 * ACC 幂等写入口（design D4）：执行器统一用 _common 的 {@link IdempotencyExecutor}，
 * ACC 不再持有私有执行逻辑；本类只做一件事——把公共层的平台业务码翻译成 ACC 业务异常，
 * 使 {@code GlobalExceptionHandler} 仍按既有口径产出统一包络（缺键 1001 → 400、同键冲突 3008 → 422）。
 */
public final class IdempotentWrites {

    private final IdempotencyExecutor executor;

    public IdempotentWrites(IdempotencyStore store) {
        this.executor = new IdempotencyExecutor(Objects.requireNonNull(store, "store"));
    }

    /**
     * 幂等执行：首次执行 {@code action} 并回填首次结果，同键重放返回首次结果。
     *
     * @throws AccBusinessException 缺键 1001 / 同键冲突或首次执行未完成 3008
     */
    public String run(String scene, String key, Supplier<String> action) {
        try {
            return executor.execute(scene, key, action);
        } catch (IdempotencyException e) {
            throw new AccBusinessException(e.getCode(), e.getMessage());
        }
    }
}
