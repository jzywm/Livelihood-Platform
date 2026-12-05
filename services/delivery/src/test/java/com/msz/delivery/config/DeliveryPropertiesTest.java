package com.msz.delivery.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

/**
 * 任务 2.2 验收：{@link DeliveryProperties} 的绑定与边界。
 *
 * <p><b>取值策略（写入 EVIDENCE）</b>：</p>
 * <ul>
 *   <li>缺省：未加载 yml 时 200m / 1s / 60s / 空 Token / 空 Redis URI；</li>
 *   <li>{@code geofence-radius-m}：0 合法（任务 7.3 要把它设为 0），负数在<b>绑定期 fail-fast</b>；</li>
 *   <li>两个 TTL：非正数绑定期 fail-fast（Redis 不接受非正 TTL，静默改正只会掩盖配置错误）；</li>
 *   <li>{@code internal-token} 空 = fail-closed 401（E-54），{@code redis.uri} 空 = 内存兜底（R1），
 *       两者都不抛异常；</li>
 *   <li>围栏半径<b>不设上限</b>（任务 7.3 的「极大值」走向要求可配置），只有下界约束。</li>
 * </ul>
 *
 * <p>绑定测试只加载「属性绑定」这一小片（不含 Redis 装配 Bean），避免非空 URI 触发真实拨号。</p>
 */
class DeliveryPropertiesTest {

    private static final Path APPLICATION_YML = Path.of("src/main/resources/application.yml");

    private final ApplicationContextRunner binder = new ApplicationContextRunner()
            .withUserConfiguration(PropertiesOnlyConfiguration.class);

    @Test
    @DisplayName("五个键全部绑定成功（含 nested delivery.redis.uri）")
    void bindsAllFiveKeys() {
        binder.withPropertyValues(
                        "delivery.internal-token=delivery-internal-token-placeholder",
                        "delivery.geofence-radius-m=350",
                        "delivery.heartbeat-dedupe-seconds=2",
                        "delivery.rider-loc-ttl-seconds=120",
                        "delivery.redis.uri=redis://127.0.0.1:6379/0")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    DeliveryProperties properties = context.getBean(DeliveryProperties.class);

                    assertThat(properties.effectiveInternalToken())
                            .isEqualTo("delivery-internal-token-placeholder");
                    assertThat(properties.effectiveGeofenceRadiusM()).isEqualTo(350);
                    assertThat(properties.effectiveHeartbeatDedupeSeconds()).isEqualTo(2L);
                    assertThat(properties.effectiveRiderLocTtlSeconds()).isEqualTo(120L);
                    assertThat(properties.redisUri()).isEqualTo("redis://127.0.0.1:6379/0");
                });
    }

    @Test
    @DisplayName("未加载 yml 时按缺省：200m / 1s / 60s / 空 Token / 空 Redis URI")
    void defaultsWhenAbsent() {
        DeliveryProperties properties = new DeliveryProperties(null, null, null, null, null);

        assertThat(properties.effectiveInternalToken()).isEmpty();
        assertThat(properties.effectiveGeofenceRadiusM()).isEqualTo(200);
        assertThat(properties.effectiveHeartbeatDedupeSeconds()).isEqualTo(1L);
        assertThat(properties.effectiveRiderLocTtlSeconds()).isEqualTo(60L);
        assertThat(properties.redisUri()).isEmpty();
    }

    @Test
    @DisplayName("geofence-radius-m=0 合法（任务 7.3 的临界走向），且原样生效不被替换成默认 200")
    void zeroGeofenceRadiusIsValid() {
        binder.withPropertyValues("delivery.geofence-radius-m=0")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context.getBean(DeliveryProperties.class).effectiveGeofenceRadiusM()).isZero();
                });
    }

    @Test
    @DisplayName("geofence-radius-m=极大值 合法（无上限，只守下界）")
    void hugeGeofenceRadiusIsValid() {
        binder.withPropertyValues("delivery.geofence-radius-m=2147483647")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context.getBean(DeliveryProperties.class).effectiveGeofenceRadiusM())
                            .isEqualTo(Integer.MAX_VALUE);
                });
    }

    @Test
    @DisplayName("geofence-radius-m 为负 → 绑定期 fail-fast（不带着负半径启动）")
    void negativeGeofenceRadiusFailsFast() {
        assertBindingFails("delivery.geofence-radius-m=-1",
                "delivery.geofence-radius-m 不得为负: -1"
                        + "（0 合法，表示仅同点通过；环境变量 DELIVERY_GEOFENCE_RADIUS_M）");
    }

    @Test
    @DisplayName("heartbeat-dedupe-seconds 非正 → 绑定期 fail-fast")
    void nonPositiveHeartbeatDedupeFailsFast() {
        assertBindingFails("delivery.heartbeat-dedupe-seconds=0",
                "delivery.heartbeat-dedupe-seconds 必须为正: 0"
                        + "（Redis SET NX EX 不接受非正 TTL；环境变量 DELIVERY_HEARTBEAT_DEDUPE_SECONDS）");
    }

    @Test
    @DisplayName("rider-loc-ttl-seconds 非正 → 绑定期 fail-fast")
    void nonPositiveRiderLocTtlFailsFast() {
        assertBindingFails("delivery.rider-loc-ttl-seconds=-5",
                "delivery.rider-loc-ttl-seconds 必须为正: -5"
                        + "（Redis SET 不接受非正 TTL；环境变量 DELIVERY_RIDER_LOC_TTL_SECONDS）");
    }

    @Test
    @DisplayName("internal-token 空白 = fail-closed（不抛异常），redis.uri 空白 = 内存兜底（R1）")
    void blankTokenAndBlankRedisUriAreAllowed() {
        binder.withPropertyValues(
                        "delivery.internal-token=   ",
                        "delivery.redis.uri=   ")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    DeliveryProperties properties = context.getBean(DeliveryProperties.class);

                    assertThat(properties.effectiveInternalToken()).isEmpty();
                    assertThat(properties.redisUri()).isEmpty();
                });
    }

    @Test
    @DisplayName("application.yml 的五个 DELIVERY_* 占位与登记口径一致（本组不改 yml，只读它验证对齐）")
    void applicationYamlCarriesRegisteredEnvPlaceholders() throws IOException {
        String yaml = Files.readString(APPLICATION_YML, StandardCharsets.UTF_8);

        assertThat(yaml).contains(
                "  internal-token: ${DELIVERY_INTERNAL_TOKEN:}",
                "  geofence-radius-m: ${DELIVERY_GEOFENCE_RADIUS_M:200}",
                "  heartbeat-dedupe-seconds: ${DELIVERY_HEARTBEAT_DEDUPE_SECONDS:1}",
                "  rider-loc-ttl-seconds: ${DELIVERY_RIDER_LOC_TTL_SECONDS:60}",
                "    uri: ${DELIVERY_REDIS_URI:}");
    }

    private void assertBindingFails(String property, String expectedRootCauseMessage) {
        binder.withPropertyValues(property)
                .run(context -> {
                    assertThat(context).as("非法配置 %s 必须让上下文启动失败", property).hasFailed();
                    assertThat(context.getStartupFailure())
                            .as("根因是可读的 IllegalArgumentException（不是 NPE/框架异常）")
                            .hasRootCauseInstanceOf(IllegalArgumentException.class)
                            .hasRootCauseMessage(expectedRootCauseMessage);
                });
    }

    /** 只装配属性绑定，避免 {@code delivery.redis.uri} 非空时创建真实 Lettuce 连接。 */
    @Configuration
    @EnableConfigurationProperties(DeliveryProperties.class)
    static class PropertiesOnlyConfiguration {
    }
}