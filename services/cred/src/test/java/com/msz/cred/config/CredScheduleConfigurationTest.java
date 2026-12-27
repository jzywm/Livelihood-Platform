package com.msz.cred.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.cred.application.score.RedBlackQueryService;
import com.msz.cred.application.score.RedBlackRefreshService;
import com.msz.cred.application.score.ScoreMineService;
import com.msz.cred.application.score.ScoreQueryService;
import com.msz.cred.application.score.ScoreTestSupport;
import java.lang.reflect.Method;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * {@link CredScheduleConfiguration} 单测（任务 5.4）：{@code @EnableScheduling}、
 * {@code @Scheduled} 的 cron 与 zone 固定为 {@code 0 0 2 * * *} / {@code Asia/Shanghai}，
 * 以及调度入口确实委托给 {@link RedBlackRefreshService#refresh()}。
 */
class CredScheduleConfigurationTest {

    @Test
    @DisplayName("装配类语义：@Configuration + @EnableScheduling（G-15）")
    void configurationEnablesScheduling() {
        assertThat(CredScheduleConfiguration.class.isAnnotationPresent(Configuration.class)).isTrue();
        assertThat(CredScheduleConfiguration.class.isAnnotationPresent(EnableScheduling.class)).isTrue();
    }

    @Test
    @DisplayName("@Scheduled：cron 固定 0 0 2 * * *、zone 固定 Asia/Shanghai（design D8 每日 02:00）")
    void scheduledAnnotationIsFixed() throws NoSuchMethodException {
        Method refresh = CredScheduleConfiguration.class.getMethod("refreshRedBlack");
        Scheduled scheduled = refresh.getAnnotation(Scheduled.class);

        assertThat(scheduled).isNotNull();
        assertThat(scheduled.cron()).isEqualTo("0 0 2 * * *");
        assertThat(scheduled.zone()).isEqualTo("Asia/Shanghai");
        assertThat(scheduled.cron()).isEqualTo(CredScheduleConfiguration.DAILY_REFRESH_CRON);
        assertThat(scheduled.zone()).isEqualTo(CredScheduleConfiguration.DAILY_REFRESH_ZONE);
        assertThat(scheduled.fixedRate()).isEqualTo(-1L);
        assertThat(scheduled.fixedDelay()).isEqualTo(-1L);
    }

    @Test
    @DisplayName("调度入口：refreshRedBlack() 委托 RedBlackRefreshService.refresh()")
    void scheduledEntryPointDelegatesToRefreshService() {
        RedBlackRefreshService refreshService = mock(RedBlackRefreshService.class);
        when(refreshService.refresh()).thenReturn(2);
        ObjectProvider<RedBlackRefreshService> provider = providerOf(refreshService);
        CredScheduleConfiguration configuration = new CredScheduleConfiguration(provider);

        configuration.refreshRedBlack();

        verify(refreshService).refresh();
    }

    @Test
    @DisplayName("Bean 装配：四个用例 Bean 均可构造（config 是依赖图唯一入口）")
    void beanMethodsExposeUseCases() {
        ScoreTestSupport.FakeCreditScoreDao creditScoreDao =
                new ScoreTestSupport.FakeCreditScoreDao();
        ScoreTestSupport.FakeRedBlackDao redBlackDao = new ScoreTestSupport.FakeRedBlackDao();
        ScoreTestSupport.FakeMerchantDao merchantDao = new ScoreTestSupport.FakeMerchantDao();
        ScoreTestSupport.FakePersonDao personDao = new ScoreTestSupport.FakePersonDao();
        CredScheduleConfiguration configuration =
                new CredScheduleConfiguration(providerOf(mock(RedBlackRefreshService.class)));

        ScoreQueryService scoreQueryService = configuration.scoreQueryService(creditScoreDao);
        ScoreMineService scoreMineService =
                configuration.scoreMineService(creditScoreDao, merchantDao, personDao);
        RedBlackQueryService redBlackQueryService = configuration.redBlackQueryService(redBlackDao);
        RedBlackRefreshService refreshService = configuration.redBlackRefreshService(
                creditScoreDao, redBlackDao, merchantDao, personDao,
                new ScoreTestSupport.FakeIdGenerator());

        assertThat(scoreQueryService).isNotNull();
        assertThat(scoreMineService).isNotNull();
        assertThat(redBlackQueryService).isNotNull();
        assertThat(refreshService).isNotNull();
    }

    @Test
    @DisplayName("Bean 方法带 @Bean 注解（G-15 判定口径）")
    void beanMethodsAreAnnotated() throws NoSuchMethodException {
        for (String name : new String[] {"scoreQueryService", "scoreMineService",
                "redBlackQueryService", "redBlackRefreshService"}) {
            Method method = java.util.Arrays.stream(CredScheduleConfiguration.class.getMethods())
                    .filter(candidate -> candidate.getName().equals(name))
                    .findFirst()
                    .orElseThrow();
            assertThat(method.isAnnotationPresent(Bean.class)).as("%s 应为 @Bean", name).isTrue();
        }
    }

    @SuppressWarnings("unchecked")
    private static ObjectProvider<RedBlackRefreshService> providerOf(
            RedBlackRefreshService refreshService) {
        ObjectProvider<RedBlackRefreshService> provider = mock(ObjectProvider.class);
        when(provider.getObject()).thenReturn(refreshService);
        return provider;
    }
}
