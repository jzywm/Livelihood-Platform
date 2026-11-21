package com.msz.cred.config;

import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.common.idempotency.IdempotencyStore;
import com.msz.common.idempotency.RedisIdempotencyStore;
import com.msz.common.idgen.DefaultIdGenMetrics;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.idgen.JdbcSegmentSource;
import com.msz.common.idgen.SegmentSource;
import com.msz.common.idgen.SnowflakeIdGenerator;
import com.msz.common.redis.StringRedisOps;
import com.msz.common.redis.lettuce.LettuceStringRedisOps;
import com.msz.cred.application.port.AccPort;
import com.msz.cred.application.port.AicorePort;
import com.msz.cred.application.port.DashPort;
import com.msz.cred.application.port.EmpPort;
import com.msz.cred.application.port.OssPort;
import com.msz.cred.application.port.TracePort;
import com.msz.cred.infrastructure.gateway.StubAccPort;
import com.msz.cred.infrastructure.gateway.StubAicorePort;
import com.msz.cred.infrastructure.gateway.StubDashPort;
import com.msz.cred.infrastructure.gateway.StubEmpPort;
import com.msz.cred.infrastructure.gateway.StubOssPort;
import com.msz.cred.infrastructure.gateway.StubTracePort;
import com.msz.cred.infrastructure.redis.InMemoryStringRedisOps;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.jdbc.DataSourceBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * CRED 基础设施装配：真实 MySQL 数据源、Flyway 迁移、Redis 端口、雪花/号段发号与幂等执行器。
 *
 * <p>配置全部来自 {@link CredProperties}（环境变量注入）；本地真实运行必须有
 * {@code CRED_DB_URL} 与 {@code CRED_REDIS_URI}，只有测试才允许把
 * {@code cred.allow-in-memory-redis} 置 true 走进程内兜底。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(CredProperties.class)
public class CredConfiguration {

    @Bean
    public DataSource dataSource(CredProperties properties) {
        String url = properties.getDbUrl();
        if (url == null || url.isBlank()) {
            throw new IllegalStateException(
                    "CRED_DB_URL 未配置：CRED 必须以真实 MySQL 启动，不允许占位数据源");
        }
        return DataSourceBuilder.create()
                .url(url.trim())
                .username(properties.getDbUser())
                .password(properties.getDbPassword())
                .build();
    }

    /**
     * Flyway 迁移：本变更只装配机制与空迁移目录，8 张业务表的 DDL 由后续实现变更承载。
     * 启动即执行 migrate，确保空库也能留下版本记录。
     */
    @Bean(initMethod = "migrate")
    public Flyway flyway(DataSource dataSource) {
        return Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                // 公共层 id_allocator 可能先于 CRED 迁移落库；对非空 schema 做 baseline，
                // 避免「Found non-empty schema(s) cred but no schema history table」启动失败。
                .baselineOnMigrate(true)
                .baselineVersion("0")
                .load();
    }

    @Bean
    public StringRedisOps stringRedisOps(CredProperties properties) {
        String uri = properties.getRedisUri();
        if (uri == null || uri.isBlank()) {
            if (!properties.isAllowInMemoryRedis()) {
                throw new IllegalStateException(
                        "CRED_REDIS_URI 未配置：真实运行不允许静默退化为进程内 Redis 兜底");
            }
            return new InMemoryStringRedisOps();
        }
        return new LettuceStringRedisOps(uri.trim());
    }

    @Bean
    public IdGenerator idGenerator(DataSource dataSource, CredProperties properties) {
        SegmentSource segmentSource = new JdbcSegmentSource(dataSource, properties.getInstanceId());
        return new SnowflakeIdGenerator(
                properties.getWorkerId(),
                System::currentTimeMillis,
                segmentSource,
                (level, message) -> {
                    // P0 告警通道由部署侧接入；骨架阶段只保留扩展点。
                },
                new DefaultIdGenMetrics(),
                new SnowflakeIdGenerator.Config());
    }

    @Bean
    public IdempotencyStore idempotencyStore(StringRedisOps stringRedisOps) {
        return new RedisIdempotencyStore(stringRedisOps);
    }

    @Bean
    public IdempotencyExecutor idempotencyExecutor(
            IdempotencyStore idempotencyStore, CredProperties properties) {
        return new IdempotencyExecutor(
                idempotencyStore, properties.getIdempotencyTtl().toSeconds());
    }

    // ---------- 外部依赖端口：本阶段全部为 stub，真实实现由后续变更替换 ----------

    @Bean
    public AicorePort aicorePort() {
        return new StubAicorePort();
    }

    @Bean
    public EmpPort empPort() {
        return new StubEmpPort();
    }

    @Bean
    public AccPort accPort() {
        return new StubAccPort();
    }

    @Bean
    public TracePort tracePort() {
        return new StubTracePort();
    }

    @Bean
    public DashPort dashPort() {
        return new StubDashPort();
    }

    @Bean
    public OssPort ossPort() {
        return new StubOssPort();
    }
}