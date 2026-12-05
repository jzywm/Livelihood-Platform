package com.msz.trade.infrastructure.client;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryItem;
import com.msz.trade.application.port.DeliveryPoint;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.DeliveryResult;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;

/**
 * DELIVERY 内部建单客户端（design D3 / 口径 C-20）：{@link DeliveryPort} 的唯一生产实现。
 *
 * <p><b>被调契约</b>（{@code services/delivery/docs/openapi.yaml} 的 {@code x-external-interfaces} →
 * {@code POST /delivery/internal/orders}，服务端间直连、不经网关）：</p>
 * <ul>
 *   <li>请求头 {@code X-Internal-Token}（E-44，值取 {@code TRADE_INTERNAL_TOKEN}；空白视为未配置、不发头
 *       → DELIVERY 回 {@code 401}，本侧仍只按「未建」降级）；</li>
 *   <li>请求头 {@code Idempotency-Key}，<b>固定值</b> {@code trade-delivery:<orderId>}（design D3）：
 *       同一订单重放返回首次配送单，不产生第二张；DELIVERY 侧 {@code uk_trade_order} 是第二道保险；</li>
 *   <li>请求体七字段全必填（{@code tradeOrderId} / {@code consumerId} / {@code merchantId} /
 *       {@code riderAccountId} / {@code merchantPickup} / {@code address} / {@code items}），
 *       <b>不含</b> {@code totalAmount} / {@code deliveryFee}（红线 R-01）；</li>
 *   <li>成功 {@code 200 + data{orderId,status}}，{@code orderId} 是 {@code D-} 前缀配送单号。</li>
 * </ul>
 *
 * <h2>失败语义 = best-effort 降级（design D3 / spec「DELIVERY 不可用」）</h2>
 * <p>{@code 5xx} / 读超时（{@code TRADE_DELIVERY_READ_TIMEOUT_MS}，E-60）/ 连接失败 / 响应不可解析
 * （信封 {@code code != 0}、{@code data} 缺失、{@code orderId} 空白或超列宽）一律：<b>记 WARN</b>
 * （含订单号与原因）、返回 {@link DeliveryResult#notCreated(String)}，<b>不抛出、不重试、不伪造单号</b>。
 * 调用方据此不回滚订单与托管、不写 {@code delivery_order_id}。</p>
 *
 * <p><b>命令不完整同样不发请求</b>：七字段任一缺失（取货点/收货点不齐、清单为空、商户号空白）只记 WARN
 * 并返回「未建」，避免把必被 DELIVERY 拒收的报文发出去（也避免拿一次 400 当依赖故障排障）。</p>
 *
 * <p><b>超时</b>：读超时由装配侧（{@code config/TradeOutboundConfiguration}）按
 * {@code TRADE_DELIVERY_READ_TIMEOUT_MS} 注入，连接超时是代码常量 {@code 1000ms}（design D11 / E-60），
 * 不因配送拖慢下单响应。</p>
 */
public class HttpDeliveryPort implements DeliveryPort {

    /** 契约路径（服务内形态，不含网关 {@code /api/v1} 前缀；该接口不经网关）。 */
    static final String CREATE_PATH = "/delivery/internal/orders";

    /** 幂等键固定前缀（design D3：{@code trade-delivery:<orderId>}）。 */
    static final String IDEMPOTENCY_KEY_PREFIX = "trade-delivery:";

    /** 幂等键请求头（_common/openapi.yaml {@code IdempotencyKey}）。 */
    static final String IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

    /** 配送单号列宽上限（V5 迁移 {@code delivery_order_id varchar(64)}）。 */
    static final int MAX_DELIVERY_ORDER_ID_LENGTH = 64;

    /** 失败日志的可辨识前缀（任务 3.3 / design D3 要求日志含「配送单未建」）。 */
    static final String REASON_PREFIX = "配送单未建";

    private static final Logger log = LoggerFactory.getLogger(HttpDeliveryPort.class);

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 DELIVERY base URL（E-60）与读超时（{@code TRADE_DELIVERY_READ_TIMEOUT_MS}）
     *                      的客户端（由 {@code config/TradeOutboundConfiguration} 装配）
     * @param internalToken 内部 Token（E-44；空白视为未配置，不发头 → DELIVERY 401 → 本侧降级）
     */
    public HttpDeliveryPort(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    @Override
    public DeliveryResult createForOrder(DeliveryCommand cmd) {
        try {
            String missing = missingField(cmd);
            if (missing != null) {
                return degrade(cmd, "命令字段不完整：" + missing);
            }
            DeliveryEnvelope envelope = restClient.post()
                    .uri(CREATE_PATH)
                    .headers(headers -> {
                        OutboundHeaders.applyInternal(headers, internalToken);
                        headers.set(IDEMPOTENCY_KEY_HEADER, IDEMPOTENCY_KEY_PREFIX + cmd.orderId());
                    })
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(toBody(cmd))
                    .retrieve()
                    .body(DeliveryEnvelope.class);
            return toResult(cmd, envelope);
        } catch (Exception e) {
            // best-effort：5xx / 读超时 / 连接失败 / 响应不可解析一律吞掉，下单主流程不受影响
            return degrade(cmd, e.toString());
        }
    }

    /** 信封 + {@code data} + {@code orderId} 三重校验：任何一项不满足都按「未建」降级。 */
    private DeliveryResult toResult(DeliveryCommand cmd, DeliveryEnvelope envelope) {
        if (envelope == null) {
            return degrade(cmd, "响应不可解析（信封为空）");
        }
        if (envelope.code() != ErrorCode.OK) {
            return degrade(cmd, "响应业务码异常 code=" + envelope.code());
        }
        CreateResultData data = envelope.data();
        if (data == null) {
            return degrade(cmd, "响应缺少 data");
        }
        String deliveryOrderId = data.orderId() == null ? "" : data.orderId().trim();
        if (deliveryOrderId.isEmpty()) {
            return degrade(cmd, "响应缺少 data.orderId（配送单号）");
        }
        if (deliveryOrderId.length() > MAX_DELIVERY_ORDER_ID_LENGTH) {
            // 不截断：截断后的单号查不到单，比「未建」更难排查
            return degrade(cmd, "响应配送单号超长（>" + MAX_DELIVERY_ORDER_ID_LENGTH + "）：" + deliveryOrderId);
        }
        log.info("配送单已建 orderId={} deliveryOrderId={} status={}",
                cmd.orderId(), deliveryOrderId, data.status());
        return DeliveryResult.created(deliveryOrderId);
    }

    /** 降级出口：固定 WARN（含「配送单未建」、订单号与原因）+ 未建结果，绝不抛出。 */
    private static DeliveryResult degrade(DeliveryCommand cmd, String detail) {
        String orderId = cmd == null ? "" : cmd.orderId();
        log.warn("{}（已降级，不阻断下单、不回滚、不重试）orderId={} cause={}", REASON_PREFIX, orderId, detail);
        return DeliveryResult.notCreated(REASON_PREFIX + "：" + detail);
    }

    /** 必填面校验：返回第一个缺失/非法的字段名，齐全返回 {@code null}。 */
    private static String missingField(DeliveryCommand cmd) {
        if (cmd == null) {
            return "cmd";
        }
        if (cmd.orderId() == null || cmd.orderId().isBlank()) {
            return "tradeOrderId";
        }
        if (cmd.consumerId() <= 0L) {
            return "consumerId";
        }
        if (cmd.merchantId() == null || cmd.merchantId().isBlank()) {
            return "merchantId";
        }
        if (cmd.riderAccountId() <= 0L) {
            return "riderAccountId";
        }
        if (!isComplete(cmd.merchantPickup())) {
            return "merchantPickup";
        }
        if (!isComplete(cmd.address())) {
            return "address";
        }
        if (cmd.items().isEmpty()) {
            return "items";
        }
        for (DeliveryItem item : cmd.items()) {
            if (item == null || item.itemId() == null || item.itemId().isBlank() || item.qty() < 1) {
                return "items 元素非法（itemId 必填、qty 最小 1）";
            }
        }
        return null;
    }

    /** 点位三字段齐备（详址非空白 + 经纬度非空且在范围内），与 DELIVERY 的校验口径一致。 */
    private static boolean isComplete(DeliveryPoint point) {
        return point != null && point.isComplete();
    }

    /** 命令 → 契约请求体（字段名逐个对齐 {@code InternalOrderCreateRequest}）。 */
    private static CreateOrderBody toBody(DeliveryCommand cmd) {
        List<ItemBody> items = new ArrayList<>(cmd.items().size());
        for (DeliveryItem item : cmd.items()) {
            items.add(new ItemBody(item.itemId(), item.qty()));
        }
        return new CreateOrderBody(
                cmd.orderId(),
                cmd.consumerId(),
                cmd.merchantId(),
                cmd.riderAccountId(),
                new PointBody(cmd.merchantPickup().detail(), cmd.merchantPickup().lng(), cmd.merchantPickup().lat()),
                new PointBody(cmd.address().detail(), cmd.address().lng(), cmd.address().lat()),
                List.copyOf(items));
    }

    /** DELIVERY 统一信封（只取业务码与 data；message / traceId / timestamp 不参与判断）。 */
    private record DeliveryEnvelope(int code, String message, CreateResultData data) {
    }

    /** {@code InternalOrderCreateResult}：本期建单即 {@code DELIVERING}，本侧只用 {@code orderId}。 */
    private record CreateResultData(String orderId, String status) {
    }

    /** 建单请求体（七字段全必填；null 字段不输出，避免出现契约外形状）。 */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private record CreateOrderBody(
            String tradeOrderId,
            long consumerId,
            String merchantId,
            long riderAccountId,
            PointBody merchantPickup,
            PointBody address,
            List<ItemBody> items) {
    }

    /** 点位（取货点与收货点同形）。 */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private record PointBody(String detail, BigDecimal lng, BigDecimal lat) {
    }

    /** 商品行。 */
    private record ItemBody(String itemId, int qty) {
    }
}