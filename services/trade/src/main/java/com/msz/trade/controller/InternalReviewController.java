package com.msz.trade.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.trade.application.review.ItemReviewQueryService;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.vo.ItemReviewPageView;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 单品评价内部读接口（任务 7.2；spec「单商品评价内部读通道」/ design D12 / Ruling 4）。
 *
 * <p><b>不进公开 paths</b>：{@code GET /trade/internal/items/{itemId}/reviews} 是服务端间通道
 * （PROD → TRADE，ASSIST 复用），网关 {@code internal-paths} 已登记 {@code /api/v1/trade/internal/}，
 * 前端永远拿 {@code 404 + 3006}（7.3 已闭环）。</p>
 *
 * <h2>鉴权（fail-closed）</h2>
 * <p>只认 {@code X-Internal-Token}（<b>不是</b> Bearer，与 {@code X-User-*} 互不替代）：
 * 期望值取 {@code trade.internal-token}（E-44）；<b>缺失 / 不匹配 / 服务端未配置</b>一律
 * {@code 401 + 2001}，且在任何库读取之前抛出——不泄漏任何评价内容。</p>
 *
 * <h2>响应</h2>
 * <p>与 PROD {@code ItemReviewPage} 同形（{@code itemId} / {@code reviewCount} / {@code positiveRate} /
 * {@code page} / {@code pageSize} / {@code total} / {@code items}），无评价返回合法空聚合
 * （{@code reviewCount=0}、{@code positiveRate="0.0000"}、{@code items=[]}）且 HTTP {@code 200}。</p>
 */
@RestController
public class InternalReviewController {

    /** 服务端间内部凭据头名（C-18 / E-44，与 PROD 内部核销同口径）。 */
    public static final String INTERNAL_TOKEN_HEADER = "X-Internal-Token";

    /** 分页默认值（_common {@code ApiConventions}，与 openapi 逐字一致）。 */
    static final String DEFAULT_PAGE = "1";
    static final String DEFAULT_PAGE_SIZE = "20";

    private final ItemReviewQueryService itemReviewQueryService;

    private final String expectedToken;

    /**
     * @param itemReviewQueryService 单品评价聚合用例（装配见 {@code config/TradeReviewConfiguration}）
     * @param expectedToken          期望的内部 Token（{@code trade.internal-token}，E-44；空白即 fail-closed）
     */
    public InternalReviewController(ItemReviewQueryService itemReviewQueryService,
                                    @Value("${trade.internal-token:}") String expectedToken) {
        this.itemReviewQueryService = itemReviewQueryService;
        this.expectedToken = expectedToken == null ? "" : expectedToken.trim();
    }

    /**
     * 单品评价聚合（内部读）。
     *
     * @param itemId   商品编号
     * @param token    内部凭据（缺失/无效 → {@code 401 + 2001}）
     * @param page     页码（默认 1）
     * @param pageSize 每页条数（默认 20，上限 100）
     * @param request  用于 traceId
     * @return 与 PROD {@code ItemReviewPage} 同形的聚合
     */
    @GetMapping(path = "/trade/internal/items/{itemId}/reviews")
    public Envelope<ItemReviewPageView> reviews(
            @PathVariable("itemId") String itemId,
            @RequestHeader(value = INTERNAL_TOKEN_HEADER, required = false) String token,
            @RequestParam(value = "page", required = false, defaultValue = DEFAULT_PAGE) int page,
            @RequestParam(value = "pageSize", required = false, defaultValue = DEFAULT_PAGE_SIZE) int pageSize,
            HttpServletRequest request) {
        requireInternalToken(token);
        ItemReviewPageView view = itemReviewQueryService.page(itemId, page, pageSize);
        return Envelope.ok(view, TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }

    /**
     * 内部 Token 校验（fail-closed，常量时间比较）。
     *
     * <p>三条拒绝路径同码：服务端未配置（空期望值）、请求未携带、取值不匹配 —— 都
     * {@code 401 + 2001}。空期望值时<b>不</b>放行任何请求，避免「忘配 Token 变成免鉴权」。</p>
     *
     * @param token 请求头原值（可空）
     * @throws TradeBusinessException 401 + 2001
     */
    private void requireInternalToken(String token) {
        String actual = token == null ? "" : token.trim();
        if (expectedToken.isEmpty() || actual.isEmpty()
                || !MessageDigest.isEqual(expectedToken.getBytes(StandardCharsets.UTF_8),
                        actual.getBytes(StandardCharsets.UTF_8))) {
            String reason = expectedToken.isEmpty() ? "服务端未配置 trade.internal-token（fail-closed）"
                    : (actual.isEmpty() ? "缺少 " + INTERNAL_TOKEN_HEADER : INTERNAL_TOKEN_HEADER + " 无效");
            throw new TradeBusinessException(ErrorCode.UNAUTHORIZED, "内部评价读被拒：" + reason);
        }
    }
}