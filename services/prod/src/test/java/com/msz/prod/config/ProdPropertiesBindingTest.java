package com.msz.prod.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.ItemReviewReadPort;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.stream.Collectors;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/**
 * 任务 5.2 验收：CRED / AICORE 两组配置绑定 + {@code application.yml} 环境变量占位 +
 * {@link OutboundClientConfiguration} 的两个端口 Bean 位（真实实现落 10.1 / 10.2）。
 *
 * <p>不依赖真实出向服务：两个端口 Bean 是 {@code @Lazy} 占位，容器启动不创建、不拨号；
 * 断言只检查「绑定值」与「Bean 定义存在」。</p>
 */
class ProdPropertiesBindingTest {

    private static final Path APPLICATION_YML = Path.of("src/main/resources/application.yml");

    private final ApplicationContextRunner runner =
            new ApplicationContextRunner().withUserConfiguration(OutboundClientConfiguration.class);

    @Test
    @DisplayName("缺省值逐条等于 E-19 / E-20 / E-21 的已登记缺省")
    void defaultsMatchRegisteredEnvDefaults() {
        ProdProperties properties = new ProdProperties();

        assertThat(properties.getCredit().getBaseUrl()).isEqualTo("http://localhost:8085");
        assertThat(properties.getCredit().getInternalToken()).as("未注入 Token 时为空串（不发该头）").isEmpty();
        assertThat(properties.getCredit().getReadTimeoutMs()).isEqualTo(2_000);

        assertThat(properties.getAicore().getBaseUrl()).isEqualTo("http://localhost:8083");
        assertThat(properties.getAicore().getInternalToken()).isEmpty();
        assertThat(properties.getAicore().getReadTimeoutMs()).isEqualTo(3_000);

        assertThat(properties.getTrade().getBaseUrl()).isEqualTo("http://localhost:8087");
        assertThat(properties.getTrade().getInternalToken())
                .as("P-53 复用平台内部 Token，未注入时为空串（不发该头）").isEmpty();
        assertThat(properties.getTrade().getReadTimeoutMs())
                .as("须小于网关 PROD 路由 1000ms，才能在网关截断前降级").isEqualTo(800);

        properties.validate();
    }

    @Test
    @DisplayName("prod.credit.* / prod.aicore.* / prod.trade.* 九项全部绑定成功")
    void bindsCreditAndAicoreClientSettings() {
        runner.withPropertyValues(
                        "prod.credit.base-url=https://cred.internal:8443",
                        "prod.credit.internal-token=cred-internal-token-placeholder",
                        "prod.credit.read-timeout-ms=1500",
                        "prod.aicore.base-url=http://aicore.internal:8083",
                        "prod.aicore.internal-token=aicore-internal-token-placeholder",
                        "prod.aicore.read-timeout-ms=2500",
                        "prod.trade.base-url=http://trade.internal:8087",
                        "prod.trade.internal-token=trade-internal-token-placeholder",
                        "prod.trade.read-timeout-ms=1800")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    ProdProperties properties = context.getBean(ProdProperties.class);

                    assertThat(properties.getCredit().getBaseUrl()).isEqualTo("https://cred.internal:8443");
                    assertThat(properties.getCredit().getInternalToken())
                            .isEqualTo("cred-internal-token-placeholder");
                    assertThat(properties.getCredit().getReadTimeoutMs()).isEqualTo(1_500);
                    assertThat(properties.getAicore().getBaseUrl()).isEqualTo("http://aicore.internal:8083");
                    assertThat(properties.getAicore().getInternalToken())
                            .isEqualTo("aicore-internal-token-placeholder");
                    assertThat(properties.getAicore().getReadTimeoutMs()).isEqualTo(2_500);
                    assertThat(properties.getTrade().getBaseUrl()).isEqualTo("http://trade.internal:8087");
                    assertThat(properties.getTrade().getInternalToken())
                            .isEqualTo("trade-internal-token-placeholder");
                    assertThat(properties.getTrade().getReadTimeoutMs()).isEqualTo(1_800);
                });
    }

    @Test
    @DisplayName("OutboundClientConfiguration 预留三个端口 Bean 位（懒加载，不创建真实客户端）")
    void outboundConfigurationReservesBothPortBeanSlots() {
        runner.run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context.containsBean("creditReadPort")).isTrue();
            assertThat(context.containsBean("aiReviewPort")).isTrue();
            assertThat(context.containsBean("itemReviewReadPort")).isTrue();
            assertThat(context.getBeanNamesForType(CreditReadPort.class)).hasSize(1);
            assertThat(context.getBeanNamesForType(AiReviewPort.class)).hasSize(1);
            assertThat(context.getBeanNamesForType(ItemReviewReadPort.class)).hasSize(1);
        });

        assertThat(OutboundClientConfiguration.CREDIT_BASE_URL_KEY).isEqualTo("prod.credit.base-url");
        assertThat(OutboundClientConfiguration.CREDIT_INTERNAL_TOKEN_KEY)
                .isEqualTo("prod.credit.internal-token");
        assertThat(OutboundClientConfiguration.CREDIT_READ_TIMEOUT_KEY)
                .isEqualTo("prod.credit.read-timeout-ms");
        assertThat(OutboundClientConfiguration.AICORE_BASE_URL_KEY).isEqualTo("prod.aicore.base-url");
        assertThat(OutboundClientConfiguration.AICORE_INTERNAL_TOKEN_KEY)
                .isEqualTo("prod.aicore.internal-token");
        assertThat(OutboundClientConfiguration.AICORE_READ_TIMEOUT_KEY)
                .isEqualTo("prod.aicore.read-timeout-ms");
        assertThat(OutboundClientConfiguration.TRADE_BASE_URL_KEY).isEqualTo("prod.trade.base-url");
        assertThat(OutboundClientConfiguration.TRADE_INTERNAL_TOKEN_KEY)
                .isEqualTo("prod.trade.internal-token");
        assertThat(OutboundClientConfiguration.TRADE_READ_TIMEOUT_KEY)
                .isEqualTo("prod.trade.read-timeout-ms");
    }

    @Test
    @DisplayName("出向基址/超时非法即启动失败（fail-fast，不静默跑起来）")
    void failFastOnIllegalClientSettings() {
        assertFailsWithRootCause("prod.credit.base-url=",
                "prod.credit.base-url 未配置：出向端口缺基址不得启动（环境变量 PROD_CRED_BASE_URL）");
        assertFailsWithRootCause("prod.aicore.base-url=ftp://localhost:8083",
                "prod.aicore.base-url 形态非法（须以 http:// 或 https:// 开头）: ftp://localhost:8083");
        assertFailsWithRootCause("prod.credit.read-timeout-ms=0",
                "prod.credit.read-timeout-ms 必须为正数: 0");
        assertFailsWithRootCause("prod.aicore.read-timeout-ms=-1",
                "prod.aicore.read-timeout-ms 必须为正数: -1");
        assertFailsWithRootCause("prod.trade.base-url=",
                "prod.trade.base-url 未配置：出向端口缺基址不得启动（环境变量 PROD_TRADE_BASE_URL）");
        assertFailsWithRootCause("prod.trade.read-timeout-ms=0",
                "prod.trade.read-timeout-ms 必须为正数: 0");
    }

    @Test
    @DisplayName("application.yml 的 PROD_* 占位与登记口径一致（含 P-53 的 TRADE 出向），且无 TRACE 残留")
    void applicationYamlCarriesRegisteredEnvPlaceholders() throws IOException {
        String yaml = Files.readString(APPLICATION_YML, StandardCharsets.UTF_8);

        assertThat(yaml).contains(
                "  credit:",
                "${PROD_CRED_BASE_URL:http://localhost:8085}",
                "${PROD_CRED_INTERNAL_TOKEN:}",
                "${PROD_CRED_READ_TIMEOUT_MS:2000}",
                "  aicore:",
                "${PROD_AICORE_BASE_URL:http://localhost:8083}",
                "${PROD_AICORE_INTERNAL_TOKEN:}",
                "${PROD_AICORE_READ_TIMEOUT_MS:3000}",
                "  trade:",
                "${PROD_TRADE_BASE_URL:http://localhost:8087}",
                "${PROD_INTERNAL_TOKEN:}",
                "${PROD_TRADE_READ_TIMEOUT_MS:800}",
                "${PROD_DEP_STUB:false}");
        assertThat(yaml).as("C-09 裁剪后 PROD 不接 TRACE，配置里不得出现 PROD_TRACE_*")
                .doesNotContain("PROD_TRACE");
    }

    @Test
    @DisplayName("PROD_DEP_STUB 只作构建/启动层开关，不绑定进服务代码")
    void depStubIsNotBoundIntoServiceCode() throws IOException {
        assertThat(Arrays.stream(ProdProperties.class.getDeclaredFields())
                .map(field -> field.getName())
                .collect(Collectors.toList()))
                .as("服务代码不读 PROD_DEP_STUB 决定实现（E-18 / design D6）")
                .doesNotContain("depStub", "dep-stub");

        assertThat(Files.readString(APPLICATION_YML, StandardCharsets.UTF_8))
                .as("模板仍保留 PROD_DEP_STUB 占位，供构建/启动层翻译为 -Pstub")
                .contains("dep-stub: ${PROD_DEP_STUB:false}");
    }

    private static void assertFailsWithRootCause(String property, String expectedRootCauseMessage) {
        new ApplicationContextRunner()
                .withUserConfiguration(OutboundClientConfiguration.class)
                .withPropertyValues(property)
                .run(context -> {
                    assertThat(context).as("非法配置 %s 必须启动失败", property).hasFailed();
                    assertThat(context.getStartupFailure())
                            .hasRootCauseInstanceOf(IllegalStateException.class)
                            .hasRootCauseMessage(expectedRootCauseMessage);
                });
    }
}