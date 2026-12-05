package com.msz.acc.controller;

import com.jayway.jsonpath.JsonPath;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.repository.AccountMapper;
import com.msz.common.idgen.IdGenerator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 测试模式**开启**态契约与全链路（任务 1.3 开 + 任务 1.4，spec `acc-session` Scenario
 * 「开关开启时可读取答案且验证链路仍真实执行」「开启测试模式不改变票据的一次性语义」）。
 *
 * <p>真实装配（{@code @SpringBootTest} + 真实过滤器链 + 真实 {@code CaptchaService}/{@code SessionFlow}
 * / 内置会话存储），仅账户表与 ID 生成用桩。断言两条路径：</p>
 *
 * <ol>
 *   <li>取挑战 → 读答案：{@code GET /acc/captcha/test-answer} 200 且含答案；错误答案仍校验失败
 *       （证明测试模式只增加旁路读取，**不旁路校验链路**）；用读到的答案真实校验换 {@code ct_} 票据；</li>
 *   <li>完整旅程：取挑战 → 读答案 → 校验 → 换票据 → 登录成功；**同一票据**第二次登录 → 401 + 2001
 *       （一次性消费未被削弱）。</li>
 * </ol>
 */
@SpringBootTest(properties = "acc.captcha.test-mode=true")
@AutoConfigureMockMvc
class CaptchaTestModeEnabledTest {

    private static final String MOBILE = "13800138000";
    private static final AtomicLong SEQ = new AtomicLong(5000);

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private IdGenerator idGenerator;

    @MockBean
    private AccountMapper accountMapper;

    @BeforeEach
    void setUp() {
        when(idGenerator.nextId()).thenAnswer(invocation -> SEQ.incrementAndGet());
        AccountEntity account = new AccountEntity();
        account.setAccountId(1001L);
        account.setRole("CONSUMER");
        account.setWalletStatus("ACTIVE");
        account.setRealNameStatus("REALNAMED");
        when(accountMapper.selectByMobileHash(anyString())).thenReturn(account);
    }

    @Test
    @DisplayName("1.3 开：GET /acc/captcha/test-answer → 200 且含答案；错误答案仍校验失败（不旁路）")
    void enabledTestAnswerReturnsUsableAnswer() throws Exception {
        String captchaId = createChallenge();
        String answer = testAnswer(captchaId);

        assertThat(answer).matches("\\d+");

        // 测试模式没有削弱校验链路：错误偏移依旧 success=false
        mockMvc.perform(post("/acc/captcha/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"captchaId\":\"" + captchaId + "\",\"offsetX\":"
                                + (Integer.parseInt(answer) + 90) + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.success").value(false));

        // 用读到的答案真实校验 → 一次性票据
        assertThat(verify(captchaId, answer)).startsWith("ct_");
    }

    @Test
    @DisplayName("1.4 开：取挑战 → 读答案 → 校验 → 换票据 → 登录；同一票据第二次登录 401+2001")
    void fullChainKeepsCaptchaTokenSingleUse() throws Exception {
        String captchaId = createChallenge();
        String answer = testAnswer(captchaId);
        String verifyToken = verify(captchaId, answer);
        String loginBody = "{\"mobile\":\"" + MOBILE + "\",\"captchaToken\":\"" + verifyToken + "\"}";

        mockMvc.perform(post("/acc/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.data.accountId").value("acc_1001"));

        // 同一票据被消费后再登录：一次性语义未变 → 401 + 2001（不区分失败原因）
        mockMvc.perform(post("/acc/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(2001));
    }

    private String createChallenge() throws Exception {
        String json = mockMvc.perform(get("/acc/captcha"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.answer").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(json, "$.data.captchaId");
    }

    private String testAnswer(String captchaId) throws Exception {
        String json = mockMvc.perform(get("/acc/captcha/test-answer").param("captchaId", captchaId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.captchaId").value(captchaId))
                .andExpect(jsonPath("$.data.type").value("SLIDER"))
                .andExpect(jsonPath("$.data.answer").isString())
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(json, "$.data.answer");
    }

    private String verify(String captchaId, String answer) throws Exception {
        String json = mockMvc.perform(post("/acc/captcha/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"captchaId\":\"" + captchaId + "\",\"offsetX\":"
                                + Integer.parseInt(answer) + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.success").value(true))
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(json, "$.data.verifyToken");
    }
}