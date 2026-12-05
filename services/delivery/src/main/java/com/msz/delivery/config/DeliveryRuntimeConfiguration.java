package com.msz.delivery.config;

import com.msz.common.evidence.HashChainService;
import com.msz.common.redis.StringRedisOps;
import com.msz.common.redis.lettuce.LettuceStringRedisOps;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 运行时装配（任务 2.2 只落「配置绑定 + Redis 出口」，业务 Bean 由任务 4~7 组继续挂在这里或
 * 各自的 {@code @Configuration}）。
 *
 * <p><b>Redis 选择（父 agent 裁决 R1）</b>：{@code delivery.redis.uri} 非空 → {@code _common} 的
 * {@link LettuceStringRedisOps}（全仓唯一 Redis 机制库，本服务不另造客户端）；为空 → 进程内
 * {@link InMemoryStringRedisOps}，并打 WARN 说明「无 Redis：实时位置退化为进程内、多副本不安全」。
 * 用本服务的键而不是 Boot 的 {@code spring.data.redis.url}：3.5.0 把空字符串判为非法 URL，会让
 * 整个上下文启动失败（design R1 实测结论）。</p>
 *
 * <p>数据源不在这里兜底：{@code DELIVERY_DB_URL/USER/PASSWORD} 未注入即启动失败属预期
 * （R13 / E-52），本类不包 DataSource。</p>
 */
@Configuration
@EnableConfigurationProperties(DeliveryProperties.class)
public class DeliveryRuntimeConfiguration {

    private static final Logger log = LoggerFactory.getLogger(DeliveryRuntimeConfiguration.class);

    /**
     * 实时位置与心跳去重共用的字符串 Redis 出口。
     *
     * @param properties 本服务配置
     * @return 配了 {@code delivery.redis.uri} 时是 Lettuce 实现，否则是进程内实现
     */
    @Bean
    public StringRedisOps stringRedisOps(DeliveryProperties properties) {
        String uri = properties.redisUri();
        if (uri.isEmpty()) {
            log.warn("无 Redis：delivery.redis.uri 为空，实时位置退化为进程内（InMemoryStringRedisOps），"
                    + "多副本不安全；仅限本地/单实例演示，生产须注入 DELIVERY_REDIS_URI（E-53 / R1）");
            return new InMemoryStringRedisOps();
        }
        log.info("delivery.redis.uri 已配置：实时位置与心跳去重使用 Lettuce 连接（去重窗口 {}s，位置 TTL {}s）",
                properties.effectiveHeartbeatDedupeSeconds(), properties.effectiveRiderLocTtlSeconds());
        return new LettuceStringRedisOps(uri);
    }

    /**
     * 轨迹存证哈希链（{@code _common} 的 {@link HashChainService}，任务 5.2 使用）。
     *
     * <p>{@code _common} 的该类是纯 JDK 工具、无 Spring 注解，与 ACC / CRED / PROD / TRADE 同口径
     * 由各服务显式装配；{@code @ConditionalOnMissingBean} 让切片测试可直接注入自己的实例。</p>
     *
     * @return 无状态哈希链服务
     */
    @Bean
    @ConditionalOnMissingBean(HashChainService.class)
    public HashChainService deliveryHashChainService() {
        return new HashChainService();
    }
}