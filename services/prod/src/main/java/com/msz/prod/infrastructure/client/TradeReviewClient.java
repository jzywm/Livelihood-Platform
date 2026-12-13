package com.msz.prod.infrastructure.client;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.msz.common.api.ErrorCode;
import com.msz.prod.application.port.ItemReviewEntry;
import com.msz.prod.application.port.ItemReviewPage;
import com.msz.prod.application.port.ItemReviewReadPort;
import com.msz.prod.application.support.ReadFailureException;
import java.util.ArrayList;
import java.util.List;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.context.annotation.Profile;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * TRADE 单品评价内部读客户端（PRD-5，P-53）：{@link ItemReviewReadPort} 的唯一生产实现。
 *
 * <p><b>被调契约</b>（{@code services/trade/docs/openapi.yaml} 的
 * {@code GET /trade/internal/items/{itemId}/reviews}，design D5）：</p>
 * <ul>
 *   <li>鉴权只认 {@code X-Internal-Token}（<b>不是</b> Bearer，与 {@code X-User-*} 互不替代）；
 *       缺失/无效即 {@code 401 + 2001}；</li>
 *   <li>响应与 PROD {@code ItemReviewPage} 同形（字段名/类型/必填性逐字一致），PROD 直传、
 *       不二次映射；{@code buyerNameMasked} 由 TRADE 脱敏后给出。</li>
 * </ul>
 *
 * <p><b>请求头</b>：统一走 {@link ClientHeaders}（{@code X-Internal-Token} + traceId +
 * 调用方身份头透传）；Token 未配置时不发，由 TRADE fail-closed 拒绝。</p>
 *
 * <p><b>失败语义</b>：本类把任何通道失败（超时 / 非 2xx / 信封不合法 / 字段越界）抛成
 * {@link ReadFailureException}（{@code 5002}），由用例 {@code ItemReviewQuery} 按
 * 「取不到就是没有」降级为 {@code reviewCount=0} 的合法空聚合（D28/D29）；
 * <b>本类不伪造评价、不写 TRADE</b>。</p>
 */
@Profile("!stub")
public class TradeReviewClient implements ItemReviewReadPort {

    /** TRADE 内部评价只读通道（design D5，不进公开 paths）。 */
    static final String REVIEWS_PATH = "/trade/internal/items/{itemId}/reviews";

    private static final ParameterizedTypeReference<TradeReviewResponse> PAGE_TYPE =
            new ParameterizedTypeReference<>() {
            };

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 TRADE base URL 与读超时的客户端（由 {@code config/OutboundClientConfiguration} 装配）
     * @param internalToken 内部 Token（与 TRADE {@code TRADE_INTERNAL_TOKEN} 同值；空则不发）
     */
    public TradeReviewClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    @Override
    public ItemReviewPage read(String itemId, int page, int pageSize) {
        String subject = itemId == null ? "" : itemId.trim();
        TradeReviewResponse envelope;
        try {
            envelope = restClient.get()
                    .uri(uriBuilder -> uriBuilder.path(REVIEWS_PATH)
                            .queryParam("page", page)
                            .queryParam("pageSize", pageSize)
                            .build(subject))
                    .headers(headers -> ClientHeaders.apply(headers, internalToken))
                    .retrieve()
                    .body(PAGE_TYPE);
        } catch (ResourceAccessException e) {
            throw unavailable("读取 TRADE 评价超时 itemId=" + subject, e);
        } catch (RestClientException e) {
            throw unavailable("读取 TRADE 评价失败 itemId=" + subject, e);
        }
        if (envelope == null) {
            throw unavailable("TRADE 评价响应为空 itemId=" + subject, null);
        }
        if (envelope.code() != ErrorCode.OK) {
            throw unavailable("TRADE 评价响应 code=" + envelope.code() + " itemId=" + subject, null);
        }
        TradeReviewPageView data = envelope.data();
        if (data == null) {
            throw unavailable("TRADE 评价响应缺 data itemId=" + subject, null);
        }
        return toPage(subject, data, page, pageSize);
    }

    /**
     * 直传映射（不做字段改名）：只对「可选/缺失」做防御性归一，不重算评价与好评率。
     */
    private static ItemReviewPage toPage(String requestedItemId, TradeReviewPageView data,
                                         int requestedPage, int requestedPageSize) {
        String itemId = blank(data.itemId()) ? requestedItemId : data.itemId().trim();
        int reviewCount = data.reviewCount() == null ? 0 : Math.max(data.reviewCount(), 0);
        int page = data.page() == null || data.page() < 1 ? requestedPage : data.page();
        int pageSize = data.pageSize() == null || data.pageSize() < 1
                ? requestedPageSize : data.pageSize();
        long total = data.total() == null ? reviewCount : Math.max(data.total(), 0L);
        List<ItemReviewEntry> items = new ArrayList<>();
        if (data.items() != null) {
            for (TradeReviewEntryView item : data.items()) {
                if (item == null) {
                    continue;
                }
                items.add(new ItemReviewEntry(
                        item.reviewId(),
                        item.orderId(),
                        item.rating() == null ? 0 : item.rating(),
                        item.content(),
                        item.buyerNameMasked(),
                        item.createdAt()));
            }
        }
        return new ItemReviewPage(itemId, reviewCount, data.positiveRate(), page, pageSize, total,
                items);
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static ReadFailureException unavailable(String message, Exception cause) {
        ReadFailureException failure = new ReadFailureException(ErrorCode.DEPENDENCY_TIMEOUT,
                cause == null ? message : message + "：" + cause.getMessage());
        if (cause != null) {
            failure.initCause(cause);
        }
        return failure;
    }

    /** TRADE 统一信封（入向反序列化用；message / traceId / timestamp 不参与判断）。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    private record TradeReviewResponse(int code, String message, TradeReviewPageView data) {
    }

    /** TRADE {@code ItemReviewPage}（字段名与 PROD 契约逐字一致，D5）。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    private record TradeReviewPageView(
            String itemId,
            Integer reviewCount,
            String positiveRate,
            Integer page,
            Integer pageSize,
            Long total,
            List<TradeReviewEntryView> items) {
    }

    /** TRADE {@code ItemReviewView} 条目。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    private record TradeReviewEntryView(
            String reviewId,
            String orderId,
            Integer rating,
            String content,
            String buyerNameMasked,
            String createdAt) {
    }
}