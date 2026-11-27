package com.msz.prod.application.seckill;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.prod.pojo.bo.SeckillActivitySummary;
import com.msz.prod.pojo.entity.SeckillActivityEntity;
import com.msz.prod.support.SeckillFixture;
import java.lang.reflect.Field;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * 任务 11.1 验收：秒杀两表读写口径——状态由 {@code now} 与 {@code start_at}/{@code end_at} 派生、
 * 库存三值全由 {@code seckill_sku} 求和派生（活动表不存库存列）、60s 校准任务用同一派生函数回写。
 *
 * <p>不连真库/真 Redis：活动与库存用 Mapper 假件，时刻用 {@code FakeSeckillClock} 钉死，
 * 因此 {@code UPCOMING → ONGOING → ENDED} 的边界断言不需要 sleep。</p>
 */
class SeckillDeriveTest {

    private static final Instant START = Instant.parse("2026-11-11T00:00:00Z");

    private static final Instant END = Instant.parse("2026-11-11T02:00:00Z");

    private SeckillFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new SeckillFixture();
    }

    @Test
    @DisplayName("11.1 状态派生：开抢前 UPCOMING、开抢瞬间与区间内 ONGOING、结束瞬间起 ENDED")
    void derivesStatusFromTimeBoundaries() {
        assertThat(SeckillStatusDeriver.derive(START, END, START.minusSeconds(1)))
                .isEqualTo(SeckillStatusDeriver.UPCOMING);
        assertThat(SeckillStatusDeriver.derive(START, END, START))
                .as("开抢瞬间即进入进行中（start_at ≤ now）")
                .isEqualTo(SeckillStatusDeriver.ONGOING);
        assertThat(SeckillStatusDeriver.derive(START, END, Instant.parse("2026-11-11T01:00:00Z")))
                .isEqualTo(SeckillStatusDeriver.ONGOING);
        assertThat(SeckillStatusDeriver.derive(START, END, END))
                .as("结束瞬间即 ENDED（now ≥ end_at）")
                .isEqualTo(SeckillStatusDeriver.ENDED);
        assertThat(SeckillStatusDeriver.derive(START, END, END.plusSeconds(60)))
                .isEqualTo(SeckillStatusDeriver.ENDED);

        assertThat(SeckillStatusDeriver.UPCOMING).isEqualTo("UPCOMING");
        assertThat(SeckillStatusDeriver.ONGOING).isEqualTo("ONGOING");
        assertThat(SeckillStatusDeriver.ENDED).isEqualTo("ENDED");
        assertThat(SeckillStatusDeriver.orderable(SeckillStatusDeriver.ONGOING)).isTrue();
        assertThat(SeckillStatusDeriver.orderable(SeckillStatusDeriver.UPCOMING)).isFalse();
        assertThat(SeckillStatusDeriver.orderable(SeckillStatusDeriver.ENDED)).isFalse();
    }

    @Test
    @DisplayName("11.1 soldRatio = (total - remaining) / total；total=0 或余量越界时夹紧为 0")
    void soldRatioIsDerivedAndClamped() {
        assertThat(SeckillStatusDeriver.soldRatio(100L, 37L)).isEqualTo(0.63d);
        assertThat(SeckillStatusDeriver.soldRatio(100L, 0L)).isEqualTo(1.0d);
        assertThat(SeckillStatusDeriver.soldRatio(100L, 100L)).isEqualTo(0.0d);
        assertThat(SeckillStatusDeriver.soldRatio(0L, 0L))
                .as("活动没有分配库存时分母为 0，按 0 输出而不是 NaN")
                .isEqualTo(0.0d);
        assertThat(SeckillStatusDeriver.soldRatio(10L, 20L))
                .as("余量大于总量（脏数据）时夹紧到 0，不输出负数比例")
                .isEqualTo(0.0d);
    }

    @Test
    @DisplayName("11.1 活动表不存库存列：totalStock/remainingStock/soldRatio 全由 seckill_sku 求和派生")
    void stockFiguresComeFromSkuSumsNotActivityTable() {
        List<String> activityFields = Arrays.stream(SeckillActivityEntity.class.getDeclaredFields())
                .map(Field::getName)
                .toList();
        assertThat(activityFields)
                .as("er.md §6.5：seckill_activity 不设 total_stock / remaining_stock 冗余列")
                .doesNotContain("totalStock", "remainingStock", "soldRatio", "stock", "sold");

        fixture.items.add(9001L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                "2026-11-01T10:00:00Z");
        fixture.activities.add("act_1", "item_9001", "99.00", 2, "ONGOING", "2026-11-11T00:00:00Z",
                "2026-11-11T02:00:00Z");
        fixture.skus.add(1L, "act_1", "", 60, 10);
        fixture.skus.add(2L, "act_1", "50kg", 40, 0);

        SeckillActivitySummary summary = fixture.query()
                .list(null, 1, 20).items().get(0);
        assertThat(summary.totalStock()).as("Σ stock = 60 + 40").isEqualTo(100L);
        assertThat(summary.remainingStock()).as("Σ(stock - sold) = 50 + 40").isEqualTo(90L);
        assertThat(summary.soldRatio()).isEqualTo(0.1d);
        assertThat(summary.status()).isEqualTo(SeckillStatusDeriver.ONGOING);
    }

    @Test
    @DisplayName("11.1 60s 校准任务：用同一派生函数回写漂移行，条件更新且幂等")
    void calibrationWritesBackDerivedStatusWithSameFunction() {
        fixture.activities
                .add("act_ended", "item_9001", "99.00", 2, "ONGOING",
                        "2026-11-10T22:00:00Z", "2026-11-11T00:00:00Z")
                .add("act_started", "item_9001", "99.00", 2, "UPCOMING",
                        "2026-11-11T00:00:00Z", "2026-11-11T02:00:00Z")
                .add("act_future", "item_9001", "99.00", 2, "UPCOMING",
                        "2026-11-12T00:00:00Z", "2026-11-12T02:00:00Z");

        Instant now = Instant.parse("2026-11-11T00:30:00Z");
        int updated = fixture.calibration().calibrate(now);

        assertThat(updated).as("两条漂移行被回写，未来活动不动").isEqualTo(2);
        assertThat(fixture.activities.row("act_ended").getStatus()).isEqualTo("ENDED");
        assertThat(fixture.activities.row("act_started").getStatus()).isEqualTo("ONGOING");
        assertThat(fixture.activities.row("act_future").getStatus()).isEqualTo("UPCOMING");
        assertThat(fixture.activities.statusUpdates())
                .containsExactly("act_ended:ONGOING->ENDED", "act_started:UPCOMING->ONGOING");

        assertThat(fixture.calibration().calibrate(now))
                .as("第二轮已无漂移，条件回写幂等")
                .isZero();
    }

    @Test
    @DisplayName("11.1 校准周期 60s：@Scheduled fixedDelay=60000ms")
    void calibrationTaskRunsEverySixtySeconds() throws NoSuchMethodException {
        Scheduled scheduled = SeckillStatusCalibrationTask.class
                .getMethod("calibrateStatus")
                .getAnnotation(Scheduled.class);
        assertThat(scheduled).isNotNull();
        assertThat(scheduled.fixedDelay()).isEqualTo(60_000L);
        assertThat(SeckillStatusCalibrationTask.FIXED_DELAY_MS).isEqualTo(60_000L);
    }

    @Test
    @DisplayName("11.1 一人一单键 TTL = 距 end_at 剩余秒：向下取整且最小 1")
    void secondsUntilIsFloorAndAtLeastOne() {
        assertThat(SeckillStatusDeriver.secondsUntil(END, Instant.parse("2026-11-11T01:59:00Z")))
                .isEqualTo(60L);
        assertThat(SeckillStatusDeriver.secondsUntil(END, END)).isEqualTo(1L);
        assertThat(SeckillStatusDeriver.secondsUntil(END, END.minusMillis(500)))
                .as("不足 1 秒按 1 秒，避免 TTL=0 的立即过期键")
                .isEqualTo(1L);
        assertThatThrownBy(() -> SeckillStatusDeriver.derive(START, END, null))
                .isInstanceOf(IllegalArgumentException.class);
    }
}