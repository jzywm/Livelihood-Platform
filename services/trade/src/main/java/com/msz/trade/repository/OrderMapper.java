package com.msz.trade.repository;

import com.msz.common.sharding.ShardingKey;
import com.msz.trade.pojo.entity.OrderEntity;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code order} 表注解式 Mapper：对应 {@code services/trade/docs/er.md} §6.1 数据字典 /
 * §7.1 表设计说明书（担保交易订单，<b>按月分表</b>）。
 *
 * <p><b>分表口径</b>（er.md §5.2 / §5.3、design D3）：物理表 {@code order_YYYYMM}，分片键
 * {@code buyer_id} + {@code created_at}；SQL 一律写<b>裸表名 {@code order}</b>（用反引号包住 ——
 * {@code order} 是 MySQL 关键字），由 {@code com.msz.common.sharding.MonthlyShardingInterceptor}
 * 按 {@code createdAt} 的 <b>UTC 月份</b>改写为 {@code order_YYYYMM}（只含月份、无 buyer 段）。</p>
 *
 * <p><b>声明约束</b>：所有月表方法标
 * {@code @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")} —— 分片键语义是
 * 「买家维度 + 下单月份」，业务键 {@code buyerId} 只用于声明得出来（拦截器不拿它算路由）；
 * 参数名与声明逐字一致，{@code createdAt} 必须是 {@link LocalDateTime}（UTC 墙钟）。</p>
 *
 * <p><b>必须携带 createdAt</b>：凡走本 Mapper 的查/改/写都必须带 {@code createdAt} 参数，
 * 否则拦截器不改写、SQL 会直接命中不存在的裸表 {@code order} 而语法/表不存在报错
 * （父 agent Ruling 7）。数据层边界由 {@code OrderDao} 先校验并抛 1003，拦住这条路径。</p>
 *
 * <p><b>索引口径</b>（er.md §7.1）：{@code PRIMARY KEY(order_id)}；
 * {@code UNIQUE KEY uk_idem(buyer_id, idem_key)}——幂等键（NULL 豁免）；
 * {@code idx_buyer_created(buyer_id, created_at)}——买家列表 + 分片键剪枝；
 * {@code idx_seller_created(seller_id, created_at)}——卖家列表；{@code idx_status_created(status, created_at)}。</p>
 *
 * <p>返回类型一律 {@code pojo/entity} 或基础类型（07 号 G-18）；列清单显式书写，禁 {@code SELECT *}。</p>
 */
public interface OrderMapper {

    /**
     * 显式列清单（禁 {@code SELECT *}）：V1 的 16 列 + V2 收货信息三列
     * （{@code receiver_name} / {@code receiver_phone} / {@code receiver_address}，design D3）
     * + V5 配送单号列（{@code delivery_order_id}，design D4）。
     */
    String COLUMNS = "order_id, buyer_id, seller_id, item_id, item_name, qty, total_amount, fee_rate, "
            + "remark, status, idem_key, buyer_name, seller_name, "
            + "receiver_name, receiver_phone, receiver_address, "
            + "created_at, shipped_at, accepted_at, delivery_order_id";

    /**
     * 订单落库（写作路由：{@code created_at} 的 UTC 月份）。
     *
     * <p>{@code uk_idem(buyer_id, idem_key)} 命中时抛 {@code org.apache.ibatis.exceptions.PersistenceException}
     * （cause 为 MySQL 唯一键冲突；本工厂不走 MyBatis-Spring 的异常翻译），由下单用例翻
     * 3008（design D4/D5）；{@code orderId} 由全局号源（雪花）在应用层生成，不依赖月表主键。
     * 状态列缺省取库默认 {@code PENDING_PAYMENT}，但本组显式写入实体值，避免「库里默认 + 代码默认」两套。</p>
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Insert("INSERT INTO `order` (order_id, buyer_id, seller_id, item_id, item_name, qty, total_amount, "
            + "fee_rate, remark, status, idem_key, buyer_name, seller_name, "
            + "receiver_name, receiver_phone, receiver_address, created_at, shipped_at, accepted_at, "
            + "delivery_order_id) "
            + "VALUES (#{orderId}, #{buyerId}, #{sellerId}, #{itemId}, #{itemName}, #{qty}, #{totalAmount}, "
            + "#{feeRate}, #{remark}, #{status}, #{idemKey}, #{buyerName}, #{sellerName}, "
            + "#{receiverName}, #{receiverPhone}, #{receiverAddress}, #{createdAt}, "
            + "#{shippedAt}, #{acceptedAt}, #{deliveryOrderId})")
    int insert(OrderEntity order);

    /**
     * 订单详情点查（er.md §5.3：必须携带 {@code buyer_id} 下推做分片键剪枝 + 水平越权校验）。
     *
     * <p>{@code createdAt} 只参与路由、不进 WHERE —— 路由到月表后按主键 + 买家号点查。</p>
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM `order` WHERE order_id = #{orderId} AND buyer_id = #{buyerId}")
    OrderEntity selectByOrderId(@Param("orderId") long orderId,
                                @Param("buyerId") long buyerId,
                                @Param("createdAt") LocalDateTime createdAt);

    /** 买家订单单页（{@code idx_buyer_created}；跨月由用例逐月分表查询后在应用层归并）。 */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM `order` WHERE buyer_id = #{buyerId} "
            + "ORDER BY created_at DESC, order_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<OrderEntity> selectPageByBuyer(@Param("buyerId") long buyerId,
                                        @Param("createdAt") LocalDateTime createdAt,
                                        @Param("limit") int limit,
                                        @Param("offset") int offset);

    /** 买家订单单表总数（跨月 total 由用例逐月相加，仍是单表 {@code SELECT COUNT(*)}）。 */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Select("SELECT COUNT(*) FROM `order` WHERE buyer_id = #{buyerId}")
    long countByBuyer(@Param("buyerId") long buyerId,
                      @Param("createdAt") LocalDateTime createdAt);

    /**
     * 按订单号点查（<b>不带买家条件</b>）：月表定位专用（Ruling 2）。
     *
     * <p>写操作/详情只拿到 {@code order_id}，先用本方法在「现有月表」上逐月点查命中行，拿到真实
     * {@code created_at} 后，后续读写才走带 {@code buyer_id} 的既有方法（分片键剪枝 + 越权判定）。
     * {@code createdAt} 只参与月表改写，不进 WHERE。SQL 关键字（{@code SELECT}/{@code UPDATE}/{@code WHERE}）
     * 一律大写，避免月表改写器（{@code \border\b}、大小写敏感）误匹配（Ruling 4）。</p>
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM `order` WHERE order_id = #{orderId}")
    OrderEntity selectByOrderIdOnly(@Param("orderId") long orderId,
                                    @Param("createdAt") LocalDateTime createdAt);

    /**
     * 条件更新订单状态（design D5 / Ruling 4）：{@code UPDATE ... WHERE order_id = ? AND status = ?}。
     *
     * <p>以影响行数判定成败：0 行 = 期望旧状态已被别人改走（并发抢跑/重复调用），调用方翻
     * {@code 3007}。<b>禁止</b>「先 SELECT 再无条件 UPDATE」——两个并发请求会读到同一旧状态、
     * 都成功，产生「已支付又已关闭」。</p>
     *
     * @return 影响行数（1 = 本次流转成功；0 = 状态不允许）
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Update("UPDATE `order` SET status = #{targetStatus} "
            + "WHERE order_id = #{orderId} AND status = #{expectedStatus}")
    int updateStatus(@Param("orderId") long orderId,
                     @Param("expectedStatus") String expectedStatus,
                     @Param("targetStatus") String targetStatus,
                     @Param("createdAt") LocalDateTime createdAt);

    /**
     * 条件更新订单状态 + 发货时刻（{@code PAID → SHIPPED}）：状态与 {@code shipped_at} 同一条 SQL 写入，
     * 避免「状态已变、发货时刻没写」的中间态。
     *
     * @return 影响行数（1 = 发货成功；0 = 非 {@code PAID}，3007 且不发 {@code SHIPPED} 事件）
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Update("UPDATE `order` SET status = #{targetStatus}, shipped_at = #{shippedAt} "
            + "WHERE order_id = #{orderId} AND status = #{expectedStatus}")
    int updateStatusWithShippedAt(@Param("orderId") long orderId,
                                  @Param("expectedStatus") String expectedStatus,
                                  @Param("targetStatus") String targetStatus,
                                  @Param("shippedAt") LocalDateTime shippedAt,
                                  @Param("createdAt") LocalDateTime createdAt);

    /**
     * 验收第二跳：{@code PENDING_ACCEPTANCE → COMPLETED/REFUNDING}，并把 {@code accepted_at} 与状态
     * 写进<b>同一条</b>条件 UPDATE（er.md §6.1 {@code accepted_at} 即「验收时间」，验收动作落库，
     * 不留「状态变了时间没写」的中间态）。
     *
     * <p>仍以影响行数判定成败：0 行 = 期望旧状态已被改走（并发/重复验收），调用方翻 {@code 3007}。</p>
     *
     * @return 影响行数（1 = 本次流转成功；0 = 状态不允许）
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Update("UPDATE `order` SET status = #{targetStatus}, accepted_at = #{acceptedAt} "
            + "WHERE order_id = #{orderId} AND buyer_id = #{buyerId} AND status = #{expectedStatus}")
    int updateStatusWithAcceptedAt(@Param("orderId") long orderId,
                                   @Param("buyerId") long buyerId,
                                   @Param("expectedStatus") String expectedStatus,
                                   @Param("targetStatus") String targetStatus,
                                   @Param("acceptedAt") LocalDateTime acceptedAt,
                                   @Param("createdAt") LocalDateTime createdAt);

    /**
     * 买家订单单页 + 可选状态筛选（{@code idx_buyer_created} / {@code idx_status_created}）。
     *
     * <p>跨月由应用层逐月调用本方法后在内存归并（er.md §5.3：禁止 UNION 全表扫描）。
     * {@code status} 为 {@code null} 时不加条件（MyBatis 动态 SQL 在改写前展开，月表拦截器只看到
     * 最终 SQL）。</p>
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Select("<script>SELECT " + COLUMNS + " FROM `order` WHERE buyer_id = #{buyerId} "
            + "<if test='status != null'> AND status = #{status}</if> "
            + "ORDER BY created_at DESC, order_id DESC LIMIT #{limit} OFFSET #{offset}</script>")
    List<OrderEntity> selectPageByBuyerAndStatus(@Param("buyerId") long buyerId,
                                                 @Param("status") String status,
                                                 @Param("createdAt") LocalDateTime createdAt,
                                                 @Param("limit") int limit,
                                                 @Param("offset") int offset);

    /** 买家订单单表总数 + 可选状态筛选（跨月 total 由应用层逐月相加）。 */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Select("<script>SELECT COUNT(*) FROM `order` WHERE buyer_id = #{buyerId} "
            + "<if test='status != null'> AND status = #{status}</if></script>")
    long countByBuyerAndStatus(@Param("buyerId") long buyerId,
                               @Param("status") String status,
                               @Param("createdAt") LocalDateTime createdAt);

    /**
     * 卖家订单单页 + 可选状态筛选（{@code idx_seller_created}）。
     *
     * <p><b>已知缺陷（design D3 / er.md §5.3）</b>：卖家列表没有 {@code buyer_id}，用不上分片键，
     * 只能按现有月表逐月查、内存归并后分页；本期月表 ≤3 张、单页 ≤100，代价可忽略。
     * <b>不</b>用 UNION。</p>
     */
    @ShardingKey(businessKeyField = "sellerId", createdAtField = "createdAt")
    @Select("<script>SELECT " + COLUMNS + " FROM `order` WHERE seller_id = #{sellerId} "
            + "<if test='status != null'> AND status = #{status}</if> "
            + "ORDER BY created_at DESC, order_id DESC LIMIT #{limit} OFFSET #{offset}</script>")
    List<OrderEntity> selectPageBySellerAndStatus(@Param("sellerId") long sellerId,
                                                  @Param("status") String status,
                                                  @Param("createdAt") LocalDateTime createdAt,
                                                  @Param("limit") int limit,
                                                  @Param("offset") int offset);

    /** 卖家订单单表总数 + 可选状态筛选（跨月 total 由应用层逐月相加）。 */
    @ShardingKey(businessKeyField = "sellerId", createdAtField = "createdAt")
    @Select("<script>SELECT COUNT(*) FROM `order` WHERE seller_id = #{sellerId} "
            + "<if test='status != null'> AND status = #{status}</if></script>")
    long countBySellerAndStatus(@Param("sellerId") long sellerId,
                                @Param("status") String status,
                                @Param("createdAt") LocalDateTime createdAt);

    /**
     * 按「买家 + 幂等键」点查（任务 8.2 的<b>幂等前置判定</b>）：带秒杀凭证的下单必须
     * 「先判重、再核销」，否则 Redis 降级（fail-open）时同键重放会先消费第二张凭证、
     * 再被 {@code uk_idem} 挡下 —— 凭证已被 PROD 原子取走，无法回滚。
     *
     * <p>按月表目录逐月调用本方法（{@code createdAt} 只参与路由、不进 WHERE），任一月命中即
     * 视为重放 → {@code 409 + 3008}，<b>不调</b> PROD 核销。不带凭证的普通下单不调用本方法，
     * 行为与 3.1 完全一致。</p>
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM `order` WHERE buyer_id = #{buyerId} AND idem_key = #{idemKey} LIMIT 1")
    OrderEntity selectByBuyerAndIdemKey(@Param("buyerId") long buyerId,
                                       @Param("idemKey") String idemKey,
                                       @Param("createdAt") LocalDateTime createdAt);

    /**
     * 写回配送单号（design D4 / 口径 C-20）：<b>独立于下单事务</b>的一次条件更新。
     *
     * <p><b>为什么带 {@code delivery_order_id IS NULL}</b>：同一订单 MUST NOT 写入第二个不同的
     * 配送单号（spec「坐标齐备时下单必须创建配送单」）。条件更新让「先写者胜」成为数据库层事实，
     * 而不是应用层的先读后判；0 行即代表已有配送单号（或订单不存在），调用方只记 WARN、不覆盖。</p>
     *
     * @param orderId         订单 ID
     * @param deliveryOrderId 配送单号（{@code D-} 前缀，≤64 字符）
     * @param createdAt       订单真实 {@code created_at}（决定月表；只驱动路由，不进 WHERE）
     * @return 影响行数（1 = 本次写入成功；0 = 已有配送单号或订单不存在）
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Update("UPDATE `order` SET delivery_order_id = #{deliveryOrderId} "
            + "WHERE order_id = #{orderId} AND delivery_order_id IS NULL")
    int updateDeliveryOrderId(@Param("orderId") long orderId,
                              @Param("deliveryOrderId") String deliveryOrderId,
                              @Param("createdAt") LocalDateTime createdAt);

    // ------------------------------------------------------------------
    // 5.2 / 5.3 履约时效扫描（design D4；单月表单批条件查询，逐月由应用层驱动）
    // ------------------------------------------------------------------

    /**
     * 超时未支付候选：{@code status = 'PENDING_PAYMENT' AND created_at <= 截止时刻}，
     * 按 {@code created_at} 升序取一批（任务 5.2）。
     *
     * <p><b>为什么条件写在 SQL 里</b>：刚创建的订单在数据库层就被排除，「不误伤」（任务 5.4）
     * 不依赖应用层的二次判断；走 {@code idx_status_created(status, created_at)}。
     * {@code LIMIT} 是父裁决的硬要求——禁止全表扫，单轮最多 {@code batchSize} 行。</p>
     *
     * <p>{@code createdAt} 只驱动月表路由（拦截器按它的 UTC 月份改写裸表名），不进 WHERE。</p>
     *
     * @param deadline  截止时刻（{@code now - 15m}，UTC 墙钟）
     * @param createdAt 月表路由键（该月首日 00:00）
     * @param limit     单批上限（{@code LIMIT}）
     * @return 候选订单（可能为空列表）
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM `order` WHERE status = 'PENDING_PAYMENT' "
            + "AND created_at <= #{deadline} ORDER BY created_at ASC LIMIT #{limit}")
    List<OrderEntity> selectExpiredPendingPayment(@Param("deadline") LocalDateTime deadline,
                                                  @Param("createdAt") LocalDateTime createdAt,
                                                  @Param("limit") int limit);

    /**
     * 待验收超期候选：{@code status = 'PENDING_ACCEPTANCE' AND COALESCE(shipped_at, created_at) <= 截止时刻}，
     * 按 {@code created_at} 升序取一批（任务 5.3）。
     *
     * <p><b>为什么用 {@code COALESCE(shipped_at, created_at)}</b>：{@code order} 表没有「进入待验收」
     * 的独立时间列（加列不在本组写域，{@code db/migration/**} 已冻结），而 48h 验收期在业务上从
     * 「发货/到货」起算；本期订单进入待验收的唯一来源就是发货，故以 {@code shipped_at} 为准、
     * {@code created_at} 兜底（历史行/直接置位的测试数据）。<b>刚发货的订单不会被扫出来</b>。</p>
     *
     * <p>代价：{@code COALESCE} 让 {@code created_at} 上的索引范围条件失效，靠
     * {@code idx_status_created} 的 {@code status} 前缀收窄候选 + {@code LIMIT} 截断，
     * 单轮扫描量仍是恒定的。</p>
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM `order` WHERE status = 'PENDING_ACCEPTANCE' "
            + "AND COALESCE(shipped_at, created_at) <= #{deadline} "
            + "ORDER BY created_at ASC LIMIT #{limit}")
    List<OrderEntity> selectExpiredPendingAcceptance(@Param("deadline") LocalDateTime deadline,
                                                     @Param("createdAt") LocalDateTime createdAt,
                                                     @Param("limit") int limit);
}