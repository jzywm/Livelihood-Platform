package com.msz.cred.config;

import com.msz.common.idgen.IdGenerator;
import com.msz.cred.application.score.RedBlackQueryService;
import com.msz.cred.application.score.RedBlackRefreshService;
import com.msz.cred.application.score.ScoreMineService;
import com.msz.cred.application.score.ScoreQueryService;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PersonDao;
import com.msz.cred.repository.RedBlackDao;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * 信用分与红黑榜的装配 + 每日榜单刷新调度（design D8，任务 5.4）。
 *
 * <p><b>刷新时点</b>（已定档 2026-11-21）：{@code 0 0 2 * * *} + {@code Asia/Shanghai}，即每日
 * 02:00（北京时间）由进程内 {@code @Scheduled} 触发一次全量刷新；不新增契约外的手动刷新端点
 * （design D8 备选已否决），也不依赖尚未接入的 JOB 平台。</p>
 *
 * <p><b>多副本</b>：多副本会各自触发一次；刷新结果幂等（{@code uk(subject_type, subject_id)}
 * upsert / 落榜删除），只会多耗连接——风险已登记在 design「Risks」与 Open Questions。</p>
 *
 * <p><b>装配（G-15 / 07 号 §2.5）</b>：应用层类是无注解纯对象，Bean 只在此显式暴露；依赖方向
 * {@code config → application / repository}，任何业务包都不 import {@code config}。
 * {@link RedBlackRefreshService} 用 {@link ObjectProvider} 延迟取用，避免「配置类构造 → 同一配置类
 * 的 @Bean → 配置类实例」的循环引用。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
public class CredScheduleConfiguration {

    /** 每日刷新 cron（design D8 逐字）。 */
    public static final String DAILY_REFRESH_CRON = "0 0 2 * * *";

    /** 每日刷新时区（design D8 逐字）。 */
    public static final String DAILY_REFRESH_ZONE = "Asia/Shanghai";

    private static final Logger log = LoggerFactory.getLogger(CredScheduleConfiguration.class);

    private final ObjectProvider<RedBlackRefreshService> redBlackRefreshServiceProvider;

    public CredScheduleConfiguration(ObjectProvider<RedBlackRefreshService> redBlackRefreshServiceProvider) {
        this.redBlackRefreshServiceProvider = redBlackRefreshServiceProvider;
    }

    /** CRED-12 信用分构成查询用例。 */
    @Bean
    public ScoreQueryService scoreQueryService(CreditScoreDao creditScoreDao) {
        return new ScoreQueryService(creditScoreDao);
    }

    /** CRED-13 我的信用分用例。 */
    @Bean
    public ScoreMineService scoreMineService(CreditScoreDao creditScoreDao,
                                             MerchantDao merchantDao,
                                             PersonDao personDao) {
        return new ScoreMineService(creditScoreDao, merchantDao, personDao);
    }

    /** CRED-14 红黑榜查询用例。 */
    @Bean
    public RedBlackQueryService redBlackQueryService(RedBlackDao redBlackDao) {
        return new RedBlackQueryService(redBlackDao);
    }

    /** 红黑榜每日刷新用例（阈值 85/60 取 {@code CreditScorePolicy}）。 */
    @Bean
    public RedBlackRefreshService redBlackRefreshService(CreditScoreDao creditScoreDao,
                                                        RedBlackDao redBlackDao,
                                                        MerchantDao merchantDao,
                                                        PersonDao personDao,
                                                        IdGenerator idGenerator) {
        return new RedBlackRefreshService(
                creditScoreDao, redBlackDao, merchantDao, personDao, idGenerator);
    }

    /**
     * 每日 02:00（Asia/Shanghai）触发的红黑榜刷新。
     *
     * <p>cron 与 zone 是本类常量（{@link #DAILY_REFRESH_CRON} / {@link #DAILY_REFRESH_ZONE}），
     * 单测以反射断言注解值与常量逐字一致，避免「注解改了一处、文档/测试仍是旧值」。</p>
     */
    @Scheduled(cron = DAILY_REFRESH_CRON, zone = DAILY_REFRESH_ZONE)
    public void refreshRedBlack() {
        int upserted = redBlackRefreshServiceProvider.getObject().refresh();
        log.info("红黑榜每日刷新完成：上榜/改榜 {} 条", upserted);
    }
}
