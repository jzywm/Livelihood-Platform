package com.msz.cred.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

class CredPropertiesBindingTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(TestConfig.class)
            .withPropertyValues(
                    "cred.db-url=jdbc:mysql://127.0.0.1:3306/cred",
                    "cred.db-user=cred",
                    "cred.db-password=secret",
                    "cred.redis-uri=redis://127.0.0.1:6379/0",
                    "cred.allow-in-memory-redis=true",
                    "cred.instance-id=cred-test",
                    "cred.worker-id=7",
                    "cred.idempotency-ttl=30m",
                    "cred.acc-base-url=http://127.0.0.1:8080",
                    "cred.acc-read-timeout-ms=1234",
                    "cred.aicore-base-url=http://127.0.0.1:8083",
                    "cred.aicore-read-timeout-ms=2345",
                    "cred.emp-base-url=http://127.0.0.1:8084",
                    "cred.emp-read-timeout-ms=1500",
                    "cred.trace-base-url=http://127.0.0.1:8085",
                    "cred.trace-read-timeout-ms=1600",
                    "cred.dash-base-url=http://127.0.0.1:8087",
                    "cred.dash-read-timeout-ms=1700",
                    "cred.oss-endpoint=https://oss.example.com",
                    "cred.oss-bucket=bucket",
                    "cred.oss-sign-mode=V4",
                    "cred.oss-access-key-id=your_access_key_id",
                    "cred.oss-access-key-secret=your_access_key_secret",
                    "cred.internal-token=your_internal_token",
                    "cred.crypto-key=your_crypto_key",
                    "cred.hmac-key=your_hmac_key");

    @Test
    void bindsAllCredProperties() {
        runner.run(context -> {
            CredProperties p = context.getBean(CredProperties.class);

            assertThat(p.getDbUrl()).isEqualTo("jdbc:mysql://127.0.0.1:3306/cred");
            assertThat(p.getDbUser()).isEqualTo("cred");
            assertThat(p.getDbPassword()).isEqualTo("secret");
            assertThat(p.getRedisUri()).isEqualTo("redis://127.0.0.1:6379/0");
            assertThat(p.isAllowInMemoryRedis()).isTrue();
            assertThat(p.getInstanceId()).isEqualTo("cred-test");
            assertThat(p.getWorkerId()).isEqualTo(7);
            assertThat(p.getIdempotencyTtl()).isEqualTo(Duration.ofMinutes(30));
            assertThat(p.getAccBaseUrl()).isEqualTo("http://127.0.0.1:8080");
            assertThat(p.getAccReadTimeoutMs()).isEqualTo(1234);
            assertThat(p.getAicoreReadTimeoutMs()).isEqualTo(2345);
            assertThat(p.getEmpReadTimeoutMs()).isEqualTo(1500);
            assertThat(p.getTraceReadTimeoutMs()).isEqualTo(1600);
            assertThat(p.getDashReadTimeoutMs()).isEqualTo(1700);
            assertThat(p.getOssSignMode()).isEqualTo("V4");
            assertThat(p.getInternalToken()).isEqualTo("your_internal_token");
        });
    }

    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(CredProperties.class)
    static class TestConfig {
    }
}