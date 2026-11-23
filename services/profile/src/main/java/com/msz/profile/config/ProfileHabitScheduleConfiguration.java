package com.msz.profile.config;

import com.msz.profile.application.profile.HabitRecomputeBatch;
import com.msz.profile.domain.model.HabitRecomputeMode;
import com.msz.profile.pojo.bo.HabitRecomputeBatchSummary;
import java.time.LocalDate;
import java.time.ZoneId;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * 习惯重算的定时调度（任务 3.3；design D7：<b>每日 02:00 增量 + 每周日全量</b>）。
 *
 * <p><b>时点</b>：cron 与 zone 都可配置（{@code profile.habit.daily-cron} /
 * {@code weekly-cron} / {@code zone}），缺省逐字等于 design D7 的 {@code 0 0 2 * * *} 与
 * {@code 0 0 2 * * 0} + {@code Asia/Shanghai}。不新增契约外的手动刷新端点，也不依赖尚未接入的
 * JOB 平台（与 CRED {@code CredScheduleConfiguration} 同一取向）。</p>
 *
 * <p><b>多副本</b>：每个副本都会触发；「同一账户同一天只跑一次」由
 * {@code HabitRecomputeService} 的 Redis 租约保证（后到者跳过），本类不重复实现单实例判定。</p>
 *
 * <p><b>开关</b>：{@code profile.habit.enabled=false} 时不装配本类（{@code @EnableScheduling} 随之关闭），
 * 手动用例与测试仍可直接调 {@link HabitRecomputeBatch}。</p>
 *
 * <p><b>调度入口只做转发</b>（R4）：算出「运行日」后交给批任务，重算逻辑全在应用层，可独立单测。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(prefix = "profile.habit", name = "enabled", havingValue = "true", matchIfMissing = true)
public class ProfileHabitScheduleConfiguration {

    /** 每日增量缺省 cron（design D7 逐字：每日 02:00）。 */
    public static final String DEFAULT_DAILY_CRON = "0 0 2 * * *";

    /** 每周全量缺省 cron（design D7 逐字：每周日 02:00）。 */
    public static final String DEFAULT_WEEKLY_CRON = "0 0 2 * * 0";

    /** 缺省时区（design D7 逐字）。 */
    public static final String DEFAULT_ZONE = "Asia/Shanghai";

    private static final Logger log = LoggerFactory.getLogger(ProfileHabitScheduleConfiguration.class);

    private final ObjectProvider<HabitRecomputeBatch> habitRecomputeBatchProvider;

    private final ProfileHabitProperties properties;

    /**
     * @param habitRecomputeBatchProvider 批任务（{@link ObjectProvider} 延迟取用，避免
     *                                    「配置类构造 → 同配置类的 @Bean → 配置类实例」循环引用）
     * @param properties                  跑批时点与窗口配置
     */
    public ProfileHabitScheduleConfiguration(ObjectProvider<HabitRecomputeBatch> habitRecomputeBatchProvider,
                                             ProfileHabitProperties properties) {
        this.habitRecomputeBatchProvider = habitRecomputeBatchProvider;
        this.properties = properties;
    }

    /** 每日 02:00（Asia/Shanghai）增量重算：候选 = 窗口结束日当天有新增行为聚合的账户。 */
    @Scheduled(cron = "${profile.habit.daily-cron:0 0 2 * * *}", zone = "${profile.habit.zone:Asia/Shanghai}")
    public void recomputeDaily() {
        HabitRecomputeBatchSummary summary = habitRecomputeBatchProvider.getObject().runDaily(runDate());
        log.info("习惯每日增量重算完成 [runDate={} candidates={} succeeded={} skippedLease={} failed={}]",
                summary.runDate(), summary.candidates(), summary.succeeded(),
                summary.skippedByLease(), summary.failed());
    }

    /** 每周日 02:00（Asia/Shanghai）全量重算：候选 = 整个滚动窗口内有聚合行的账户。 */
    @Scheduled(cron = "${profile.habit.weekly-cron:0 0 2 * * 0}", zone = "${profile.habit.zone:Asia/Shanghai}")
    public void recomputeWeekly() {
        HabitRecomputeBatchSummary summary = habitRecomputeBatchProvider.getObject().runFull(runDate());
        log.info("习惯每周全量重算完成 [mode={} runDate={} candidates={} succeeded={} skippedLease={} failed={}]",
                HabitRecomputeMode.WEEKLY_FULL.code(), summary.runDate(), summary.candidates(),
                summary.succeeded(), summary.skippedByLease(), summary.failed());
    }

    private LocalDate runDate() {
        String zone = properties.getZone() == null || properties.getZone().isBlank()
                ? DEFAULT_ZONE
                : properties.getZone();
        return LocalDate.now(ZoneId.of(zone));
    }
}