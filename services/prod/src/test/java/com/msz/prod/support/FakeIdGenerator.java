package com.msz.prod.support;

import com.msz.common.idgen.IdGenerator;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

/**
 * {@link IdGenerator} 的测试替身：返回可预测的递增 {@code long}，并记录每次取号使用的 {@code bizTag}。
 *
 * <p>用途：断言 {@code ProdIdGenerator} 的「前缀在应用层拼、bizTag 取 item/favorite/inquiry/seckill」，
 * 不依赖真实雪花号源与 Redis。</p>
 */
public final class FakeIdGenerator implements IdGenerator {

    private final AtomicLong next = new AtomicLong(1L);
    private final List<String> tags = new ArrayList<>();

    @Override
    public synchronized long nextId() {
        return nextId("default");
    }

    @Override
    public synchronized long nextId(String bizTag) {
        tags.add(bizTag);
        return next.getAndIncrement();
    }

    @Override
    public String mode() {
        return "snowflake";
    }

    /** 已请求的 bizTag 序列（按调用顺序）。 */
    public synchronized List<String> tags() {
        return List.copyOf(tags);
    }
}