package com.msz.trade.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.trade.application.port.CredScorePort;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.port.SeckillVoucherPort;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.port.SupplierPickupPort;
import com.msz.trade.infrastructure.client.CredScoreClient;
import com.msz.trade.infrastructure.client.HttpDeliveryPort;
import com.msz.trade.infrastructure.client.NoopSplitPort;
import com.msz.trade.infrastructure.client.ProdItemClient;
import com.msz.trade.infrastructure.client.ProfileEventClient;
import com.msz.trade.infrastructure.client.SeckillVoucherClient;
import com.msz.trade.infrastructure.client.SupplierPickupClient;
import com.msz.trade.testsupport.FailingDeliveryPort;
import com.msz.trade.testsupport.FailingSplitPort;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 任务 4.3 / 5.1 / 5.2 / 5.3 验收：出向端口装配（{@link TradeOutboundConfiguration}）。
 *
 * <p>覆盖：五个端口 Bean 都装配成功且类型正确（3 个真实客户端 + 2 个桩）、
 * {@code trade.*} 属性绑定到 {@link TradeOutboundProperties}（E-43 / E-44 / E-45）、
 * 缺基址时启动即失败（不带着空地址上线）。</p>
 */
class TradeOutboundConfigurationTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(TradeOutboundConfiguration.class)
            .withPropertyValues(
                    "trade.internal-token=test-internal-token",
                    "trade.prod.base-url=http://localhost:8086",
                    "trade.prod.read-timeout-ms=2000",
                    "trade.cred.base-url=http://localhost:8085",
                    "trade.cred.read-timeout-ms=2000",
                    "trade.profile.base-url=http://localhost:8088",
                    "trade.profile.read-timeout-ms=2000",
                    "trade.delivery.base-url=http://localhost:8084",
                    "trade.delivery.read-timeout-ms=2000",
                    "trade.delivery.rider-account-id=20001");

    @Test
    @DisplayName("4.3/5.x 装配：ProdItemPort/CredScorePort/ProfileEventPort/SplitPort/DeliveryPort 五个 Bean 齐备且类型正确")
    void wiresAllFivePorts() {
        runner.run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context).hasSingleBean(ProdItemPort.class);
            assertThat(context).hasSingleBean(CredScorePort.class);
            assertThat(context).hasSingleBean(ProfileEventPort.class);
            assertThat(context).hasSingleBean(SplitPort.class);
            assertThat(context).hasSingleBean(DeliveryPort.class);
            assertThat(context).hasSingleBean(SeckillVoucherPort.class);

            assertThat(context.getBean(ProdItemPort.class)).isInstanceOf(ProdItemClient.class);
            assertThat(context.getBean(CredScorePort.class)).isInstanceOf(CredScoreClient.class);
            assertThat(context.getBean(ProfileEventPort.class)).isInstanceOf(ProfileEventClient.class);
            assertThat(context.getBean(SeckillVoucherPort.class)).as("8.2：PROD 内部核销客户端")
                    .isInstanceOf(SeckillVoucherClient.class);
            assertThat(context.getBean(SplitPort.class)).as("design D10：本期注入分账桩").isInstanceOf(NoopSplitPort.class);
            assertThat(context.getBean(SupplierPickupPort.class)).as("C-21：PROD 取货点内部读客户端")
                    .isInstanceOf(SupplierPickupClient.class);
            assertThat(context.getBean(DeliveryPort.class)).as("C-20 / design D3：真实 DELIVERY 建单适配器")
                    .isInstanceOf(HttpDeliveryPort.class);
        });
    }

    @Test
    @DisplayName("4.3/5.x 属性绑定：trade.internal-token 与三组 base-url / read-timeout-ms 逐项绑定（E-43/E-44/E-45）")
    void bindsOutboundProperties() {
        runner.run(context -> {
            TradeOutboundProperties properties = context.getBean(TradeOutboundProperties.class);

            assertThat(properties.internalToken()).isEqualTo("test-internal-token");
            assertThat(properties.prod().baseUrl()).isEqualTo("http://localhost:8086");
            assertThat(properties.prod().readTimeoutMs()).isEqualTo(2000);
            assertThat(properties.cred().baseUrl()).isEqualTo("http://localhost:8085");
            assertThat(properties.cred().readTimeoutMs()).isEqualTo(2000);
            assertThat(properties.profile().baseUrl()).isEqualTo("http://localhost:8088");
            assertThat(properties.profile().readTimeoutMs()).isEqualTo(2000);
            assertThat(properties.delivery().baseUrl()).isEqualTo("http://localhost:8084");
            assertThat(properties.delivery().readTimeoutMs()).isEqualTo(2000);
            assertThat(properties.delivery().effectiveRiderAccountId()).isEqualTo(20001L);
        });
    }

    @Test
    @DisplayName("4.3 可注入错误桩：测试替身先注册时桩 Bean 自动退让（W4/W5 可注入 FailingSplitPort/FailingDeliveryPort）")
    void backsOffWhenFailingTestDoublesAreRegistered() {
        new ApplicationContextRunner()
                .withUserConfiguration(FailingPortConfig.class, TradeOutboundConfiguration.class)
                .withPropertyValues(
                        "trade.internal-token=test-internal-token",
                        "trade.prod.base-url=http://localhost:8086",
                        "trade.prod.read-timeout-ms=2000",
                        "trade.cred.base-url=http://localhost:8085",
                        "trade.cred.read-timeout-ms=2000",
                        "trade.profile.base-url=http://localhost:8088",
                        "trade.profile.read-timeout-ms=2000",
                        "trade.delivery.base-url=http://localhost:8084",
                        "trade.delivery.read-timeout-ms=2000",
                        "trade.delivery.rider-account-id=20001")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context).hasSingleBean(SplitPort.class);
                    assertThat(context).hasSingleBean(DeliveryPort.class);
                    assertThat(context.getBean(SplitPort.class)).isInstanceOf(FailingSplitPort.class);
                    assertThat(context.getBean(DeliveryPort.class)).isInstanceOf(FailingDeliveryPort.class);
                });
    }

    /** 测试替身配置：把「执行即抛异常」的两个端口替身先于正式装配注册。 */
    @Configuration(proxyBeanMethods = false)
    static class FailingPortConfig {

        @Bean
        SplitPort failingSplitPort() {
            return new FailingSplitPort();
        }

        @Bean
        DeliveryPort failingDeliveryPort() {
            return new FailingDeliveryPort();
        }
    }

    @Test
    @DisplayName("4.3/5.x 缺 PROD 基址：上下文启动失败并给出配置键（E-43 必填，不带空地址上线）")
    void failsFastWhenBaseUrlMissing() {
        new ApplicationContextRunner()
                .withUserConfiguration(TradeOutboundConfiguration.class)
                .withPropertyValues(
                        "trade.internal-token=test-internal-token",
                        "trade.cred.base-url=http://localhost:8085",
                        "trade.profile.base-url=http://localhost:8088")
                .run(context -> {
                    assertThat(context).hasFailed();
                    assertThat(context.getStartupFailure())
                            .hasRootCauseMessage("缺少配置 trade.prod.base-url（E-43：服务间直连基址必填）");
                });
    }
}
