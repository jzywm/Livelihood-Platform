package com.msz.trade.infrastructure.redis;

import com.msz.common.redis.StringRedisOps;
import java.time.Duration;
import java.util.List;
import java.util.Objects;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;

/**
 * {@link StringRedisOps} 的 Spring Data Redis 实现：把公共层的六个原语（{@code incr/expire/get/
 * getDel/setNx/eval}）桥到 {@link StringRedisTemplate}。
 *
 * <p><b>为什么不用 {@code LettuceStringRedisOps}</b>：TRADE 的 {@code pom.xml} 已带
 * {@code spring-boot-starter-data-redis}，Boot 自动装配的 {@link StringRedisTemplate} <b>构造不建连</b>
 * （Lettuce 连接工厂懒连接），本机无 Redis 也能起服务；而 {@code _common} 的 Lettuce 实现构造即拨号，
 * 会破坏「无 Redis 也可启动 + 幂等 fail-open」的口径（Ruling 3）。</p>
 *
 * <p><b>失败语义</b>：本类不做任何降级——异常原样上抛，由调用方（{@code RedisOrderIdempotencyGuard}）
 * 决定 fail-open 并记 WARN。存储适配器只做「翻译」，不替业务决定失败走向。</p>
 */
public final class SpringStringRedisOps implements StringRedisOps {

    private final StringRedisTemplate template;

    /**
     * @param template Boot 自动装配的字符串模板（不建连；首次执行命令时才取连接）
     */
    public SpringStringRedisOps(StringRedisTemplate template) {
        this.template = Objects.requireNonNull(template, "template");
    }

    @Override
    public Long incr(String key) {
        return template.opsForValue().increment(key);
    }

    @Override
    public Boolean expire(String key, long seconds) {
        return template.expire(key, Duration.ofSeconds(seconds));
    }

    @Override
    public String get(String key) {
        return template.opsForValue().get(key);
    }

    @Override
    public String getDel(String key) {
        return template.opsForValue().getAndDelete(key);
    }

    @Override
    public Boolean setNx(String key, String value, long ttlSeconds) {
        return template.opsForValue().setIfAbsent(key, value, Duration.ofSeconds(ttlSeconds));
    }

    @Override
    public Object eval(String script, List<String> keys, List<String> args) {
        DefaultRedisScript<Long> redisScript = new DefaultRedisScript<>(script, Long.class);
        Object[] scriptArgs = args == null ? new Object[0] : args.toArray();
        return template.execute(redisScript, keys, scriptArgs);
    }
}