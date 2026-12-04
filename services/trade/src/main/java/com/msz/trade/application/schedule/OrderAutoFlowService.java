package com.msz.trade.application.schedule;

import com.msz.common.idgen.IdGenerator;
import com.msz.trade.application.order.OrderAmounts;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.order.OrderMonthLocator;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.application.order.StockBackfillOutlet;
import com.msz.trade.application.port.SplitCommand;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.repository.OrderDao;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 履约时效自动流转（任务 5.2 / 5.3 / 5.4；spec「履约时效自动流转」）。
 *
 * <p><b>两条自动动作</b>：</p>
 * <ol>
 *   <li><b>超时关单</b>：{@code PENDING_PAYMENT} 且 {@code created_at <= now - 15m} →
 *       条件更新为 {@code CLOSED} + 托管 {@code FROZEN → REFUNDED}（与取消路径同口径）+
 *       一条系统事件（{@code CANCELLED} / {@code OPERATOR}）+
 *       经唯一出口 {@link StockBackfillOutlet#backfillOnce} 触发一次回补（{@code TIMEOUT_CLOSE}）；</li>
 *   <li><b>超期自动确认</b>：{@code PENDING_ACCEPTANCE} 且「进入待验收的时刻」{@code <= now - 48h} →
 *       条件更新为 {@code COMPLETED} + 托管 {@code FROZEN → RELEASED} + 一条系统事件
 *       （{@code ACCEPTED} / {@code OPERATOR}）+ 触发 {@link SplitPort}。</li>
 * </ol>
 *
 * <h2>为什么不会误伤、也不会重复（任务 5.4）</h2>
 * <ul>
 *   <li><b>阈值由 SQL 判</b>：扫描 SQL 自带 {@code status = ? AND <时间列> <= 截止时刻}，
 *       刚创建 / 刚进入待验收的订单根本不会被扫出来；</li>
 *   <li><b>推进一律条件更新</b>：沿用既有口径 {@code WHERE order_id = ? AND status = 期望旧值}
 *       （{@link OrderDao#updateStatusWithEvent} / {@link OrderDao#acceptWithEvent}），
 *       <b>影响 0 行即跳过</b>——事件、托管、出口调用都不发生。两个实例同时扫到同一订单时，
 *       后一个的条件更新必然是 0 行，该订单只产生一条系统事件、状态只推进一次；</li>
 *   <li><b>事件与状态同事务</b>：复用既有 DAO 的「状态 + 事件（+ 托管）一次提交」，
 *       不会出现「状态变了时间轴缺事件」，也不会出现「订单已关/已完成、钱还冻着」——
 *       关单走 {@link OrderDao#updateStatusWithEscrowAndEvent}（托管 {@code REFUNDED}），
 *       自动确认走 {@link OrderDao#acceptWithEvent}（托管 {@code RELEASED}）。</li>
 * </ul>
 *
 * <h2>「进入待验收的时刻」为什么取 COALESCE(shipped_at, created_at)</h2>
 * <p>{@code order} 表没有「进入待验收」的时间列（加列不在本组写域：{@code db/migration/**} 已冻结），
 * 而 48h 验收期在业务上就是「发货/到货之后」起算。故取 {@code shipped_at}（发货时刻，也是本期
 * 进入待验收的唯一来源）并以 {@code created_at} 兜底：<b>刚发货的订单绝不会被算成超期</b>
 * （{@code shipped_at = now} 时 {@code COALESCE} 就是 {@code now}）。代价是跨月表的
 * {@code COALESCE} 用不上 {@code created_at} 上的索引，靠 {@code idx_status_created(status, created_at)}
 * 的 status 前缀把候选行收窄，单轮再 {@code LIMIT} 截断——扫描量可控。</p>
 *
 * <h2>事件口径（与前端「系统动作」徽标对齐）</h2>
 * <p>系统动作的 {@code actorRole} 一律 {@code OPERATOR}、{@code actor_id = null}
 * （er.md §3 / openapi {@code ActorRole}），事件类型沿用既有两值：关单写 {@code CANCELLED}
 * （确定性派生「事件后状态 = CLOSED」）、自动确认写 {@code ACCEPTED}（派生 {@code COMPLETED}）。
 * 前端按「{@code actorRole = OPERATOR} + 事件后状态」渲染「系统动作」徽标与 15 分钟 / 48 小时原因，
 * 因此<b>不新增</b>事件类型、不新增角色词。{@code note} 写明真实阈值（openapi {@code note}
 * {@code maxLength: 200}）。</p>
 *
 * <h2>本类不做的事</h2>
 * <p>不含 {@code @Scheduled}、不碰租约表（分别在 {@code infrastructure/schedule/OrderAutoFlowScheduler}
 * 与 {@code repository/ScheduledTaskLeaseDao}）：本类只回答「给定 now，该推进哪些订单」，
 * 因此可以用内存库替身逐条验证边界，不需要数据库。</p>
 */
public class OrderAutoFlowService {

    /** 系统动作的事件类型：关单沿用 {@code CANCELLED}（状态派生 CLOSED，design D2）。 */
    public static final String EVENT_AUTO_CLOSE = OrderCommandService.EVENT_CANCELLED;

    /** 系统动作的事件类型：自动确认沿用 {@code ACCEPTED}（状态派生 COMPLETED，design D2）。 */
    public static final String EVENT_AUTO_CONFIRM = OrderCommandService.EVENT_ACCEPTED;

    /** 系统动作的操作者角色（ACC 六方角色词表的 {@code OPERATOR}，openapi {@code ActorRole}）。 */
    public static final String ROLE_OPERATOR = "OPERATOR";

    /** 托管返还态（er.md §6.2 三值之一；取消与超时关单同口径，钱回到买家）。 */
    public static final String ESCROW_REFUNDED = "REFUNDED";

    /** 事件备注上限：openapi {@code OrderEvent.note} 的 {@code maxLength: 200}（比列宽 255 更严）。 */
    static final int MAX_EVENT_NOTE_LENGTH = 200;

    /** 号段业务标签（与 {@code OrderCommandService.BIZ_TAG_EVENT} 同值：事件号同一号段池）。 */
    static final String BIZ_TAG_EVENT = "event";

    private static final Logger log = LoggerFactory.getLogger(OrderAutoFlowService.class);

    private final OrderDao orderDao;
    private final OrderMonthLocator monthLocator;
    private final SplitPort splitPort;
    private final StockBackfillOutlet stockBackfillOutlet;
    private final IdGenerator idGenerator;
    private final OrderAutoFlowPolicy policy;

    /**
     * @param orderDao           订单写 DAO（条件更新 + 同事务事件 / 托管）
     * @param monthLocator       现有月表目录（扫描按「现有月表逐月、禁用 UNION」的口径，er.md §5.3）
     * @param splitPort          分账出口（验收放款路径，best-effort；桩实现只记「未执行」）
     * @param stockBackfillOutlet 库存回补唯一出口（同一订单只触发一次，任务 6.1）
     * @param idGenerator        雪花号源（系统事件号）
     * @param policy             时间阈值与单轮扫描量（默认 15 分钟 / 48 小时 / 100 行）
     */
    public OrderAutoFlowService(OrderDao orderDao,
                                OrderMonthLocator monthLocator,
                                SplitPort splitPort,
                                StockBackfillOutlet stockBackfillOutlet,
                                IdGenerator idGenerator,
                                OrderAutoFlowPolicy policy) {
        this.orderDao = Objects.requireNonNull(orderDao, "orderDao");
        this.monthLocator = Objects.requireNonNull(monthLocator, "monthLocator");
        this.splitPort = Objects.requireNonNull(splitPort, "splitPort");
        this.stockBackfillOutlet = Objects.requireNonNull(stockBackfillOutlet, "stockBackfillOutlet");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
        this.policy = Objects.requireNonNull(policy, "policy");
    }

    /**
     * 跑一轮扫描（不含租约：谁调用谁负责互斥，见 {@link TaskLease}）。
     *
     * <p>按现有月表逐月扫描，每张表两个方向各至多 {@link OrderAutoFlowPolicy#batchSize()} 行
     * （{@code ORDER BY created_at ASC LIMIT ?}，先处理最老的、避免饿死）。单行失败不影响其余行：
     * 该行记 ERROR 后继续，下一轮会再扫到它（状态没变 = 仍满足扫描条件）。</p>
     *
     * @param now 本轮「现在」（UTC 墙钟、毫秒精度；由调度方给，便于用例注入确定时刻）
     * @return 本轮真正推进成功的行数统计
     */
    public AutoFlowReport runOnce(LocalDateTime now) {
        Objects.requireNonNull(now, "now");
        LocalDateTime payDeadline = policy.payDeadline(now);
        LocalDateTime acceptanceDeadline = policy.acceptanceDeadline(now);
        int closed = 0;
        int confirmed = 0;
        for (YearMonth month : monthLocator.orderMonths()) {
            LocalDateTime routing = month.atDay(1).atStartOfDay();
            for (OrderEntity order : orderDao.selectExpiredPendingPayment(routing, payDeadline,
                    policy.batchSize())) {
                if (closeExpired(order, now)) {
                    closed++;
                }
            }
            for (OrderEntity order : orderDao.selectExpiredPendingAcceptance(routing, acceptanceDeadline,
                    policy.batchSize())) {
                if (confirmExpired(order, now)) {
                    confirmed++;
                }
            }
        }
        if (closed > 0 || confirmed > 0) {
            log.info("履约时效自动流转完成 closed={} confirmed={} payDeadline={} acceptanceDeadline={}",
                    closed, confirmed, payDeadline, acceptanceDeadline);
        }
        return new AutoFlowReport(closed, confirmed);
    }

    // ------------------------------------------------------------------
    // 5.2 超时关单
    // ------------------------------------------------------------------

    /**
     * 把一条超时未支付订单条件更新为 {@code CLOSED}、托管 {@code FROZEN → REFUNDED}，
     * 并写系统事件、触发一次回补出口。
     *
     * <p><b>托管必须一起释放</b>（父裁决 a）：担保下单时托管已置 {@code FROZEN}，订单被超时关单后
     * 若托管仍冻结，账上会留一条永远不解的冻结，与取消路径（{@code OrderCommandService#cancel} 的
     * {@code FROZEN → REFUNDED}）自相矛盾。故本动作直接复用取消事务
     * {@link OrderDao#updateStatusWithEscrowAndEvent}：订单 {@code CLOSED}、托管 {@code REFUNDED}、
     * {@code CANCELLED} 事件在<b>同一个 SqlSession</b> 里提交；托管 0 行（缺失/已被改走）时整笔回滚
     * ——绝不允许「订单已关、钱还冻着」。</p>
     *
     * @param order 扫描命中的订单行（{@code status} 必为 {@code PENDING_PAYMENT}）
     * @param now   本轮「现在」
     * @return {@code true} = 本次推进成功；{@code false} = 已被他人推进或推进失败（跳过）
     */
    private boolean closeExpired(OrderEntity order, LocalDateTime now) {
        long orderId = order.getOrderId();
        OrderEventEntity event = systemEvent(orderId, EVENT_AUTO_CLOSE, closeNote(), now);
        int rows;
        try {
            // 订单 CLOSED + 托管 REFUNDED + 事件同一事务；托管 0 行则整笔回滚（不会只关单不释钱）
            rows = orderDao.updateStatusWithEscrowAndEvent(orderId,
                    OrderCommandService.STATUS_PENDING_PAYMENT, OrderCommandService.STATUS_CLOSED,
                    order.getBuyerId(), order.getCreatedAt(), event);
        } catch (RuntimeException e) {
            log.error("超时关单未能落库（订单与托管状态已回滚，下一轮重试）orderId={} cause={}",
                    OrderNumbers.toApi(orderId), e.toString());
            return false;
        }
        if (rows == 0) {
            // 另一实例/用户动作已把状态改走：条件更新 0 行即放弃（父裁决 G5 同口径）
            log.info("超时关单跳过：状态已被其他动作推进 orderId={}", OrderNumbers.toApi(orderId));
            return false;
        }
        // 回补只经单一出口，同一订单只触发一次（任务 6.1）；出口异常由 outlet 吞掉，不影响关单结果
        stockBackfillOutlet.backfillOnce(orderId, StockBackfillOutlet.TRIGGER_TIMEOUT_CLOSE);
        log.info("超时关单成功 orderId={} buyerId={} status={} escrowStatus={} actorRole={} 阈值={}分钟",
                OrderNumbers.toApi(orderId), order.getBuyerId(), OrderCommandService.STATUS_CLOSED,
                ESCROW_REFUNDED, ROLE_OPERATOR, policy.payTimeout().toMinutes());
        return true;
    }

    // ------------------------------------------------------------------
    // 5.3 验收超期自动确认（放款）
    // ------------------------------------------------------------------

    /**
     * 把一条超期未验收订单条件更新为 {@code COMPLETED}、托管 {@code FROZEN → RELEASED}、
     * 写系统事件并触发分账出口。
     *
     * <p><b>复用验收事务</b>（{@link OrderDao#acceptWithEvent}）：订单 {@code PENDING_ACCEPTANCE →
     * COMPLETED} 的条件更新、托管释放、{@code accepted_at} 与事件都在<b>同一个 SqlSession</b> 里，
     * 托管 0 行（已被改走/缺失）时整笔回滚——绝不允许「订单已完成、钱还冻着」。
     * 与人工验收的唯一差别是 {@code actorRole = OPERATOR} 与 {@code note}（系统原因），
     * 因此前端时间轴能把它渲染成「系统自动确认」。</p>
     *
     * @param order 扫描命中的订单行（{@code status} 必为 {@code PENDING_ACCEPTANCE}）
     * @param now   本轮「现在」（同时作为 {@code order.accepted_at}：系统动作也是一次验收动作）
     * @return {@code true} = 本次推进成功；{@code false} = 已被他人推进或推进失败（跳过）
     */
    private boolean confirmExpired(OrderEntity order, LocalDateTime now) {
        long orderId = order.getOrderId();
        OrderEventEntity event = systemEvent(orderId, EVENT_AUTO_CONFIRM, confirmNote(), now);
        int rows;
        try {
            rows = orderDao.acceptWithEvent(orderId, false, OrderCommandService.STATUS_COMPLETED,
                    OrderCommandService.ESCROW_RELEASED, order.getBuyerId(), order.getCreatedAt(), now, event);
        } catch (RuntimeException e) {
            log.error("自动确认未能落库（订单与托管状态已回滚，下一轮重试）orderId={} cause={}",
                    OrderNumbers.toApi(orderId), e.toString());
            return false;
        }
        if (rows == 0) {
            log.info("自动确认跳过：状态已被其他动作推进 orderId={}", OrderNumbers.toApi(orderId));
            return false;
        }
        executeSplit(order);
        log.info("验收超期自动确认成功 orderId={} buyerId={} status={} escrowStatus={} actorRole={} 阈值={}小时",
                OrderNumbers.toApi(orderId), order.getBuyerId(), OrderCommandService.STATUS_COMPLETED,
                OrderCommandService.ESCROW_RELEASED, ROLE_OPERATOR, policy.acceptanceTimeout().toHours());
        return true;
    }

    /**
     * 自动确认后的分账出口（与人工验收同一调用方式，design D10 / Ruling 3）：best-effort。
     *
     * <p>订单已完成、托管已释放，钱已经放出去；分账记录失败不能把交易打回验收前，故只记 WARN
     * （固定含「分账未执行」，与 {@code OrderCommandService} 的可辨识文本一致）。金额口径复用
     * {@link OrderAmounts}（费率取订单行冻结的 {@code fee_rate}，不用当前配置，避免历史订单漂移）。</p>
     */
    private void executeSplit(OrderEntity order) {
        String orderNo = OrderNumbers.toApi(order.getOrderId());
        BigDecimal feeAmount = OrderAmounts.feeAmount(order.getTotalAmount(), order.getFeeRate());
        BigDecimal goodsAmount = OrderAmounts.goodsAmount(order.getTotalAmount(), feeAmount);
        try {
            splitPort.execute(new SplitCommand(orderNo, goodsAmount, feeAmount));
        } catch (RuntimeException e) {
            log.warn("分账未执行（端口异常，已降级、不阻断自动确认）orderId={} goodsAmount={} feeAmount={} cause={}",
                    orderNo, goodsAmount.toPlainString(), feeAmount.toPlainString(), e.toString());
        }
    }

    // ------------------------------------------------------------------
    // 共用：系统事件与备注
    // ------------------------------------------------------------------

    /** 系统事件行（{@code actorRole = OPERATOR}、{@code actorId = null}，er.md §3 口径）。 */
    private OrderEventEntity systemEvent(long orderId, String eventType, String note, LocalDateTime at) {
        OrderEventEntity event = new OrderEventEntity();
        event.setEventId(idGenerator.nextId(BIZ_TAG_EVENT));
        event.setOrderId(orderId);
        event.setEventType(eventType);
        event.setActorRole(ROLE_OPERATOR);
        event.setActorId(null);
        event.setNote(note);
        event.setOccurredAt(at);
        event.setCreatedAt(at);
        return event;
    }

    /** 超时关单的事件原因（写明真实阈值，前端有 note 时以它为准）。 */
    String closeNote() {
        return truncate("超时未支付，系统自动关闭（阈值 " + thresholdText(policy.payTimeout()) + "）");
    }

    /** 自动确认的事件原因（写明真实阈值与「放款」动作）。 */
    String confirmNote() {
        return truncate("超期未验收，系统自动确认收货并放款给卖方（阈值 "
                + thresholdText(policy.acceptanceTimeout()) + "）");
    }

    /**
     * 阈值文案（<b>自适应单位，绝不出现 0</b>）：{@code < 1 分钟 → N 秒}、
     * {@code < 1 小时 → N 分钟}、{@code 其余 → N 小时}，一律向下取整到该档单位。
     *
     * <p><b>为什么不能直接 {@code toMinutes()} / {@code toHours()}</b>：联调与演示会把阈值调到秒级
     * （{@code TRADE_PAY_TIMEOUT=45s}），{@code 45s.toMinutes() == 0}，note 会落成
     * 「阈值 0 分钟」——时间轴对用户可见，这句错话比不写还糟（真机联调已复现）。
     * 故按阶梯选单位：45 秒 → 「45 秒」、90 秒 → 「1 分钟」（不跨档降级，90 秒仍按分钟档取整）、
     * 15 分钟 → 「15 分钟」、48 小时 → 「48 小时」。</p>
     *
     * <p>只影响文案，<b>不碰</b>阈值判定（判定用的是 {@link OrderAutoFlowPolicy#payDeadline} 的精确时刻）。</p>
     *
     * @param threshold 阈值（理论上恒为正：{@link OrderAutoFlowPolicy} 已把 0/负值回落 spec 缺省）
     * @return 文案片段（如 {@code "45 秒"} / {@code "15 分钟"}）
     */
    static String thresholdText(java.time.Duration threshold) {
        if (threshold == null || threshold.isNegative() || threshold.isZero()) {
            // 不可达（policy 归一化过）；兜底给「0 秒」而不是抛异常：文案生成不该让扫描失败
            return "0 秒";
        }
        long seconds = threshold.getSeconds();
        if (seconds < 60) {
            return seconds + " 秒";
        }
        if (seconds < 3_600) {
            return threshold.toMinutes() + " 分钟";
        }
        return threshold.toHours() + " 小时";
    }

    /** 按 openapi {@code OrderEvent.note} 的 {@code maxLength: 200} 截断（不静默写超长值导致 500）。 */
    private static String truncate(String note) {
        return note.length() > MAX_EVENT_NOTE_LENGTH ? note.substring(0, MAX_EVENT_NOTE_LENGTH) : note;
    }

    /** 当前生效的策略（只读视图，供装配校验与用例断言）。 */
    public OrderAutoFlowPolicy policy() {
        return policy;
    }

    /** UTC 墙钟、毫秒精度（与 {@code DATETIME(3)} 对齐，和 {@code OrderCommandService} 同口径）。 */
    static LocalDateTime utcNow() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }
}