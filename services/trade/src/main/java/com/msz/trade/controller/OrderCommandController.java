package com.msz.trade.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.trade.application.order.OrderActor;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.AcceptBody;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.pojo.dto.ShipBody;
import com.msz.trade.pojo.dto.TradeReviewBody;
import com.msz.trade.pojo.vo.AcceptResultView;
import com.msz.trade.pojo.vo.OrderSubmitView;
import com.msz.trade.pojo.vo.OrderView;
import com.msz.trade.pojo.vo.PayView;
import com.msz.trade.pojo.vo.ShipView;
import com.msz.trade.pojo.vo.TradeReviewResultView;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * 订单写接口（任务 3.1 ~ 3.5 / 4.1 ~ 4.2）：{@code POST /trade/orders} 与
 * {@code /{orderId}/pay|cancel|ship|accept}。
 *
 * <p><b>本类只做四件事</b>：取身份（{@link OrderActor}）、把请求头/路径/请求体交出去、把应用层结果
 * 包成 {@link Envelope}、由 {@code GlobalExceptionHandler} 统一翻译错误码。状态机、幂等、越权、
 * 月表定位全在 {@link OrderCommandService}——controller 里没有一条业务判断
 * （07 号 §2.2 / G-14：返回类型必须是 {@code Envelope<*View>}）。</p>
 *
 * <h2>身份与越权（Ruling 7）</h2>
 * <p>身份来自网关注入的 {@code X-User-Id}/{@code X-User-Role}/{@code X-User-Mfa}：
 * 生产由 {@code infrastructure/auth/TrustedHeaderAuthFilter} 解析后写入请求属性；本类优先读属性，
 * 属性缺失时<b>按同一口径</b>从请求头兜底解析（{@code @WebMvcTest} 切片默认不注册 Servlet 过滤器）。
 * 两条路径都缺 {@code X-User-Id} → {@code 401 + 2001}；解析成功但非本人 → {@code 403 + 2002}，
 * 且拒绝发生在构造任何业务视图之前，响应体只剩统一错误信封（不含商品名/金额）。</p>
 *
 * <h2>幂等键</h2>
 * <p>下单与 {@code /cancel}、{@code /accept}、{@code /review} 四个写操作要求 {@code Idempotency-Key}
 * （缺失 → {@code 400 + 1001}，由应用层的幂等闸门判定并抛出）；三个后置写操作的键作用域是
 * {@code orderId + operation}，同键重放返回首次结果。{@code /pay}、{@code /ship} 按契约<b>不</b>
 * 读写该头（支付由状态机保证幂等，发货重复即 {@code 3007}）。</p>
 */
@RestController
public class OrderCommandController {

    /** 契约头名 {@code Idempotency-Key}（_common/openapi.yaml {@code IdempotencyKey}）。 */
    static final String IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

    /** 网关注入的身份头（与过滤器同名；兜底解析用）。 */
    static final String USER_ID_HEADER = "X-User-Id";
    static final String USER_ROLE_HEADER = "X-User-Role";
    static final String USER_MFA_HEADER = "X-User-Mfa";

    private final OrderCommandService orderCommandService;

    private final ReviewCommandService reviewCommandService;

    /**
     * @param orderCommandService 四条写用例（装配见 {@code config/TradeOrderConfiguration}）
     * @param reviewCommandService 交易互评写用例（任务 7.1；装配见 {@code config/TradeReviewConfiguration}）
     */
    public OrderCommandController(OrderCommandService orderCommandService,
                                  ReviewCommandService reviewCommandService) {
        this.orderCommandService = orderCommandService;
        this.reviewCommandService = reviewCommandService;
    }

    /**
     * 担保下单（{@code POST /trade/orders}）。
     *
     * @param idempotencyKey 客户端幂等键（必填，≤64）
     * @param body           商品 / 数量 / 收货信息三项 / 可选备注
     * @param request        用于取身份与 traceId
     * @return 订单号 + 托管状态（{@code FROZEN}）
     */
    @PostMapping(path = "/trade/orders", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Envelope<OrderSubmitView> create(
            @RequestHeader(value = IDEMPOTENCY_KEY_HEADER, required = false) String idempotencyKey,
            @Valid @RequestBody OrderCreateBody body,
            HttpServletRequest request) {
        OrderActor actor = actor(request);
        OrderSubmitView view = orderCommandService.create(actor.userId(), idempotencyKey, body);
        return Envelope.ok(view, TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }

    /**
     * 模拟支付（{@code POST /trade/orders/{orderId}/pay}）：不要求幂等键，重复支付幂等成功。
     *
     * @param orderId 订单号（{@code O-<雪花 id>}）
     * @param request 用于取身份与 traceId
     * @return 支付结果（{@code status=PAID}、{@code simulated=true}、首次 {@code paidAt}）
     */
    @PostMapping(path = "/trade/orders/{orderId}/pay")
    public Envelope<PayView> pay(@PathVariable("orderId") String orderId, HttpServletRequest request) {
        OrderActor actor = actor(request);
        PayView view = orderCommandService.pay(orderId, actor);
        return Envelope.ok(view, TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }

    /**
     * 取消待支付订单（{@code POST /trade/orders/{orderId}/cancel}）。
     *
     * @param orderId        订单号
     * @param idempotencyKey 客户端幂等键（必填；作用域 orderId + cancel）
     * @param request        用于取身份与 traceId
     * @return 取消后的订单视图（{@code status=CLOSED}，不含库存字段）
     */
    @PostMapping(path = "/trade/orders/{orderId}/cancel")
    public Envelope<OrderView> cancel(
            @PathVariable("orderId") String orderId,
            @RequestHeader(value = IDEMPOTENCY_KEY_HEADER, required = false) String idempotencyKey,
            HttpServletRequest request) {
        OrderActor actor = actor(request);
        OrderView view = orderCommandService.cancel(orderId, actor, idempotencyKey);
        return Envelope.ok(view, TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }

    /**
     * 卖家发货（{@code POST /trade/orders/{orderId}/ship}）。
     *
     * @param orderId 订单号
     * @param body    物流信息（两个字段都可选）
     * @param request 用于取身份与 traceId
     * @return 发货结果（{@code status=SHIPPED}、{@code shippedAt}）
     */
    @PostMapping(path = "/trade/orders/{orderId}/ship", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Envelope<ShipView> ship(@PathVariable("orderId") String orderId,
                                   @Valid @RequestBody ShipBody body,
                                   HttpServletRequest request) {
        OrderActor actor = actor(request);
        ShipView view = orderCommandService.ship(orderId, actor, body);
        return Envelope.ok(view, TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }

    /**
     * 到货验收（{@code POST /trade/orders/{orderId}/accept}，任务 4.1/4.2）。
     *
     * <p><b>MFA 逐字判定（Ruling 2）</b>：验收是放款类敏感操作，{@code X-User-Mfa} 必须逐字
     * {@code "true"}。口径只有一处：{@link OrderActor#mfaGranted}——过滤器与 controller 兜底解析
     * 都调它，{@code "TRUE"} / {@code "1"} 一律不通过。</p>
     *
     * @param orderId        订单号
     * @param body           验收请求（{@code result} 三值 + 可选 note）
     * @param idempotencyKey 客户端幂等键（必填；作用域 orderId + accept）
     * @param request        用于取身份与 traceId
     * @return 验收结果（{@code status} + {@code action}）
     */
    @PostMapping(path = "/trade/orders/{orderId}/accept", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Envelope<AcceptResultView> accept(
            @PathVariable("orderId") String orderId,
            @Valid @RequestBody AcceptBody body,
            @RequestHeader(value = IDEMPOTENCY_KEY_HEADER, required = false) String idempotencyKey,
            HttpServletRequest request) {
        OrderActor actor = actor(request);
        AcceptResultView view = orderCommandService.accept(orderId, actor, body, idempotencyKey);
        return Envelope.ok(view, TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }

    /**
     * 交易互评（{@code POST /trade/orders/{orderId}/review}，任务 7.1）。
     *
     * <p>仅交易双方本人、仅 {@code COMPLETED} 订单、每方一次；状态 / 唯一键 / 评分区间与 CRED
     * 上报全部在 {@link ReviewCommandService}。评分越界由 Bean Validation 翻 {@code 400 + 1002}。</p>
     *
     * @param orderId        订单号
     * @param body           评分 / 评价内容 / 证据
     * @param idempotencyKey 客户端幂等键（必填；作用域 orderId + review）
     * @param request        用于取身份与 traceId
     * @return 互评结果（{@code reviewId = trev_ + 雪花 id}）
     */
    @PostMapping(path = "/trade/orders/{orderId}/review", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Envelope<TradeReviewResultView> review(
            @PathVariable("orderId") String orderId,
            @Valid @RequestBody TradeReviewBody body,
            @RequestHeader(value = IDEMPOTENCY_KEY_HEADER, required = false) String idempotencyKey,
            HttpServletRequest request) {
        OrderActor actor = actor(request);
        String reviewId = reviewCommandService.review(orderId, actor, body, idempotencyKey);
        return Envelope.ok(new TradeReviewResultView(reviewId),
                TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }

    /**
     * 取调用者身份：优先读过滤器写入的请求属性，缺失则从受信头兜底解析。
     *
     * <p><b>包内可见</b>：{@code OrderQueryController} 复用同一套解析（两处各写一遍会在
     * 「缺 X-User-Id 是 401 还是 403」上分叉）。</p>
     *
     * @param request 当前请求
     * @return 身份上下文（绝不返回 {@code null}）
     * @throws TradeBusinessException 缺 {@code X-User-Id} 或账号号非法 → {@code 401 + 2001}
     */
    static OrderActor actor(HttpServletRequest request) {
        Object attribute = request.getAttribute(OrderActor.REQUEST_ATTRIBUTE);
        if (attribute instanceof OrderActor actor) {
            return actor;
        }
        String rawId = request.getHeader(USER_ID_HEADER);
        if (rawId == null || rawId.isBlank()) {
            throw new TradeBusinessException(ErrorCode.UNAUTHORIZED, "缺少 X-User-Id 身份头（网关注入缺失即 fail-closed）");
        }
        long userId;
        try {
            userId = Long.parseLong(rawId.trim());
        } catch (NumberFormatException e) {
            throw new TradeBusinessException(ErrorCode.UNAUTHORIZED, "X-User-Id 不是合法账号号：" + rawId);
        }
        String role = request.getHeader(USER_ROLE_HEADER);
        boolean mfa = OrderActor.mfaGranted(request.getHeader(USER_MFA_HEADER));
        return new OrderActor(userId, role == null ? "" : role.trim(), mfa);
    }
}