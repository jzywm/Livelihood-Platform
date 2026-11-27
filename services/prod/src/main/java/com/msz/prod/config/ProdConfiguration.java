package com.msz.prod.config;

import com.msz.common.evidence.HashChainService;
import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.common.idempotency.IdempotencyStore;
import com.msz.common.idempotency.RedisIdempotencyStore;
import com.msz.common.redis.StringRedisOps;
import com.msz.common.redis.lettuce.LettuceStringRedisOps;
import com.msz.prod.infrastructure.evidence.EvidenceTailStore;
import com.msz.prod.infrastructure.evidence.ItemEvidenceRecorder;
import com.msz.prod.infrastructure.evidence.RedisEvidenceTailStore;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Lazy;
import org.springframework.core.env.Environment;

/**
 * PROD 横切能力装配（design §2.2 / §2.3 / §6、变更设计 D3 / D5 / D14）：**幂等执行器、存证、
 * {@link StringRedisOps} 三者的唯一注入点**（07 号 G-05 / G-15）。
 *
 * <p><b>本类装配什么</b>：</p>
 * <ul>
 *   <li>{@link StringRedisOps} → {@link LettuceStringRedisOps}（不引 {@code spring-boot-starter-data-redis}，
 *       只暴露六个原语 {@code incr/expire/get/getDel/setNx/eval}）；</li>
 *   <li>{@link IdempotencyStore} → {@link RedisIdempotencyStore}，{@link IdempotencyExecutor} 按
 *       {@code prod.idempotency.ttl-seconds}（缺省 24h）构造；</li>
 *   <li>{@link HashChainService} → 存证哈希链（{@code _common} 纯 JDK 实现），
 *       {@link EvidenceTailStore} → {@link RedisEvidenceTailStore}，{@link ItemEvidenceRecorder} 绑定链尾 TTL。</li>
 * </ul>
 *
 * <p><b>幂等键口径</b>（design D3，由 {@code application/ItemSubmitFlow} 在调用点拼装，本类不解释键值）：
 * 槽位键 {@code prod:item:create:{客户端 Idempotency-Key}}、scene {@code prod:item:create:{supplierId}}
 * （{@code supplierId} 取 {@code supplier_binding} 解析结果，不是请求体的值），TTL 24h。
 * 时间型参数（TTL）走这里；键前缀与 scene 属业务口径，不下沉到配置类。</p>
 *
 * <p><b>为何 Redis 相关装配是懒的</b>：{@link LettuceStringRedisOps} 构造即建连，因此
 * {@link StringRedisOps} Bean 标 {@code @Lazy}、两个消费它的 Bean 以 {@code @Lazy} 入参注入延迟代理——
 * 「容器可装配、首次使用才拨号」，使 Web 层与配置层能在无 Redis 的环境（单测、构建机）正常启动；
 * 真实运行第一次取用时才与 Redis 建链，失败按 5002 可重试语义上抛。</p>
 *
 * <p><b>本类不装</b>：月表拦截器（归 {@code config/ShardingConfiguration}）、出向端口与客户端
 * （归 {@code config/OutboundClientConfiguration}）、发号器（归后续任务）。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ProdProperties.class)
public class ProdConfiguration {

    private static final Logger log = LoggerFactory.getLogger(ProdConfiguration.class);

    private final String activeProfiles;

    /**
     * @param environment 容器环境；启动期取激活 profile 用于日志（缺省记为 {@code default}，
     *                    便于按「生产 / stub」区分装配结果）
     */
    public ProdConfiguration(Environment environment) {
        String[] profiles = environment == null ? new String[0] : environment.getActiveProfiles();
        this.activeProfiles = profiles.length == 0 ? "default" : String.join(",", profiles);
    }

    /** 激活 profile 的只读快照（空集记为 {@code default}）。 */
    public String activeProfiles() {
        return activeProfiles;
    }

    /** 启动日志：显式打印激活 profile，避免「跑的是 stub 还是生产」靠猜。 */
    @PostConstruct
    void logActiveProfiles() {
        log.info("PROD 横切装配完成：spring.profiles.active={}（Redis 懒加载；幂等/存证装配见本类）",
                activeProfiles);
    }

    /** Redis 操作抽象（六个原语）唯一 Bean；懒加载，构造期不拨号。 */
    @Bean(destroyMethod = "close")
    @Lazy
    public StringRedisOps stringRedisOps(ProdProperties properties) {
        return new LettuceStringRedisOps(properties.getRedis().getUri());
    }

    /**
     * 幂等记录存储：槽位键 {@code msz:idempotency:<业务键>} + 结果键，均 SET NX + TTL。
     *
     * <p>入参标 {@link Lazy} 注入延迟代理：{@link LettuceStringRedisOps} 构造即建连，代理让装配期
     * 不拨号（无 Redis 的构建机 / 单测也能起容器），首次取用时才与 Redis 建链。</p>
     */
    @Bean
    public IdempotencyStore idempotencyStore(@Lazy StringRedisOps stringRedisOps) {
        return new RedisIdempotencyStore(stringRedisOps);
    }

    /** 幂等执行器：controller 不直调，只有 {@code application/} 的写用例经此包裹首次执行段。 */
    @Bean
    public IdempotencyExecutor idempotencyExecutor(IdempotencyStore idempotencyStore, ProdProperties properties) {
        return new IdempotencyExecutor(idempotencyStore, properties.getIdempotency().getTtlSeconds());
    }

    /** 存证哈希链（SHA-256 链，创世哈希由本 Bean 产出，链尾适配复用同一个实例）。 */
    @Bean
    public HashChainService hashChainService() {
        return new HashChainService();
    }

    /** 存证链尾存储：键 {@code prod:evidence:tail:{itemId}}，Lua CAS 覆盖写，无普通 SET 也能安全推进。 */
    @Bean
    public EvidenceTailStore evidenceTailStore(@Lazy StringRedisOps stringRedisOps,
                                               HashChainService hashChainService) {
        return new RedisEvidenceTailStore(stringRedisOps, hashChainService.genesisHash());
    }

    /** 存证适配器：首行以 {@code genesisHash()} 起链，链尾与业务行同临界区推进，失败即抛异常回滚。 */
    @Bean
    public ItemEvidenceRecorder itemEvidenceRecorder(HashChainService hashChainService,
                                                     EvidenceTailStore evidenceTailStore,
                                                     ProdProperties properties) {
        return new ItemEvidenceRecorder(hashChainService, evidenceTailStore,
                properties.getEvidence().getTailTtlSeconds());
    }
}