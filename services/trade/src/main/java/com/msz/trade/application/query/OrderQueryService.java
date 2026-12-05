package com.msz.trade.application.query;

import com.msz.common.api.ErrorCode;
import com.msz.common.api.PageResult;
import com.msz.trade.application.order.OrderAccess;
import com.msz.trade.application.order.OrderActor;
import com.msz.trade.application.order.OrderAmounts;
import com.msz.trade.application.order.OrderLocator;
import com.msz.trade.application.order.OrderMonthLocator;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.pojo.vo.EscrowInfoView;
import com.msz.trade.pojo.vo.OrderDetailResultView;
import com.msz.trade.pojo.vo.OrderEventView;
import com.msz.trade.pojo.vo.OrderEventsResultView;
import com.msz.trade.pojo.vo.OrderItemView;
import com.msz.trade.pojo.vo.OrderView;
import com.msz.trade.pojo.vo.SplitInfoView;
import com.msz.trade.repository.EscrowDao;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.OrderEventDao;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 交易查询面三条只读用例（任务 6.1 ~ 6.3 / spec「订单时间轴」「平台不留存资金」相关 Scenario）。
 *
 * <p><b>本类只做三件事</b>：按角色与状态查列表、聚合订单详情、派生时间轴。状态机、放款与
 * 越权规则不在这里重写——越权走 {@link OrderAccess}、月表定位走 {@link OrderLocator}、
 * 金额口径走 {@link OrderAmounts}，与写链路共用同一份实现。</p>
 *
 * <h2>关键口径</h2>
 * <ol>
 *   <li><b>列表按角色分流（Ruling 4）</b>：{@code CONSUMER} 按 {@code buyer_id}、
 *       {@code MERCHANT} 按 {@code seller_id}；其他角色（含 {@code REGULATOR}/{@code OPERATOR}）
 *       → {@code 403 + 2002}（本变更未定义监管列表口径，不能拿「没定义」当放行）。</li>
 *   <li><b>跨月合并（Ruling 5 / er.md §5.3）</b>：对现有月表逐月查，每表取 {@code offset+size} 条，
 *       内存按 {@code created_at DESC, order_id DESC} 归并后截取；{@code total} 为各月 count 之和。
 *       <b>不</b>用 UNION、不扫全表。</li>
 *   <li><b>status 筛（Ruling 6）</b>：只接受 er.md §6.1 的 9 个枚举值，非法值 → {@code 400 + 1003}
 *       （不静默忽略）；分页按 openapi 默认 {@code page≥1}、{@code 1≤pageSize≤100}，
 *       越界沿用 {@link PageResult} 的既有夹紧口径。</li>
 *   <li><b>详情仅买家本人（Ruling 4 / 任务 3.5 收尾）</b>：卖家也是 {@code 403 + 2002}；
 *       拒绝发生在组装视图之前，响应体只剩统一错误信封，不含商品名/金额。</li>
 *   <li><b>时间轴（Ruling 7）</b>：买家、卖家与 {@code REGULATOR} 可见；{@code status} 由
 *       {@code event_type} 确定性派生；空事件回空数组（HTTP 仍 {@code 200}）。</li>
 *   <li><b>详情金额（Ruling 8）</b>：{@code feeAmount = total_amount × fee_rate}
 *       （scale 2 HALF_UP）、{@code goodsAmount = total_amount − feeAmount}，{@code split.status}
 *       恒 {@code PENDING}；不返回平台余额/收款凭证字段。</li>
 * </ol>
 */
public class OrderQueryService {

    private static final Logger log = LoggerFactory.getLogger(OrderQueryService.class);

    /** 订单状态机 9 值（er.md §6.1 ENUM 逐字一致；查询筛参的合法集合）。 */
    public static final Set<String> ORDER_STATUSES = Set.of(
            "PENDING_PAYMENT", "PAID", "SHIPPED", "PENDING_ACCEPTANCE", "COMPLETED",
            "REFUNDING", "REFUNDED", "DISPUTING", "CLOSED");

    /** 事件编号对外前缀（openapi {@code OrderEvent.eventId} 示例 {@code evt_8f7e6d5c4b3a}）。 */
    public static final String EVENT_ID_PREFIX = "evt_";

    /** 托管单号对外前缀（er.md §5.4）。 */
    public static final String ESCROW_ID_PREFIX = "esc_";

    /** 列表角色：消费者 / 商户（六方角色词表，逐字一致）。 */
    public static final String ROLE_CONSUMER = "CONSUMER";
    public static final String ROLE_MERCHANT = "MERCHANT";

    /** 分页默认与上限（_common {@code ApiConventions}：page 从 1 起、pageSize 默认 20、上限 100）。 */
    static final int DEFAULT_PAGE = 1;
    static final int DEFAULT_PAGE_SIZE = 20;
    static final int MAX_PAGE_SIZE = 100;

    /** 归并排序：{@code created_at DESC, order_id DESC}（与单表 SQL 的 ORDER BY 同序）。 */
    private static final Comparator<OrderEntity> NEWEST_FIRST = Comparator
            .comparing(OrderEntity::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(Comparator.comparingLong(OrderEntity::getOrderId).reversed());

    private final OrderDao orderDao;
    private final EscrowDao escrowDao;
    private final OrderEventDao orderEventDao;
    private final OrderMonthLocator monthLocator;

    /**
     * @param orderDao      订单月表（逐月分页 + 计数）
     * @param escrowDao     托管月表（详情聚合，与订单同月表）
     * @param orderEventDao 时间轴（不分片，{@code occurred_at} 升序）
     * @param monthLocator  现有月表目录（跨月合并的月份清单）
     */
    public OrderQueryService(OrderDao orderDao,
                             EscrowDao escrowDao,
                             OrderEventDao orderEventDao,
                             OrderMonthLocator monthLocator) {
        this.orderDao = Objects.requireNonNull(orderDao, "orderDao");
        this.escrowDao = Objects.requireNonNull(escrowDao, "escrowDao");
        this.orderEventDao = Objects.requireNonNull(orderEventDao, "orderEventDao");
        this.monthLocator = Objects.requireNonNull(monthLocator, "monthLocator");
    }

    // ------------------------------------------------------------------
    // 6.1 订单列表
    // ------------------------------------------------------------------

    /**
     * 订单列表（{@code GET /trade/orders}）：按角色过滤 + 可选状态筛 + 分页，跨月内存归并。
     *
     * @param actor    调用者（角色决定看 {@code buyer_id} 还是 {@code seller_id}）
     * @param status   状态筛（可空；非空必须是 9 值之一，否则 {@code 1003}）
     * @param page     页码（从 1 起；越界夹紧）
     * @param pageSize 每页条数（1~100；越界夹紧）
     * @return 分页结果（{@code list} 按 {@code created_at DESC, order_id DESC}）
     * @throws TradeBusinessException 角色不在放行名单 → {@code 403 + 2002}；非法状态 → {@code 400 + 1003}
     */
    public PageResult<OrderItemView> list(OrderActor actor, String status, int page, int pageSize) {
        String role = actor == null || actor.role() == null ? "" : actor.role().trim();
        boolean buyerView;
        if (ROLE_CONSUMER.equals(role)) {
            buyerView = true;
        } else if (ROLE_MERCHANT.equals(role)) {
            buyerView = false;
        } else {
            throw new TradeBusinessException(ErrorCode.FORBIDDEN,
                    "订单列表只对买家（CONSUMER）与卖家（MERCHANT）开放，当前角色=" + role);
        }
        String statusFilter = normalizeStatus(status);
        int effectivePage = page < DEFAULT_PAGE ? DEFAULT_PAGE : page;
        int effectiveSize = pageSize < 1 ? DEFAULT_PAGE_SIZE : Math.min(pageSize, MAX_PAGE_SIZE);
        long offsetLong = (long) (effectivePage - 1) * effectiveSize;
        int offset = (int) Math.min(offsetLong, Integer.MAX_VALUE);
        int fetch = (int) Math.min((long) offset + effectiveSize, Integer.MAX_VALUE);

        List<OrderEntity> candidates = new ArrayList<>();
        long total = 0L;
        for (YearMonth month : monthLocator.orderMonths()) {
            // 传该月首日只为驱动月表改写（拦截器按 createdAt 的 UTC 月份路由），不进 WHERE
            LocalDateTime routing = month.atDay(1).atStartOfDay();
            if (buyerView) {
                candidates.addAll(orderDao.selectPageByBuyerAndStatus(
                        actor.userId(), statusFilter, routing, fetch, 0));
                total += orderDao.countByBuyerAndStatus(actor.userId(), statusFilter, routing);
            } else {
                candidates.addAll(orderDao.selectPageBySellerAndStatus(
                        actor.userId(), statusFilter, routing, fetch, 0));
                total += orderDao.countBySellerAndStatus(actor.userId(), statusFilter, routing);
            }
        }
        candidates.sort(NEWEST_FIRST);
        int from = Math.min(offset, candidates.size());
        int to = Math.min(from + effectiveSize, candidates.size());
        List<OrderItemView> items = new ArrayList<>(to - from);
        for (OrderEntity order : candidates.subList(from, to)) {
            items.add(toItemView(order, buyerView));
        }
        return new PageResult<>(List.copyOf(items), total, effectivePage, effectiveSize);
    }

    // ------------------------------------------------------------------
    // 6.2 订单详情
    // ------------------------------------------------------------------

    /**
     * 订单详情（{@code GET /trade/orders/{orderId}}）：{@code {order, escrow, split}} 三块聚合。
     *
     * <p><b>仅买家本人</b>（Ruling 4；卖家也 403）：非本人 → {@code 403 + 2002}，且在组装任何
     * 业务视图之前抛出，响应体不含商品名/金额。</p>
     *
     * @param apiOrderId 订单号
     * @param actor      调用者（仅买家本人）
     * @return 详情聚合
     * @throws TradeBusinessException 3006 订单不存在 / 403 越权
     */
    public OrderDetailResultView detail(String apiOrderId, OrderActor actor) {
        long orderId = OrderNumbers.parse(apiOrderId);
        OrderEntity order = OrderLocator.locate(orderDao, monthLocator, orderId);
        OrderAccess.requireBuyer(order, actor);
        EscrowEntity escrow = escrowDao.selectByOrderId(orderId, order.getBuyerId(), order.getCreatedAt());
        if (escrow == null) {
            // 1:1 是数据不变量（uk_order）；缺失属异常数据，不编造金额，只留 WARN 供核对
            log.warn("订单详情读不到托管行（1:1 不变量被破坏）orderId={}", apiOrderId);
        }
        return new OrderDetailResultView(toOrderView(order), toEscrowView(escrow), splitOf(order));
    }

    // ------------------------------------------------------------------
    // 6.3 订单时间轴
    // ------------------------------------------------------------------

    /**
     * 订单时间轴（{@code GET /trade/orders/{orderId}/events}）：按 {@code occurredAt} 升序。
     *
     * <p>买家、卖家与 {@code REGULATOR} 可见（Ruling 4）；其他账户 → {@code 403 + 2002}。
     * 无事件回 {@code events: []}（不是 404）。</p>
     *
     * @param apiOrderId 订单号
     * @param actor      调用者
     * @return 订单号 + 事件数组（升序，可空数组）
     * @throws TradeBusinessException 3006 订单不存在 / 403 越权
     */
    public OrderEventsResultView events(String apiOrderId, OrderActor actor) {
        long orderId = OrderNumbers.parse(apiOrderId);
        OrderEntity order = OrderLocator.locate(orderDao, monthLocator, orderId);
        OrderAccess.requireTimelineVisible(order, actor);
        List<OrderEventEntity> rows = orderEventDao.selectByOrderIdOrderByOccurredAt(orderId);
        List<OrderEventView> events = new ArrayList<>(rows.size());
        for (OrderEventEntity row : rows) {
            events.add(toEventView(row, orderId));
        }
        return new OrderEventsResultView(OrderNumbers.toApi(orderId), List.copyOf(events));
    }

    // ------------------------------------------------------------------
    // 视图组装
    // ------------------------------------------------------------------

    /** 列表行：{@code counterpartName} 按视角取对方脱敏名（买家看卖家、卖家看买家）。 */
    private static OrderItemView toItemView(OrderEntity order, boolean buyerView) {
        return new OrderItemView(
                OrderNumbers.toApi(order.getOrderId()),
                order.getItemName(),
                buyerView ? order.getSellerName() : order.getBuyerName(),
                order.getTotalAmount(),
                order.getStatus(),
                order.getCreatedAt());
    }

    /** 订单块与 {@code OrderView} / 契约 {@code OrderDetail} 同形（D3 不新建同形结构）。 */
    private static OrderView toOrderView(OrderEntity order) {
        return new OrderView(
                OrderNumbers.toApi(order.getOrderId()),
                order.getItemId(),
                order.getItemName(),
                order.getBuyerName(),
                order.getSellerName(),
                order.getReceiverName(),
                order.getReceiverPhone(),
                order.getReceiverAddress(),
                order.getQty(),
                order.getTotalAmount(),
                order.getFeeRate(),
                order.getStatus(),
                order.getCreatedAt(),
                order.getShippedAt(),
                order.getAcceptedAt(),
                // 配送单号只读回显（design D4）：未建配送单就是 null，绝不拿交易单号兜底
                order.getDeliveryOrderId());
    }

    /** 托管块：只输出契约声明的 4 个字段（不返回 {@code hash}，也不返回任何平台余额）。 */
    private static EscrowInfoView toEscrowView(EscrowEntity escrow) {
        if (escrow == null) {
            return null;
        }
        return new EscrowInfoView(
                ESCROW_ID_PREFIX + escrow.getEscrowId(),
                escrow.getStatus(),
                escrow.getAmount(),
                escrow.getChannelOrderNo());
    }

    /**
     * 分账块（Ruling 8 / D10 实现回注）：金额可算、执行不可，故 {@code status} 恒 {@code PENDING}、
     * {@code splitId} 不输出（权威在 SETTLE）。
     *
     * <p>费率取<b>订单行</b>的 {@code fee_rate}（下单时冻结的费率），不取当前配置——否则费率调整后
     * 历史订单的展示金额会跟着变，与当时的放款金额对不上。</p>
     */
    private static SplitInfoView splitOf(OrderEntity order) {
        BigDecimal total = order.getTotalAmount();
        BigDecimal rate = order.getFeeRate();
        if (rate == null) {
            log.warn("订单缺少 fee_rate（数据异常），分账金额按 0 服务费回退展示 orderId={}",
                    OrderNumbers.toApi(order.getOrderId()));
            rate = BigDecimal.ZERO;
        }
        BigDecimal feeAmount = OrderAmounts.feeAmount(total, rate);
        BigDecimal goodsAmount = OrderAmounts.goodsAmount(total, feeAmount);
        return new SplitInfoView(goodsAmount, feeAmount, "PENDING");
    }

    /** 时间轴元素：{@code status} 由 {@code event_type} 确定性派生（Ruling 7 的 7 条映射）。 */
    private static OrderEventView toEventView(OrderEventEntity event, long orderId) {
        return new OrderEventView(
                EVENT_ID_PREFIX + event.getEventId(),
                OrderNumbers.toApi(orderId),
                statusAfter(event.getEventType()),
                event.getActorRole(),
                event.getOccurredAt(),
                event.getNote());
    }

    /**
     * 事件类型 → 事件后状态（Ruling 7 / design D2 的确定性派生表）。
     *
     * <p>表外的类型（本服务目前不写入）返回 {@code null}：不猜状态、不把未知事件伪装成某个合法态。</p>
     */
    static String statusAfter(String eventType) {
        if (eventType == null) {
            return null;
        }
        return switch (eventType) {
            case "CREATED" -> "PENDING_PAYMENT";
            case "PAID" -> "PAID";
            case "CANCELLED" -> "CLOSED";
            case "SHIPPED" -> "SHIPPED";
            case "ACCEPTED" -> "COMPLETED";
            case "REJECTED" -> "REFUNDING";
            case "REVIEWED" -> "COMPLETED";
            default -> null;
        };
    }

    /** 状态筛参校验：空白视为不筛；非 9 值之一 → {@code 400 + 1003}（不静默忽略）。 */
    static String normalizeStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String status = raw.trim();
        if (!ORDER_STATUSES.contains(status)) {
            throw new TradeBusinessException(ErrorCode.PARAM_RANGE,
                    "status 枚举非法：" + status + "（允许 " + ORDER_STATUSES + "）");
        }
        return status;
    }
}