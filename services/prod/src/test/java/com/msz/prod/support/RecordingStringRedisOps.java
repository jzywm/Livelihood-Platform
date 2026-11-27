package com.msz.prod.support;

import com.msz.common.redis.StringRedisOps;
import java.util.ArrayList;
import java.util.List;

/**
 * 会记录调用的 {@link StringRedisOps} 替身：委托 {@link FakeStringRedisOps} 做内存语义，
 * 额外记录「读了哪些键 / 写了哪些键 / 有没有 expire / getDel」。
 *
 * <p>推荐快照的两个关键断言都靠它给出证据：</p>
 * <ul>
 *   <li>「每次请求只读一个版本」→ {@link #reads()} 里不应出现第二个快照键；
 *       跨日回退时应当是「今日键 → 昨日键」这一次顺序读，读完定版；</li>
 *   <li>「生成失败不删旧键、不改 TTL」→ {@link #expires()} 与 {@link #deletes()} 必须为空。</li>
 * </ul>
 */
public final class RecordingStringRedisOps implements StringRedisOps {

    private final FakeStringRedisOps delegate = new FakeStringRedisOps();

    private final List<String> reads = new ArrayList<>();

    private final List<String> written = new ArrayList<>();

    private final List<String> expires = new ArrayList<>();

    private final List<String> deletes = new ArrayList<>();

    @Override
    public Long incr(String key) {
        return delegate.incr(key);
    }

    @Override
    public Boolean expire(String key, long seconds) {
        expires.add(key);
        return delegate.expire(key, seconds);
    }

    @Override
    public String get(String key) {
        reads.add(key);
        return delegate.get(key);
    }

    @Override
    public String getDel(String key) {
        deletes.add(key);
        return delegate.getDel(key);
    }

    @Override
    public Boolean setNx(String key, String value, long ttlSeconds) {
        written.add(key);
        return delegate.setNx(key, value, ttlSeconds);
    }

    @Override
    public Object eval(String script, List<String> keys, List<String> args) {
        return delegate.eval(script, keys, args);
    }

    /** 被 {@code get} 读过的键（按调用顺序）。 */
    public List<String> reads() {
        return List.copyOf(reads);
    }

    /** 被 {@code setNx} 尝试写过的键（按调用顺序，含写入失败的重试）。 */
    public List<String> written() {
        return List.copyOf(written);
    }

    /** 被 {@code expire} 续期过的键（推荐链路里必须为空：失败时不动旧 TTL）。 */
    public List<String> expires() {
        return List.copyOf(expires);
    }

    /** 被 {@code getDel} 删除过的键（推荐链路里必须为空：失败时不删旧键）。 */
    public List<String> deletes() {
        return List.copyOf(deletes);
    }

    /** 清空调用记录（不动已写入的键）：用于「先造好前置快照，再只观察被测请求」的断言。 */
    public void clearCalls() {
        reads.clear();
        written.clear();
        expires.clear();
        deletes.clear();
    }

    /** 直接读值（断言用，不记入 {@link #reads()}）。 */
    public String peek(String key) {
        return delegate.get(key);
    }

    /** 键的 TTL（秒）；未设置返回 {@code null}。 */
    public Long ttlOf(String key) {
        return delegate.ttlOf(key);
    }

    /** 直接写入一个值（构造「昨日快照已存在」等前置状态，不记入调用记录）。 */
    public RecordingStringRedisOps seed(String key, String value, long ttlSeconds) {
        delegate.setNx(key, value, ttlSeconds);
        return this;
    }

    /** 当前已存在的键（快照）。 */
    public List<String> keys() {
        return delegate.keys();
    }
}