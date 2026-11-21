package com.msz.cred.infrastructure.redis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import com.msz.common.idempotency.IdempotencyRecord;
import com.msz.common.idempotency.RedisIdempotencyStore;
import com.msz.common.redis.lettuce.LettuceStringRedisOps;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * 真实 Redis 集成测试：覆盖 {@code claim → complete → find → release}，其中 release 走
 * {@code GETDEL}（Redis ≥ 6.2）。没有 Redis 时显式跳过，保证无外部依赖的 {@code mvn test} 仍通过。
 */
@Tag("integration")
class RedisIdempotencyStoreIntegrationTest {

    private static final String DEFAULT_URI = "redis://127.0.0.1:6379/0";

    @Test
    void claimCompleteAndReleaseAgainstRealRedis() {
        String redisUri = System.getProperty("cred.redis.uri", DEFAULT_URI);
        assumeTrue(reachable(redisUri), "Redis 不可达，跳过集成测试: " + redisUri);

        try (LettuceStringRedisOps ops = new LettuceStringRedisOps(redisUri)) {
            RedisIdempotencyStore store = new RedisIdempotencyStore(ops);
            String key = "cred-test-" + UUID.randomUUID();

            assertThat(store.claim(IdempotencyRecord.pending(key, "cred.test"), 60)).isTrue();
            assertThat(store.claim(IdempotencyRecord.pending(key, "cred.test"), 60)).isFalse();

            store.complete(IdempotencyRecord.completed(key, "cred.test", "payload"), 60);
            assertThat(store.find(key)).isNotNull();
            assertThat(store.find(key).responsePayload()).isEqualTo("payload");

            store.release(key);
            assertThat(store.find(key)).isNull();
        }
    }

    private static boolean reachable(String redisUri) {
        try {
            URI uri = URI.create(redisUri);
            String host = uri.getHost() == null ? "127.0.0.1" : uri.getHost();
            int port = uri.getPort() <= 0 ? 6379 : uri.getPort();
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress(host, port), 500);
                return true;
            }
        } catch (RuntimeException | java.io.IOException e) {
            return false;
        }
    }
}