package com.msz.trade.infrastructure.client;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.domain.support.TradeBusinessException;
import java.math.BigDecimal;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * PROD 商品读客户端（任务 5.1）：{@link ProdItemPort} 的唯一生产实现。
 *
 * <p><b>被调契约</b>（{@code services/prod/docs/openapi.yaml}，逐字不臆造）：
 * {@code GET /prod/items/{itemId}} → {@code Envelope<ItemDetailResult>}，
 * {@code data.item} 为 {@code ItemDetail}（必填 {@code itemId / name / category / price / status}，
 * 另有 {@code supplierId}）。本类只取交易下单与 PROFILE 埋点需要的字段：
 * {@code itemId / name / price / supplierId / status / category}，其余字段（图片、批次、报告）不解析。</p>
 *
 * <p><b>价格类型</b>：PROD 契约是字符串小数（{@code "128.00"}），本类直接反序列化为
 * {@link BigDecimal}（Jackson 支持字符串 → 数值），不做 {@code double} 中转（design D13）；
 * 数组下的实际值也兼容数字形态。缺 {@code price} 视为依赖不可用（5002）——<b>不</b>用 0 兜底，
 * 否则会造出 0 元订单（design D11 fail-closed 的理由）。</p>
 *
 * <p><b>失败语义 = fail-closed</b>（design D11 / Ruling 2）：</p>
 * <ul>
 *   <li>PROD {@code 404}（或 200 信封 {@code code=3006}）→ {@link TradeBusinessException} 3006
 *       （{@code GlobalExceptionHandler} 映射 HTTP 404）；</li>
 *   <li>读超时 / 连接失败（{@link ResourceAccessException}）、{@code 5xx}、其余 {@code 4xx}、
 *       信封不合法、缺必填字段、JSON 不可解析 → {@link TradeBusinessException} 5002
 *       （映射 HTTP 504）。</li>
 * </ul>
 *
 * <p><b>鉴权</b>：公开 operation（E-43），<b>不带</b> {@code X-Internal-Token}；有调用上下文时
 * 透传 {@code X-User-*} 与 {@code X-Request-Id}（{@link OutboundHeaders#applyPublicUser}）。</p>
 */
public class ProdItemClient implements ProdItemPort {

    /** 契约路径（服务内形态；不含网关 {@code /api/v1} 前缀）。 */
    static final String ITEM_PATH = "/prod/items/{itemId}";

    private static final ParameterizedTypeReference<ProdResponse<ItemDetailResultData>> DETAIL_TYPE =
            new ParameterizedTypeReference<>() {
            };

    private final RestClient restClient;

    /**
     * @param restClient 已绑定 PROD base URL 与读超时的客户端（由 {@code config/} 装配）
     */
    public ProdItemClient(RestClient restClient) {
        this.restClient = restClient;
    }

    @Override
    public ProdItemInfo fetch(String itemId) {
        String id = itemId == null ? "" : itemId.trim();
        if (id.isEmpty()) {
            throw notFound(itemId);
        }
        ProdResponse<ItemDetailResultData> envelope;
        try {
            envelope = restClient.get()
                    .uri(ITEM_PATH, id)
                    .headers(OutboundHeaders::applyPublicUser)
                    .retrieve()
                    .body(DETAIL_TYPE);
        } catch (HttpClientErrorException.NotFound e) {
            throw notFound(id);
        } catch (ResourceAccessException e) {
            throw unavailable(id, e);
        } catch (RestClientException e) {
            // 5xx / 其余 4xx / 响应体不可解析：拿不到可信商品就 fail-closed
            throw unavailable(id, e);
        }
        ItemDetailData item = requireItem(envelope, id);
        if (item.price() == null) {
            throw unavailable(id, null);
        }
        String resolvedItemId = hasText(item.itemId()) ? item.itemId().trim() : id;
        return new ProdItemInfo(
                resolvedItemId,
                item.name(),
                item.price(),
                item.supplierId(),
                item.status(),
                item.category());
    }

    /** 信封与 {@code data.item} 的合法性：{@code code != 0} 或 data 缺失都按依赖失败处理。 */
    private static ItemDetailData requireItem(ProdResponse<ItemDetailResultData> envelope, String itemId) {
        if (envelope == null) {
            throw unavailable(itemId, null);
        }
        if (envelope.code() == ErrorCode.OBJECT_NOT_FOUND) {
            throw notFound(itemId);
        }
        if (envelope.code() != ErrorCode.OK) {
            throw unavailable(itemId, null);
        }
        ItemDetailResultData data = envelope.data();
        if (data == null || data.item() == null) {
            throw unavailable(itemId, null);
        }
        return data.item();
    }

    /** 商品不存在：3006（HTTP 404）。 */
    private static TradeBusinessException notFound(String itemId) {
        return new TradeBusinessException(
                ErrorCode.OBJECT_NOT_FOUND,
                "PROD 商品不存在或 itemId 非法：itemId=" + itemId);
    }

    /** 依赖不可用 / 读超时 / 连接失败 / 响应不可信：5002（HTTP 504）。 */
    private static TradeBusinessException unavailable(String itemId, Exception cause) {
        String message = "读取 PROD 商品失败（fail-closed）：itemId=" + itemId
                + (cause == null ? "" : " cause=" + cause.toString());
        return new TradeBusinessException(ErrorCode.DEPENDENCY_TIMEOUT, message);
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    /** 平台统一信封（入向反序列化用；message / traceId / timestamp 不参与判断）。 */
    private record ProdResponse<T>(int code, String message, T data) {
    }

    /** PROD {@code ItemDetailResult}：本服务只关心 {@code item}。 */
    private record ItemDetailResultData(ItemDetailData item) {
    }

    /** PROD {@code ItemDetail}：只声明本服务用到的字段（Jackson 忽略其余字段）。 */
    private record ItemDetailData(
            String itemId,
            String name,
            String category,
            BigDecimal price,
            String supplierId,
            String status) {
    }
}
