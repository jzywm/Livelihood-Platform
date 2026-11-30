package com.msz.trade.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.PageResult;
import com.msz.common.web.TraceId;
import com.msz.trade.application.order.OrderActor;
import com.msz.trade.application.query.OrderQueryService;
import com.msz.trade.pojo.vo.OrderDetailResultView;
import com.msz.trade.pojo.vo.OrderEventsResultView;
import com.msz.trade.pojo.vo.OrderItemView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 订单查询接口（任务 6.1 ~ 6.3）：{@code GET /trade/orders}、{@code /{orderId}}、{@code /{orderId}/events}。
 *
 * <p><b>本类只做四件事</b>：取身份（复用 {@link OrderCommandController#actor} 的同一套解析）、
 * 把路径/查询参数交出去、把应用层结果包成 {@link Envelope}、由 {@code GlobalExceptionHandler}
 * 统一翻译错误码。角色分流、跨月合并、越权判定、事件状态派生全在
 * {@link OrderQueryService}——controller 里没有一条业务判断（07 号 G-14）。</p>
 *
 * <p><b>分页参数</b>：{@code page} 默认 1、{@code pageSize} 默认 20（openapi {@code Page} /
 * {@code PageSize}）；非数字会由统一错误出口翻 {@code 1002}，越界值由应用层按既有夹紧口径处理
 * （与 {@link PageResult} 一致，不另造 4xx）。</p>
 */
@RestController
public class OrderQueryController {

    /** 分页默认值（_common {@code ApiConventions}，与 openapi 逐字一致）。 */
    static final String DEFAULT_PAGE = "1";
    static final String DEFAULT_PAGE_SIZE = "20";

    private final OrderQueryService orderQueryService;

    /**
     * @param orderQueryService 三条只读用例（装配见 {@code config/TradeOrderConfiguration}）
     */
    public OrderQueryController(OrderQueryService orderQueryService) {
        this.orderQueryService = orderQueryService;
    }

    /**
     * 订单列表（{@code GET /trade/orders}）：买家/卖家按角色自动过滤，可按状态筛选、分页。
     *
     * @param status   状态筛（可选，9 值之一；非法 → {@code 400 + 1003}）
     * @param page     页码（默认 1）
     * @param pageSize 每页条数（默认 20，上限 100）
     * @param request  用于取身份与 traceId
     * @return 分页结果（{@code list/total/page/pageSize}）
     */
    @GetMapping(path = "/trade/orders")
    public Envelope<PageResult<OrderItemView>> list(
            @RequestParam(value = "status", required = false) String status,
            @RequestParam(value = "page", required = false, defaultValue = DEFAULT_PAGE) int page,
            @RequestParam(value = "pageSize", required = false, defaultValue = DEFAULT_PAGE_SIZE) int pageSize,
            HttpServletRequest request) {
        OrderActor actor = OrderCommandController.actor(request);
        PageResult<OrderItemView> pageResult = orderQueryService.list(actor, status, page, pageSize);
        return Envelope.ok(pageResult, TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }

    /**
     * 订单详情（{@code GET /trade/orders/{orderId}}）：{@code order + escrow + split} 聚合。
     *
     * <p>仅买家本人（他人含卖家 → {@code 403 + 2002}，响应不含商品名/金额）。</p>
     *
     * @param orderId 订单号
     * @param request 用于取身份与 traceId
     * @return 详情聚合
     */
    @GetMapping(path = "/trade/orders/{orderId}")
    public Envelope<OrderDetailResultView> detail(@PathVariable("orderId") String orderId,
                                                  HttpServletRequest request) {
        OrderActor actor = OrderCommandController.actor(request);
        OrderDetailResultView detail = orderQueryService.detail(orderId, actor);
        return Envelope.ok(detail, TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }

    /**
     * 订单时间轴（{@code GET /trade/orders/{orderId}/events}）：按 {@code occurredAt} 升序。
     *
     * <p>买家、卖家与 {@code REGULATOR} 可见；无事件回空数组（HTTP {@code 200}）。</p>
     *
     * @param orderId 订单号
     * @param request 用于取身份与 traceId
     * @return {@code {orderId, events}}
     */
    @GetMapping(path = "/trade/orders/{orderId}/events")
    public Envelope<OrderEventsResultView> events(@PathVariable("orderId") String orderId,
                                                  HttpServletRequest request) {
        OrderActor actor = OrderCommandController.actor(request);
        OrderEventsResultView events = orderQueryService.events(orderId, actor);
        return Envelope.ok(events, TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }
}