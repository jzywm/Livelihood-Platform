package com.msz.trade.testsupport;

import com.msz.common.idempotency.IdempotencyRecord;
import com.msz.common.idempotency.IdempotencyStore;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 幂等存储替身（任务 4.1 / 4.2 用例）：内存 Map 模拟 {@code _common} 的
 * 槽位 + 结果两键语义（{@code SET NX} 抢占、首次结果回填后不再覆盖）。
 *
 * <p>不连 Redis，也不连数据库；{@code fail} 置 true 时所有方法抛异常，用来验证
 * 存储不可用时调用方不会把异常吞成「首次结果」——生产语义由
 * {@code repository/JdbcWriteIdempotencyStore} + {@code WriteIdempotencyMysqlTest} 覆盖。</p>
 */
public final class InMemoryIdempotencyStore implements IdempotencyStore {

    private final Map<String, IdempotencyRecord> records = new ConcurrentHashMap<>();

    private boolean fail;

    /** 模拟存储不可用（所有操作抛异常）。 */
    public InMemoryIdempotencyStore failing() {
        this.fail = true;
        return this;
    }

    @Override
    public boolean claim(IdempotencyRecord record, long ttlSeconds) {
        checkAvailable();
        return records.putIfAbsent(record.idempotencyKey(), record) == null;
    }

    @Override
    public void complete(IdempotencyRecord record, long ttlSeconds) {
        checkAvailable();
        records.compute(record.idempotencyKey(), (key, current) -> {
            if (current == null || !current.isPending()) {
                return current == null ? record : current;
            }
            return new IdempotencyRecord(
                    current.idempotencyKey(), current.bizScene(), record.responseCode(),
                    record.responsePayload(), Instant.now());
        });
    }

    @Override
    public IdempotencyRecord find(String idempotencyKey) {
        checkAvailable();
        return records.get(idempotencyKey);
    }

    @Override
    public void release(String idempotencyKey) {
        checkAvailable();
        records.remove(idempotencyKey);
    }

    /** 当前记录数（用例断言槽位是否释放/保留）。 */
    public int size() {
        return records.size();
    }

    private void checkAvailable() {
        if (fail) {
            throw new IllegalStateException("模拟幂等存储不可用（测试替身）");
        }
    }
}