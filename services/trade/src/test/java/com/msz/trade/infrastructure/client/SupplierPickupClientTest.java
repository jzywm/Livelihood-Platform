package com.msz.trade.infrastructure.client;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import com.msz.trade.application.port.SupplierPickup;
import com.msz.trade.application.port.SupplierPickupPort;
import com.msz.trade.testsupport.HttpTestClients;
import com.msz.trade.testsupport.LogCapture;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.ServerSocket;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import ch.qos.logback.classic.Level;

/**
 * G4 验收（{@code C-21} 客户端此前零测试）：PROD 取货点内部读适配器
 * （{@link SupplierPickupClient}，design D1 / 口径 C-21）的 WireMock 直测。
 *
 * <p><b>逐分支</b>（{@link SupplierPickupClient} 的失败语义表）：</p>
 * <ol>
 *   <li>{@code 200 + pickup 三字段齐备} → 返回取货点；</li>
 *   <li>{@code 200 + pickup=null}（未登记 / 部分登记）→ {@code null}；</li>
 *   <li>{@code 404 + 3006}（无绑定行）→ {@code null}（按「无取货点」处理，不是故障）；</li>
 *   <li>{@code 200 + status=DISABLED}（已解绑）→ {@code null}（fail-closed，不拿旧坐标凑）；</li>
 *   <li>读超时 → {@code null}（降级、不抛异常、不重试）。</li>
 * </ol>
 *
 * <p><b>请求侧断言</b>：路径 MUST 为 {@code /prod/internal/suppliers/{supplierId}/pickup}，
 * 且 MUST 带 {@code X-Internal-Token}（E-44 服务端间内部接口，<b>不是</b> Bearer）。</p>
 */
@DisplayName("G4/C-21：SupplierPickupClient（WireMock 200 / pickup=null / 404+3006 / DISABLED / 读超时）")
class SupplierPickupClientTest {

    /** 契约路径（服务内形态，含 supplierId 占位结果）。 */
    private static final String PICKUP_PATH = "/prod/internal/suppliers/s_2001/pickup";

    private static final String SUPPLIER_ID = "s_2001";
    private static final String INTERNAL_TOKEN = "test-internal-token";

    private WireMockServer server;
    private SupplierPickupPort port;

    @BeforeEach
    void startServer() throws IOException {
        int freePort;
        try (ServerSocket socket = new ServerSocket(0)) {
            freePort = socket.getLocalPort();
        }
        server = new WireMockServer(WireMockConfiguration.options().port(freePort));
        server.start();
        // 读超时压到 300ms：配合 withFixedDelay 覆盖真实读超时，不必等满生产口径的 2s
        port = new SupplierPickupClient(
                HttpTestClients.restClient("http://127.0.0.1:" + freePort, 1000, 300),
                INTERNAL_TOKEN);
    }

    @AfterEach
    void stopServer() {
        server.stop();
    }

    @Test
    @DisplayName("G4 200 且 pickup 三字段齐备 → 返回取货点；请求带 X-Internal-Token、路径含 supplierId")
    void pickupWithCoordinatesReturnsPickup() {
        server.stubFor(get(urlEqualTo(PICKUP_PATH)).willReturn(okJson("""
                {"code":0,"message":"成功","data":{"supplierId":"s_2001","status":"ACTIVE",
                 "pickup":{"detail":"裕华区 XX 商铺 3 号门","lng":114.511,"lat":38.042}}}
                """)));

        SupplierPickup pickup = port.fetch(SUPPLIER_ID);

        assertThat(pickup).as("三字段齐备才返回取货点").isNotNull();
        assertThat(pickup.detail()).isEqualTo("裕华区 XX 商铺 3 号门");
        assertThat(pickup.lng()).isEqualByComparingTo(new BigDecimal("114.511"));
        assertThat(pickup.lat()).isEqualByComparingTo(new BigDecimal("38.042"));
        assertThat(pickup.isComplete()).isTrue();

        server.verify(getRequestedFor(urlEqualTo(PICKUP_PATH))
                .withHeader("X-Internal-Token", equalTo(INTERNAL_TOKEN)));
        server.verify(1, getRequestedFor(urlEqualTo(PICKUP_PATH)));
    }

    @Test
    @DisplayName("G4 200 且 pickup=null（未登记 / 部分登记）→ null，不发第二次请求")
    void nullPickupReturnsNull() {
        server.stubFor(get(urlEqualTo(PICKUP_PATH)).willReturn(okJson("""
                {"code":0,"message":"成功","data":{"supplierId":"s_2001","status":"ACTIVE","pickup":null}}
                """)));

        assertThat(port.fetch(SUPPLIER_ID)).as("未登记 = 无取货点").isNull();
        server.verify(1, getRequestedFor(urlEqualTo(PICKUP_PATH)));
    }

    @Test
    @DisplayName("G4 404 + 3006（无绑定行）→ null（按无取货点处理，不抛异常）")
    void notFoundWith3006ReturnsNull() {
        server.stubFor(get(urlEqualTo(PICKUP_PATH)).willReturn(aResponse()
                .withStatus(404)
                .withHeader("Content-Type", "application/json")
                .withBody("{\"code\":3006,\"message\":\"供应商绑定不存在\",\"data\":null}")));

        assertThat(port.fetch(SUPPLIER_ID)).as("404 + 3006 = 无取货点").isNull();
        server.verify(1, getRequestedFor(urlEqualTo(PICKUP_PATH))
                .withHeader("X-Internal-Token", equalTo(INTERNAL_TOKEN)));
    }

    @Test
    @DisplayName("G4 200 但 status=DISABLED（已解绑）→ null（fail-closed，即使 pickup 有坐标也不建单）")
    void disabledStatusReturnsNull() {
        server.stubFor(get(urlEqualTo(PICKUP_PATH)).willReturn(okJson("""
                {"code":0,"message":"成功","data":{"supplierId":"s_2001","status":"DISABLED",
                 "pickup":{"detail":"旧地址","lng":114.511,"lat":38.042}}}
                """)));

        assertThat(port.fetch(SUPPLIER_ID)).as("非 ACTIVE 一律按无取货点").isNull();
    }

    @Test
    @DisplayName("G4 读超时（延迟超过读超时）→ null，走异常降级分支、不抛异常")
    void readTimeoutReturnsNull() {
        server.stubFor(get(urlEqualTo(PICKUP_PATH)).willReturn(okJson("""
                {"code":0,"message":"成功","data":{"supplierId":"s_2001","status":"ACTIVE",
                 "pickup":{"detail":"裕华区 XX 商铺 3 号门","lng":114.511,"lat":38.042}}}
                """).withFixedDelay(1_500)));

        try (LogCapture logs = new LogCapture(SupplierPickupClient.class)) {
            assertThat(port.fetch(SUPPLIER_ID)).as("读超时 = 无取货点").isNull();
            assertThat(logs.hasMessage(Level.WARN, "取货点读取失败"))
                    .as("走的是异常降级分支（不是 404 / DISABLED / pickup=null），实际日志：%s", logs.allMessages())
                    .isTrue();
        }
    }
}