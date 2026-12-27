package com.msz.acc.controller;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.msz.acc.application.DemoLoginFlow;
import com.msz.acc.application.DemoLoginOperations;
import com.msz.acc.application.SessionFlow;
import com.msz.acc.config.AccProperties;
import com.msz.acc.controller.support.SessionViewAssembler;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * {@link DemoLoginController} 组件测试（PRD 34 R1）：关闭态 404 隐藏入口、开启态短 token 进 body/
 * refresh 仅 Set-Cookie、来源取自 X-Forwarded-For 首段或 remoteAddr、审计不含口令。
 */
class DemoLoginControllerTest {

    private static final String ACCESS = "eyJhbGciOiJIUzI1NiJ9.fixture-access.signature";
    private static final String REFRESH = "eyJhbGciOiJIUzI1NiJ9.fixture-refresh.signature";
    private static final String MOBILE = "13800000001";
    private static final String CODE = "fixture-demo-code";
    private static final String REMOTE_IP = "198.51.100.7";

    private DemoLoginOperations sessionFlow;
    private AccProperties properties;
    private Logger logger;
    private ListAppender<ILoggingEvent> appender;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        sessionFlow = mock(DemoLoginOperations.class);
        properties = new AccProperties();
        logger = (Logger) LoggerFactory.getLogger("acc.demo.controller.audit." + System.nanoTime());
        logger.setLevel(Level.INFO);
        logger.setAdditive(false);
        appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        rebuild();
    }

    @AfterEach
    void tearDown() {
        logger.detachAppender(appender);
    }

    private void rebuild() {
        DemoLoginFlow flow = new DemoLoginFlow(sessionFlow, properties,
                Clock.fixed(Instant.parse("2026-12-17T13:40:00Z"), ZoneOffset.UTC), logger);
        SessionCookie cookie = SessionCookie.forSessionEndpoints("refresh_token", true, "Lax",
                "/api/v1/acc/auth", 604_800L);
        DemoLoginController controller = new DemoLoginController(flow, cookie, new SessionViewAssembler(900L));
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    private void enable() {
        properties.getDemoLogin().setEnabled(true);
        properties.getDemoLogin().setCode(CODE);
        properties.getDemoLogin().setMobiles(MOBILE);
        rebuild();
    }

    private List<String> auditMessages() {
        return appender.list.stream().map(ILoggingEvent::getFormattedMessage).toList();
    }

    @Test
    @DisplayName("关闭态：POST /acc/auth/demo-login → 404 + 3006 通用文案，不下发 Cookie，不触达签发")
    void disabledReturnsNotFound() throws Exception {
        mockMvc.perform(post("/acc/auth/demo-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mobile\":\"" + MOBILE + "\",\"code\":\"" + CODE + "\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(3006))
                .andExpect(jsonPath("$.message").value("对象不存在"))
                .andExpect(header().doesNotExist("Set-Cookie"));
        verifyNoInteractions(sessionFlow);
        assertThat(auditMessages()).isEmpty();
    }

    @Test
    @DisplayName("开启成功：200、短 token 在 body、refresh 仅经 Set-Cookie（HttpOnly/Secure/SameSite/Path）")
    void enabledSuccess() throws Exception {
        enable();
        when(sessionFlow.demoLogin(MOBILE)).thenReturn(
                new SessionFlow.LoginOutcome(1001L, "CONSUMER", false, "fam_1", ACCESS, REFRESH));

        mockMvc.perform(post("/acc/auth/demo-login")
                        .with(request -> {
                            request.setRemoteAddr(REMOTE_IP);
                            return request;
                        })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mobile\":\"" + MOBILE + "\",\"code\":\"" + CODE + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.accessToken").value(ACCESS))
                .andExpect(jsonPath("$.data.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.data.expiresIn").value(900))
                .andExpect(jsonPath("$.data.accountId").value("acc_1001"))
                .andExpect(jsonPath("$.data.role").value("CONSUMER"))
                .andExpect(header().string("Set-Cookie", containsString("refresh_token=" + REFRESH)))
                .andExpect(header().string("Set-Cookie", containsString("HttpOnly")))
                .andExpect(header().string("Set-Cookie", containsString("Secure")))
                .andExpect(header().string("Set-Cookie", containsString("SameSite=Lax")))
                .andExpect(header().string("Set-Cookie", containsString("Path=/api/v1/acc/auth")))
                .andExpect(content().string(not(containsString(REFRESH))));

        verify(sessionFlow).demoLogin(MOBILE);
        assertThat(auditMessages()).singleElement().asString()
                .contains("event=demo_login")
                .contains("accountId=1001")
                .contains("mobile=138****0001")
                .contains("source=" + REMOTE_IP)
                .doesNotContain(CODE)
                .doesNotContain(MOBILE);
    }

    @Test
    @DisplayName("审计来源优先取 X-Forwarded-For 首段")
    void auditSourceUsesForwardedForFirstHop() throws Exception {
        enable();
        when(sessionFlow.demoLogin(MOBILE)).thenReturn(
                new SessionFlow.LoginOutcome(1001L, "CONSUMER", false, "fam_1", ACCESS, REFRESH));

        mockMvc.perform(post("/acc/auth/demo-login")
                        .header("X-Forwarded-For", "203.0.113.9, 10.0.0.2")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mobile\":\"" + MOBILE + "\",\"code\":\"" + CODE + "\"}"))
                .andExpect(status().isOk());

        assertThat(auditMessages()).singleElement().asString()
                .contains("source=203.0.113.9")
                .doesNotContain("10.0.0.2");
    }

    @Test
    @DisplayName("口令错误/号码未登记 → 401 + 2001，不下发 Cookie、不写审计")
    void wrongCredentialsRejected() throws Exception {
        enable();
        mockMvc.perform(post("/acc/auth/demo-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mobile\":\"" + MOBILE + "\",\"code\":\"wrong\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001))
                .andExpect(header().doesNotExist("Set-Cookie"));

        mockMvc.perform(post("/acc/auth/demo-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mobile\":\"13899999999\",\"code\":\"" + CODE + "\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001));

        verifyNoInteractions(sessionFlow);
        assertThat(auditMessages()).isEmpty();
    }

    @Test
    @DisplayName("开启态但请求体缺失 → 401/2001（不 500）")
    void missingBodyRejected() throws Exception {
        enable();
        mockMvc.perform(post("/acc/auth/demo-login"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001));
        verifyNoInteractions(sessionFlow);
    }
}
