package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.web.TraceId;
import com.msz.prod.application.item.ItemSubmitFlow;
import com.msz.prod.application.review.ItemDelistFlow;
import com.msz.prod.application.review.ItemReviewFlow;
import com.msz.prod.controller.support.AccountHeader;
import com.msz.prod.pojo.bo.ItemDelistOutcome;
import com.msz.prod.pojo.bo.ItemReviewOutcome;
import com.msz.prod.pojo.bo.ItemSubmitOutcome;
import com.msz.prod.pojo.dto.ItemCreateBody;
import com.msz.prod.pojo.dto.ReviewActionBody;
import com.msz.prod.pojo.vo.DelistView;
import com.msz.prod.pojo.vo.ItemSubmitView;
import com.msz.prod.pojo.vo.ReviewView;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商品写接口控制器（契约 {@code item} tag 的写半边）：
 * {@code POST /prod/items}、{@code POST /prod/items/{itemId}/review}、
 * {@code POST /prod/items/{itemId}/delist}。
 *
 * <p><b>职责边界</b>：控制器只做三件事——取 {@code X-User-Id} / {@code X-User-Role} /
 * {@code Idempotency-Key} 头、把请求体交给用例、把用例输出包进 {@link Envelope}。
 * 归属解析、校验链、幂等、状态机、留痕全在 {@code application/} 与 {@code domain/}；
 * 错误统一由 {@link GlobalExceptionHandler} 输出「HTTP 状态 + 业务码」双轨（design D14）。</p>
 *
 * <p><b>幂等</b>：只有上架消费 {@code Idempotency-Key}（design D3）；下架与审核不加幂等键，
 * 重复由状态机出 {@code 3007}。槽位键与 scene 由用例拼装，控制器只转交头值。</p>
 *
 * <p><b>返回类型</b>（G-09 / G-14）：公有方法只返回 {@code Envelope<*View>}，
 * 不出现 {@code domain} / {@code entity} / {@code dto} 类型。</p>
 */
@RestController
@RequestMapping("/prod/items")
public class ItemController {

    /** 网关注入的角色头（审核动作的平台角色校验用；本服务不生成该头）。 */
    public static final String USER_ROLE_HEADER = "X-User-Role";

    /** 上架幂等键头（契约 {@code components.parameters.Idempotency-Key}）。 */
    public static final String IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

    private final ItemSubmitFlow itemSubmitFlow;

    private final ItemReviewFlow itemReviewFlow;

    private final ItemDelistFlow itemDelistFlow;

    /**
     * @param itemSubmitFlow 上架受理用例
     * @param itemReviewFlow 审核动作用例
     * @param itemDelistFlow 主动下架用例
     */
    public ItemController(ItemSubmitFlow itemSubmitFlow,
                          ItemReviewFlow itemReviewFlow,
                          ItemDelistFlow itemDelistFlow) {
        this.itemSubmitFlow = itemSubmitFlow;
        this.itemReviewFlow = itemReviewFlow;
        this.itemDelistFlow = itemDelistFlow;
    }

    /** 上架受理（{@code POST /prod/items}）：成功返回 {@code itemId} + {@code REVIEWING}。 */
    @PostMapping
    public Envelope<ItemSubmitView> create(
            @Valid @RequestBody ItemCreateBody body,
            @RequestHeader(name = IDEMPOTENCY_KEY_HEADER, required = false) String idempotencyKey,
            HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        ItemSubmitOutcome outcome = itemSubmitFlow.submit(accountId, idempotencyKey, body);
        return Envelope.ok(new ItemSubmitView(outcome.itemId(), outcome.status()), traceId(request));
    }

    /** 审核动作（{@code POST /prod/items/{itemId}/review}）。 */
    @PostMapping("/{itemId}/review")
    public Envelope<ReviewView> review(
            @PathVariable("itemId") String itemId,
            @Valid @RequestBody ReviewActionBody body,
            HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        String role = request.getHeader(USER_ROLE_HEADER);
        ItemReviewOutcome outcome = itemReviewFlow.review(
                accountId, role, itemId, body.action(), body.reason());
        return Envelope.ok(new ReviewView(
                outcome.itemId(),
                outcome.status(),
                outcome.reviewedAt() == null ? null : outcome.reviewedAt().toString(),
                outcome.reviewedBy(),
                outcome.reason()), traceId(request));
    }

    /** 主动下架（{@code POST /prod/items/{itemId}/delist}，契约无请求体）。 */
    @PostMapping("/{itemId}/delist")
    public Envelope<DelistView> delist(@PathVariable("itemId") String itemId,
                                       HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        ItemDelistOutcome outcome = itemDelistFlow.delist(accountId, itemId);
        return Envelope.ok(new DelistView(
                outcome.itemId(),
                outcome.status(),
                outcome.delistedAt() == null ? null : outcome.delistedAt().toString()), traceId(request));
    }

    /** traceId 只读取、不生成（design D14）。 */
    private static String traceId(HttpServletRequest request) {
        return TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME));
    }
}