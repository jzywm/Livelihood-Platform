package com.msz.trade.repository;

import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code order} 域 DAO：包装手工装配的 {@link SqlSessionFactory}，持有会话边界，并在<b>月表入口</b>
 * 做分片键校验（父 agent Ruling 3 方案 a）。
 *
 * <p><b>会话口径</b>：写方法一方法一 session，执行后 {@code commit}；读方法用完即关（不提交）。
 * 与 cred / profile 的 {@code XxxDao} 同构；跨表写（订单 + 托管）由后续下单用例在同一 session 内
 * 组合（routing 键相同，禁止跨月表写）。</p>
 *
 * <p><b>1003 口径</b>：所有方法先经 {@link ShardingKeySupport#requireCreatedAt} 校验
 * {@code createdAt}，缺失即抛 {@link com.msz.trade.domain.support.TradeBusinessException}（1003），
 * <b>校验在 {@code openSession()} 之前</b>，因此既不会触发拦截器的 {@code IllegalStateException}，
 * 也不可能写库/读库。</p>
 *
 * <p><b>非 final</b>：与 CRED / PROFILE 的 {@code XxxDao} 一致，便于测试替身继承（接口形态会违反
 * G-07「repository/ 下接口名以 Mapper 结尾」）。</p>
 */
public class OrderDao {

    private final SqlSessionFactory sessionFactory;

    public OrderDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 订单落库（按 {@code createdAt} 的 UTC 月份路由到 {@code order_YYYYMM}）。
     *
     * <p>{@code uk_idem} 命中 → {@code org.apache.ibatis.exceptions.PersistenceException}（cause 为 MySQL
     * 唯一键冲突；下单用例翻 3008，design D4）；
     * {@code createdAt} 缺失 → 1003（不落库）。</p>
     */
    public int insert(OrderEntity order) {
        Objects.requireNonNull(order, "order");
        ShardingKeySupport.requireCreatedAt("order", order.getCreatedAt());
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(OrderMapper.class).insert(order);
            session.commit();
            return rows;
        }
    }

    /** 订单详情点查（{@code buyer_id} 下推做分片剪枝 + 越权校验；{@code createdAt} 只用于路由）。 */
    public OrderEntity selectByOrderId(long orderId, long buyerId, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class).selectByOrderId(orderId, buyerId, createdAt);
        }
    }

    /** 买家订单单页（单月表；跨月归并由用例逐月调用本方法后合并）。 */
    public List<OrderEntity> selectPageByBuyer(long buyerId, LocalDateTime createdAt, int limit, int offset) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class).selectPageByBuyer(buyerId, createdAt, limit, offset);
        }
    }

    /** 买家订单单表总数（跨月 total 由用例逐月相加）。 */
    public long countByBuyer(long buyerId, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class).countByBuyer(buyerId, createdAt);
        }
    }

    /**
     * 「订单 + 托管 + 首条时间轴事件」<b>同会话一次提交</b>（任务 3.1 的「下单即托管 + 写首条事件」）。
     *
     * <p><b>为什么合成一个方法</b>：三个 DAO 各自 openSession 会产生三个事务，
     * 任何一步失败都会留下「有订单没托管」或「状态变了没时间轴」的半成品；本方法把三行放进
     * 同一个 {@link SqlSession}，{@code uk_idem} 命中时整批回滚。三行必须落同一个月表
     * （{@code createdAt} 同值，调用方保证）。</p>
     *
     * @param order  订单行
     * @param escrow 托管行（1:1）
     * @param event  首条事件（{@code CREATED}）
     * @return 订单行影响行数（1）
     * @throws org.apache.ibatis.exceptions.PersistenceException 唯一键冲突 / 库错误（未提交即回滚）
     */
    public int insertWithEscrowAndEvent(OrderEntity order, EscrowEntity escrow, OrderEventEntity event) {
        Objects.requireNonNull(order, "order");
        Objects.requireNonNull(escrow, "escrow");
        Objects.requireNonNull(event, "event");
        ShardingKeySupport.requireCreatedAt("order", order.getCreatedAt());
        ShardingKeySupport.requireCreatedAt("escrow", escrow.getCreatedAt());
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(OrderMapper.class).insert(order);
            session.getMapper(EscrowMapper.class).insert(escrow);
            session.getMapper(OrderEventMapper.class).insert(event);
            session.commit();
            return rows;
        }
    }

    /**
     * 条件更新订单状态 + 写时间轴事件，<b>同一 SqlSession 一次提交</b>（父验收 GAP4）。
     *
     * <p><b>为什么合并</b>：状态变更与「谁在什么时候做了什么」必须同生共死——先改状态再写事件时，
     * 事件写失败会留下「状态变了但时间轴缺失」；反过来先写事件再改状态，0 行时会多出假事件。
     * 本方法：0 行即返回（会话关闭、不提交，事件不落）；1 行则事件与状态一起提交。</p>
     *
     * @param orderId        订单 ID
     * @param expectedStatus 期望旧状态
     * @param targetStatus   目标状态
     * @param createdAt      订单真实 {@code created_at}（决定月表）
     * @param event          要写入的时间轴事件（{@code eventId}/{@code occurredAt} 由调用方给）
     * @return 订单影响行数（0 = 状态不允许，无任何写入）
     */
    public int updateStatusWithEvent(long orderId, String expectedStatus, String targetStatus,
                                     LocalDateTime createdAt, OrderEventEntity event) {
        Objects.requireNonNull(event, "event");
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(OrderMapper.class)
                    .updateStatus(orderId, expectedStatus, targetStatus, createdAt);
            if (rows == 0) {
                return 0;
            }
            session.getMapper(OrderEventMapper.class).insert(event);
            session.commit();
            return rows;
        }
    }

    /**
     * 条件更新订单状态 + 发货时刻 + 写时间轴事件，<b>同一 SqlSession 一次提交</b>（父验收 GAP4）。
     *
     * @param orderId        订单 ID
     * @param expectedStatus 期望旧状态（{@code PAID}）
     * @param targetStatus   目标状态（{@code SHIPPED}）
     * @param shippedAt      发货时刻（与状态同一条 UPDATE 写入）
     * @param createdAt      订单真实 {@code created_at}（决定月表）
     * @param event          {@code SHIPPED} 事件
     * @return 订单影响行数（0 = 非已付款，无任何写入）
     */
    public int updateStatusWithShippedAtAndEvent(long orderId, String expectedStatus, String targetStatus,
                                                 LocalDateTime shippedAt, LocalDateTime createdAt,
                                                 OrderEventEntity event) {
        Objects.requireNonNull(event, "event");
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(OrderMapper.class)
                    .updateStatusWithShippedAt(orderId, expectedStatus, targetStatus, shippedAt, createdAt);
            if (rows == 0) {
                return 0;
            }
            session.getMapper(OrderEventMapper.class).insert(event);
            session.commit();
            return rows;
        }
    }

    /**
     * 取消事务：订单 {@code PENDING_PAYMENT → CLOSED} + 托管 {@code FROZEN → REFUNDED} + 写
     * {@code CANCELLED} 事件，<b>三者同一 SqlSession 一次提交</b>（父验收 GAP4）。
     *
     * <p><b>失败语义</b>：订单 0 行 → 直接返回 0（未提交，托管与事件都不动，调用方翻 3007）；
     * 托管 0 行（托管缺失/状态已被改走）→ 抛 {@link IllegalStateException}，会话不提交，
     * <b>订单的 CLOSED 一起回滚</b>——绝不允许「订单已关、钱还冻着」的脏态。</p>
     *
     * @param orderId        订单 ID
     * @param expectedStatus 期望旧状态（{@code PENDING_PAYMENT}）
     * @param targetStatus   目标状态（{@code CLOSED}）
     * @param buyerId        分片键（托管 {@code buyer_id}，冗余自订单）
     * @param createdAt      订单真实 {@code created_at}（决定月表；托管同月表）
     * @param event          {@code CANCELLED} 事件
     * @return 订单影响行数（0 = 状态不允许，无任何写入）
     * @throws IllegalStateException 托管释放未命中（事务回滚，订单保持原状态）
     */
    public int updateStatusWithEscrowAndEvent(long orderId, String expectedStatus, String targetStatus,
                                              long buyerId, LocalDateTime createdAt, OrderEventEntity event) {
        Objects.requireNonNull(event, "event");
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        ShardingKeySupport.requireCreatedAt("escrow", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(OrderMapper.class)
                    .updateStatus(orderId, expectedStatus, targetStatus, createdAt);
            if (rows == 0) {
                return 0;
            }
            int escrowRows = session.getMapper(EscrowMapper.class)
                    .updateStatusByOrderId(orderId, "FROZEN", "REFUNDED", buyerId, createdAt);
            if (escrowRows == 0) {
                // 不 commit：订单的 CLOSED 随会话关闭一起回滚，避免「订单已关、托管未释放」
                throw new IllegalStateException("取消时托管释放未命中（订单状态已回滚）：orderId=" + orderId);
            }
            session.getMapper(OrderEventMapper.class).insert(event);
            session.commit();
            return rows;
        }
    }

    /** 按订单号点查（不带买家条件，月表定位用；命中后由调用方按订单行做越权判定）。 */
    public OrderEntity selectByOrderIdOnly(long orderId, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class).selectByOrderIdOnly(orderId, createdAt);
        }
    }

    /**
     * 条件更新订单状态（{@code WHERE order_id = ? AND status = <期望旧值>}）。
     *
     * @return 影响行数；0 = 状态不允许（调用方翻 3007）
     */
    public int updateStatus(long orderId, String expectedStatus, String targetStatus, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(OrderMapper.class)
                    .updateStatus(orderId, expectedStatus, targetStatus, createdAt);
            session.commit();
            return rows;
        }
    }

    /**
     * 条件更新订单状态 + 发货时刻（{@code PAID → SHIPPED}）。
     *
     * @return 影响行数；0 = 非已付款（调用方翻 3007）
     */
    public int updateStatusWithShippedAt(long orderId, String expectedStatus, String targetStatus,
                                         LocalDateTime shippedAt, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(OrderMapper.class)
                    .updateStatusWithShippedAt(orderId, expectedStatus, targetStatus, shippedAt, createdAt);
            session.commit();
            return rows;
        }
    }

    // ------------------------------------------------------------------
    // 4.1 / 4.2 验收事务（同会话两跳 + 托管 + 事件）
    // ------------------------------------------------------------------

    /**
     * 验收事务：可选的 {@code SHIPPED → PENDING_ACCEPTANCE} 第一跳 + {@code PENDING_ACCEPTANCE →
     * targetStatus} 第二跳 + 可选托管更新 + 一条时间轴事件，<b>同一个 SqlSession 一次提交</b>。
     *
     * <p><b>两跳口径（Ruling 1）</b>：DELIVERY 到货回调缺失，故 {@code SHIPPED} 也受理验收；但
     * <b>不得</b>从 {@code SHIPPED} 直接跳到 {@code COMPLETED/REFUNDING}——先条件更新
     * {@code SHIPPED → PENDING_ACCEPTANCE}（0 行即返回 0，会话不提交、什么都不写），再条件更新
     * {@code PENDING_ACCEPTANCE → targetStatus}。状态链上每一跳都真实发生。</p>
     *
     * <p><b>托管（Ruling 3）</b>：只有 {@code ACCEPTED} 传 {@code escrowTargetStatus=RELEASED}；
     * 拒绝验收传 {@code null}，<b>托管保持 FROZEN 不动</b>。托管 0 行（托管缺失/已被改走）→ 抛
     * {@link IllegalStateException}，会话不提交，<b>订单状态一起回滚</b>——绝不允许「订单已完成、
     * 钱还冻着」的脏态。</p>
     *
     * @param orderId            订单 ID
     * @param fromShipped        {@code true} = 当前状态是 {@code SHIPPED}，需先走第一跳
     * @param targetStatus       第二跳目标状态（{@code COMPLETED} / {@code REFUNDING}）
     * @param escrowTargetStatus 托管目标状态（{@code RELEASED}）；{@code null} = 不动托管
     * @param buyerId            分片键（托管 {@code buyer_id}，冗余自订单）
     * @param createdAt          订单真实 {@code created_at}（决定月表；托管同月表）
     * @param acceptedAt         验收动作时刻（写入 {@code order.accepted_at}）
     * @param event              要写入的时间轴事件（{@code ACCEPTED} / {@code REJECTED} 各一条）
     * @return 第二跳影响行数（0 = 状态不允许，无任何写入）
     * @throws IllegalStateException 托管更新未命中（事务回滚，订单保持原状态）
     */
    public int acceptWithEvent(long orderId, boolean fromShipped, String targetStatus,
                               String escrowTargetStatus, long buyerId, LocalDateTime createdAt,
                               LocalDateTime acceptedAt, OrderEventEntity event) {
        Objects.requireNonNull(event, "event");
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        ShardingKeySupport.requireCreatedAt("escrow", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            if (fromShipped) {
                // 第一跳 0 行 = 状态已不是 SHIPPED（并发/重复验收）→ 返回 0，调用方翻 3007
                int hop = session.getMapper(OrderMapper.class)
                        .updateStatus(orderId, "SHIPPED", "PENDING_ACCEPTANCE", createdAt);
                if (hop == 0) {
                    return 0;
                }
            }
            int rows = session.getMapper(OrderMapper.class)
                    .updateStatusWithAcceptedAt(orderId, buyerId, "PENDING_ACCEPTANCE", targetStatus, acceptedAt,
                            createdAt);
            if (rows == 0) {
                // 不 commit：第一跳（若有）随会话关闭一起回滚，不留下「待验收」的中间态
                return 0;
            }
            if (escrowTargetStatus != null) {
                int escrowRows = session.getMapper(EscrowMapper.class)
                        .updateStatusByOrderId(orderId, "FROZEN", escrowTargetStatus, buyerId, createdAt);
                if (escrowRows == 0) {
                    throw new IllegalStateException("验收放款时托管释放未命中（订单状态已回滚）：orderId=" + orderId);
                }
            }
            session.getMapper(OrderEventMapper.class).insert(event);
            session.commit();
            return rows;
        }
    }

    // ------------------------------------------------------------------
    // 6.1 查询面（逐月查 + 应用层归并，禁止 UNION）
    // ------------------------------------------------------------------

    /** 买家订单单月页（{@code status} 为 {@code null} 表示不筛状态）。 */
    public List<OrderEntity> selectPageByBuyerAndStatus(long buyerId, String status,
                                                        LocalDateTime createdAt, int limit, int offset) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class)
                    .selectPageByBuyerAndStatus(buyerId, status, createdAt, limit, offset);
        }
    }

    /** 买家订单单月总数（{@code status} 可空）。 */
    public long countByBuyerAndStatus(long buyerId, String status, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class).countByBuyerAndStatus(buyerId, status, createdAt);
        }
    }

    /** 卖家订单单月页（{@code status} 为 {@code null} 表示不筛状态；跨月由应用层逐月调用后归并）。 */
    public List<OrderEntity> selectPageBySellerAndStatus(long sellerId, String status,
                                                         LocalDateTime createdAt, int limit, int offset) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class)
                    .selectPageBySellerAndStatus(sellerId, status, createdAt, limit, offset);
        }
    }

    /** 卖家订单单月总数（{@code status} 可空）。 */
    public long countBySellerAndStatus(long sellerId, String status, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class).countBySellerAndStatus(sellerId, status, createdAt);
        }
    }

    /**
     * 按「买家 + 幂等键」点查单月表（任务 8.2 的幂等前置判定）。
     *
     * <p>只在下单请求<b>携带秒杀凭证</b>时调用；{@code createdAt} 只参与月表路由、不进 WHERE。
     * 任一月命中即代表同键订单已存在，调用方必须返回 {@code 409 + 3008} 且<b>不得</b>再核销凭证
     * （见 {@code OrderCommandService#requireNoExistingIdemOrder}）。</p>
     */
    public OrderEntity selectByBuyerAndIdemKey(long buyerId, String idemKey, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class).selectByBuyerAndIdemKey(buyerId, idemKey, createdAt);
        }
    }

    /**
     * 写回配送单号（design D4 / 口径 C-20）：<b>独立于下单事务</b>的一次条件更新。
     *
     * <p><b>为什么单独一个方法、且带条件</b>：建单调用发生在下单事务提交之后（同
     * {@code ProfileEventPort} 的旁路口径），配送故障不能回滚订单；而「同一订单 MUST NOT 写入
     * 第二个不同的配送单号」由 SQL 的 {@code delivery_order_id IS NULL} 保证（先写者胜），
     * 不靠应用层先读后判。0 行即已有配送单号或订单不存在，调用方只记 WARN、不覆盖。</p>
     *
     * @param orderId         订单 ID
     * @param deliveryOrderId 配送单号（{@code D-} 前缀，≤64 字符，与列宽一致）
     * @param createdAt       订单真实 {@code created_at}（决定月表；只驱动路由，不进 WHERE）
     * @return 影响行数（1 = 本次写入成功；0 = 已有配送单号 / 订单不存在）
     * @throws com.msz.trade.domain.support.TradeBusinessException 1003（{@code createdAt} 缺失）
     */
    public int updateDeliveryOrderId(long orderId, String deliveryOrderId, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(OrderMapper.class)
                    .updateDeliveryOrderId(orderId, deliveryOrderId, createdAt);
            session.commit();
            return rows;
        }
    }

    // ------------------------------------------------------------------
    // 5.2 / 5.3 履约时效扫描（单月表单批条件查询；分页由应用层逐月驱动）
    // ------------------------------------------------------------------

    /**
     * 超时未支付候选（任务 5.2）：{@code status = 'PENDING_PAYMENT' AND created_at <= deadline}，
     * 升序取至多 {@code limit} 行。
     *
     * <p><b>只读</b>：本方法不做任何状态判断之外的事，关单仍由
     * {@link #updateStatusWithEvent} 的条件更新决定成败（扫描结果只是候选，不是「该关」的结论）。</p>
     *
     * @param createdAt 月表路由键（该月首日 00:00；只驱动改写，不进 WHERE）
     * @param deadline  截止时刻（{@code now - payTimeout}）
     * @param limit     单批上限（{@code LIMIT}，父裁决：分批扫描、不全表扫）
     * @return 候选订单（可能为空）
     * @throws com.msz.trade.domain.support.TradeBusinessException 1003（{@code createdAt} 缺失）
     */
    public List<OrderEntity> selectExpiredPendingPayment(LocalDateTime createdAt, LocalDateTime deadline,
                                                         int limit) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class)
                    .selectExpiredPendingPayment(deadline, createdAt, limit);
        }
    }

    /**
     * 待验收超期候选（任务 5.3）：{@code status = 'PENDING_ACCEPTANCE'}
     * 且 {@code COALESCE(shipped_at, created_at) <= deadline}，升序取至多 {@code limit} 行。
     *
     * @param createdAt 月表路由键（该月首日 00:00）
     * @param deadline  截止时刻（{@code now - acceptanceTimeout}）
     * @param limit     单批上限
     * @return 候选订单（可能为空）
     */
    public List<OrderEntity> selectExpiredPendingAcceptance(LocalDateTime createdAt, LocalDateTime deadline,
                                                            int limit) {
        ShardingKeySupport.requireCreatedAt("order", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderMapper.class)
                    .selectExpiredPendingAcceptance(deadline, createdAt, limit);
        }
    }
}