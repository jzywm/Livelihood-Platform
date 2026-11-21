package com.msz.acc.repository;

import com.msz.common.idempotency.IdempotencyRecord;
import com.msz.common.idempotency.IdempotencyStore;

import java.util.Objects;

/**
 * {@link IdempotencyStore} 的 ACC 侧实现（design D4）：存储仍是 {@code acc_idempotency_record}
 * （唯一事实源 {@code uk_idempotency_key}），**不**切换到 _common 的 Redis 实现。
 *
 * <p>四类操作与既有 Mapper 的对应关系：{@code claim} → {@code INSERT IGNORE}（affected==1 即抢占成功）；
 * {@code complete} → 仅当 payload 仍为空时回填（首次写入生效，不覆盖已有结果）；
 * {@code find} → 按唯一键读取（行即记录，payload 为空即占位态）；{@code release} → 空实现（见下）。</p>
 *
 * <p><b>{@code release} 为空实现的依据</b>：ACC 的幂等槽位由**请求级事务边界**释放——动作抛异常时
 * {@code TransactionBoundaryFilter} 回滚本请求会话，占位行随回滚消失（真实库装配层测试
 * 「3.4 幂等槽位随事务释放：失败不留占位」即此口径，与迁移前的 {@code IdempotencyGuard} 一致）；
 * 且最小权限账号 {@code acc_app} 在 {@code acc_idempotency_record} 上只有 SELECT/INSERT/UPDATE
 * （{@code V2__acc_grants.sql}），显式 DELETE 会以权限拒绝覆盖掉真实业务异常。</p>
 *
 * <p>{@code ttlSeconds} 同理不参与实现：{@code acc_idempotency_record} 无过期列，记录保留时长
 * 与迁移前完全相同（不借迁移引入新的清理语义）。</p>
 */
public final class JdbcIdempotencyStore implements IdempotencyStore {

    private final IdempotencyRecordMapper mapper;

    public JdbcIdempotencyStore(IdempotencyRecordMapper mapper) {
        this.mapper = Objects.requireNonNull(mapper, "mapper");
    }

    @Override
    public boolean claim(IdempotencyRecord record, long ttlSeconds) {
        return mapper.insertIgnore(record.bizScene(), record.idempotencyKey(), record.responseCode(), "") == 1;
    }

    @Override
    public void complete(IdempotencyRecord record, long ttlSeconds) {
        mapper.updateResult(record.idempotencyKey(), record.responseCode(), record.responsePayload());
    }

    @Override
    public IdempotencyRecord find(String idempotencyKey) {
        return mapper.selectByKey(idempotencyKey);
    }

    @Override
    public void release(String idempotencyKey) {
        // 见类注释：槽位随请求级事务回滚释放，acc_app 无 DELETE 权限，故不做显式删除。
    }
}
