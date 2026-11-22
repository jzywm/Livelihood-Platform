package com.msz.profile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.profile.config.ProfileProperties;
import com.msz.profile.controller.GlobalExceptionHandler;
import com.msz.profile.controller.HealthController;
import com.msz.profile.infrastructure.web.InternalTokenFilter;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 上下文装配用例（任务 1.2）：没有 MySQL / Redis 也必须装载成功并通过健康检查。
 *
 * <p><b>为什么排除数据源自动装配</b>：与 CRED 的测试口径一致——真实 DataSource / Flyway 在
 * 本地与 CI 都没有外部库，切片里排除 {@code DataSourceAutoConfiguration} 并关闭 Flyway，
 * 证明「Web 层 + 配置 + 内部 Token 接线」能独立完成装配；真实库留到基线时手工启用
 * （design D10）。同时断言容器里没有 {@link DataSource} Bean，避免测试偷偷连库。</p>
 */
@SpringBootTest(properties = {
        "spring.autoconfigure.exclude=org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration",
        "spring.flyway.enabled=false",
        "profile.internal-token=test-internal-token",
        // G2 起加密装配按 CRED 口径 fail-fast：密钥必须是 32 字节 Base64，占位串会被拒绝启动
        "profile.crypto-key=" + ProfileContextTest.TEST_CRYPTO_KEY
})
@AutoConfigureMockMvc
class ProfileContextTest {

    /** 32 字节（0x2A × 32）Base64：仅测试用的合法 AES-256 密钥，不是真实密钥。 */
    static final String TEST_CRYPTO_KEY = "KioqKioqKioqKioqKioqKioqKioqKioqKioqKioqKio=";

    private static final String TRACE_ID = "g1-context-trace";

    @Autowired
    private ApplicationContext context;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ProfileProperties properties;

    @Test
    @DisplayName("无外部库时完成上下文装配：启动类/控制器/错误出口/内部 Token 过滤器/配置均已就绪")
    void assemblesContextWithoutExternalDatabaseOrRedis() {
        assertThat(context.getBean(ProfileApplication.class)).isNotNull();
        assertThat(context.getBean(HealthController.class)).isNotNull();
        assertThat(context.getBean(GlobalExceptionHandler.class)).isNotNull();
        assertThat(context.getBean(InternalTokenFilter.class)).isNotNull();
        assertThat(properties.getInternalToken()).isEqualTo("test-internal-token");
        assertThat(properties.getCryptoKey()).isEqualTo(TEST_CRYPTO_KEY);
        // 测试口径下不得出现真实数据源（否则说明仍在尝试连 MySQL）
        assertThat(context.getBeanNamesForType(DataSource.class)).isEmpty();
    }

    @Test
    @DisplayName("健康检查返回统一信封，traceId 原样透传")
    void healthReturnsUnifiedEnvelope() throws Exception {
        mockMvc.perform(get("/health").header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.message").value(ErrorCode.message(ErrorCode.OK)))
                .andExpect(jsonPath("$.data.service").value("profile"))
                .andExpect(jsonPath("$.data.status").value("ok"))
                .andExpect(jsonPath("$.traceId").value(TRACE_ID))
                .andExpect(jsonPath("$.timestamp").isNotEmpty());
    }
}