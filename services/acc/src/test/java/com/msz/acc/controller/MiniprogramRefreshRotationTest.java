package com.msz.acc.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.acc.application.SessionFlow;
import com.msz.acc.application.port.CaptchaPort;
import com.msz.acc.application.support.HmacFingerprint;
import com.msz.acc.controller.support.SessionViewAssembler;
import com.msz.acc.infrastructure.auth.JwtCodec;
import com.msz.acc.infrastructure.auth.OriginValidator;
import com.msz.acc.infrastructure.auth.session.AccessTokenIssuer;
import com.msz.acc.infrastructure.auth.session.InMemorySessionStore;
import com.msz.acc.infrastructure.auth.session.RefreshTokenStore;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.repository.AccountMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 小程序端点的**真实流程**语义测试（tasks 3.3 / 3.4）：同一 {@code refreshToken} 连续两次换发，
 * 以及有效期不得因端点差异被放宽。
 *
 * <p>装配的是真实 {@link SessionFlow} + {@link RefreshTokenStore} + {@link InMemorySessionStore}
 * （与 Web 端完全同一套轮换/单次使用/宽限窗口实现），只把账户表、人机验证端口与时钟换成测试替身——
 * 因此这里证明的是「小程序端点没有另起一套逻辑」，而不是复述流程单测。</p>
 *
 * <p><b>宽限窗口</b>：{@code acc.session.rotation-grace-seconds} 默认 5s；本用例用可控毫秒时钟
 * 精确跨过窗口边界（无 sleep）。</p>
 */
class MiniprogramRefreshRotationTest {

    private static final String SECRET = "acc-jwt-fixture-secret-0123456789";
    private static final long FIXED_EPOCH_MILLIS = 1_760_000_000_000L;
    private static final String MOBILE = "13800138000";
    private static final String LOGIN_BODY = "{\"mobile\":\"" + MOBILE + "\",\"captchaToken\":\"ct_mp\"}";

    private MutableClock clock;
    private InMemorySessionStore store;
    private JwtCodec codec;
    private MockMvc mockMvc;

    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach
    void setUp() {
        clock = new MutableClock(FIXED_EPOCH_MILLIS);
        store = new InMemorySessionStore(clock);
        Clock fixed = Clock.fixed(Instant.ofEpochMilli(FIXED_EPOCH_MILLIS), ZoneOffset.UTC);
        codec = new JwtCodec(fixed);

        AccountMapper accountMapper = mock(AccountMapper.class);
        AccountEntity account = new AccountEntity();
        account.setAccountId(1001L);
        account.setRole("CONSUMER");
        account.setWalletStatus("ACTIVE");
        when(accountMapper.selectByMobileHash(anyString())).thenReturn(account);

        CaptchaPort captchaPort = mock(CaptchaPort.class);
        AccessTokenIssuer accessIssuer = new AccessTokenIssuer(codec, SECRET,
                AccessTokenIssuer.ACCESS_TOKEN_TTL_SECONDS, fixed);
        RefreshTokenStore refreshStore = new RefreshTokenStore(store, codec, SECRET, 604_800L, 5L,
                AccessTokenIssuer.ACCESS_TOKEN_TTL_SECONDS, clock);
        SessionFlow flow = new SessionFlow(store, accountMapper, captchaPort,
                new HmacFingerprint("acc-fingerprint-fixture"), accessIssuer, refreshStore, silentAuditLogger());

        AuthController controller = new AuthController(flow, new OriginValidator(""),
                SessionCookie.forSessionEndpoints("refresh_token", true, "Lax", "/api/v1/acc/auth", 604_800L),
                new SessionViewAssembler(900L, 604_800L), codec, SECRET, fixed);
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    // ---------- 3.3 单次使用 + 轮换（小程序端点同样生效） ----------

    @Test
    @DisplayName("3.3 宽限窗口外重放：同一 refreshToken 第二次换发 → 401 + 2001，并整族吊销")
    void replayOutsideGraceWindowIsRejectedAndRevokesWholeFamily() throws Exception {
        JsonNode login = miniprogramLogin();
        String refreshToken = login.get("refreshToken").asText();
        String familyId = familyIdOf(refreshToken);

        // 第一次换发成功（单次使用：旧 refresh 已被消费）
        mockMvc.perform(refreshRequest(refreshToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.refreshToken").isNotEmpty());

        // 越过 5 秒宽限窗口后，同一个旧 refresh 再出现 = 重放泄露信号
        clock.advanceSeconds(6);
        mockMvc.perform(refreshRequest(refreshToken))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001))
                .andExpect(jsonPath("$.data").doesNotExist())
                .andExpect(header().doesNotExist("Set-Cookie"));

        assertThat(store.find(familyId).revoked())
                .as("重用检测必须整族吊销（与 Web 端同一实现），而非只拒绝本次请求")
                .isTrue();
    }

    @Test
    @DisplayName("3.3 宽限窗口内并发重试：同一 refreshToken 第二次换发 → 200 可用令牌且不吊销")
    void secondRefreshInsideGraceWindowSucceedsWithoutRevocation() throws Exception {
        JsonNode login = miniprogramLogin();
        String refreshToken = login.get("refreshToken").asText();
        String familyId = familyIdOf(refreshToken);

        JsonNode first = bodyOf(mockMvc.perform(refreshRequest(refreshToken))
                .andExpect(status().isOk())
                .andReturn());

        // 仍在 5 秒宽限窗口内：按并发重试处理，不判泄露
        clock.advanceSeconds(4);
        JsonNode second = bodyOf(mockMvc.perform(refreshRequest(refreshToken))
                .andExpect(status().isOk())
                .andExpect(header().doesNotExist("Set-Cookie"))
                .andReturn());

        assertThat(first.get("accessToken").asText()).isNotBlank();
        assertThat(second.get("accessToken").asText()).isNotBlank();
        assertThat(second.get("refreshToken").asText()).isNotBlank();
        assertThat(jtiOf(second.get("refreshToken").asText()))
                .as("窗口内重试复用当前 refresh jti，不签发第二个新 refresh")
                .isEqualTo(jtiOf(first.get("refreshToken").asText()));
        assertThat(store.find(familyId).revoked()).isFalse();
    }

    // ---------- 3.4 端点不放宽有效期 ----------

    @Test
    @DisplayName("3.4 小程序端点不放宽有效期：登录与换发均返回 expiresIn=900、refreshExpiresIn=604800")
    void miniprogramEndpointsDoNotRelaxTokenTtl() throws Exception {
        JsonNode login = miniprogramLogin();

        assertThat(login.get("expiresIn").asLong()).isEqualTo(900L);
        assertThat(login.get("refreshExpiresIn").asLong()).isEqualTo(604_800L);
        // refreshExpiresIn 不能只靠响应字段自证：真实 refresh JWT 的 exp - iat 必须就是 604800s
        assertThat(ttlOf(login.get("refreshToken").asText())).isEqualTo(604_800L);

        JsonNode refreshed = bodyOf(mockMvc.perform(refreshRequest(login.get("refreshToken").asText()))
                .andExpect(status().isOk())
                .andReturn());

        assertThat(refreshed.get("expiresIn").asLong()).isEqualTo(900L);
        assertThat(refreshed.get("refreshExpiresIn").asLong()).isEqualTo(604_800L);
        // 短 token 与轮换后的 refresh 都以 JWT 内 exp - iat 为准（不只是响应体里的声明值）
        assertThat(ttlOf(refreshed.get("accessToken").asText())).isEqualTo(900L);
        assertThat(ttlOf(refreshed.get("refreshToken").asText())).isEqualTo(604_800L);
    }

    // ---------- helpers ----------

    private JsonNode miniprogramLogin() throws Exception {
        return bodyOf(mockMvc.perform(post("/acc/auth/miniprogram/login")
                        .contentType("application/json")
                        .content(LOGIN_BODY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.refreshToken").isNotEmpty())
                .andExpect(header().doesNotExist("Set-Cookie"))
                .andReturn());
    }

    private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder refreshRequest(
            String refreshToken) {
        return post("/acc/auth/miniprogram/refresh")
                .contentType("application/json")
                .content("{\"refreshToken\":\"" + refreshToken + "\"}");
    }

    private JsonNode bodyOf(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8)).get("data");
    }

    private String familyIdOf(String refreshToken) {
        return (String) codec.verify(refreshToken, SECRET).get("fam");
    }

    private String jtiOf(String refreshToken) {
        return (String) codec.verify(refreshToken, SECRET).get("jti");
    }

    /** 从 JWT 自身声明取有效期（秒）：{@code exp - iat}，不依赖响应体的自述值。 */
    private long ttlOf(String token) {
        Map<String, Object> claims = codec.verify(token, SECRET);
        return ((Number) claims.get("exp")).longValue() - ((Number) claims.get("iat")).longValue();
    }

    /** 审计 logger 关掉输出（重放用例会记安全审计事件），避免测试日志噪音。 */
    private static org.slf4j.Logger silentAuditLogger() {
        org.slf4j.Logger logger = org.slf4j.LoggerFactory.getLogger(
                "acc.session.audit.fixture.miniprogram." + System.nanoTime());
        if (logger instanceof ch.qos.logback.classic.Logger logbackLogger) {
            logbackLogger.setLevel(ch.qos.logback.classic.Level.OFF);
        }
        return logger;
    }

    /** 可控毫秒时钟（宽限窗口精确跨边界，无 sleep）。 */
    private static final class MutableClock implements java.util.function.LongSupplier {

        private long millis;

        MutableClock(long millis) {
            this.millis = millis;
        }

        @Override
        public long getAsLong() {
            return millis;
        }

        void advanceSeconds(long seconds) {
            millis += seconds * 1000L;
        }
    }
}