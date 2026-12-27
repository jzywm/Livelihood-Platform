package com.msz.gateway.config;

import com.msz.gateway.perf.PerfRunReadRepository;
import com.zaxxer.hikari.HikariDataSource;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy;
import org.springframework.boot.autoconfigure.jdbc.DataSourceProperties;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;

import javax.sql.DataSource;

/**
 * 压测独立库 perf 的装配（design D4 / 任务 5.1、5.2）。
 *
 * <p>集中管理三件事：</p>
 * <ol>
 *   <li>自定义 Hikari 数据源：{@code spring.datasource.hikari.initialization-fail-timeout=-1}，
 *       池初始化不因数据库不可用而阻断网关启动；</li>
 *   <li>Flyway 迁移（由 Boot 自动装配执行）配合 {@link #tolerantFlywayMigrationStrategy()}：
 *       迁移失败只告警、不阻断启动，perf 接口在数据库恢复前返回 503；</li>
 *   <li>只读仓储 {@link PerfRunReadRepository}：只查 {@code perf_run}，不提供任何写入。</li>
 * </ol>
 *
 * <p>{@code gateway.perf.enabled=false} 时不装配数据源/仓储，测试与其他无库场景不触库。</p>
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "gateway.perf", name = "enabled", havingValue = "true", matchIfMissing = true)
@EnableConfigurationProperties(DataSourceProperties.class)
public class PerfDatabaseConfiguration {

    private static final Logger log = LoggerFactory.getLogger(PerfDatabaseConfiguration.class);

    /** Hikari 数据源：连接参数由 spring.datasource.* 绑定，池参数由 spring.datasource.hikari.* 绑定。 */
    @Bean
    @ConfigurationProperties(prefix = "spring.datasource.hikari")
    HikariDataSource perfDataSource(DataSourceProperties properties) {
        return properties.initializeDataSourceBuilder()
                .type(HikariDataSource.class)
                .build();
    }

    /** 只读仓储：仅查询，写入由 perf 脚本生成 SQL 后经 MySQL 客户端执行（design D5）。 */
    @Bean
    PerfRunReadRepository perfRunReadRepository(DataSource dataSource) {
        return new PerfRunReadRepository(new JdbcTemplate(dataSource));
    }

    /**
     * 容错迁移策略：数据库不可用时 Flyway 有限重试后抛出异常，此处吞掉并告警，
     * 保证网关其余路由仍可启动（只有 perf 接口返回 503）。数据库恢复后下次重启会自动补迁移。
     */
    @Bean
    FlywayMigrationStrategy tolerantFlywayMigrationStrategy() {
        return flyway -> {
            try {
                flyway.migrate();
            } catch (FlywayException e) {
                log.error("perf 库 Flyway 迁移失败，网关继续启动，perf 接口将返回 503：{}", e.getMessage());
            }
        };
    }
}
