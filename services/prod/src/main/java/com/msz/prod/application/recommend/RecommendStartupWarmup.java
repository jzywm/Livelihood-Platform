package com.msz.prod.application.recommend;

import jakarta.annotation.PostConstruct;
import java.time.LocalDate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * 今日推荐快照的启动预热（W302 / N-01：冷启动首个推荐请求 504）。
 *
 * <p><b>为什么需要预热</b>：快照两版皆缺的冷启动下，原实现由第一个请求触发
 * {@link RecommendQuery} 现场生成；一次生成含 DB 候选查询 + 每个供应商一次 CRED 读分，实测约
 * 1.8~2.1 秒（2027-01-02 22:27:26.728 请求开始，22:27:28.530 生成完成、28.810 回写），超过网关
 * prod 路由的 1000ms 超时，网关先返回 504+5002。预热把这一次「冷启动生成」提前到服务对外监听
 * 端口之前完成，首个推荐请求只剩一次 Redis 读，走稳态热路径。</p>
 *
 * <p><b>只在「两版皆缺」时预热</b>：与 {@link RecommendQuery} 的解析顺序保持同一口径——
 * 今日快照已存在则跳过（不重复生成、不覆盖）；今日缺失但昨日存在时也跳过（00:00~02:00 的
 * 回退口径不变，不会把今日批次提前到 02:00 之前生效）；只有今日、昨日都缺失才调用
 * {@link RecommendSnapshotTask#generateFor(LocalDate)} 生成今日版本并 {@code setNx} 回写。</p>
 *
 * <p><b>不阻断启动</b>：预热复用定时任务同一段生成/写一次/失败保留上一版逻辑；Redis 读预检或
 * 生成过程中的任何 {@link RuntimeException} 都被本类捕获并记 WARN（生成失败已由
 * {@link RecommendSnapshotTask} 记 ERROR），启动照常继续；此时首个请求仍走既有的懒加载兜底。
 * 预热在 Bean 初始化阶段（{@link PostConstruct}）同步执行，位于内置 Tomcat 对外接受请求之前，
 * 因此启动日志出现「Started」后到达的首个推荐请求不再与预热竞速。</p>
 */
@Component
public class RecommendStartupWarmup {

    private static final Logger log = LoggerFactory.getLogger(RecommendStartupWarmup.class);

    private final RecommendSnapshotTask task;

    private final RecommendSnapshotStore store;

    private final RecommendClock clock;

    /**
     * @param task  定时/启动共用的快照生成任务（同一生成口径与失败处理）
     * @param store 快照读写（仅用于预热前的版本存在性预检）
     * @param clock 生成日来源（{@code Asia/Shanghai}）
     */
    public RecommendStartupWarmup(RecommendSnapshotTask task, RecommendSnapshotStore store,
                                  RecommendClock clock) {
        this.task = task;
        this.store = store;
        this.clock = clock;
    }

    /**
     * 启动预热入口：仅在「今日、昨日快照都缺失」时生成今日快照。
     *
     * <p>任何异常都不得逃出本方法，保证 Redis / CRED 暂不可用时不阻断服务启动。</p>
     */
    @PostConstruct
    public void warmUpOnStartup() {
        LocalDate today = clock.today();
        String todayVersion = RecommendSnapshotStore.versionOf(today);
        String todayKey = RecommendSnapshotStore.keyOf(todayVersion);
        String yesterdayVersion = RecommendSnapshotStore.versionOf(today.minusDays(1));
        String yesterdayKey = RecommendSnapshotStore.keyOf(yesterdayVersion);
        try {
            if (store.read(todayVersion) != null) {
                log.info("启动预热跳过：今日推荐快照已存在 key={}", todayKey);
                return;
            }
            if (store.read(yesterdayVersion) != null) {
                log.info("启动预热跳过：昨日快照可回退，保持 02:00 刷新口径 todayKey={} yesterdayKey={}",
                        todayKey, yesterdayKey);
                return;
            }
            log.info("启动预热今日推荐快照开始（两版皆缺，冷启动）key={}", todayKey);
            boolean written = task.generateFor(today);
            if (written) {
                log.info("启动预热今日推荐快照完成 key={}；首个推荐请求将直接命中快照", todayKey);
            } else {
                // 预检后仍为 false：并发生成已写入，或生成失败（ERROR 日志见 RecommendSnapshotTask）
                log.warn("启动预热未写入今日推荐快照（并发已写入或生成失败），首请求按既有懒加载口径处理 key={}",
                        todayKey);
            }
        } catch (RuntimeException e) {
            // 预检读 Redis 失败等：不阻断启动，首请求仍走既有懒加载路径
            log.warn("启动预热异常，跳过预热不阻断启动（首请求按既有懒加载口径处理）todayKey={} yesterdayKey={}",
                    todayKey, yesterdayKey, e);
        }
    }
}
