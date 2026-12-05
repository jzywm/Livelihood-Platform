package com.msz.acc.infrastructure.captcha;

import com.msz.acc.application.port.CaptchaAnswer;
import com.msz.acc.application.port.CaptchaVerificationResult;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.redis.StringRedisOps;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * CaptchaService（S5 端口适配）：挑战下发（缺省 SLIDER / IMAGE 降级 / 非法 type 1003）、
 * 校验成功即删 key（一次性）、错误不抛异常返回 success=false、verifyToken 一次性消费（1003）、TTL 300s。
 */
class CaptchaServiceTest {

    private static final Instant NOW = Instant.parse("2026-01-15T10:00:00Z");

    private final IdGenerator idGenerator = mock(IdGenerator.class);
    private final MutableClock clock = new MutableClock(NOW);

    private CaptchaService service() {
        when(idGenerator.nextId()).thenReturn(1L, 2L, 3L, 4L, 5L, 6L, 7L, 8L);
        return new CaptchaService(null, idGenerator, clock);
    }

    private CaptchaService testModeService() {
        when(idGenerator.nextId()).thenReturn(1L, 2L, 3L, 4L, 5L, 6L, 7L, 8L);
        return new CaptchaService(null, idGenerator, clock, true);
    }

    @Test
    @DisplayName("缺省 SLIDER：captchaId cap_ 前缀，答案仅服务端可查，TTL 300s 过期后校验失败")
    void ut_sliderChallengeLifecycle() {
        CaptchaService service = service();

        String captchaId = service.createChallenge(null);

        assertThat(captchaId).isEqualTo("cap_1");
        assertThat(service.expectedOffset(captchaId)).isNotNull();
        assertThat(service.expectedCode(captchaId)).isNull();

        // 正确偏移（容差内）→ 通过 + 下发 verifyToken
        int answer = service.expectedOffset(captchaId);
        var ok = service.verify(captchaId, answer + 2, null);
        assertThat(ok.success()).isTrue();
        assertThat(ok.verifyToken()).isEqualTo("ct_2");

        // 一次性：成功后 key 已删，再次校验失败
        assertThat(service.verify(captchaId, answer, null).success()).isFalse();
    }

    @Test
    @DisplayName("错误答案 → success=false 且不抛异常、不删 key（可重试），无 verifyToken")
    void ut_wrongAnswerRetryable() {
        CaptchaService service = service();
        String captchaId = service.createChallenge("SLIDER");
        int answer = service.expectedOffset(captchaId);

        var failed = service.verify(captchaId, answer + 100, null);
        assertThat(failed.success()).isFalse();
        assertThat(failed.verifyToken()).isNull();

        assertThat(service.verify(captchaId, answer, null).success()).isTrue();
    }

    @Test
    @DisplayName("IMAGE 降级：code 不区分大小写校验通过；滑块偏移对 IMAGE 无效")
    void ut_imageChallenge() {
        CaptchaService service = service();
        String captchaId = service.createChallenge("IMAGE");

        assertThat(service.expectedCode(captchaId)).matches("[A-Z0-9]{4}");
        String code = service.expectedCode(captchaId);

        assertThat(service.verify(captchaId, null, code.toLowerCase()).success()).isTrue();
    }

    @Test
    @DisplayName("非法 type → AccBusinessException(1003)")
    void ut_invalidTypeRejected() {
        assertThatThrownBy(() -> service().createChallenge("BOGUS"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(1003));
    }

    @Test
    @DisplayName("过期挑战（TTL 300s）→ success=false")
    void ut_expiredChallengeFails() {
        CaptchaService service = service();
        String captchaId = service.createChallenge(null);
        int answer = service.expectedOffset(captchaId);

        clock.advance(301);

        assertThat(service.verify(captchaId, answer, null).success()).isFalse();
    }

    @Test
    @DisplayName("未知 captchaId → success=false")
    void ut_unknownCaptchaFails() {
        assertThat(service().verify("cap_nope", 137, null).success()).isFalse();
    }

    @Test
    @DisplayName("consumeToken 一次性：消费成功、二次消费 1003、未知 token 1003")
    void ut_tokenConsumeOnce() {
        CaptchaService service = service();
        String captchaId = service.createChallenge(null);
        String token = service.verify(captchaId, service.expectedOffset(captchaId), null).verifyToken();

        service.consumeToken(token);
        assertThatThrownBy(() -> service.consumeToken(token))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(1003));
        assertThatThrownBy(() -> service.consumeToken("ct_unknown"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(1003));
    }

    @Test
    @DisplayName("默认（测试模式关）：挑战真实存在，但 testAnswer 一律不产生答案")
    void ut_testAnswerUnavailableWhenTestModeOff() {
        CaptchaService service = service();
        String captchaId = service.createChallenge("SLIDER");

        // 挑战真实存在于服务端（可正常校验），但关闭时读答案能力不存在
        assertThat(service.expectedOffset(captchaId)).isNotNull();
        assertThat(service.testAnswer(captchaId)).isNull();
        assertThat(service.testAnswer("cap_unknown")).isNull();
        assertThat(service.testAnswer(null)).isNull();
    }

    @Test
    @DisplayName("测试模式开：按挑战返回答案，且与校验所用答案一致（滑块偏移 / 图形字符）")
    void ut_testAnswerMatchesVerificationWhenTestModeOn() {
        CaptchaService service = testModeService();

        String sliderId = service.createChallenge("SLIDER");
        CaptchaAnswer slider = service.testAnswer(sliderId);
        assertThat(slider).isNotNull();
        assertThat(slider.type()).isEqualTo("SLIDER");
        // 与校验一致：读到的答案就是 expectedOffset，回填后真实校验通过
        assertThat(Integer.parseInt(slider.answer())).isEqualTo(service.expectedOffset(sliderId));
        assertThat(service.verify(sliderId, Integer.parseInt(slider.answer()), null).success()).isTrue();

        String imageId = service.createChallenge("IMAGE");
        CaptchaAnswer image = service.testAnswer(imageId);
        assertThat(image).isNotNull();
        assertThat(image.type()).isEqualTo("IMAGE");
        assertThat(image.answer()).isEqualTo(service.expectedCode(imageId));
        assertThat(service.verify(imageId, null, image.answer()).success()).isTrue();

        // 未知挑战仍不产生答案（不泄露是否存在）
        assertThat(service.testAnswer("cap_unknown")).isNull();
    }

    @Test
    @DisplayName("测试模式开：读答案不消费挑战（读后仍可校验，二次读答案仍可用）")
    void ut_testAnswerDoesNotConsumeChallenge() {
        CaptchaService service = testModeService();
        String captchaId = service.createChallenge("SLIDER");

        CaptchaAnswer first = service.testAnswer(captchaId);
        CaptchaAnswer second = service.testAnswer(captchaId);
        assertThat(second).isEqualTo(first);

        assertThat(service.verify(captchaId, Integer.parseInt(first.answer()), null).success()).isTrue();
        assertThat(service.testAnswer(captchaId)).isNull();
    }

    @Test
    @DisplayName("20 线程同正确答案并发 verify → 恰 1 个 success=true 获得 verifyToken，其余 false")
    void ut_concurrentVerifyExactlyOneWinner() throws Exception {
        GateStringRedisOps ops = new GateStringRedisOps(20);
        CaptchaService service = new CaptchaService(ops, idGenerator, clock);
        AtomicLong seq = new AtomicLong();
        when(idGenerator.nextId()).thenAnswer(invocation -> seq.incrementAndGet());
        String captchaId = service.createChallenge("SLIDER");
        int answer = service.expectedOffset(captchaId);

        ExecutorService pool = Executors.newFixedThreadPool(20);
        try {
            // 栅栏保证全部 20 线程都已完成 load（读到正确答案）后才允许任何消费发生，
            // 让「get 校验 + 消费」两步非原子的缺陷可确定性复现。
            ops.arm();
            List<Future<CaptchaVerificationResult>> futures = new ArrayList<>();
            for (int i = 0; i < 20; i++) {
                futures.add(pool.submit(() -> service.verify(captchaId, answer, null)));
            }

            List<CaptchaVerificationResult> results = new ArrayList<>();
            for (Future<CaptchaVerificationResult> future : futures) {
                results.add(future.get(10, TimeUnit.SECONDS));
            }

            List<CaptchaVerificationResult> winners = results.stream().filter(CaptchaVerificationResult::success).toList();
            assertThat(winners).hasSize(1);
            assertThat(winners.get(0).verifyToken()).isNotNull();
            assertThat(results.stream().filter(r -> !r.success()).count()).isEqualTo(19);

            // 挑战已被原子消费：并发后再验失败
            assertThat(service.verify(captchaId, answer, null).success()).isFalse();
        } finally {
            pool.shutdownNow();
        }
    }

    /**
     * 栅栏式内存 Redis fake：armed 后首次 get 阻塞至全部 parties 到场（把并发 load 对齐到同一时点），
     * getDel 以 synchronized 模拟 Redis GETDEL 原子语义。用于确定性复现「校验+消费」竞态。
     */
    private static final class GateStringRedisOps implements StringRedisOps {
        private final Map<String, String> store = new ConcurrentHashMap<>();
        private final CountDownLatch gate;
        private volatile boolean armed;

        private GateStringRedisOps(int parties) {
            this.gate = new CountDownLatch(parties);
        }

        void arm() {
            armed = true;
        }

        @Override
        public Long incr(String key) {
            return 1L;
        }

        @Override
        public Boolean expire(String key, long seconds) {
            return true;
        }

        @Override
        public String get(String key) {
            if (armed && gate.getCount() > 0) {
                gate.countDown();
                try {
                    if (!gate.await(10, TimeUnit.SECONDS)) {
                        throw new IllegalStateException("并发栅栏超时");
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(e);
                }
            }
            return store.get(key);
        }

        @Override
        public Boolean setNx(String key, String value, long ttlSeconds) {
            store.putIfAbsent(key, value);
            return true;
        }

        @Override
        public synchronized String getDel(String key) {
            String value = store.get(key);
            store.remove(key);
            return value;
        }

        @Override
        public Object eval(String script, List<String> keys, List<String> args) {
            throw new UnsupportedOperationException();
        }
    }

    /** 可控时钟（TTL/过期测试）。 */
    private static final class MutableClock extends Clock {
        private Instant instant;

        private MutableClock(Instant instant) {
            this.instant = instant;
        }

        void advance(long seconds) {
            instant = instant.plusSeconds(seconds);
        }

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return instant;
        }
    }
}
