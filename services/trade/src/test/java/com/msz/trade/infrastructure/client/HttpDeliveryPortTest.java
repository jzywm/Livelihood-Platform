package com.msz.trade.infrastructure.client;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.equalToJson;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryItem;
import com.msz.trade.application.port.DeliveryPoint;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.DeliveryResult;
import com.msz.trade.testsupport.HttpTestClients;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.ServerSocket;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.6 验收：DELIVERY 内部建单适配器（{@link HttpDeliveryPort}，design D3 / 口径 C-20）。
 *
 * <p><b>四条必测</b>（tasks 3.6 原文）：{@code 200} / {@code 5xx} / 读超时 / 同键幂等；
 * 另补「响应不可解析」与「命令不完整不发请求」两态，因为 spec 的「DELIVERY 不可用」
 * 显式列了「响应体不可解析」。</p>
 *
 * <p><b>断言口径</b>：</p>
 * <ul>
 *   <li>成功：返回 {@code created=true} + 配送单号；请求头含 {@code X-Internal-Token}（不是 Bearer）与
 *       {@code Idempotency-Key: trade-delivery:<orderId>}；请求体七字段与契约同名同形，
 *       <b>不含</b>金额字段（红线 R-01）；</li>
 *   <li>失败：返回 {@code created=false} + {@code deliveryOrderId=null} + 含「配送单未建」的 reason，
 *       <b>不抛异常</b>（下单主流程因此不可能被配送故障打断）。</li>
 * </ul>
 */
@DisplayName("任务 3.6：HttpDeliveryPort（WireMock 200 / 5xx / 读超时 / 同键幂等）")
class HttpDeliveryPortTest {

    private static final String CREATE_PATH = "/delivery/internal/orders";
    private static final String INTERNAL_TOKEN = "test-internal-token";
    private static final String TRADE_ORDER_ID = "O-20261205000001";
    private static final String DELIVERY_ORDER_ID = "D-20261205000001";

    private WireMockServer server;
    private DeliveryPort port;

    @BeforeEach
    void startServer() throws IOException {
        int freePort;
        try (ServerSocket socket = new ServerSocket(0)) {
            freePort = socket.getLocalPort();
        }
        server = new WireMockServer(WireMockConfiguration.options().port(freePort));
        server.start();
        // 读超时压到 300ms：配合 withFixedDelay 覆盖真实读超时，不必等满生产口径的 2s
        port = new HttpDeliveryPort(
                HttpTestClients.restClient("http://127.0.0.1:" + freePort, 1000, 300),
                INTERNAL_TOKEN);
    }

    @AfterEach
    void stopServer() {
        server.stop();
    }

    @Test
    @DisplayName("3.6 200 → 返回配送单号；请求头带 X-Internal-Token 与固定幂等键；请求体为契约七字段")
    void createdReturnsDeliveryOrderIdWithContractHeadersAndBody() {
        server.stubFor(post(urlEqualTo(CREATE_PATH)).willReturn(okJson(
                "{\"code\":0,\"message\":\"成功\",\"data\":{\"orderId\":\"" + DELIVERY_ORDER_ID
                        + "\",\"status\":\"DELIVERING\"}}")));

        DeliveryResult result = port.createForOrder(command("item_20260901001", 2));

        assertThat(result.created()).isTrue();
        assertThat(result.deliveryOrderId()).isEqualTo(DELIVERY_ORDER_ID);
        assertThat(result.reason()).isNull();

        server.verify(postRequestedFor(urlEqualTo(CREATE_PATH))
                .withHeader("X-Internal-Token", equalTo(INTERNAL_TOKEN))
                .withHeader("Idempotency-Key", equalTo("trade-delivery:" + TRADE_ORDER_ID)));
        server.verify(postRequestedFor(urlEqualTo(CREATE_PATH)).withRequestBody(equalToJson("""
                {"tradeOrderId":"O-20261205000001","consumerId":1001,"merchantId":"m_2001",
                 "riderAccountId":20001,
                 "merchantPickup":{"detail":"裕华区 XX 商铺 3 号门","lng":114.511,"lat":38.042},
                 "address":{"detail":"河北省石家庄市裕华区 XX 路 88 号","lng":114.5186,"lat":38.0452},
                 "items":[{"itemId":"item_20260901001","qty":2}]}
                """, true, true)));
    }

    @Test
    @DisplayName("3.6 5xx → 未建 + 配送单号 null + reason 含「配送单未建」，不抛异常")
    void serverErrorDegradesToNotCreated() {
        server.stubFor(post(urlEqualTo(CREATE_PATH)).willReturn(aResponse().withStatus(503)));

        DeliveryResult result = port.createForOrder(command("item_20260901001", 1));

        assertThat(result.created()).isFalse();
        assertThat(result.deliveryOrderId()).isNull();
        assertThat(result.reason()).contains("配送单未建");
    }

    @Test
    @DisplayName("3.6 读超时 → 未建 + 配送单号 null（延迟超过读超时，不重试）")
    void readTimeoutDegradesToNotCreated() {
        server.stubFor(post(urlEqualTo(CREATE_PATH)).willReturn(okJson(
                        "{\"code\":0,\"data\":{\"orderId\":\"" + DELIVERY_ORDER_ID + "\",\"status\":\"DELIVERING\"}}")
                .withFixedDelay(1_500)));

        DeliveryResult result = port.createForOrder(command("item_20260901001", 1));

        assertThat(result.created()).isFalse();
        assertThat(result.deliveryOrderId()).isNull();
        assertThat(result.reason()).contains("配送单未建");
        server.verify(1, postRequestedFor(urlEqualTo(CREATE_PATH)));
    }

    @Test
    @DisplayName("3.6 同键幂等：同一订单两次调用发同一 Idempotency-Key，DELIVERY 返回首次单号（不产生第二张）")
    void sameOrderReusesIdempotencyKeyAndReturnsFirstDeliveryOrder() {
        server.stubFor(post(urlEqualTo(CREATE_PATH)).willReturn(okJson(
                "{\"code\":0,\"message\":\"成功\",\"data\":{\"orderId\":\"" + DELIVERY_ORDER_ID
                        + "\",\"status\":\"DELIVERING\"}}")));

        DeliveryResult first = port.createForOrder(command("item_20260901001", 2));
        DeliveryResult replay = port.createForOrder(command("item_20260901001", 2));

        assertThat(first.deliveryOrderId()).isEqualTo(DELIVERY_ORDER_ID);
        assertThat(replay.deliveryOrderId()).as("重放返回首次配送单号").isEqualTo(DELIVERY_ORDER_ID);
        server.verify(2, postRequestedFor(urlEqualTo(CREATE_PATH))
                .withHeader("Idempotency-Key", equalTo("trade-delivery:" + TRADE_ORDER_ID)));
    }

    @Test
    @DisplayName("3.6 响应不可解析（信封 code≠0 / 缺 data.orderId）→ 未建 + 单号 null")
    void unparseableResponseDegradesToNotCreated() {
        server.stubFor(post(urlEqualTo(CREATE_PATH)).willReturn(okJson(
                "{\"code\":5000,\"message\":\"内部错误\",\"data\":null}")));
        DeliveryResult badCode = port.createForOrder(command("item_20260901001", 1));
        assertThat(badCode.created()).isFalse();
        assertThat(badCode.reason()).contains("配送单未建");

        server.stubFor(post(urlEqualTo(CREATE_PATH)).willReturn(okJson(
                "{\"code\":0,\"message\":\"成功\",\"data\":{\"status\":\"DELIVERING\"}}")));
        DeliveryResult missingOrderId = port.createForOrder(command("item_20260901002", 1));
        assertThat(missingOrderId.created()).isFalse();
        assertThat(missingOrderId.deliveryOrderId()).isNull();
        assertThat(missingOrderId.reason()).contains("配送单未建");
    }

    @Test
    @DisplayName("3.6 命令不完整（缺取货点）→ 不发请求，直接返回未建")
    void incompleteCommandSendsNoRequest() {
        DeliveryResult result = port.createForOrder(new DeliveryCommand(
                TRADE_ORDER_ID, 1001L, "m_2001", 20001L, null,
                new DeliveryPoint("河北省石家庄市裕华区 XX 路 88 号",
                        new BigDecimal("114.5186"), new BigDecimal("38.0452")),
                List.of(new DeliveryItem("item_20260901001", 1))));

        assertThat(result.created()).isFalse();
        assertThat(result.reason()).contains("配送单未建");
        server.verify(0, postRequestedFor(urlEqualTo(CREATE_PATH)));
    }

    /** 契约七字段都齐备的建单命令（用例只改 itemId / qty）。 */
    private static DeliveryCommand command(String itemId, int qty) {
        return new DeliveryCommand(
                TRADE_ORDER_ID,
                1001L,
                "m_2001",
                20001L,
                new DeliveryPoint("裕华区 XX 商铺 3 号门", new BigDecimal("114.511"), new BigDecimal("38.042")),
                new DeliveryPoint("河北省石家庄市裕华区 XX 路 88 号",
                        new BigDecimal("114.5186"), new BigDecimal("38.0452")),
                List.of(new DeliveryItem(itemId, qty)));
    }
}