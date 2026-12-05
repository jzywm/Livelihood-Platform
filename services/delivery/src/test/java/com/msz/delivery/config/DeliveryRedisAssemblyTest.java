package com.msz.delivery.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

/**
 * 任务 2.2 验收（父 agent 裁决 R1 / E-53）：Redis 装配二选一。
 *
 * <p>{@code delivery.redis.uri} 为空 → 进程内 {@link InMemoryStringRedisOps} + WARN
 * 「无 Redis：实时位置退化为进程内、多副本不安全」；非空 → {@code _common} 的 Lettuce 实现
 * （该分支会真实拨号，故单测只覆盖空分支，非空分支由部署环境验证）。</p>
 */
@ExtendWith(OutputCaptureExtension.class)
class DeliveryRedisAssemblyTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(DeliveryRuntimeConfiguration.class);

    @Test
    @DisplayName("uri 为空 → StringRedisOps 是进程内实现，且 WARN 说明多副本不安全")
    void blankUriFallsBackToInMemoryWithWarning(CapturedOutput output) {
        runner.withPropertyValues("delivery.redis.uri=")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    StringRedisOps ops = context.getBean(StringRedisOps.class);

                    assertThat(ops).isInstanceOf(InMemoryStringRedisOps.class);

                    // 心跳/实时位置的三个关键原语在兜底实现上可用（set 覆盖写 + TTL、setNx 去重、get 读位置）
                    ops.set("rider:loc:r_1", "114.51,38.02", 60);
                    assertThat(ops.get("rider:loc:r_1")).isEqualTo("114.51,38.02");
                    assertThat(ops.setNx("rider:hb:r_1", "1700000000000", 1)).isTrue();
                    assertThat(ops.setNx("rider:hb:r_1", "1700000000001", 1)).isFalse();
                });

        assertThat(output).as("WARN 必须让运维看见「退化 + 多副本不安全」")
                .contains("无 Redis")
                .contains("多副本不安全");
    }

    @Test
    @DisplayName("未配置 delivery.redis.uri（键缺失）同样走内存兜底，不抛启动异常")
    void absentUriFallsBackToInMemory() {
        runner.run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context.getBean(StringRedisOps.class)).isInstanceOf(InMemoryStringRedisOps.class);
        });
    }

    @Test
    @DisplayName("内存兜底实例每次装配互不共享（不靠静态状态冒充 Redis）")
    void inMemoryInstancesAreNotShared() {
        InMemoryStringRedisOps first = new InMemoryStringRedisOps();
        InMemoryStringRedisOps second = new InMemoryStringRedisOps();

        first.set("rider:loc:r_1", "1,1", 60);

        assertThat(first.get("rider:loc:r_1")).isEqualTo("1,1");
        assertThat(second.get("rider:loc:r_1")).isNull();
    }
}