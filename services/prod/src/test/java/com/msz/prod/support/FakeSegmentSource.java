package com.msz.prod.support;

import com.msz.common.idgen.SegmentSource;
import java.util.ArrayList;
import java.util.List;

/**
 * {@link SegmentSource} 的测试替身：返回固定号段，或按指令失败（模拟 L2/L3 两条路径）。
 *
 * <p>{@code nextRange} 永远返回构造时给定的 {@code [start, end]}，并记录被请求的 {@code bizTag}
 * （断言「L2 切号段后按业务标签分账」）。</p>
 */
public final class FakeSegmentSource implements SegmentSource {

    private final long start;
    private final long end;
    private final RuntimeException failure;
    private final List<String> requestedTags = new ArrayList<>();

    private FakeSegmentSource(long start, long end, RuntimeException failure) {
        this.start = start;
        this.end = end;
        this.failure = failure;
    }

    /** 正常返回号段 {@code [start, end]}（含端点）。 */
    public static FakeSegmentSource range(long start, long end) {
        if (end < start) {
            throw new IllegalArgumentException("号段右端不得小于左端: " + start + " > " + end);
        }
        return new FakeSegmentSource(start, end, null);
    }

    /** 号段不可用（L3）：每次领取都抛出给定异常。 */
    public static FakeSegmentSource failing(RuntimeException failure) {
        return new FakeSegmentSource(0L, 0L, failure);
    }

    @Override
    public synchronized long[] nextRange(String bizTag) {
        requestedTags.add(bizTag);
        if (failure != null) {
            throw failure;
        }
        return new long[] {start, end};
    }

    /** 已被请求的 bizTag 序列（断言号段轨按 tag 分账）。 */
    public synchronized List<String> requestedTags() {
        return List.copyOf(requestedTags);
    }
}