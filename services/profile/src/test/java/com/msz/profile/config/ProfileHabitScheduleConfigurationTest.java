package com.msz.profile.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.profile.application.profile.HabitRecomputeBatch;
import com.msz.profile.domain.model.HabitRecomputeMode;
import com.msz.profile.pojo.bo.HabitRecomputeBatchSummary;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * 任务 3.3 验收：调度装配（{@link ProfileHabitScheduleConfiguration}）的时点、开关与转发职责。
 *
 * <p><b>覆盖点</b>：{@code @EnableScheduling} 生效；两档 {@code @Scheduled} 的 cron / zone 缺省值
 * 与 design D7 逐字一致（{@code 0 0 2 * * *} / {@code 0 0 2 * * 0} / {@code Asia/Shanghai}）；
 * 调度入口只转发给 {@link HabitRecomputeBatch}（不自己算）；{@code profile.habit.enabled=false}
 * 时不装配本类。不启动真实调度线程（不依赖真实时钟，测试不等待 02:00）。</p>
 */
class ProfileHabitScheduleConfigurationTest {

    @Test
    @DisplayName("装配语义：@Configuration + @EnableScheduling；enabled=false 时不装配（设计 D7 的开关）")
    void isSchedulingConfiguration() {
        assertThat(ProfileHabitScheduleConfiguration.class.isAnnotationPresent(EnableScheduling.class))
                .as("定时任务必须由 @EnableScheduling 打开（顺着 CRED 既有写法）").isTrue();
        assertThat(ProfileHabitScheduleConfiguration.class.isAnnotationPresent(
                org.springframework.context.annotation.Configuration.class)).isTrue();
        org.springframework.boot.autoconfigure.condition.ConditionalOnProperty conditional =
                ProfileHabitScheduleConfiguration.class.getAnnotation(
                        org.springframework.boot.autoconfigure.condition.ConditionalOnProperty.class);
        assertThat(conditional).isNotNull();
        assertThat(conditional.name()).containsExactly("enabled");
        assertThat(conditional.havingValue()).isEqualTo("true");
        assertThat(conditional.matchIfMissing()).as("缺省开启：未配置也照 design 跑").isTrue();
        assertThat(conditional.prefix()).isEqualTo("profile.habit");
    }

    @Test
    @DisplayName("时点：每日 cron 0 0 2 * * *、每周 cron 0 0 2 * * 0、zone Asia/Shanghai（可用配置覆盖）")
    void scheduledCronMatchesDesign() throws NoSuchMethodException {
        Scheduled daily = ProfileHabitScheduleConfiguration.class
                .getMethod("recomputeDaily").getAnnotation(Scheduled.class);
        Scheduled weekly = ProfileHabitScheduleConfiguration.class
                .getMethod("recomputeWeekly").getAnnotation(Scheduled.class);

        assertThat(ProfileHabitScheduleConfiguration.DEFAULT_DAILY_CRON).isEqualTo("0 0 2 * * *");
        assertThat(ProfileHabitScheduleConfiguration.DEFAULT_WEEKLY_CRON).isEqualTo("0 0 2 * * 0");
        assertThat(ProfileHabitScheduleConfiguration.DEFAULT_ZONE).isEqualTo("Asia/Shanghai");
        assertThat(daily.cron()).isEqualTo("${profile.habit.daily-cron:0 0 2 * * *}");
        assertThat(weekly.cron()).isEqualTo("${profile.habit.weekly-cron:0 0 2 * * 0}");
        assertThat(daily.zone()).isEqualTo("${profile.habit.zone:Asia/Shanghai}");
        assertThat(weekly.zone()).isEqualTo("${profile.habit.zone:Asia/Shanghai}");
        // 注解缺省值必须与配置类缺省值同源，避免「注解改一处、配置还是旧值」
        ProfileHabitProperties properties = new ProfileHabitProperties();
        assertThat(daily.cron()).contains(properties.getDailyCron());
        assertThat(weekly.cron()).contains(properties.getWeeklyCron());
        assertThat(daily.zone()).contains(properties.getZone());
    }

    @Test
    @DisplayName("调度入口只转发：每日档调 runDaily、每周档调 runFull，运行日取配置时区的当天")
    void delegatesToBatch() {
        HabitRecomputeBatch batch = mock(HabitRecomputeBatch.class);
        when(batch.runDaily(any())).thenReturn(summary(HabitRecomputeMode.DAILY_INCREMENTAL));
        when(batch.runFull(any())).thenReturn(summary(HabitRecomputeMode.WEEKLY_FULL));
        @SuppressWarnings("unchecked")
        ObjectProvider<HabitRecomputeBatch> provider = mock(ObjectProvider.class);
        when(provider.getObject()).thenReturn(batch);
        ProfileHabitProperties properties = new ProfileHabitProperties();
        ProfileHabitScheduleConfiguration schedule =
                new ProfileHabitScheduleConfiguration(provider, properties);

        schedule.recomputeDaily();
        schedule.recomputeWeekly();

        ArgumentCaptor<LocalDate> runDate = ArgumentCaptor.forClass(LocalDate.class);
        verify(batch).runDaily(runDate.capture());
        verify(batch).runFull(runDate.capture());
        LocalDate expected = LocalDate.now(ZoneId.of(ProfileHabitScheduleConfiguration.DEFAULT_ZONE));
        assertThat(runDate.getAllValues()).as("两档都用配置时区的当天作为运行日")
                .containsExactly(expected, expected);
    }

    private static HabitRecomputeBatchSummary summary(HabitRecomputeMode mode) {
        LocalDate runDate = LocalDate.of(2026, 11, 22);
        return new HabitRecomputeBatchSummary(mode, runDate, runDate.minusDays(1), runDate.minusDays(1),
                0, 0, 0, 0, 0, 0, 0);
    }

    @Test
    @DisplayName("配置缺省值照 design D7：窗口 90 天、最小样本 20、租约 1 小时、增量回看 1 天")
    void propertiesDefaultsMatchDesign() {
        ProfileHabitProperties properties = new ProfileHabitProperties();

        assertThat(properties.isEnabled()).isTrue();
        assertThat(properties.getWindowDays()).isEqualTo(90);
        assertThat(properties.getMinSampleCount()).isEqualTo(20);
        assertThat(properties.getDailyCron()).isEqualTo("0 0 2 * * *");
        assertThat(properties.getWeeklyCron()).isEqualTo("0 0 2 * * 0");
        assertThat(properties.getZone()).isEqualTo("Asia/Shanghai");
        assertThat(properties.getLeaseTtlSeconds()).isEqualTo(3600L);
        assertThat(properties.getLeaseKeyPrefix()).isEqualTo("profile:habit:recompute");
        assertThat(properties.getIncrementalLookbackDays()).isEqualTo(1);
        assertThat(List.of(properties.getDailyCron(), properties.getWeeklyCron()))
                .doesNotContain("");
    }
}