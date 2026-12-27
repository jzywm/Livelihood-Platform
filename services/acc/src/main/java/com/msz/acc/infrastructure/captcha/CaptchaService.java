package com.msz.acc.infrastructure.captcha;

import com.msz.acc.application.port.CaptchaAnswer;
import com.msz.acc.application.port.CaptchaChallenge;
import com.msz.acc.application.port.CaptchaPort;
import com.msz.acc.application.port.CaptchaVerificationResult;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.redis.StringRedisOps;

import java.time.Clock;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 人机验证服务（S5 端口适配）：StringRedisOps + 内存 ConcurrentHashMap 兜底（Redis 缺失/异常时降级内存）。
 *
 * <p>口径：挑战号 {@code cap_} 前缀、一次性凭证 {@code ct_} 前缀（er.md §6.6）；TTL 300s；
 * 一次性消费——verify 通过以 GETDEL 原子「取出即失效」消费 challenge key、captchaToken 消费同理；
 * 校验失败（错/过期/未知）返回 success=false 不抛异常；非法 type → 1003。</p>
 *
 * <p><b>测试模式</b>（spec `acc-session`「人机验证测试可见性的受控开关」，design D1）：
 * {@code testMode} 为 {@code false}（默认）时 {@link #testAnswer(String)} 一律返回 {@code null}，
 * 「读答案」能力不存在；开启后只增加旁路读取，**校验与票据一次性消费完全不变**（不旁路校验）。
 * 开关的生产 fail-fast 与启动告警由 {@link CaptchaTestModeGuard} 统一判定。</p>
 */
public final class CaptchaService implements CaptchaPort {

    /** 分段耗时诊断日志（DEBUG，仅排障时开启；不记录挑战答案/票据）。 */
    private static final Logger DIAG = LoggerFactory.getLogger("com.msz.acc.diag");

    /** 挑战/凭证 TTL（秒）。 */
    public static final long TTL_SECONDS = 300;

    private static final String TYPE_SLIDER = "SLIDER";
    private static final String TYPE_IMAGE = "IMAGE";
    private static final int SLIDER_TOLERANCE_PX = 5;
    private static final String CHALLENGE_KEY_PREFIX = "acc:captcha:";
    private static final String TOKEN_KEY_PREFIX = "acc:captcha:token:";

    private final StringRedisOps ops;
    private final IdGenerator idGenerator;
    private final Clock clock;
    /** 测试模式（{@code acc.captcha.test-mode}，默认 false）：关闭时读答案能力一律不可用。 */
    private final boolean testMode;
    private final ConcurrentHashMap<String, MemoryEntry> memory = new ConcurrentHashMap<>();

    /** 等价于 {@code testMode=false}（默认关），便于既有装配与单测保持原语义。 */
    public CaptchaService(StringRedisOps ops, IdGenerator idGenerator, Clock clock) {
        this(ops, idGenerator, clock, false);
    }

    /** {@code ops} 可为 null（纯内存兜底，本地/单测）；非 null 时写入/读取失败自动降级内存。 */
    public CaptchaService(StringRedisOps ops, IdGenerator idGenerator, Clock clock, boolean testMode) {
        this.ops = ops;
        this.idGenerator = idGenerator;
        this.clock = clock;
        this.testMode = testMode;
    }

    @Override
    public String createChallenge(String type) {
        long t0 = System.nanoTime();
        Issued issued = issue(type);
        DIAG.debug("captcha.createMs={}", round3((System.nanoTime() - t0) / 1_000_000.0));
        return issued.captchaId();
    }

    @Override
    public CaptchaChallenge createDetailedChallenge(String type) {
        long t0 = System.nanoTime();
        Issued issued = issue(type);
        String image = null;
        String backgroundImage = null;
        String sliderImage = null;
        if (TYPE_IMAGE.equals(issued.type())) {
            image = CaptchaImageRenderer.renderImage(issued.answer());
        } else {
            CaptchaImageRenderer.SliderImages slider =
                    CaptchaImageRenderer.renderSlider(Integer.parseInt(issued.answer()));
            backgroundImage = slider.backgroundImage();
            sliderImage = slider.sliderImage();
        }
        DIAG.debug("captcha.createWithImagesMs={}", round3((System.nanoTime() - t0) / 1_000_000.0));
        return new CaptchaChallenge(issued.captchaId(), issued.type(), image,
                backgroundImage, sliderImage);
    }

    /** 生成并保存挑战答案；返回挑战号/类型/答案（答案只留在服务端与渲染器内部）。 */
    private Issued issue(String type) {
        String resolved = resolveType(type);
        String captchaId = "cap_" + idGenerator.nextId();
        String answer = TYPE_SLIDER.equals(resolved)
                ? String.valueOf(100 + ThreadLocalRandom.current().nextInt(100))
                : randomCode();
        store(CHALLENGE_KEY_PREFIX + captchaId, resolved + ":" + answer);
        return new Issued(captchaId, resolved, answer);
    }

    private record Issued(String captchaId, String type, String answer) {
    }

    @Override
    public CaptchaVerificationResult verify(String captchaId, Integer offsetX, String code) {
        long t0 = System.nanoTime();
        MemoryEntry entry = load(CHALLENGE_KEY_PREFIX + captchaId);
        if (entry == null) {
            return new CaptchaVerificationResult(false, null);
        }
        String[] parts = entry.value().split(":", 2);
        boolean ok = TYPE_SLIDER.equals(parts[0])
                ? offsetX != null && Math.abs(offsetX - Integer.parseInt(parts[1])) <= SLIDER_TOLERANCE_PX
                : code != null && code.equalsIgnoreCase(parts[1]);
        if (!ok) {
            return new CaptchaVerificationResult(false, null);
        }
        // 取出即失效（GETDEL 原子消费）：并发同答案至多一个调用者拿到挑战，其余视为已消费
        if (takeDel(CHALLENGE_KEY_PREFIX + captchaId) == null) {
            return new CaptchaVerificationResult(false, null);
        }
        String token = "ct_" + idGenerator.nextId();
        store(TOKEN_KEY_PREFIX + token, "1");
        DIAG.debug("captcha.verifyMs={}", round3((System.nanoTime() - t0) / 1_000_000.0));
        return new CaptchaVerificationResult(true, token);
    }

    @Override
    public void consumeToken(String captchaToken) {
        long t0 = System.nanoTime();
        if (captchaToken == null || takeDel(TOKEN_KEY_PREFIX + captchaToken) == null) {
            throw new AccBusinessException(1003, "captchaToken 无效或已用");
        }
        DIAG.debug("captcha.consumeMs={}", round3((System.nanoTime() - t0) / 1_000_000.0));
    }

    private static double round3(double value) {
        return Math.round(value * 1000.0) / 1000.0;
    }

    /**
     * 按挑战读取正确答案（仅测试模式）：读取**不消费**挑战，因此不会改变校验/票据语义；
     * 关闭、挑战未知或已过期一律返回 {@code null}（对外表现为入口不存在，不泄露挑战存在性）。
     */
    @Override
    public CaptchaAnswer testAnswer(String captchaId) {
        if (!testMode || captchaId == null || captchaId.isBlank()) {
            return null;
        }
        MemoryEntry entry = load(CHALLENGE_KEY_PREFIX + captchaId);
        if (entry == null) {
            return null;
        }
        String[] parts = entry.value().split(":", 2);
        return new CaptchaAnswer(parts[0], parts[1]);
    }

    /** 滑块挑战期望偏移（测试/运维支持：答案仅存服务端，HTTP 层从不返回）。 */
    public Integer expectedOffset(String captchaId) {
        MemoryEntry entry = load(CHALLENGE_KEY_PREFIX + captchaId);
        if (entry == null || !entry.value().startsWith(TYPE_SLIDER + ":")) {
            return null;
        }
        return Integer.valueOf(entry.value().substring(TYPE_SLIDER.length() + 1));
    }

    /** 图形挑战期望答案（测试/运维支持：答案仅存服务端，HTTP 层从不返回）。 */
    public String expectedCode(String captchaId) {
        MemoryEntry entry = load(CHALLENGE_KEY_PREFIX + captchaId);
        if (entry == null || !entry.value().startsWith(TYPE_IMAGE + ":")) {
            return null;
        }
        return entry.value().substring(TYPE_IMAGE.length() + 1);
    }

    private static String resolveType(String type) {
        if (type == null || type.isEmpty() || TYPE_SLIDER.equals(type)) {
            return TYPE_SLIDER;
        }
        if (TYPE_IMAGE.equals(type)) {
            return TYPE_IMAGE;
        }
        throw new AccBusinessException(1003, "验证类型非法（仅 SLIDER/IMAGE）");
    }

    private static String randomCode() {
        String alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        StringBuilder sb = new StringBuilder(4);
        for (int i = 0; i < 4; i++) {
            sb.append(alphabet.charAt(ThreadLocalRandom.current().nextInt(alphabet.length())));
        }
        return sb.toString();
    }

    private void store(String key, String value) {
        try {
            if (ops != null && Boolean.TRUE.equals(ops.setNx(key, value, TTL_SECONDS))) {
                return;
            }
        } catch (RuntimeException ignored) {
            // Redis 异常 → 内存兜底
        }
        memory.put(key, new MemoryEntry(value, clock.instant().plusSeconds(TTL_SECONDS)));
    }

    private MemoryEntry load(String key) {
        String value = null;
        try {
            if (ops != null) {
                value = ops.get(key);
            }
        } catch (RuntimeException ignored) {
            value = null;
        }
        MemoryEntry entry = value != null
                ? new MemoryEntry(value, clock.instant().plusSeconds(TTL_SECONDS))
                : memory.get(key);
        if (entry == null || entry.expireAt().isBefore(clock.instant())) {
            memory.remove(key);
            return null;
        }
        return entry;
    }

    /** 取出即失效（GETDEL）：Redis 原子取删；Redis 缺失/异常 → 内存原子取出兜底（与 load 口径一致）。 */
    private String takeDel(String key) {
        String value = null;
        try {
            if (ops != null) {
                value = ops.getDel(key);
            }
        } catch (RuntimeException ignored) {
            value = null;
        }
        MemoryEntry removed = memory.remove(key);
        if (value == null && removed != null && !removed.expireAt().isBefore(clock.instant())) {
            return removed.value();
        }
        return value;
    }

    private record MemoryEntry(String value, Instant expireAt) {
    }
}
