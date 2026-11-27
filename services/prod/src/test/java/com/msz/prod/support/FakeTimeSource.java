package com.msz.prod.support;

import com.msz.common.idgen.TimeSource;

/**
 * {@link TimeSource} 的可控测试替身：两种模式，覆盖发号单测的「趋势递增」与「时钟回拨」两类场景。
 *
 * <ul>
 *   <li><b>脚本模式</b>（{@link #FakeTimeSource(long...)}）：按给定序列逐次返回，用尽后重复最后一个值；
 *       用于精确编排「先 t、再 t-500、再回到 t」的回拨剧本。</li>
 *   <li><b>递增模式</b>（{@link #advancing(long, long)}）：每次调用返回 {@code start + n*step}，
 *       用于批量取号时天然跨毫秒，避免序列号耗尽触发自旋。</li>
 * </ul>
 *
 * <p>不引入 Mockito 打时钟：回拨剧本需要「第几次调用返回什么」的确定性，脚本比连续 stub 更可读。</p>
 */
public final class FakeTimeSource implements TimeSource {

    private final long[] script;
    private final long step;
    private final boolean advancing;
    private long nextValue;
    private int cursor;

    /** 脚本模式：按序列返回，用尽后重复最后一个值。 */
    public FakeTimeSource(long... script) {
        if (script == null || script.length == 0) {
            throw new IllegalArgumentException("脚本至少需要一个时间值");
        }
        this.script = script.clone();
        this.advancing = false;
        this.step = 0L;
        this.nextValue = 0L;
    }

    private FakeTimeSource(long start, long step) {
        this.script = null;
        this.advancing = true;
        this.step = step;
        this.nextValue = start;
    }

    /** 递增模式：{@code millis(n) = start + n * step}。 */
    public static FakeTimeSource advancing(long start, long step) {
        if (step <= 0) {
            throw new IllegalArgumentException("递增步长必须为正: " + step);
        }
        return new FakeTimeSource(start, step);
    }

    @Override
    public synchronized long millis() {
        if (advancing) {
            long value = nextValue;
            nextValue += step;
            return value;
        }
        long value = script[Math.min(cursor, script.length - 1)];
        cursor++;
        return value;
    }

    /** 已被读取的次数（脚本模式下用于断言「退避确实重读了时钟」）。 */
    public synchronized int calls() {
        return cursor;
    }
}