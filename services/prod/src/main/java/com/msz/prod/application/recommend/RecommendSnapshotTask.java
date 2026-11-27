package com.msz.prod.application.recommend;

import java.time.LocalDate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 今日推荐快照的定时生成任务（任务 9.1，design D8）。
 *
 * <p><b>刷新点</b>：每日 {@code 02:00}（{@code Asia/Shanghai}），cron 与 zone 直接写在
 * {@link #DAILY_CRON} / {@link #ZONE} 上并各只出现一次；生成日即版本号
 * （{@code prod:recommend:snapshot:{yyyyMMdd}}），由 {@link RecommendClock} 给出，
 * 因此「02:00 生成的快照」与「请求按日解析版本」用的是同一个时区口径。</p>
 *
 * <p><b>写一次不可覆盖</b>：生成结果经 {@link RecommendSnapshotStore#writeIfAbsent} 用
 * {@code setNx(json, 2d)} 写入；同版本已存在时不覆盖（重复触发、多实例同时到点都安全）。</p>
 *
 * <p><b>失败处理（任务 9.4）</b>：任何生成/写入异常都被本类吞掉并记 <b>ERROR</b>，
 * <b>不删旧键、不改旧 TTL</b>——昨日快照继续服务首页（design D8「删除会让页面立刻无数据」）。
 * 定时线程因此不会被一次依赖抖动打断。</p>
 *
 * <p><b>{@code @EnableScheduling} 为什么在这里</b>：定时开关的常规落点是 {@code config/}，
 * 但本组写域只允许改 {@code config/OutboundClientConfiguration}，故把开关与任务放在一起
 * （lite 配置类的 {@code @Import} 同样生效），后续允许改 {@code config/} 时可平移到独立配置类。</p>
 */
@Component
@EnableScheduling
public class RecommendSnapshotTask {

    private static final Logger log = LoggerFactory.getLogger(RecommendSnapshotTask.class);

    /** 每日刷新 cron：02:00:00（契约「每日 02:00」）。 */
    public static final String DAILY_CRON = "0 0 2 * * *";

    /** 刷新时区（与版本号取日同源：{@code Asia/Shanghai}）。 */
    public static final String ZONE = "Asia/Shanghai";

    private final RecommendClock clock;

    private final RecommendSnapshotBuilder builder;

    private final RecommendSnapshotStore store;

    /**
     * @param clock   生成日来源（{@code Asia/Shanghai}）
     * @param builder 快照生成器（与读路径冷启动共用）
     * @param store   快照读写（{@code setNx} 写一次）
     */
    public RecommendSnapshotTask(RecommendClock clock, RecommendSnapshotBuilder builder,
                                 RecommendSnapshotStore store) {
        this.clock = clock;
        this.builder = builder;
        this.store = store;
    }

    /**
     * 定时入口：按「今天」（{@code Asia/Shanghai}）生成当日快照。
     *
     * <p>测试不等到 02:00：直接调用本方法或 {@link #generateFor(LocalDate)}，时区/日期由注入的
     * {@link RecommendClock} 决定。</p>
     */
    @Scheduled(cron = DAILY_CRON, zone = ZONE)
    public void generateDailySnapshot() {
        generateFor(clock.today());
    }

    /**
     * 为指定生成日生成快照（幂等：同版本已存在即不覆盖）。
     *
     * @param day 生成日（{@code Asia/Shanghai}）
     * @return {@code true} 表示本次写入了新版本；{@code false} 表示已存在或生成失败
     */
    public boolean generateFor(LocalDate day) {
        String version = RecommendSnapshotStore.versionOf(day);
        try {
            boolean written = store.writeIfAbsent(builder.build(version));
            if (written) {
                log.info("今日推荐快照已生成 version={} key={} ttl={}s",
                        version, RecommendSnapshotStore.keyOf(version),
                        RecommendSnapshotStore.TTL_SECONDS);
            } else {
                log.warn("今日推荐快照已存在，不覆盖（setNx 写一次）version={} key={}",
                        version, RecommendSnapshotStore.keyOf(version));
            }
            return written;
        } catch (RuntimeException e) {
            // 任务 9.4：保留上一版、记 ERROR、不删旧键、不改旧 TTL（不调用任何写/过期操作）
            log.error("推荐快照生成失败，保留上一版（旧键与其 TTL 均未改动）version={} key={}",
                    version, RecommendSnapshotStore.keyOf(version), e);
            return false;
        }
    }
}