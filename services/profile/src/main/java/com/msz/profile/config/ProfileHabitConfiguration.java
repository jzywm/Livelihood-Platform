package com.msz.profile.config;

import com.msz.common.redis.lettuce.LettuceStringRedisOps;
import com.msz.profile.application.port.HabitSummaryPort;
import com.msz.profile.application.profile.HabitRecomputeBatch;
import com.msz.profile.application.profile.HabitRecomputeMetrics;
import com.msz.profile.application.profile.HabitRecomputeService;
import com.msz.profile.domain.model.HabitRecomputeLease;
import com.msz.profile.domain.support.HabitRecomputeLeaseKey;
import com.msz.profile.domain.support.InProcessHabitRecomputeLease;
import com.msz.profile.infrastructure.client.RedisHabitRecomputeLease;
import com.msz.profile.repository.HabitRecomputeDao;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 习惯重算的装配（任务 3.1 / 3.2 / 3.3；design D3 / D4 / D7）：只做 Bean 与配置绑定，
 * 不含业务判断（07 号 §2.5：应用层无注解纯对象，由本类显式暴露）。
 *
 * <p><b>租约装配（R3）</b>：配了 {@code PROFILE_REDIS_URI} → {@link RedisHabitRecomputeLease}
 * （{@code SETNX} + TTL + 校验持有者后释放，多副本安全）；没配 → {@link InProcessHabitRecomputeLease}
 * 并记 <b>WARN</b>：进程内租约只在单副本时有「单实例执行」语义，<b>不静默当成多副本安全</b>
 * （沿用 CRED {@code allowInMemoryRedis} 的「边界必须说出声」口径）。</p>
 *
 * <p><b>Redis 客户端复用</b>：{@code _common} 的 {@code LettuceStringRedisOps}（profile 的 pom 早已依赖
 * {@code lettuce-core}，本次不新增任何依赖、不引 {@code spring-boot-starter-data-redis}）。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ProfileHabitProperties.class)
public class ProfileHabitConfiguration {

    /** Redis URI 环境变量（缺省空 = 进程内兜底）。 */
    public static final String REDIS_URI_PROPERTY = "${PROFILE_REDIS_URI:}";

    /** 实例标识（租约持有者前缀；多副本必须互不相同）。 */
    public static final String INSTANCE_ID_PROPERTY = "${PROFILE_INSTANCE_ID:profile-local}";

    private static final Logger log = LoggerFactory.getLogger(ProfileHabitConfiguration.class);

    /** 失败指标（计数 + 固定字段 WARN；口径见 {@code HabitRecomputeMetrics}）。 */
    @Bean
    public HabitRecomputeMetrics habitRecomputeMetrics() {
        return new HabitRecomputeMetrics();
    }

    /**
     * 重算租约：有 Redis 用 Redis 实现，没有则进程内兜底（并 WARN 说明多副本不安全）。
     */
    @Bean
    public HabitRecomputeLease habitRecomputeLease(@Value(REDIS_URI_PROPERTY) String redisUri) {
        if (redisUri == null || redisUri.isBlank()) {
            log.warn("PROFILE_REDIS_URI 未配置：习惯重算租约退化为进程内实现，"
                    + "仅单副本具备「同一账户同一天只跑一次」语义；多副本部署必须配置 Redis（design D7）");
            return new InProcessHabitRecomputeLease();
        }
        return new RedisHabitRecomputeLease(new LettuceStringRedisOps(redisUri.trim()));
    }

    /** 单账户重算用例（依赖 AICORE 端口、DAO、租约、指标与窗口参数）。 */
    @Bean
    public HabitRecomputeService habitRecomputeService(HabitRecomputeDao habitRecomputeDao,
                                                       HabitSummaryPort habitSummaryPort,
                                                       HabitRecomputeLease habitRecomputeLease,
                                                       HabitRecomputeMetrics habitRecomputeMetrics,
                                                       ProfileHabitProperties properties,
                                                       @Value(INSTANCE_ID_PROPERTY) String instanceId) {
        return new HabitRecomputeService(
                habitRecomputeDao,
                habitSummaryPort,
                habitRecomputeLease,
                habitRecomputeMetrics,
                properties.getWindowDays(),
                properties.getMinSampleCount(),
                properties.getLeaseKeyPrefix() == null || properties.getLeaseKeyPrefix().isBlank()
                        ? HabitRecomputeLeaseKey.DEFAULT_PREFIX
                        : properties.getLeaseKeyPrefix(),
                Duration.ofSeconds(properties.getLeaseTtlSeconds()),
                instanceId);
    }

    /** 两档批任务入口（只做「取待重算账户 → 逐个调 Service」，R4）。 */
    @Bean
    public HabitRecomputeBatch habitRecomputeBatch(HabitRecomputeDao habitRecomputeDao,
                                                   HabitRecomputeService habitRecomputeService,
                                                   ProfileHabitProperties properties) {
        return new HabitRecomputeBatch(
                habitRecomputeDao,
                habitRecomputeService,
                properties.getWindowDays(),
                properties.getIncrementalLookbackDays());
    }
}