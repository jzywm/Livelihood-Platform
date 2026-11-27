package com.msz.acc.controller;

import com.msz.acc.application.SessionFlow;
import com.msz.acc.application.SessionOperations;
import com.msz.acc.controller.support.SessionViewAssembler;
import com.msz.acc.infrastructure.auth.AuthException;
import com.msz.acc.infrastructure.auth.JwtCodec;
import com.msz.acc.infrastructure.auth.OriginValidator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 小程序会话端点组件测试（tasks 3.1）：`POST /acc/auth/miniprogram/{login,refresh}` 的 HTTP 契约。
 *
 * <p>断言重点：</p>
 * <ul>
 *   <li>两条端点均返回 {@code Envelope<ClientSessionView>}——响应体同时含
 *       {@code accessToken/expiresIn/refreshToken/refreshExpiresIn} 四个字段；</li>
 *   <li><b>响应 MUST NOT 写 {@code Set-Cookie}</b>（小程序无浏览器 Cookie 语义，spec「小程序端点不下发
 *       也不读取会话 Cookie」）；</li>
 *   <li>换发只从**请求体**取 {@code refreshToken}，Cookie 头里即便有同名值也 MUST NOT 被读取；</li>
 *   <li>失败统一 401 + 2001，且不签发任何令牌、不写 Cookie。</li>
 * </ul>
 *
 * <p>这里用流程替身只验证 HTTP 契约；轮换/单次使用/宽限窗口等真实语义由
 * {@code MiniprogramRefreshRotationTest} 以真实 {@link SessionFlow} 覆盖。</p>
 */
class AuthControllerMiniprogramTest {

    private static final String FIXTURE_ACCESS = "eyJhbGciOiJIUzI1NiJ9.fixture-access.signature";
    private static final String FIXTURE_REFRESH = "eyJhbGciOiJIUzI1NiJ9.fixture-refresh.signature";

    private static final Clock FIXED_CLOCK = Clock.fixed(
            Instant.ofEpochSecond(TestSessionTokens.FIXED_EPOCH_SECOND), ZoneOffset.UTC);

    private static final SessionCookie COOKIE = SessionCookie.forSessionEndpoints("refresh_token", true,
            "Lax", "/api/v1/acc/auth", 604_800L);

    private StubSessionFlow sessionFlow;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        sessionFlow = new StubSessionFlow();
        AuthController controller = new AuthController(sessionFlow, new OriginValidator(""), COOKIE,
                new SessionViewAssembler(900L, 604_800L), new JwtCodec(FIXED_CLOCK),
                TestSessionTokens.FIXTURE_SECRET, FIXED_CLOCK);
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    // ---------- 登录 ----------

    @Test
    @DisplayName("小程序登录：响应体含 accessToken/expiresIn/refreshToken/refreshExpiresIn，且无 Set-Cookie")
    void miniprogramLoginReturnsClientSessionViewWithoutCookie() throws Exception {
        sessionFlow.loginResult = new SessionFlow.LoginOutcome(1001L, "CONSUMER", false, "fam_1",
                FIXTURE_ACCESS, FIXTURE_REFRESH);

        mockMvc.perform(post("/acc/auth/miniprogram/login")
                        .contentType("application/json")
                        .content("{\"mobile\":\"13800138000\",\"captchaToken\":\"ct_1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.accessToken").value(FIXTURE_ACCESS))
                .andExpect(jsonPath("$.data.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.data.expiresIn").value(900))
                .andExpect(jsonPath("$.data.accountId").value("acc_1001"))
                .andExpect(jsonPath("$.data.role").value("CONSUMER"))
                .andExpect(jsonPath("$.data.refreshToken").value(FIXTURE_REFRESH))
                .andExpect(jsonPath("$.data.refreshExpiresIn").value(604_800))
                // 小程序无 Cookie 语义：响应绝不写 Set-Cookie
                .andExpect(header().doesNotExist("Set-Cookie"));

        assertThat(sessionFlow.loginCalls).hasSize(1);
        assertThat(sessionFlow.loginCalls.get(0)).containsExactly("13800138000", "ct_1");
    }

    @Test
    @DisplayName("小程序登录失败 → 401 + 2001，且不写 Set-Cookie")
    void miniprogramLoginFailureIsUnauthorized() throws Exception {
        sessionFlow.loginFailure = new AuthException("账户不存在");

        mockMvc.perform(post("/acc/auth/miniprogram/login")
                        .contentType("application/json")
                        .content("{\"mobile\":\"13800138000\",\"captchaToken\":\"ct_bad\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001))
                .andExpect(jsonPath("$.message").value("未登录 / Token 失效"))
                // 失败不签发任何令牌：响应体不得出现 access/refresh 字段（data 为空）
                .andExpect(jsonPath("$.data").doesNotExist())
                .andExpect(jsonPath("$.data.accessToken").doesNotExist())
                .andExpect(jsonPath("$.data.refreshToken").doesNotExist())
                .andExpect(header().doesNotExist("Set-Cookie"));
    }

    // ---------- 换发 ----------

    @Test
    @DisplayName("小程序换发：请求体 refreshToken 传给流程，响应体返回新令牌对且无 Set-Cookie")
    void miniprogramRefreshReturnsRotatedPairWithoutCookie() throws Exception {
        sessionFlow.refreshResult = new SessionFlow.RefreshOutcome(1001L, "CONSUMER", false, "fam_1",
                FIXTURE_ACCESS, "rotated-refresh-value");

        mockMvc.perform(post("/acc/auth/miniprogram/refresh")
                        .contentType("application/json")
                        .content("{\"refreshToken\":\"" + FIXTURE_REFRESH + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.accessToken").value(FIXTURE_ACCESS))
                .andExpect(jsonPath("$.data.expiresIn").value(900))
                .andExpect(jsonPath("$.data.refreshToken").value("rotated-refresh-value"))
                .andExpect(jsonPath("$.data.refreshExpiresIn").value(604_800))
                .andExpect(header().doesNotExist("Set-Cookie"));

        assertThat(sessionFlow.refreshCalls).containsExactly(FIXTURE_REFRESH);
    }

    @Test
    @DisplayName("小程序换发只认请求体：Cookie 头中的同名值 MUST NOT 被读取（缺 body 字段 → 401 + 2001）")
    void miniprogramRefreshIgnoresCookieHeader() throws Exception {
        mockMvc.perform(post("/acc/auth/miniprogram/refresh")
                        .contentType("application/json")
                        .header("Cookie", "refresh_token=" + FIXTURE_REFRESH)
                        .content("{}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001))
                .andExpect(header().doesNotExist("Set-Cookie"));

        assertThat(sessionFlow.refreshCalls).as("Cookie 里的令牌不得进入流程").isEmpty();
    }

    @Test
    @DisplayName("小程序换发失败（重放/过期/未知）→ 401 + 2001，不签发令牌、不写 Cookie")
    void miniprogramRefreshFailureIsUnauthorized() throws Exception {
        sessionFlow.refreshFailure = new AuthException("refresh 已失效");

        mockMvc.perform(post("/acc/auth/miniprogram/refresh")
                        .contentType("application/json")
                        .content("{\"refreshToken\":\"replayed\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001))
                .andExpect(header().doesNotExist("Set-Cookie"));
    }

    @Test
    @DisplayName("小程序换发请求体不可解析 → 400 + 1002（公共参数错误口径，不当作凭据失败）")
    void miniprogramRefreshMalformedBodyIsBadRequest() throws Exception {
        mockMvc.perform(post("/acc/auth/miniprogram/refresh")
                        .contentType("application/json")
                        .content("{"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1002))
                .andExpect(header().doesNotExist("Set-Cookie"));

        assertThat(sessionFlow.refreshCalls).isEmpty();
    }

    /** 流程替身：只记录调用与返回固定结果，不复制任何会话判定逻辑。 */
    private static final class StubSessionFlow implements SessionOperations {

        private SessionFlow.LoginOutcome loginResult;
        private RuntimeException loginFailure;
        private SessionFlow.RefreshOutcome refreshResult;
        private RuntimeException refreshFailure;

        private final List<Object[]> loginCalls = new ArrayList<>();
        private final List<String> refreshCalls = new ArrayList<>();

        @Override
        public SessionFlow.LoginOutcome login(String mobile, String captchaToken) {
            loginCalls.add(new Object[]{mobile, captchaToken});
            if (loginFailure != null) {
                throw loginFailure;
            }
            return loginResult;
        }

        @Override
        public SessionFlow.RefreshOutcome refresh(String refreshToken) {
            refreshCalls.add(refreshToken);
            if (refreshFailure != null) {
                throw refreshFailure;
            }
            return refreshResult;
        }

        @Override
        public SessionFlow.LogoutOutcome logout(String accessJti, String accessFamilyId,
                                                long accessRemainingSeconds, String refreshToken) {
            throw new UnsupportedOperationException("小程序用例不涉及登出");
        }
    }
}