package com.msz.common.idgen;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 时钟回拨 L1 / L2 两档与号段不可用 fast-fail 的驱动用例。
 *
 * <p>与既有 {@code SnowflakeIdGeneratorTest} 的分工：那边是 UT-F03~F07 的最小冒烟，
 * 这边单独把「L1 退避回到雪花轨且不碰号段」「L2 切轨后连发 ≥1000 个 ID 无重复」
 * 「号段失败或返回非法区间时一个 ID 都不返回」三件事各自断言一次。</p>
 */
class IdGenRollbackTierTest {

    private static final long BASE = SnowflakeIdGenerator.CUSTOM_EPOCH + 1_000_000L;

    /** 每次 millis() 返回当前值并前进一步，用来制造可控回拨与追平。 */
    static final class StepClock implements TimeSource {
        private long now;
        private final long step;

        StepClock(long now, long step) {
            this.now = now;
            this.step = step;
        }

        void moveTo(long value) {
            this.now = value;
        }

        @Override
        public long millis() {
            long value = now;
            now += step;
            return value;
        }
    }

    /** 可控号段源：可发合法区间，也可抛异常或返回非法区间。 */
    static final class RangeSource implements SegmentSource {
        long start = 1L;
        long end = 5_000_000L;
        RuntimeException failure;
        boolean returnsIllegalRange;
        long[] illegalRange;
        int claims;

        @Override
        public long[] nextRange(String bizTag) {
            claims++;
            if (failure != null) {
                throw failure;
            }
            if (returnsIllegalRange) {
                return illegalRange;
            }
            return new long[]{start, end};
        }
    }

    static final class Alerts implements IdGenAlert {
        private final List<Integer> levels = new ArrayList<>();

        @Override
        public void alert(int level, String message) {
            levels.add(level);
        }

        boolean contains(int level) {
            return levels.contains(level);
        }
    }

    static final class Metrics implements IdGenMetrics {
        private long clockRollbackTotal;
        private long segmentFailureTotal;
        private String modeValue = "snowflake";

        @Override
        public void incrementClockRollback() {
            clockRollbackTotal++;
        }

        @Override
        public long clockRollbackTotal() {
            return clockRollbackTotal;
        }

        @Override
        public void recordSegmentIssue() {
        }

        @Override
        public void recordSegmentFailure() {
            segmentFailureTotal++;
        }

        @Override
        public void mode(String mode) {
            this.modeValue = mode;
        }

        @Override
        public String mode() {
            return modeValue;
        }
    }

    @Test
    @DisplayName("3.3 L1: 回拨在预算内退避后回到雪花轨正常发号，且未领用号段")
    void l1_rollback_within_budget_backs_off_then_resumes_snowflake() {
        StepClock clock = new StepClock(BASE, 1L);
        RangeSource segment = new RangeSource();
        Metrics metrics = new Metrics();
        SnowflakeIdGenerator generator = new SnowflakeIdGenerator(7L, clock, segment, new Alerts(), metrics,
                new SnowflakeIdGenerator.Config(200L));

        generator.nextId();
        clock.moveTo(BASE - 50L);

        long afterRollback = generator.nextId();
        Set<Long> ids = new HashSet<>();
        ids.add(afterRollback);
        for (int i = 0; i < 20; i++) {
            ids.add(generator.nextId());
        }

        assertThat(afterRollback).isPositive();
        assertThat(ids).as("退避追平后继续发号，ID 无重复").hasSize(21);
        assertThat(generator.mode()).isEqualTo("snowflake");
        assertThat(metrics.mode()).isEqualTo("snowflake");
        assertThat(metrics.clockRollbackTotal()).isEqualTo(1L);
        assertThat(segment.claims).as("L1 仍在雪花轨，绝不触碰号段").isZero();
    }

    @Test
    @DisplayName("3.3 L2: 回拨超预算切号段轨，mode()==segment，连发 1200 个 ID 无重复")
    void l2_rollback_beyond_budget_switches_to_segment_and_ids_stay_unique() {
        StepClock clock = new StepClock(BASE, 0L);
        RangeSource segment = new RangeSource();
        Metrics metrics = new Metrics();
        Alerts alerts = new Alerts();
        SnowflakeIdGenerator generator = new SnowflakeIdGenerator(7L, clock, segment, alerts, metrics,
                new SnowflakeIdGenerator.Config(50L));

        generator.nextId();
        clock.moveTo(BASE - 10_000L);

        long firstSegmentId = generator.nextId();
        Set<Long> ids = new HashSet<>();
        for (int i = 0; i < 1200; i++) {
            ids.add(generator.nextId());
        }

        assertThat(firstSegmentId).as("首号取自号段区间左端").isEqualTo(1L);
        assertThat(generator.mode()).as("切轨后 mode() 必须是号段模式").isEqualTo("segment");
        assertThat(metrics.mode()).isEqualTo("segment");
        assertThat(alerts.contains(2)).isTrue();
        assertThat(ids).as("连续发放 ≥1000 个 ID 无重复").hasSize(1200);
        assertThat(ids).doesNotContain(firstSegmentId);
        assertThat(segment.claims).isEqualTo(1);
    }

    @Test
    @DisplayName("3.4: nextRange 抛异常 → IdGenException fast-fail，未返回任何 ID")
    void segment_failure_fails_fast_without_returning_id() {
        StepClock clock = new StepClock(BASE, 0L);
        RangeSource segment = new RangeSource();
        segment.failure = new IllegalStateException("id_allocator 不可用");
        Metrics metrics = new Metrics();
        Alerts alerts = new Alerts();
        SnowflakeIdGenerator generator = new SnowflakeIdGenerator(7L, clock, segment, alerts, metrics,
                new SnowflakeIdGenerator.Config(50L));

        generator.nextId();
        clock.moveTo(BASE - 10_000L);

        long[] returned = {Long.MIN_VALUE};
        assertThatThrownBy(() -> returned[0] = generator.nextId()).isInstanceOf(IdGenException.class);
        assertThat(returned[0]).as("拒绝发号时不得返回任何 ID").isEqualTo(Long.MIN_VALUE);
        assertThat(alerts.contains(0)).as("P0 告警").isTrue();
        assertThat(metrics.segmentFailureTotal).isEqualTo(1L);
    }

    @Test
    @DisplayName("3.4: nextRange 返回非法区间 → IdGenException fast-fail，未返回任何 ID")
    void illegal_range_fails_fast_without_returning_id() {
        StepClock clock = new StepClock(BASE, 0L);
        RangeSource segment = new RangeSource();
        Metrics metrics = new Metrics();
        Alerts alerts = new Alerts();
        SnowflakeIdGenerator generator = new SnowflakeIdGenerator(7L, clock, segment, alerts, metrics,
                new SnowflakeIdGenerator.Config(50L));

        generator.nextId();
        clock.moveTo(BASE - 10_000L);

        segment.returnsIllegalRange = true;
        long[][] illegalRanges = {null, {42L}, {100L, 99L}};
        for (long[] illegalRange : illegalRanges) {
            segment.illegalRange = illegalRange;
            long[] returned = {Long.MIN_VALUE};
            assertThatThrownBy(() -> returned[0] = generator.nextId()).isInstanceOf(IdGenException.class);
            assertThat(returned[0]).as("非法区间（空 / 长度不足 / 右端小于左端）不得返回任何 ID")
                    .isEqualTo(Long.MIN_VALUE);
        }
        assertThat(alerts.contains(0)).isTrue();
        assertThat(metrics.segmentFailureTotal).isEqualTo(3L);
    }
}
