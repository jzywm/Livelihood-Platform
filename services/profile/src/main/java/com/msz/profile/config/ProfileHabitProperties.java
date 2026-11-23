package com.msz.profile.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 习惯重算任务的配置载体（前缀 {@code profile.habit}；design D7 / 任务 3.3）。
 *
 * <p>本类只做绑定与默认值，不含业务判断。所有项都可用环境变量覆盖（仓库内不落真实值），
 * 缺省值照 design D7 已定口径：<b>每日 02:00 增量 + 每周日全量</b>，滚动窗口 90 天、最小样本量 20。</p>
 *
 * <p><b>为什么 cron 也可配置</b>：时区与跑批时点在不同环境（演练 / 生产）可能不同；写死在注解里会让
 * 「改时点 = 改代码 + 发版」。缺省值仍是 design 的 {@code 0 0 2 * * *} / {@code 0 0 2 * * 0}。</p>
 *
 * <p><b>租约</b>：{@code leaseTtlSeconds} 是「账户 + 日期」租约的有效期（崩溃后自动释放）；
 * {@code leaseKeyPrefix} 是键前缀（同 Redis 实例多环境共用时靠前缀隔离）。</p>
 */
@ConfigurationProperties(prefix = "profile.habit")
public class ProfileHabitProperties {

    /** 任务总开关（false 时只关调度，手动用例/测试仍可直接调 Service）。 */
    private boolean enabled = true;

    /** 滚动窗口天数（随请求下发给 AICORE；缺省 90，{@code er.md} §5.7）。 */
    private int windowDays = 90;

    /** 最小样本量（随请求下发；低于它 AICORE 降低置信度，缺省 20）。 */
    private int minSampleCount = 20;

    /** 每日增量 cron（缺省每日 02:00）。 */
    private String dailyCron = "0 0 2 * * *";

    /** 每周全量 cron（缺省每周日 02:00；与每日档同点，靠租约让后到者跳过）。 */
    private String weeklyCron = "0 0 2 * * 0";

    /** 跑批时区（缺省 Asia/Shanghai，与 design D7 一致）。 */
    private String zone = "Asia/Shanghai";

    /** 租约 TTL（秒，缺省 1 小时；远超单账户重算耗时，崩溃后可自动释放）。 */
    private long leaseTtlSeconds = 3600L;

    /** 租约键前缀（缺省 {@code profile:habit:recompute}，与 {@code HabitRecomputeLeaseKey} 同值）。 */
    private String leaseKeyPrefix = "profile:habit:recompute";

    /** 每日增量覆盖「最近 N 天有聚合行」的账户（缺省 1 = 只看窗口结束日当天）。 */
    private int incrementalLookbackDays = 1;

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public int getWindowDays() {
        return windowDays;
    }

    public void setWindowDays(int windowDays) {
        this.windowDays = windowDays;
    }

    public int getMinSampleCount() {
        return minSampleCount;
    }

    public void setMinSampleCount(int minSampleCount) {
        this.minSampleCount = minSampleCount;
    }

    public String getDailyCron() {
        return dailyCron;
    }

    public void setDailyCron(String dailyCron) {
        this.dailyCron = dailyCron;
    }

    public String getWeeklyCron() {
        return weeklyCron;
    }

    public void setWeeklyCron(String weeklyCron) {
        this.weeklyCron = weeklyCron;
    }

    public String getZone() {
        return zone;
    }

    public void setZone(String zone) {
        this.zone = zone;
    }

    public long getLeaseTtlSeconds() {
        return leaseTtlSeconds;
    }

    public void setLeaseTtlSeconds(long leaseTtlSeconds) {
        this.leaseTtlSeconds = leaseTtlSeconds;
    }

    public String getLeaseKeyPrefix() {
        return leaseKeyPrefix;
    }

    public void setLeaseKeyPrefix(String leaseKeyPrefix) {
        this.leaseKeyPrefix = leaseKeyPrefix;
    }

    public int getIncrementalLookbackDays() {
        return incrementalLookbackDays;
    }

    public void setIncrementalLookbackDays(int incrementalLookbackDays) {
        this.incrementalLookbackDays = incrementalLookbackDays;
    }
}