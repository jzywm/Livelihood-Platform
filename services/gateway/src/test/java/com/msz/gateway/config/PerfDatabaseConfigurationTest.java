package com.msz.gateway.config;

import com.msz.gateway.perf.PerfRunReadRepository;
import com.zaxxer.hikari.HikariDataSource;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import javax.sql.DataSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatNoException;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

/** 任务 5.1/5.2：数据源懒失效配置、条件开关与 Flyway 容错策略单测。 */
class PerfDatabaseConfigurationTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(PerfDatabaseConfiguration.class);

    @Test
    void dataSourceBindsLazyFailTimeoutAndExposesReadRepository() {
        runner.withPropertyValues(
                        "gateway.perf.enabled=true",
                        "spring.datasource.url=jdbc:mysql://127.0.0.1:1/perf",
                        "spring.datasource.username=test-user",
                        "spring.datasource.password=test-pass",
                        "spring.datasource.driver-class-name=com.mysql.cj.jdbc.Driver",
                        "spring.datasource.hikari.initialization-fail-timeout=-1",
                        "spring.datasource.hikari.connection-timeout=3000",
                        "spring.datasource.hikari.maximum-pool-size=5",
                        "spring.datasource.hikari.minimum-idle=0",
                        "spring.datasource.hikari.pool-name=gateway-perf-pool")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context).hasSingleBean(HikariDataSource.class);
                    assertThat(context).hasSingleBean(PerfRunReadRepository.class);
                    assertThat(context).hasBean("tolerantFlywayMigrationStrategy");
                    HikariDataSource dataSource = context.getBean(HikariDataSource.class);
                    assertThat(dataSource.getInitializationFailTimeout()).isEqualTo(-1);
                    assertThat(dataSource.getConnectionTimeout()).isEqualTo(3000);
                    assertThat(dataSource.getMaximumPoolSize()).isEqualTo(5);
                    assertThat(dataSource.getMinimumIdle()).isZero();
                    assertThat(dataSource.getPoolName()).isEqualTo("gateway-perf-pool");
                });
    }

    @Test
    void disabledPerfDoesNotCreateDataSourceOrRepository() {
        runner.withPropertyValues("gateway.perf.enabled=false")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context).doesNotHaveBean(DataSource.class);
                    assertThat(context).doesNotHaveBean(PerfRunReadRepository.class);
                    assertThat(context).doesNotHaveBean("tolerantFlywayMigrationStrategy");
                });
    }

    @Test
    void tolerantStrategyDelegatesSuccessfulMigration() {
        Flyway flyway = mock(Flyway.class);
        FlywayMigrationStrategy strategy = new PerfDatabaseConfiguration().tolerantFlywayMigrationStrategy();

        assertThatNoException().isThrownBy(() -> strategy.migrate(flyway));
        verify(flyway).migrate();
    }

    @Test
    void tolerantStrategySwallowsFlywayFailure() {
        Flyway flyway = mock(Flyway.class);
        doThrow(new FlywayException("connection refused")).when(flyway).migrate();
        FlywayMigrationStrategy strategy = new PerfDatabaseConfiguration().tolerantFlywayMigrationStrategy();

        assertThatNoException().isThrownBy(() -> strategy.migrate(flyway));
        verify(flyway).migrate();
    }
}
