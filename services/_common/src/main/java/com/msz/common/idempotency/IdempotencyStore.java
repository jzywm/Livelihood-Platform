package com.msz.common.idempotency;

/**
 * 幂等记录存储抽象（design D2）：只承载「抢占槽位 / 回填结果 / 读取 / 释放」四类操作，
 * 不绑定任何业务表、Mapper 或数据库方言。
 *
 * <p>生产实现在 {@link RedisIdempotencyStore}，依赖 {@code com.msz.common.redis.StringRedisOps} 操作抽象；
 * 服务侧可另按自身存储替换实现，执行器行为不变。</p>
 */
public interface IdempotencyStore {

    /** 抢占槽位：仅当幂等键不存在时写入占位记录并返回 {@code true}；已存在返回 {@code false}。 */
    boolean claim(IdempotencyRecord record, long ttlSeconds);

    /** 回填首次执行结果：首次写入生效，不覆盖已存在的结果。 */
    void complete(IdempotencyRecord record, long ttlSeconds);

    /**
     * 按幂等键读取记录。
     *
     * @return 未抢占返回 {@code null}；已抢占未回填时返回 {@link IdempotencyRecord#isPending()} 为真的占位记录
     */
    IdempotencyRecord find(String idempotencyKey);

    /** 释放幂等键（首次执行失败时调用），使同一键可被重试。 */
    void release(String idempotencyKey);
}
