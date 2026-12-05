package com.msz.trade.infrastructure.client;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.SupplierPickup;
import com.msz.trade.application.port.SupplierPickupPort;
import java.math.BigDecimal;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

/**
 * PROD 供应商取货点客户端（design D1 / 口径 C-21）：{@link SupplierPickupPort} 的唯一生产实现。
 *
 * <p><b>被调契约</b>（{@code services/prod/docs/openapi.yaml} 的 {@code x-external-interfaces} →
 * {@code GET /prod/internal/suppliers/{supplierId}/pickup}）：成功 {@code 200 + data{supplierId,status,pickup}}，
 * {@code pickup} 是 {@code {detail,lng,lat}} 对象或 {@code null}（未登记 / 部分登记）；
 * 无绑定行 {@code 404 + 3006}；绑定已解绑 {@code status=DISABLED}。</p>
 *
 * <h2>失败语义 = best-effort 降级（design D3 / C-21）</h2>
 * <table border="1">
 *   <caption>PROD 响应 → 本端口</caption>
 *   <tr><th>PROD 响应</th><th>结果</th></tr>
 *   <tr><td>{@code 200 + pickup} 三字段齐备</td><td>返回取货点</td></tr>
 *   <tr><td>{@code 200 + pickup=null}（未登记 / 部分登记）</td><td>{@code null} + 可辨识 WARN</td></tr>
 *   <tr><td>{@code 404 + 3006}（无绑定行）</td><td>{@code null} + WARN（按「无取货点」处理）</td></tr>
 *   <tr><td>{@code 200 + status=DISABLED}</td><td>{@code null} + WARN（fail-closed，不建单）</td></tr>
 *   <tr><td>读超时 / 连不上 / {@code 5xx} / 信封不可解析</td><td>{@code null} + WARN</td></tr>
 * </table>
 *
 * <p><b>为什么不抛异常</b>：取货点拿不到只意味着「本期不建配送单」，订单必须照常成功
 * （spec「任一坐标缺失」/ design D3）。因此本类<b>永不抛出</b>，所有失败都折成 {@code null}，
 * 由 {@code application/order/OrderDeliveryWiring} 统一跳过建单。</p>
 *
 * <p><b>不猜坐标</b>：没有「文本地址地理编码」「0 坐标」「截取供应商号」任何兜底分支
 * （{@code P-63}：未登记 = 不建配送单，绝不造假坐标）。</p>
 *
 * <p><b>鉴权</b>：内部 operation，发 {@code X-Internal-Token}（E-44）+ {@code X-Request-Id}，
 * <b>不是</b> Bearer，不透传 {@code X-User-*}。</p>
 */
public class SupplierPickupClient implements SupplierPickupPort {

    /** 契约路径（服务内形态，不含网关 {@code /api/v1} 前缀）。 */
    static final String PICKUP_PATH = "/prod/internal/suppliers/{supplierId}/pickup";

    /** 绑定生效的唯一状态值（C-21；非 ACTIVE 一律按「不可建单」处理）。 */
    static final String STATUS_ACTIVE = "ACTIVE";

    private static final Logger log = LoggerFactory.getLogger(SupplierPickupClient.class);

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 PROD base URL 与读超时的客户端（由 {@code config/TradeOutboundConfiguration} 装配）
     * @param internalToken 内部 Token（E-44；空白视为未配置，不发头 → PROD 401 → 本类降级为 {@code null}）
     */
    public SupplierPickupClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    @Override
    public SupplierPickup fetch(String supplierId) {
        String id = supplierId == null ? "" : supplierId.trim();
        if (id.isEmpty()) {
            // 商品读没给供应商号 = 上游数据缺失，不能猜取货点
            log.warn("取货点未取到（PROD 商品缺少 supplierId，按无取货点处理、跳过建单）");
            return null;
        }
        PickupEnvelope envelope;
        try {
            envelope = restClient.get()
                    .uri(PICKUP_PATH, id)
                    .headers(headers -> OutboundHeaders.applyInternal(headers, internalToken))
                    .retrieve()
                    .body(PickupEnvelope.class);
        } catch (HttpClientErrorException.NotFound e) {
            // PROD 无绑定行 → 404 + 3006：按「无取货点」处理，不是故障也不是异常
            log.warn("取货点未取到（PROD 无绑定 404 + 3006，按无取货点处理、跳过建单）supplierId={}", id);
            return null;
        } catch (Exception e) {
            // 读超时 / 连不上 / 5xx / 响应不可解析：降级为「无取货点」，绝不阻断下单
            log.warn("取货点读取失败（已降级，跳过建单、不阻断下单）supplierId={} cause={}", id, e.toString());
            return null;
        }
        return toPickup(id, envelope);
    }

    /** 信封 + {@code status} + 三字段校验：任一不满足都按「无取货点」处理。 */
    private static SupplierPickup toPickup(String supplierId, PickupEnvelope envelope) {
        if (envelope == null) {
            log.warn("取货点未取到（响应为空，跳过建单）supplierId={}", supplierId);
            return null;
        }
        if (envelope.code() != ErrorCode.OK) {
            log.warn("取货点未取到（信封业务码异常 code={}，跳过建单）supplierId={}",
                    envelope.code(), supplierId);
            return null;
        }
        PickupData data = envelope.data();
        if (data == null) {
            log.warn("取货点未取到（响应缺少 data，跳过建单）supplierId={}", supplierId);
            return null;
        }
        if (!STATUS_ACTIVE.equals(data.status())) {
            // DISABLED（已解绑）与其它非 ACTIVE 值：按不可建单 fail-closed，不拿旧坐标凑
            log.warn("取货点未取到（绑定状态不是 ACTIVE，status={}；按无取货点处理、跳过建单）supplierId={}",
                    data.status(), supplierId);
            return null;
        }
        SupplierPickup pickup = toPickupPoint(data.pickup());
        if (pickup == null) {
            // 未登记 / 部分登记：契约要求 pickup=null，调用方 MUST 跳过建单（P-63）
            log.warn("取货点未登记或仅部分登记（pickup=null，按无取货点处理、跳过建单）supplierId={}", supplierId);
            return null;
        }
        log.debug("取货点命中 supplierId={} detail={}", supplierId, pickup.detail());
        return pickup;
    }

    /** {@code pickup} 对象 → 端口类型；三字段任一缺失即 {@code null}（部分登记按未登记处理）。 */
    private static SupplierPickup toPickupPoint(PickupDataPoint pickup) {
        if (pickup == null) {
            return null;
        }
        SupplierPickup resolved = new SupplierPickup(pickup.detail(), pickup.lng(), pickup.lat());
        return resolved.isComplete() ? resolved : null;
    }

    /** PROD 统一信封（入向反序列化用；message / traceId / timestamp 不参与判断）。 */
    private record PickupEnvelope(int code, String message, PickupData data) {
    }

    /** PROD {@code SupplierPickupView}：只声明本服务用到的三个字段。 */
    private record PickupData(String supplierId, String status, PickupDataPoint pickup) {
    }

    /** PROD {@code pickup}：{@code detail} / {@code lng} / {@code lat}。 */
    private record PickupDataPoint(String detail, BigDecimal lng, BigDecimal lat) {
    }
}