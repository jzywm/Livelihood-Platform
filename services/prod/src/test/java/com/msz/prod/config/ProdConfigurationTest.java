package com.msz.prod.config;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.msz.common.evidence.HashChainService;
import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.common.idempotency.IdempotencyStore;
import com.msz.common.redis.StringRedisOps;
import com.msz.prod.infrastructure.evidence.EvidenceTailStore;
import com.msz.prod.infrastructure.evidence.ItemEvidenceRecorder;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.mock.env.MockEnvironment;

/**
 * 配置层单测：{@code ProdProperties} 只做绑定与启动期校验，{@code ProdConfiguration} 是
 * 幂等执行器 / 存证 / {@link StringRedisOps} 的唯一装配点，并在启动日志打印激活 profile。
 *
 * <p>不依赖真实 Redis：{@code StringRedisOps} Bean 标懒加载，容器启动不拨号，
 * 因此本类可以在无 Redis 的构建机上断言完整装配。</p>
 */
class ProdConfigurationTest {

    private final ApplicationContextRunner runner =
            new ApplicationContextRunner().withUserConfiguration(ProdConfiguration.class);

    @Test
    void contextExposesTheSingleAssemblyPointBeans() {
        runner.run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context).hasSingleBean(ProdProperties.class);
            assertThat(context).hasSingleBean(StringRedisOps.class);
            assertThat(context).hasSingleBean(IdempotencyStore.class);
            assertThat(context).hasSingleBean(IdempotencyExecutor.class);
            assertThat(context).hasSingleBean(HashChainService.class);
            assertThat(context).hasSingleBean(EvidenceTailStore.class);
            assertThat(context).hasSingleBean(ItemEvidenceRecorder.class);
        });
    }

    @Test
    void propertiesBindRedisUriAndBothTtls() {
        runner.withPropertyValues(
                        "prod.redis.uri=redis://127.0.0.1:6390/3",
                        "prod.idempotency.ttl-seconds=7200",
                        "prod.evidence.tail-ttl-seconds=600")
                .run(context -> {
                    ProdProperties properties = context.getBean(ProdProperties.class);
                    assertThat(properties.getRedis().getUri()).isEqualTo("redis://127.0.0.1:6390/3");
                    assertThat(properties.getIdempotency().getTtlSeconds()).isEqualTo(7_200L);
                    assertThat(properties.getEvidence().getTailTtlSeconds()).isEqualTo(600L);
                });
    }

    @Test
    void defaultsAreTheDesignValues() {
        ProdProperties properties = new ProdProperties();

        assertThat(properties.getRedis().getUri()).isEqualTo("redis://localhost:6379/0");
        assertThat(properties.getIdempotency().getTtlSeconds()).isEqualTo(86_400L);
        assertThat(properties.getEvidence().getTailTtlSeconds()).isEqualTo(15_552_000L);
        properties.validate();
    }

    @Test
    void startupValidationRejectsBlankRedisUri() {
        runner.withPropertyValues("prod.redis.uri=").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure())
                    .hasRootCauseInstanceOf(IllegalStateException.class)
                    .hasRootCauseMessage("prod.redis.uri 未配置：幂等槽位与存证链尾都依赖 Redis，"
                            + "缺值不得启动（环境变量 PROD_REDIS_URI）");
        });
    }

    @Test
    void startupValidationRejectsIllegalTtls() {
        runner.withPropertyValues("prod.idempotency.ttl-seconds=0").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure())
                    .hasRootCauseInstanceOf(IllegalStateException.class)
                    .hasRootCauseMessage("prod.idempotency.ttl-seconds 必须为正数: 0");
        });
        runner.withPropertyValues("prod.evidence.tail-ttl-seconds=-1").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure())
                    .hasRootCauseInstanceOf(IllegalStateException.class)
                    .hasRootCauseMessage("prod.evidence.tail-ttl-seconds 必须为正数: -1");
        });
        runner.withPropertyValues("prod.redis.uri=http://127.0.0.1:6379/0").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure())
                    .hasRootCauseInstanceOf(IllegalStateException.class);
        });
    }

    @Test
    void startupLogPrintsTheActiveProfile() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("stub");

        Logger logger = (Logger) LoggerFactory.getLogger(ProdConfiguration.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            ProdConfiguration configuration = new ProdConfiguration(environment);
            assertThat(configuration.activeProfiles()).isEqualTo("stub");

            configuration.logActiveProfiles();

            assertThat(appender.list)
                    .as("启动日志必须打印激活 profile（stub / 生产靠日志可区分）")
                    .anySatisfy(event -> assertThat(event.getFormattedMessage())
                            .contains("spring.profiles.active=stub"));
        } finally {
            logger.detachAppender(appender);
        }
    }

    @Test
    void activeProfileFallsBackToDefaultLabel() {
        assertThat(new ProdConfiguration(new MockEnvironment()).activeProfiles()).isEqualTo("default");
    }
}