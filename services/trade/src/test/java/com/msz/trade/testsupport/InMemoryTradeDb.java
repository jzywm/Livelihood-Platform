package com.msz.trade.testsupport;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.trade.application.order.OrderMonthLocator;
import com.msz.trade.config.TradeShardingConfiguration;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.pojo.entity.TradeReviewEntity;
import com.msz.trade.repository.EscrowDao;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.OrderEventDao;
import com.msz.trade.repository.TradeDaoSupport;
import com.msz.trade.repository.TradeReviewDao;
import java.sql.SQLIntegrityConstraintViolationException;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.apache.ibatis.exceptions.PersistenceException;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 订单写链路的内存库替身（任务 3.1 ~ 3.5 的单测基座）。
 *
 * <p><b>它替身了什么</b>：{@code order} / {@code escrow} / {@code order_event} 三张表的行，
 * 以及三个 DAO 的全部方法；<b>不</b>连库（内部 SqlSessionFactory 指向不可达地址，只用于满足
 * {@code *Dao} 构造器的非空校验——被覆盖的方法从不 openSession）。</p>
 *
 * <p><b>原子性怎么模拟</b>：所有状态变更方法都是 {@code synchronized}——替身内部用锁模拟「DB 单行
 * 条件更新的原子性」，<b>生产代码里没有任何 synchronized</b>（Ruling 4：靠
 * {@code WHERE status = 期望旧值} 的条件更新，而不是 JVM 锁）。因此本替身能抓住
 * 「先读判断后无条件写」的实现错误：两个并发线程只有先进入临界区的那一个能把状态从 A 改到 B，
 * 另一个影响 0 行。</p>
 *
 * <p><b>引用语义</b>：替身保存并返回同一实体引用（非生产语义），便于用例直接断言；跨线程可见性由
 * {@code synchronized} 保证。</p>
 *
 * <p>同时实现 {@link OrderMonthLocator}：默认只报当月（2026-11，与 V1 唯一的物理月表一致），
 * 需要跨月用例时用构造器指定多个月份。</p>
 */
public final class InMemoryTradeDb implements OrderMonthLocator {

    /** 订单/托管 DAO 的构造器需要一个非空工厂；不可达地址保证「漏写覆盖」会立刻在用例里炸出来。 */
    private static final SqlSessionFactory UNUSED_FACTORY = unusedFactory();

    private final Map<Long, OrderEntity> orders = new LinkedHashMap<>();

    private final Map<Long, EscrowEntity> escrows = new LinkedHashMap<>();

    private final List<OrderEventEntity> events = new ArrayList<>();

    /** {@code trade_review} 行（7.1 / 7.2 的内存投影；不分片）。 */
    private final List<TradeReviewEntity> reviews = new ArrayList<>();

    /** {@code uk_idem(buyer_id, idem_key)} 的内存投影。 */
    private final Set<String> idemKeys = new HashSet<>();

    private final List<YearMonth> months;

    /** 模拟「取消事务中托管更新失败」：置 true 后下一笔取消整笔回滚（订单状态不变）。 */
    private boolean failEscrowUpdate;

    /** 模拟「订单落库失败」：置 true 后下一次插入订单抛异常（P-47 留痕用例）。 */
    private boolean failInsert;

    /** 默认当月月表（与 V1 唯一物理月表 2026-11 对齐）。 */
    public InMemoryTradeDb() {
        this(YearMonth.of(2026, 11));
    }

    /**
     * @param months 月表目录（定位订单时逐月试查的顺序）
     */
    public InMemoryTradeDb(YearMonth... months) {
        this.months = List.of(months.length == 0 ? new YearMonth[]{YearMonth.of(2026, 11)} : months);
    }

    @Override
    public List<YearMonth> orderMonths() {
        return months;
    }

    // ------------------------------------------------------------------
    // 表操作（全部 synchronized：模拟 DB 行级条件更新的原子性）
    // ------------------------------------------------------------------

    /** 订单 + 托管 + 首条事件；{@code uk_idem} 命中抛 {@link PersistenceException}（含 1062 cause）。 */
    public synchronized int insertWithEscrowAndEvent(OrderEntity order, EscrowEntity escrow,
                                                     OrderEventEntity event) {
        if (failInsert) {
            failInsert = false;
            throw new IllegalStateException("模拟订单落库失败（测试替身）");
        }
        String idem = order.getBuyerId() + ":" + order.getIdemKey();
        if (order.getIdemKey() != null && idemKeys.contains(idem)) {
            throw duplicateKey("uk_idem");
        }
        if (orders.containsKey(order.getOrderId()) || escrows.containsKey(escrow.getOrderId())) {
            throw duplicateKey("PRIMARY");
        }
        idemKeys.add(idem);
        orders.put(order.getOrderId(), order);
        escrows.put(escrow.getOrderId(), escrow);
        events.add(event);
        return 1;
    }

    /** 直接种一张订单 + 托管（不经过下单用例；用于「已 SHIPPED 再支付」等前置状态）。 */
    public synchronized void seed(OrderEntity order, EscrowEntity escrow) {
        orders.put(order.getOrderId(), order);
        if (escrow != null) {
            escrows.put(escrow.getOrderId(), escrow);
        }
        if (order.getIdemKey() != null) {
            idemKeys.add(order.getBuyerId() + ":" + order.getIdemKey());
        }
    }

    public synchronized OrderEntity selectOrder(long orderId) {
        return orders.get(orderId);
    }

    public synchronized EscrowEntity selectEscrow(long orderId) {
        return escrows.get(orderId);
    }

    public synchronized List<OrderEventEntity> eventsOf(long orderId) {
        List<OrderEventEntity> result = new ArrayList<>();
        for (OrderEventEntity event : events) {
            if (event.getOrderId() == orderId) {
                result.add(event);
            }
        }
        return result;
    }

    public synchronized int orderCount() {
        return orders.size();
    }

    /** 清空三张表（HTTP 用例在同一个 Spring 上下文里复用替身 Bean 时逐用例重置）。 */
    public synchronized void reset() {
        orders.clear();
        escrows.clear();
        events.clear();
        reviews.clear();
        idemKeys.clear();
        failEscrowUpdate = false;
    }

    /** 当前唯一/首张订单的 ID（用例不关心具体雪花值时用）；无订单返回 -1。 */
    public synchronized long selectAnyOrderId() {
        return orders.isEmpty() ? -1L : orders.keySet().iterator().next();
    }

    public synchronized int escrowCount() {
        return escrows.size();
    }

    public synchronized int updateOrderStatus(long orderId, String expectedStatus, String targetStatus) {
        OrderEntity order = orders.get(orderId);
        if (order == null || !expectedStatus.equals(order.getStatus())) {
            return 0;
        }
        order.setStatus(targetStatus);
        return 1;
    }

    public synchronized int updateOrderStatusWithShippedAt(long orderId, String expectedStatus,
                                                           String targetStatus, LocalDateTime shippedAt) {
        OrderEntity order = orders.get(orderId);
        if (order == null || !expectedStatus.equals(order.getStatus())) {
            return 0;
        }
        order.setStatus(targetStatus);
        order.setShippedAt(shippedAt);
        return 1;
    }

    public synchronized int updateEscrowStatus(long orderId, String expectedStatus, String targetStatus) {
        EscrowEntity escrow = escrows.get(orderId);
        if (escrow == null || !expectedStatus.equals(escrow.getStatus())) {
            return 0;
        }
        escrow.setStatus(targetStatus);
        return 1;
    }

    public synchronized void appendEvent(OrderEventEntity event) {
        events.add(event);
    }

    /** 让下一笔取消的托管更新失败（模拟 DB 故障，验证订单 CLOSED 一起回滚）。 */
    public synchronized void failNextEscrowUpdate() {
        this.failEscrowUpdate = true;
    }

    /** 让下一笔订单落库失败（模拟 DB 故障，验证 P-47「凭证已核销、不可回滚」留痕）。 */
    public synchronized void failNextInsert() {
        this.failInsert = true;
    }

    /**
     * 写回配送单号（与生产 SQL 同义的条件更新）：{@code delivery_order_id IS NULL} 才写，
     * 已有值返回 0（同一订单不写第二个单号，design D4 / spec 硬约束）。
     */
    public synchronized int updateDeliveryOrderId(long orderId, String deliveryOrderId) {
        OrderEntity order = orders.get(orderId);
        if (order == null || order.getDeliveryOrderId() != null) {
            return 0;
        }
        order.setDeliveryOrderId(deliveryOrderId);
        return 1;
    }

    /** 状态 + 事件（同一「事务」：0 行时两者都不落）。 */
    public synchronized int updateOrderStatusWithEvent(long orderId, String expectedStatus,
                                                       String targetStatus, OrderEventEntity event) {
        OrderEntity order = orders.get(orderId);
        if (order == null || !expectedStatus.equals(order.getStatus())) {
            return 0;
        }
        order.setStatus(targetStatus);
        events.add(event);
        return 1;
    }

    /** 状态 + shipped_at + 事件（同一「事务」）。 */
    public synchronized int updateOrderStatusWithShippedAtAndEvent(long orderId, String expectedStatus,
                                                                   String targetStatus, LocalDateTime shippedAt,
                                                                   OrderEventEntity event) {
        OrderEntity order = orders.get(orderId);
        if (order == null || !expectedStatus.equals(order.getStatus())) {
            return 0;
        }
        order.setStatus(targetStatus);
        order.setShippedAt(shippedAt);
        events.add(event);
        return 1;
    }

    /**
     * 取消事务：订单 CLOSED + 托管 REFUNDED + CANCELLED 事件；托管失败时抛异常且
     * <b>订单状态回滚</b>（模拟同一 SqlSession 未提交）。
     */
    public synchronized int cancelTransaction(long orderId, String expectedStatus, String targetStatus,
                                              OrderEventEntity event) {
        OrderEntity order = orders.get(orderId);
        if (order == null || !expectedStatus.equals(order.getStatus())) {
            return 0;
        }
        EscrowEntity escrow = escrows.get(orderId);
        if (failEscrowUpdate || escrow == null || !"FROZEN".equals(escrow.getStatus())) {
            failEscrowUpdate = false;
            throw new IllegalStateException("escrow update missed → transaction rollback (test double)");
        }
        order.setStatus(targetStatus);
        escrow.setStatus("REFUNDED");
        events.add(event);
        return 1;
    }

    public synchronized OrderEventEntity firstEvent(long orderId, String eventType) {
        for (OrderEventEntity event : events) {
            if (event.getOrderId() == orderId && eventType.equals(event.getEventType())) {
                return event;
            }
        }
        return null;
    }

    // ------------------------------------------------------------------
    // 7.1 / 7.2 互评表
    // ------------------------------------------------------------------

    /**
     * 互评落库：命中 {@code uk_order_reviewer(order_id, reviewer_id)} → 与生产同形的
     * {@link PersistenceException}（cause 为唯一键冲突），由互评用例翻 3007。
     */
    public synchronized int insertReview(TradeReviewEntity review) {
        for (TradeReviewEntity existing : reviews) {
            if (existing.getOrderId() == review.getOrderId()
                    && existing.getReviewerId() == review.getReviewerId()) {
                throw duplicateKey("uk_order_reviewer");
            }
        }
        reviews.add(review);
        return 1;
    }

    /** 商品维度单页（时间倒序，与生产 SQL 同序）。 */
    public synchronized List<TradeReviewEntity> reviewsOfItem(String itemId, int limit, int offset) {
        List<TradeReviewEntity> rows = new ArrayList<>();
        for (TradeReviewEntity review : reviews) {
            if (itemId.equals(review.getItemId())) {
                rows.add(review);
            }
        }
        rows.sort(java.util.Comparator
                .comparing(TradeReviewEntity::getCreatedAt)
                .thenComparingLong(TradeReviewEntity::getReviewId)
                .reversed());
        return slice(rows, limit, offset);
    }

    /** 商品维度总数。 */
    public synchronized long countReviewsOfItem(String itemId) {
        long count = 0;
        for (TradeReviewEntity review : reviews) {
            if (itemId.equals(review.getItemId())) {
                count++;
            }
        }
        return count;
    }

    /** 商品维度好评数（{@code rating >= 4}）。 */
    public synchronized long countPositiveReviewsOfItem(String itemId) {
        long count = 0;
        for (TradeReviewEntity review : reviews) {
            if (itemId.equals(review.getItemId()) && review.getRating() >= 4) {
                count++;
            }
        }
        return count;
    }

    public synchronized int reviewCount() {
        return reviews.size();
    }

    /** 按「买家 + 幂等键」点查（8.2 幂等前置判定）。 */
    public synchronized OrderEntity selectByBuyerAndIdemKey(long buyerId, String idemKey) {
        for (OrderEntity order : orders.values()) {
            if (order.getBuyerId() == buyerId && idemKey != null && idemKey.equals(order.getIdemKey())) {
                return order;
            }
        }
        return null;
    }

    /**
     * 验收「事务」：可选的 {@code SHIPPED → PENDING_ACCEPTANCE} 第一跳 + 第二跳 + 可选托管更新 + 事件。
     *
     * <p>失败时（托管缺失/非 FROZEN）恢复订单状态与 {@code accepted_at}，模拟同一 SqlSession 未提交。</p>
     */
    public synchronized int acceptTransaction(long orderId, boolean fromShipped, String targetStatus,
                                              String escrowTargetStatus, LocalDateTime acceptedAt,
                                              OrderEventEntity event) {
        OrderEntity order = orders.get(orderId);
        if (order == null) {
            return 0;
        }
        String statusBefore = order.getStatus();
        LocalDateTime acceptedBefore = order.getAcceptedAt();
        try {
            if (fromShipped) {
                if (!"SHIPPED".equals(order.getStatus())) {
                    return 0;
                }
                order.setStatus("PENDING_ACCEPTANCE");
            }
            if (!"PENDING_ACCEPTANCE".equals(order.getStatus())) {
                return 0;
            }
            order.setStatus(targetStatus);
            order.setAcceptedAt(acceptedAt);
            if (escrowTargetStatus != null) {
                EscrowEntity escrow = escrows.get(orderId);
                if (escrow == null || !"FROZEN".equals(escrow.getStatus())) {
                    throw new IllegalStateException("escrow update missed → transaction rollback (test double)");
                }
                escrow.setStatus(escrowTargetStatus);
            }
            events.add(event);
            return 1;
        } catch (RuntimeException e) {
            order.setStatus(statusBefore);
            order.setAcceptedAt(acceptedBefore);
            throw e;
        }
    }

    // ------------------------------------------------------------------
    // 查询面：单月分页 / 计数（月表由 routing 的月份模拟）
    // ------------------------------------------------------------------

    /** 订单是否落在 {@code routing} 指代的月份（生产由月表路由保证，替身按 createdAt 月份模拟）。 */
    private static boolean inMonth(OrderEntity order, LocalDateTime routing) {
        return routing != null
                && order.getCreatedAt() != null
                && YearMonth.from(order.getCreatedAt()).equals(YearMonth.from(routing));
    }

    /** 与生产 SQL 同序：{@code created_at DESC, order_id DESC}。 */
    private static int newestFirst(OrderEntity left, OrderEntity right) {
        int byTime = right.getCreatedAt().compareTo(left.getCreatedAt());
        return byTime != 0 ? byTime : Long.compare(right.getOrderId(), left.getOrderId());
    }

    private static <T> List<T> slice(List<T> rows, int limit, int offset) {
        int from = Math.min(offset, rows.size());
        int to = Math.min(from + limit, rows.size());
        return new ArrayList<>(rows.subList(from, to));
    }

    /** 单月买家页（{@code status} 可空）。 */
    public synchronized List<OrderEntity> pageByBuyer(long buyerId, String status,
                                                      LocalDateTime routing, int limit, int offset) {
        List<OrderEntity> rows = new ArrayList<>();
        for (OrderEntity order : orders.values()) {
            if (order.getBuyerId() != buyerId || !inMonth(order, routing)) {
                continue;
            }
            if (status != null && !status.equals(order.getStatus())) {
                continue;
            }
            rows.add(order);
        }
        rows.sort(InMemoryTradeDb::newestFirst);
        return slice(rows, limit, offset);
    }

    /** 单月买家总数（{@code status} 可空）。 */
    public synchronized long countByBuyer(long buyerId, String status, LocalDateTime routing) {
        long count = 0;
        for (OrderEntity order : orders.values()) {
            if (order.getBuyerId() == buyerId && inMonth(order, routing)
                    && (status == null || status.equals(order.getStatus()))) {
                count++;
            }
        }
        return count;
    }

    /** 单月卖家页（{@code status} 可空）。 */
    public synchronized List<OrderEntity> pageBySeller(long sellerId, String status,
                                                       LocalDateTime routing, int limit, int offset) {
        List<OrderEntity> rows = new ArrayList<>();
        for (OrderEntity order : orders.values()) {
            if (order.getSellerId() != sellerId || !inMonth(order, routing)) {
                continue;
            }
            if (status != null && !status.equals(order.getStatus())) {
                continue;
            }
            rows.add(order);
        }
        rows.sort(InMemoryTradeDb::newestFirst);
        return slice(rows, limit, offset);
    }

    /** 单月卖家总数（{@code status} 可空）。 */
    public synchronized long countBySeller(long sellerId, String status, LocalDateTime routing) {
        long count = 0;
        for (OrderEntity order : orders.values()) {
            if (order.getSellerId() == sellerId && inMonth(order, routing)
                    && (status == null || status.equals(order.getStatus()))) {
                count++;
            }
        }
        return count;
    }

    // ------------------------------------------------------------------
    // 5.2 / 5.3 履约时效扫描（生产是单月表条件查询 + LIMIT，这里同义模拟）
    // ------------------------------------------------------------------

    /**
     * 超时未支付候选（与生产 SQL 同义）：{@code status='PENDING_PAYMENT'} 且
     * {@code created_at <= deadline}，按 {@code created_at} 升序取前 {@code limit} 行。
     *
     * <p>「刚创建的订单不被扫出来」由 {@code createdAt <= deadline} 这一条决定——替身不另做时间判断，
     * 保证用例验证的是生产同形的条件。</p>
     */
    public synchronized List<OrderEntity> expiredPendingPayment(LocalDateTime routing, LocalDateTime deadline,
                                                                int limit) {
        List<OrderEntity> rows = new ArrayList<>();
        for (OrderEntity order : orders.values()) {
            if (!inMonth(order, routing) || !"PENDING_PAYMENT".equals(order.getStatus())) {
                continue;
            }
            if (deadline == null || order.getCreatedAt() == null
                    || order.getCreatedAt().isAfter(deadline)) {
                continue;
            }
            rows.add(order);
        }
        rows.sort(java.util.Comparator
                .comparing(OrderEntity::getCreatedAt)
                .thenComparingLong(OrderEntity::getOrderId));
        return slice(rows, limit, 0);
    }

    /**
     * 待验收超期候选（与生产 SQL 同义）：{@code status='PENDING_ACCEPTANCE'} 且
     * {@code COALESCE(shipped_at, created_at) <= deadline}，按 {@code created_at} 升序取前
     * {@code limit} 行。
     */
    public synchronized List<OrderEntity> expiredPendingAcceptance(LocalDateTime routing, LocalDateTime deadline,
                                                                   int limit) {
        List<OrderEntity> rows = new ArrayList<>();
        for (OrderEntity order : orders.values()) {
            if (!inMonth(order, routing) || !"PENDING_ACCEPTANCE".equals(order.getStatus())) {
                continue;
            }
            if (deadline == null || order.getCreatedAt() == null) {
                continue;
            }
            LocalDateTime entered = order.getShippedAt() != null ? order.getShippedAt() : order.getCreatedAt();
            if (entered.isAfter(deadline)) {
                continue;
            }
            rows.add(order);
        }
        rows.sort(java.util.Comparator
                .comparing(OrderEntity::getCreatedAt)
                .thenComparingLong(OrderEntity::getOrderId));
        return slice(rows, limit, 0);
    }

    // ------------------------------------------------------------------
    // DAO 替身
    // ------------------------------------------------------------------

    /** {@code OrderDao} 替身：全部方法转到本内存表（不 openSession）。 */
    public OrderDao orderDao() {
        return new OrderDao(UNUSED_FACTORY) {
            @Override
            public int insertWithEscrowAndEvent(OrderEntity order, EscrowEntity escrow,
                                                OrderEventEntity event) {
                return InMemoryTradeDb.this.insertWithEscrowAndEvent(order, escrow, event);
            }

            @Override
            public OrderEntity selectByOrderIdOnly(long orderId, LocalDateTime createdAt) {
                return selectOrder(orderId);
            }

            @Override
            public int updateStatus(long orderId, String expectedStatus, String targetStatus,
                                    LocalDateTime createdAt) {
                return updateOrderStatus(orderId, expectedStatus, targetStatus);
            }

            @Override
            public int updateStatusWithEvent(long orderId, String expectedStatus, String targetStatus,
                                             LocalDateTime createdAt, OrderEventEntity event) {
                return updateOrderStatusWithEvent(orderId, expectedStatus, targetStatus, event);
            }

            @Override
            public int updateStatusWithShippedAtAndEvent(long orderId, String expectedStatus,
                                                         String targetStatus, LocalDateTime shippedAt,
                                                         LocalDateTime createdAt, OrderEventEntity event) {
                return updateOrderStatusWithShippedAtAndEvent(
                        orderId, expectedStatus, targetStatus, shippedAt, event);
            }

            @Override
            public int updateStatusWithEscrowAndEvent(long orderId, String expectedStatus, String targetStatus,
                                                      long buyerId, LocalDateTime createdAt,
                                                      OrderEventEntity event) {
                return cancelTransaction(orderId, expectedStatus, targetStatus, event);
            }

            @Override
            public int updateStatusWithShippedAt(long orderId, String expectedStatus, String targetStatus,
                                                 LocalDateTime shippedAt, LocalDateTime createdAt) {
                return updateOrderStatusWithShippedAt(orderId, expectedStatus, targetStatus, shippedAt);
            }

            @Override
            public int acceptWithEvent(long orderId, boolean fromShipped, String targetStatus,
                                       String escrowTargetStatus, long buyerId, LocalDateTime createdAt,
                                       LocalDateTime acceptedAt, OrderEventEntity event) {
                return InMemoryTradeDb.this.acceptTransaction(
                        orderId, fromShipped, targetStatus, escrowTargetStatus, acceptedAt, event);
            }

            @Override
            public OrderEntity selectByOrderId(long orderId, long buyerId, LocalDateTime createdAt) {
                OrderEntity order = selectOrder(orderId);
                return order != null && order.getBuyerId() == buyerId ? order : null;
            }

            @Override
            public List<OrderEntity> selectPageByBuyerAndStatus(long buyerId, String status,
                                                                LocalDateTime createdAt, int limit, int offset) {
                return pageByBuyer(buyerId, status, createdAt, limit, offset);
            }

            @Override
            public long countByBuyerAndStatus(long buyerId, String status, LocalDateTime createdAt) {
                return InMemoryTradeDb.this.countByBuyer(buyerId, status, createdAt);
            }

            @Override
            public List<OrderEntity> selectPageBySellerAndStatus(long sellerId, String status,
                                                                 LocalDateTime createdAt, int limit, int offset) {
                return pageBySeller(sellerId, status, createdAt, limit, offset);
            }

            @Override
            public long countBySellerAndStatus(long sellerId, String status, LocalDateTime createdAt) {
                return InMemoryTradeDb.this.countBySeller(sellerId, status, createdAt);
            }

            @Override
            public OrderEntity selectByBuyerAndIdemKey(long buyerId, String idemKey, LocalDateTime createdAt) {
                return InMemoryTradeDb.this.selectByBuyerAndIdemKey(buyerId, idemKey);
            }

            @Override
            public int updateDeliveryOrderId(long orderId, String deliveryOrderId, LocalDateTime createdAt) {
                return InMemoryTradeDb.this.updateDeliveryOrderId(orderId, deliveryOrderId);
            }

            @Override
            public List<OrderEntity> selectExpiredPendingPayment(LocalDateTime createdAt, LocalDateTime deadline,
                                                                 int limit) {
                return expiredPendingPayment(createdAt, deadline, limit);
            }

            @Override
            public List<OrderEntity> selectExpiredPendingAcceptance(LocalDateTime createdAt,
                                                                    LocalDateTime deadline, int limit) {
                return expiredPendingAcceptance(createdAt, deadline, limit);
            }
        };
    }

    /** {@code EscrowDao} 替身。 */
    public EscrowDao escrowDao() {
        return new EscrowDao(UNUSED_FACTORY) {
            @Override
            public int updateStatusByOrderId(long orderId, String expectedStatus, String targetStatus,
                                             long buyerId, LocalDateTime createdAt) {
                return updateEscrowStatus(orderId, expectedStatus, targetStatus);
            }

            @Override
            public EscrowEntity selectByOrderId(long orderId, long buyerId, LocalDateTime createdAt) {
                return selectEscrow(orderId);
            }
        };
    }

    /** {@code OrderEventDao} 替身。 */
    public OrderEventDao orderEventDao() {
        return new OrderEventDao(UNUSED_FACTORY) {
            @Override
            public int insert(OrderEventEntity event) {
                appendEvent(event);
                return 1;
            }

            @Override
            public OrderEventEntity selectFirstByOrderIdAndEventType(long orderId, String eventType) {
                return firstEvent(orderId, eventType);
            }

            @Override
            public List<OrderEventEntity> selectByOrderIdOrderByOccurredAt(long orderId) {
                List<OrderEventEntity> result = eventsOf(orderId);
                result.sort(java.util.Comparator
                        .comparing(OrderEventEntity::getOccurredAt)
                        .thenComparingLong(OrderEventEntity::getEventId));
                return result;
            }
        };
    }

    /** 唯一键冲突：与生产一致的 {@link PersistenceException}（cause 为 1062 语义）。 */
    public static PersistenceException duplicateKey(String keyName) {
        return new PersistenceException(new SQLIntegrityConstraintViolationException(
                "Duplicate entry for key '" + keyName + "'"));
    }

    private static SqlSessionFactory unusedFactory() {
        TradeShardingConfiguration configuration = new TradeShardingConfiguration();
        MonthlyShardingInterceptor orderInterceptor = configuration.orderMonthlyShardingInterceptor();
        MonthlyShardingInterceptor escrowInterceptor = configuration.escrowMonthlyShardingInterceptor();
        return new TradeDaoSupport(orderInterceptor, escrowInterceptor)
                .factory(new DriverManagerDataSource("jdbc:mysql://127.0.0.1:1/trade_it", "root", ""));
    }

    /** {@code TradeReviewDao} 替身（7.1 / 7.2）：全部方法走本内存表，不 openSession。 */
    public TradeReviewDao tradeReviewDao() {
        return new TradeReviewDao(UNUSED_FACTORY) {
            @Override
            public int insert(TradeReviewEntity review) {
                return InMemoryTradeDb.this.insertReview(review);
            }

            @Override
            public TradeReviewEntity selectByOrderIdAndReviewer(long orderId, long reviewerId) {
                for (TradeReviewEntity review : reviews) {
                    if (review.getOrderId() == orderId && review.getReviewerId() == reviewerId) {
                        return review;
                    }
                }
                return null;
            }

            @Override
            public long countByOrderIdAndReviewer(long orderId, long reviewerId) {
                return selectByOrderIdAndReviewer(orderId, reviewerId) == null ? 0L : 1L;
            }

            @Override
            public List<TradeReviewEntity> selectPageByOrderId(long orderId, int limit, int offset) {
                List<TradeReviewEntity> rows = new ArrayList<>();
                for (TradeReviewEntity review : reviews) {
                    if (review.getOrderId() == orderId) {
                        rows.add(review);
                    }
                }
                rows.sort(java.util.Comparator
                        .comparing(TradeReviewEntity::getCreatedAt)
                        .thenComparingLong(TradeReviewEntity::getReviewId)
                        .reversed());
                return slice(rows, limit, offset);
            }

            @Override
            public long countByOrderId(long orderId) {
                long count = 0;
                for (TradeReviewEntity review : reviews) {
                    if (review.getOrderId() == orderId) {
                        count++;
                    }
                }
                return count;
            }

            @Override
            public List<TradeReviewEntity> selectPageByItemId(String itemId, int limit, int offset) {
                return reviewsOfItem(itemId, limit, offset);
            }

            @Override
            public long countByItemId(String itemId) {
                return countReviewsOfItem(itemId);
            }

            @Override
            public long countPositiveByItemId(String itemId) {
                return countPositiveReviewsOfItem(itemId);
            }
        };
    }
}