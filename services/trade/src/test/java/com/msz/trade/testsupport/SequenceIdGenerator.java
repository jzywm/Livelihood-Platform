package com.msz.trade.testsupport;

import com.msz.common.idgen.IdGenerator;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 自增号源替身（单测不依赖雪花/Redis）：每次取值 +1，保证订单/托管/事件三个号互不相同。
 *
 * <p>生产号源是 {@code _common} 的雪花 + 号段双轨（见 {@code config/TradeOrderConfiguration}）；
 * 本替身只用于「三条写用例的行为」测试，不参与发号算法验证。</p>
 */
public final class SequenceIdGenerator implements IdGenerator {

    private final AtomicLong cursor = new AtomicLong(1_000L);

    @Override
    public long nextId() {
        return cursor.incrementAndGet();
    }

    @Override
    public long nextId(String bizTag) {
        return cursor.incrementAndGet();
    }

    @Override
    public String mode() {
        return "test";
    }
}