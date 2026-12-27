package com.msz.acc.testsupport;

import com.msz.acc.application.RealnameCallbackFlow;
import com.msz.acc.application.RegisterFlow;
import com.msz.acc.application.SessionFlow;
import com.msz.acc.application.port.CaptchaAnswer;
import com.msz.acc.application.port.CaptchaChallenge;
import com.msz.acc.application.port.CaptchaPort;
import com.msz.acc.application.port.CaptchaVerificationResult;
import com.msz.acc.application.port.ChannelQueryResult;
import com.msz.acc.application.port.RealnameChannelPort;
import com.msz.acc.application.port.SignatureVerifier;
import com.msz.acc.application.support.HmacFingerprint;
import com.msz.acc.domain.service.RealnameStatusMachine;
import com.msz.acc.infrastructure.auth.JwtCodec;
import com.msz.acc.infrastructure.auth.session.AccessTokenIssuer;
import com.msz.acc.infrastructure.auth.session.InMemorySessionStore;
import com.msz.acc.infrastructure.auth.session.RefreshTokenStore;
import com.msz.acc.infrastructure.crypto.HmacSignatureVerifier;
import com.msz.acc.pojo.bo.CallbackResult;
import com.msz.acc.pojo.bo.RegisterResult;
import com.msz.acc.pojo.dto.RealnameCallbackRequest;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.pojo.entity.RealnameRecord;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.RealnameRecordMapper;
import com.msz.common.idgen.IdGenerator;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicLong;

/**
 * D12 真实库旅程夹具：注册 → 签名回调 → 同手机号登录。
 *
 * <p>流程装配与生产一致（真实 {@link AccountMapper}/{@link RealnameRecordMapper} + 真实
 * {@link HmacSignatureVerifier}/{@link RealnameStatusMachine}），只把 captcha、实名通道、
 * idgen、会话存储换成确定性替身，便于在嵌入式 MariaDB 与外部 MySQL 8 上复用同一段旅程，
 * 避免两处流程装配漂移。</p>
 */
public final class RealnameJourney implements AutoCloseable {

    /** 与 AccConfiguration/application.yml 的测试回调密钥同口径。 */
    public static final String CALLBACK_SECRET = "acc-callback-test-secret";
    public static final String JWT_SECRET = "acc-jwt-journey-secret-0123456789";
    public static final String FINGERPRINT_SECRET = "acc-fingerprint-test-secret";

    /** 固定时钟：回调时间戳窗口与会话 TTL 判定都无需 sleep。 */
    public static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-04T00:00:00Z"), ZoneOffset.UTC);

    private final SqlSession session;
    private final AccountMapper accountMapper;
    private final RealnameRecordMapper realnameRecordMapper;
    private final HmacFingerprint hmacFingerprint;
    private final RegisterFlow registerFlow;
    private final RealnameCallbackFlow callbackFlow;
    private final SessionFlow sessionFlow;

    public RealnameJourney(SqlSessionFactory factory) {
        this.session = factory.openSession(true);
        this.accountMapper = session.getMapper(AccountMapper.class);
        this.realnameRecordMapper = session.getMapper(RealnameRecordMapper.class);
        this.hmacFingerprint = new HmacFingerprint(FINGERPRINT_SECRET);

        CaptchaPort captchaPort = new NoopCaptchaPort();
        RealnameChannelPort channelPort = new TemplateRealnameChannel();
        IdGenerator idGenerator = new SequenceIdGenerator();
        SignatureVerifier signatureVerifier = new HmacSignatureVerifier(CALLBACK_SECRET);
        this.callbackFlow = new RealnameCallbackFlow(signatureVerifier, realnameRecordMapper,
                accountMapper, idGenerator, new RealnameStatusMachine(), CLOCK);
        this.registerFlow = new RegisterFlow(captchaPort, channelPort, callbackFlow,
                accountMapper, realnameRecordMapper, idGenerator, hmacFingerprint, CLOCK);

        InMemorySessionStore store = new InMemorySessionStore(CLOCK::millis);
        JwtCodec codec = new JwtCodec(CLOCK);
        AccessTokenIssuer issuer = new AccessTokenIssuer(codec, JWT_SECRET,
                AccessTokenIssuer.ACCESS_TOKEN_TTL_SECONDS, CLOCK);
        RefreshTokenStore refreshTokenStore = new RefreshTokenStore(store, codec, JWT_SECRET,
                604_800L, 5L, AccessTokenIssuer.ACCESS_TOKEN_TTL_SECONDS, CLOCK::millis);
        this.sessionFlow = new SessionFlow(store, accountMapper, captchaPort, hmacFingerprint,
                issuer, refreshTokenStore, LoggerFactory.getLogger("acc.journey.test"));
    }

    public RegisterResult register(String mobile) {
        return registerFlow.register(mobile, "CONSUMER", "ct_journey_register");
    }

    /** 以固定时钟生成合法签名回调（规范串与 RealnameCallbackFlow 完全同源）。 */
    public CallbackResult callback(String bizId, String openId, String name, String idNo) {
        long timestamp = CLOCK.instant().getEpochSecond();
        String nonce = "nonce-journey-1";
        String payload = bizId + "|" + openId + "|" + name + "|" + idNo + "|true|" + timestamp + "|" + nonce;
        String sign = new HmacSignatureVerifier(CALLBACK_SECRET).sign(payload);
        return callbackFlow.handle(new RealnameCallbackRequest(
                bizId, openId, name, idNo, true, sign, timestamp, nonce));
    }

    public SessionFlow.LoginOutcome login(String mobile) {
        return sessionFlow.login(mobile, "ct_journey_login");
    }

    public RealnameRecord record(String bizId) {
        return realnameRecordMapper.selectByBizId(bizId);
    }

    public AccountEntity accountByMobile(String mobile) {
        return accountMapper.selectByMobileHash(hmacFingerprint.hmacSha256Hex(mobile));
    }

    public AccountEntity account(long accountId) {
        return accountMapper.selectById(accountId);
    }

    public String fingerprintOf(String mobile) {
        return hmacFingerprint.hmacSha256Hex(mobile);
    }

    @Override
    public void close() {
        session.close();
    }

    /** 注册链路的人机验证一次性票据消费：只验「被调用」，不做真实挑战。 */
    private static final class NoopCaptchaPort implements CaptchaPort {

        @Override
        public String createChallenge(String type) {
            return "cap_journey";
        }

        @Override
        public CaptchaChallenge createDetailedChallenge(String type) {
            return new CaptchaChallenge("cap_journey", type, null, null, null);
        }

        @Override
        public CaptchaVerificationResult verify(String captchaId, Integer offsetX, String code) {
            return null;
        }

        @Override
        public void consumeToken(String captchaToken) {
            // 令牌有效性由专项用例覆盖；旅程只关心可消费。
        }

        @Override
        public CaptchaAnswer testAnswer(String captchaId) {
            return null;
        }
    }

    /** 实名通道替身：授权页地址为纯模板拼接，不触达外部通道。 */
    private static final class TemplateRealnameChannel implements RealnameChannelPort {

        @Override
        public String requestAuthorization(String bizId, String mobile, String role) {
            return authorizeUrlOf(bizId);
        }

        @Override
        public String authorizeUrlOf(String bizId) {
            return "https://auth.example/authorize?bizId=" + bizId;
        }

        @Override
        public ChannelQueryResult queryResult(String bizId) {
            throw new UnsupportedOperationException("旅程夹具不实现通道回查");
        }
    }

    /** 单调 ID：bizId 与 accountId 可预测，便于断言同一业务单/账户。 */
    private static final class SequenceIdGenerator implements IdGenerator {

        private final AtomicLong seq = new AtomicLong(1_000L);

        @Override
        public long nextId() {
            return seq.incrementAndGet();
        }

        @Override
        public long nextId(String bizTag) {
            return nextId();
        }

        @Override
        public String mode() {
            return "snowflake";
        }
    }
}
