package com.msz.acc.controller;

import com.msz.acc.config.AccConfiguration;
import com.msz.acc.infrastructure.auth.TrustedHeaderAuthFilter;
import com.msz.acc.infrastructure.captcha.CaptchaService;
import com.msz.common.idgen.IdGenerator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 测试答案端点**关闭**态契约（任务 1.3，spec `acc-session` Scenario「开关关闭时读取答案被当作不存在」）：
 * {@code GET /acc/captcha/test-answer} 必须返回 **404**（不是 403，避免以「存在但被拒」暴露入口），
 * 且响应体不含任何答案字段。404 走既有「对象不存在」错误码 3006 → 404 的统一映射（错误 Envelope）。
 *
 * <p>用真实 {@link CaptchaService}（默认关）+ 真实鉴权过滤器（{@link TrustedHeaderAuthFilter}，
 * 白名单含 {@code /acc/captcha} 的段边界子路径）+ 真实 {@link GlobalExceptionHandler} 跑 MockMvc：
 * 证明关闭态既不是 403、也不是被鉴权拦成 401，而是普通「资源不存在」。挑战在关闭态下真实存在
 * （可正常校验），但读不到答案。</p>
 */
class CaptchaTestAnswerDisabledTest {

    private static final Instant NOW = Instant.parse("2026-01-15T10:00:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    private final IdGenerator idGenerator = mock(IdGenerator.class);

    private CaptchaService captchaService;
    private MockMvc mockMvc;
    private String captchaId;

    @BeforeEach
    void setUp() {
        AtomicLong seq = new AtomicLong(1000);
        when(idGenerator.nextId()).thenAnswer(invocation -> seq.incrementAndGet());
        // 默认构造 = testMode=false（对应 acc.captcha.test-mode 缺省 false）
        captchaService = new CaptchaService(null, idGenerator, CLOCK);
        mockMvc = MockMvcBuilders.standaloneSetup(new CaptchaController(captchaService, CLOCK))
                .setControllerAdvice(new GlobalExceptionHandler())
                .addFilters(new TrustedHeaderAuthFilter(AccConfiguration.NO_AUTH_PATHS))
                .build();
        captchaId = captchaService.createChallenge("SLIDER");
    }

    @Test
    @DisplayName("关：GET /acc/captcha/test-answer?captchaId=... → 404（非 403）且响应体无答案")
    void closedTestAnswerLooksNonexistent() throws Exception {
        // 前提：挑战在服务端真实存在（答案可被内部测试方法读到），关闭态仍不得对外返回
        assertThat(captchaService.expectedOffset(captchaId)).isNotNull();

        MvcResult result = mockMvc.perform(get("/acc/captcha/test-answer").param("captchaId", captchaId))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(3006))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(404);
        assertThat(result.getResponse().getContentAsString())
                .doesNotContain("answer", "offsetX", "verifyToken", captchaId);
    }

    @Test
    @DisplayName("关：缺 captchaId 同样 404 + 3006（关闭态不因参数校验暴露为 400/403）")
    void closedTestAnswerWithoutParameterAlsoNotFound() throws Exception {
        mockMvc.perform(get("/acc/captcha/test-answer"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(3006));
    }
}