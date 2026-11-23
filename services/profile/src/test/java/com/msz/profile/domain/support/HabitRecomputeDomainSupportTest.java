package com.msz.profile.domain.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.profile.domain.model.HabitRecomputeLease;
import java.time.Duration;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.3 的领域纯函数与进程内租约验收（不依赖 Redis / Spring / 数据库）。
 *
 * <p><b>覆盖点</b>：</p>
 * <ul>
 *   <li>{@link HabitRecomputeLeaseKey}：键按「账户 + 日期」维度，跨日不同键、同日同键；</li>
 *   <li>{@link HabitRecomputeWindow}：窗口结束日 = 运行日 - 1，90 天窗口含首尾；</li>
 *   <li>{@link MonthlyTableRoute#monthsInWindow}：90 天窗口跨 4 张月表、越界裁剪、窗口外跳过；</li>
 *   <li>{@link InProcessHabitRecomputeLease}：SETNX 语义、TTL 过期、释放校验持有者。</li>
 * </ul>
 */
class HabitRecomputeDomainSupportTest {

    private static final long ACCOUNT = 20261122001L;

    // ---------------------------------------------------------- 租约键与窗口

    @Test
    @DisplayName("3.3 租约键按「账户 + 日期」：同日同键、跨日不同键、不同账户不同键")
    void leaseKeyIsAccountPlusDay() {
        LocalDate day = LocalDate.of(2026, 11, 22);
        String key = HabitRecomputeLeaseKey.of(HabitRecomputeLeaseKey.DEFAULT_PREFIX, ACCOUNT, day);

        assertThat(key).isEqualTo("profile:habit:recompute:" + ACCOUNT + ":20261122");
        assertThat(HabitRecomputeLeaseKey.of(null, ACCOUNT, day)).as("空前缀回落缺省值").isEqualTo(key);
        assertThat(HabitRecomputeLeaseKey.of(HabitRecomputeLeaseKey.DEFAULT_PREFIX, ACCOUNT, day.plusDays(1)))
                .as("跨日必须是不同的键，否则第二天会被前一天的租约挡住").isNotEqualTo(key);
        assertThat(HabitRecomputeLeaseKey.of(HabitRecomputeLeaseKey.DEFAULT_PREFIX, ACCOUNT + 1, day))
                .as("不同账户互不影响").isNotEqualTo(key);
        assertThat(HabitRecomputeLeaseKey.owner("profile-test", "nonce-1"))
                .isEqualTo("profile-test:nonce-1");
        assertThatThrownBy(() -> HabitRecomputeLeaseKey.of(null, ACCOUNT, null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("3.1 滚动窗口：结束日 = 运行日 - 1，90 天窗口含首尾（89 天前起）")
    void windowContainsBothEnds() {
        LocalDate runDate = LocalDate.of(2026, 11, 22);

        assertThat(HabitRecomputeWindow.periodEnd(runDate)).isEqualTo(LocalDate.of(2026, 11, 21));
        assertThat(HabitRecomputeWindow.periodStart(runDate, 90)).isEqualTo(LocalDate.of(2026, 8, 24));
        assertThat(HabitRecomputeWindow.periodStart(runDate, 1)).isEqualTo(HabitRecomputeWindow.periodEnd(runDate));
        assertThatThrownBy(() -> HabitRecomputeWindow.periodStart(runDate, 0))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("3.1 月表枚举：90 天窗口跨 4 张月表，窗口外裁剪，越界跳过（冷数据不参与计算）")
    void monthsInWindowCrossesMonthlyTables() {
        List<YearMonth> months = MonthlyTableRoute.monthsInWindow(
                LocalDate.of(2026, 8, 24), LocalDate.of(2026, 11, 21));

        assertThat(months).containsExactly(
                YearMonth.of(2026, 8), YearMonth.of(2026, 9), YearMonth.of(2026, 10), YearMonth.of(2026, 11));
        assertThat(MonthlyTableRoute.monthsInWindow(LocalDate.of(2025, 1, 1), LocalDate.of(2025, 12, 15)))
                .as("窗口首月之前的月份被剔除，只留 202512").containsExactly(YearMonth.of(2025, 12));
        assertThat(MonthlyTableRoute.monthsInWindow(LocalDate.of(2027, 2, 1), LocalDate.of(2027, 3, 1)))
                .as("窗口末月之后没有物理表").isEmpty();
        assertThat(MonthlyTableRoute.monthsInWindow(LocalDate.of(2026, 11, 21), LocalDate.of(2026, 11, 1)))
                .as("倒置区间视为无窗口").isEmpty();
        assertThat(MonthlyTableRoute.monthsInWindow(LocalDate.of(2025, 12, 1), LocalDate.of(2027, 1, 31)))
                .hasSize(14);
    }

    // ---------------------------------------------------------- 进程内租约

    @Test
    @DisplayName("3.3 进程内租约：同键第二次获取失败，持有者释放后同一键可再次获取")
    void inProcessLeaseIsExclusive() {
        HabitRecomputeLease lease = new InProcessHabitRecomputeLease();
        String key = "profile:habit:recompute:" + ACCOUNT + ":20261122";

        assertThat(lease.tryAcquire(key, "a:n1", Duration.ofMinutes(10))).isTrue();
        assertThat(lease.tryAcquire(key, "b:n2", Duration.ofMinutes(10))).as("同键第二个持有者必须失败").isFalse();
        assertThat(lease.tryAcquire(key, "a:n1", Duration.ofMinutes(10))).as("同持有者重复获取同样失败（已在跑）").isFalse();
        assertThat(lease.release(key, "b:n2")).as("非持有者释放必须失败（不清别人的租约）").isFalse();
        assertThat(lease.release(key, "a:n1")).isTrue();
        assertThat(lease.tryAcquire(key, "b:n2", Duration.ofMinutes(10))).isTrue();
    }

    @Test
    @DisplayName("3.3 进程内租约：TTL 到期自动放开（实例崩溃不会永久占住某账户某天）")
    void inProcessLeaseExpires() {
        AtomicLong clock = new AtomicLong(1_000L);
        InProcessHabitRecomputeLease lease = new InProcessHabitRecomputeLease(clock::get);
        String key = "profile:habit:recompute:" + ACCOUNT + ":20261122";

        assertThat(lease.tryAcquire(key, "a:n1", Duration.ofSeconds(60))).isTrue();
        assertThat(lease.tryAcquire(key, "b:n2", Duration.ofSeconds(60))).isFalse();

        clock.addAndGet(60_000L);
        assertThat(lease.isHeld(key)).isFalse();
        assertThat(lease.tryAcquire(key, "b:n2", Duration.ofSeconds(60))).isTrue();
    }

    @Test
    @DisplayName("3.3 进程内租约：非法参数明确拒绝（不静默退化成无 TTL 的锁）")
    void inProcessLeaseRejectsInvalidArguments() {
        HabitRecomputeLease lease = new InProcessHabitRecomputeLease();

        assertThatThrownBy(() -> lease.tryAcquire(" ", "a:n1", Duration.ofSeconds(60)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> lease.tryAcquire("k", "a:n1", Duration.ZERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(lease.release(null, "a:n1")).isFalse();
        assertThat(lease.release("k", null)).isFalse();
    }
}