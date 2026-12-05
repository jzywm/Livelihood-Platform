package com.msz.trade.application.order;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.common.idgen.IdGenerator;
import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.application.port.ProfileEventCommand;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.port.SeckillVoucherCommand;
import com.msz.trade.application.port.SeckillVoucherPort;
import com.msz.trade.application.port.SeckillVoucherResult;
import com.msz.trade.application.port.SellerAccountPort;
import com.msz.trade.application.port.SplitCommand;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.port.SupplierPickupPort;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.AcceptBody;
import com.msz.trade.pojo.dto.OrderCreateBody;
import com.msz.trade.pojo.dto.ShipBody;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.pojo.vo.AcceptResultView;
import com.msz.trade.pojo.vo.OrderSubmitView;
import com.msz.trade.pojo.vo.OrderView;
import com.msz.trade.pojo.vo.PayView;
import com.msz.trade.pojo.vo.ShipView;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.OrderEventDao;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.SQLIntegrityConstraintViolationException;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 下单 / 支付 / 取消 / 发货四条写用例（任务 3.1 ~ 3.5；契约 {@code /trade/orders} 的四个 POST）。
 *
 * <p><b>本类是本组唯一的业务编排点</b>：controller 只做「取身份 → 解析路径/请求体 → 包 Envelope」，
 * repository 只做「一方法一 SQL」，跨表顺序、状态机判定与失败语义都在这里（07 号 §2.5）。</p>
 *
 * <h2>关键口径</h2>
 * <ol>
 *   <li><b>下单双层幂等</b>（design D4 / Ruling 3）：先 Redis 槽位
 *       {@code trade:idem:{buyerId}:{idemKey}}（{@link OrderIdempotencyGuard}，不可用时 fail-open），
 *       再落库由 {@code uk_idem(buyer_id, idem_key)} 兜底；两层任一层命中都是
 *       {@code 409 + 3008}，且<b>不产生第二张订单、不重复冻结托管</b>。订单 + 托管 + 首条
 *       {@code order_event} 在<b>同一个 SqlSession</b> 内一次提交（{@link OrderDao#insertWithEscrowAndEvent}），
 *       不会出现「订单有了托管没有」或「状态变了时间轴缺失」的半成品。</li>
 *   <li><b>状态流转一律条件更新</b>（design D5 / Ruling 4）：
 *       {@code UPDATE ... WHERE order_id = ? AND status = <期望旧值>}，以影响行数判定成败，
 *       0 行即 {@code 422 + 3007}。<b>没有</b>「先 SELECT 再判断再无条件 UPDATE」的路径，
 *       也没有 {@code synchronized} 兜状态机（多实例下锁无效，见 3.4）。</li>
 *   <li><b>支付幂等</b>（design D4 / Ruling 5）：已 {@code PAID} 重复支付 → {@code 200} +
 *       首次 {@code paidAt}（取首条 {@code PAID} 事件的 {@code occurred_at}，<b>不改写</b>）；
 *       其余非 {@code PENDING_PAYMENT} 状态 → {@code 3007}。不要求也不读 {@code Idempotency-Key}。</li>
 *   <li><b>越权</b>（spec「买卖双方权限边界」/ Ruling 7）：支付/取消仅买家本人、发货仅卖家本人，
 *       非本人 → {@code 403 + 2002}，且<b>在构造任何业务视图之前</b>抛出，响应体只剩统一错误信封
 *       （不含商品名/金额）。</li>
 *   <li><b>月表定位</b>（Ruling 2）：只拿 {@code order_id} 时按 {@link OrderMonthLocator} 的现有月表
 *       逐月点查（{@code createdAt} 传该月首日驱动改写），命中后再用真实 {@code created_at}
 *       走条件更新与托管读写——<b>不</b>从雪花 ID 反推月份。</li>
 * </ol>
 *
 * <h2>跨域出口（design D3 / D10 / D11 / Ruling 8）</h2>
 * <p>下单成功 → {@link OrderDeliveryWiring#afterOrderCreated}（取货点 + 收货点齐备才真建配送单，
 * 见 design D3 / D4）+ {@link ProfileEventPort#publish}（{@code TRADE_ORDER_CREATED}）；
 * 支付成功 → PROFILE {@code TRADE_ORDER_PAID}。三者都是
 * <b>best-effort</b>：异常只记 WARN、不阻断也不回滚（埋点/建单失败不能吃掉一笔成交）。</p>
 *
 * <h2>本类不做的事</h2>
 * <p>不扣减/不回补库存（{@code P-30} / {@code P-33}）：取消只经
 * {@link StockBackfillOutlet} 触发一次「未执行」的回补出口（默认实现记「回补待定 P-30」，
 * 不写「已回补」、不返回任何库存数字）；
 * 不做互评（7.1，见 {@code application/review/ReviewCommandService}）、详情/列表/时间轴
 * （6.1~6.3，见 {@code application/query/OrderQueryService}）。秒杀凭证三性校验（8.2）在下单链路内，
 * 但<b>只在请求携带 {@code seckillVoucher}</b> 时生效，普通下单行为不变。</p>
 *
 * <h2>收货信息（任务 3.1 / Ruling B）</h2>
 * <p>三项（姓名 / 电话 / 地址）任一为 {@code null}、空串或纯空白 → {@code 400 + 1001}，
 * 且在抢占幂等槽位之前就抛出（不落单、不占用键）。三项随订单快照落库，详情按 R-03 仅买家本人可见。</p>
 *
 * <h2>收货坐标（任务 3.1 / design D2）</h2>
 * <p>{@code receiverLng} / {@code receiverLat} <b>成对可选</b>：只传一个、越界或超 6 位小数 →
 * {@code 400 + 1002} 且不落单（同样在抢占幂等槽位之前抛出）；都不传合法。坐标只在下单当次用于
 * 「建配送单」判断，<b>不落订单行</b>（列不在本组写域，且订单表也不该复制收货点坐标）。</p>
 *
 * <h2>写操作幂等键（任务 4.1 / 4.2 / design D6）</h2>
 * <p>取消与验收要求 {@code Idempotency-Key}，作用域 {@code orderId + operation}；同键重放返回首次
 * 结果、不重复写事件/变更托管。不带键的历史调用形态（{@code cancel(orderId, actor)} 等）保留给
 * 内部用例与既有单测，<b>HTTP 入口一律走带键重载</b>（见 {@code OrderCommandController}）。</p>
 */
public class OrderCommandService {

    private static final Logger log = LoggerFactory.getLogger(OrderCommandService.class);

    /** 订单状态机合法值（er.md §6.1 ENUM，逐字一致）。 */
    public static final String STATUS_PENDING_PAYMENT = "PENDING_PAYMENT";
    public static final String STATUS_PAID = "PAID";
    public static final String STATUS_SHIPPED = "SHIPPED";
    public static final String STATUS_PENDING_ACCEPTANCE = "PENDING_ACCEPTANCE";
    public static final String STATUS_COMPLETED = "COMPLETED";
    public static final String STATUS_REFUNDING = "REFUNDING";
    public static final String STATUS_CLOSED = "CLOSED";

    /** 托管状态（er.md §6.2 只有 FROZEN / RELEASED / REFUNDED 三值，不自造字符串）。 */
    public static final String ESCROW_FROZEN = "FROZEN";
    public static final String ESCROW_RELEASED = "RELEASED";

    /** 事件类型（design D2 的确定性派生表：CANCELLED→CLOSED、PAID→PAID、SHIPPED→SHIPPED 等）。 */
    public static final String EVENT_CREATED = "CREATED";
    public static final String EVENT_PAID = "PAID";
    public static final String EVENT_CANCELLED = "CANCELLED";
    public static final String EVENT_SHIPPED = "SHIPPED";
    public static final String EVENT_ACCEPTED = "ACCEPTED";
    public static final String EVENT_REJECTED = "REJECTED";

    /** 操作者角色：ACC 六方角色词表（spec「订单时间轴」原文口径，不自造角色）。 */
    public static final String ROLE_CONSUMER = "CONSUMER";
    public static final String ROLE_MERCHANT = "MERCHANT";

    /** PROFILE 行为类型（父裁决：≤32 字符，三类交易事件各一枚，不复用同一编码）。 */
    public static final String PROFILE_ORDER_CREATED = "TRADE_ORDER_CREATED";
    public static final String PROFILE_ORDER_PAID = "TRADE_ORDER_PAID";
    public static final String PROFILE_ORDER_ACCEPTED = "TRADE_ORDER_ACCEPTED";

    /** 验收结果枚举（openapi {@code AcceptType} 三值，逐字一致；不新增第四值）。 */
    public static final String ACCEPT_ACCEPTED = "ACCEPTED";
    public static final String ACCEPT_PARTIAL_REJECT = "PARTIAL_REJECT";
    public static final String ACCEPT_FULL_REJECT = "FULL_REJECT";

    /** 验收后续动作（openapi {@code AcceptResult.action} 两值）。 */
    public static final String ACTION_RELEASE = "RELEASE";
    public static final String ACTION_REFUND = "REFUND";

    /** {@code order_event.note} 列宽（V1 {@code varchar(255)}；AcceptRequest.note 上限 500，需截断）。 */
    static final int MAX_EVENT_NOTE_LENGTH = 255;

    /** 号段业务标签（L2 号段兜底时按 tag 分账；与表/业务同名，便于排障）。 */
    static final String BIZ_TAG_ORDER = "order";
    static final String BIZ_TAG_ESCROW = "escrow";
    static final String BIZ_TAG_EVENT = "event";

    /** PROD 商品唯一可售状态（prod openapi {@code ItemStatus} 五值中的 {@code LISTED}）。 */
    public static final String ITEM_STATUS_LISTED = "LISTED";

    /** 契约 {@code Idempotency-Key} 的 maxLength（_common/openapi.yaml）——也是 {@code idem_key} 列宽。 */
    static final int MAX_IDEMPOTENCY_KEY_LENGTH = 64;

    /** 备注列宽（er.md §6.1 {@code remark varchar(200)}）。 */
    static final int MAX_REMARK_LENGTH = 200;

    /** 秒杀凭证号上限（openapi {@code OrderCreateRequest.seckillVoucher.maxLength: 64}）。 */
    static final int MAX_VOUCHER_LENGTH = 64;

    /** 「已 PAID 但事件尚未落库」的等待窗（并发重复支付时，让首次请求先把事件写完）。 */
    private static final long PAID_EVENT_WAIT_MILLIS = 1_000L;

    /** 收货人姓名列宽（V2 {@code receiver_name varchar(64)}，design D3）。 */
    static final int MAX_RECEIVER_NAME_LENGTH = 64;

    /** 收货电话列宽（V2 {@code receiver_phone varchar(32)}）。 */
    static final int MAX_RECEIVER_PHONE_LENGTH = 32;

    /** 收货地址列宽（V2 {@code receiver_address varchar(255)}）。 */
    static final int MAX_RECEIVER_ADDRESS_LENGTH = 255;

    /** 验收幂等结果编码分隔符：{@code <status>|<action>}（如 {@code COMPLETED|RELEASE}）。 */
    static final String ACCEPT_PAYLOAD_SEPARATOR = "|";

    /** 收货点经度上限（单边；design D2 {@code -180~180}）。 */
    static final BigDecimal MAX_LNG_ABS = new BigDecimal("180");

    /** 收货点纬度上限（单边；design D2 {@code -90~90}）。 */
    static final BigDecimal MAX_LAT_ABS = new BigDecimal("90");

    /** 收货坐标小数位上限（与库列 {@code decimal(10,6)} 同口径）。 */
    static final int MAX_COORDINATE_SCALE = 6;

    private final OrderDao orderDao;
    private final OrderEventDao orderEventDao;
    private final ProdItemPort prodItemPort;
    private final OrderDeliveryWiring deliveryWiring;
    private final SplitPort splitPort;
    private final ProfileEventPort profileEventPort;
    private final SeckillVoucherPort seckillVoucherPort;
    private final OrderIdempotencyGuard idempotencyGuard;
    private final OrderMonthLocator monthLocator;
    private final IdGenerator idGenerator;
    private final HashChainService hashChainService;
    private final SellerAccountPort sellerAccountPort;
    private final StockBackfillOutlet stockBackfillOutlet;
    private final OrderWriteIdempotency writeIdempotency;
    private final BigDecimal feeRate;

    /**
     * 完整装配（生产路径）：在建单旁路里带上取货点来源与演示骑手账号。
     *
     * @param orderDao          订单（含「状态 + 事件 / 状态 + 托管 + 事件」的同会话写入）
     * @param orderEventDao     时间轴事件（不分片；读首条 PAID 事件取首次 paidAt）
     * @param prodItemPort      商品读（fail-closed：3006 / 5002）
     * @param deliveryPort      建配送单出口（best-effort；{@code HttpDeliveryPort}）
     * @param splitPort         分账出口（best-effort 桩，design D10；仅验收通过时调用）
     * @param profileEventPort  行为事件（best-effort，Ruling 8）
     * @param seckillVoucherPort 秒杀凭证核销（任务 8.2；只有请求携带凭证时才调用）
     * @param idempotencyGuard  下单幂等第 1 层（Redis，fail-open）
     * @param monthLocator      现有月表目录（Ruling 2，短缓存）
     * @param idGenerator       雪花号源（订单/托管/事件三个号）
     * @param hashChainService  托管存证哈希（er.md §6.2 {@code hash} NOT NULL）
     * @param sellerAccountPort 卖家账户权威映射（任务 7.2；fail-closed 5002）
     * @param stockBackfillOutlet 库存回补唯一出口（任务 6.1；同一订单只触发一次）
     * @param writeIdempotency  取消/验收的写操作幂等闸门（任务 4.1；作用域 orderId + operation）
     * @param feeRate           服务费率（{@code trade.fee-rate} 单一常量，design Open Questions）
     * @param supplierPickupPort 取货点读端口（design D1 / C-21；拿不到即跳过建单）
     * @param riderAccountId    演示骑手账号（E-61，缺省 20001）
     */
    public OrderCommandService(OrderDao orderDao,
                               OrderEventDao orderEventDao,
                               ProdItemPort prodItemPort,
                               DeliveryPort deliveryPort,
                               SplitPort splitPort,
                               ProfileEventPort profileEventPort,
                               SeckillVoucherPort seckillVoucherPort,
                               OrderIdempotencyGuard idempotencyGuard,
                               OrderMonthLocator monthLocator,
                               IdGenerator idGenerator,
                               HashChainService hashChainService,
                               SellerAccountPort sellerAccountPort,
                               StockBackfillOutlet stockBackfillOutlet,
                               OrderWriteIdempotency writeIdempotency,
                               BigDecimal feeRate,
                               SupplierPickupPort supplierPickupPort,
                               long riderAccountId) {
        this.orderDao = Objects.requireNonNull(orderDao, "orderDao");
        this.orderEventDao = Objects.requireNonNull(orderEventDao, "orderEventDao");
        this.prodItemPort = Objects.requireNonNull(prodItemPort, "prodItemPort");
        this.deliveryWiring = new OrderDeliveryWiring(
                Objects.requireNonNull(deliveryPort, "deliveryPort"),
                Objects.requireNonNull(supplierPickupPort, "supplierPickupPort"),
                orderDao,
                riderAccountId);
        this.splitPort = Objects.requireNonNull(splitPort, "splitPort");
        this.profileEventPort = Objects.requireNonNull(profileEventPort, "profileEventPort");
        this.seckillVoucherPort = Objects.requireNonNull(seckillVoucherPort, "seckillVoucherPort");
        this.idempotencyGuard = Objects.requireNonNull(idempotencyGuard, "idempotencyGuard");
        this.monthLocator = Objects.requireNonNull(monthLocator, "monthLocator");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
        this.hashChainService = Objects.requireNonNull(hashChainService, "hashChainService");
        this.sellerAccountPort = Objects.requireNonNull(sellerAccountPort, "sellerAccountPort");
        this.stockBackfillOutlet = Objects.requireNonNull(stockBackfillOutlet, "stockBackfillOutlet");
        this.writeIdempotency = Objects.requireNonNull(writeIdempotency, "writeIdempotency");
        this.feeRate = Objects.requireNonNull(feeRate, "feeRate");
    }

    /**
     * 兼容装配（历史用例 / 直调）：<b>没有取货点来源</b>，因此永不建配送单。
     *
     * <p>语义是「跳过建单」，<b>不是</b>「取货点在 (0,0)」：{@link SupplierPickupPort#NO_PICKUP}
     * 恒返回 {@code null}，{@link OrderDeliveryWiring} 会记一条「取货点未登记」WARN 后返回，
     * 下单行为与 3.1 逐字一致。生产路径必须用上面的完整构造器（装配见
     * {@code config/TradeOrderConfiguration}），否则线上的配送单永远建不出来。</p>
     */
    public OrderCommandService(OrderDao orderDao,
                               OrderEventDao orderEventDao,
                               ProdItemPort prodItemPort,
                               DeliveryPort deliveryPort,
                               SplitPort splitPort,
                               ProfileEventPort profileEventPort,
                               SeckillVoucherPort seckillVoucherPort,
                               OrderIdempotencyGuard idempotencyGuard,
                               OrderMonthLocator monthLocator,
                               IdGenerator idGenerator,
                               HashChainService hashChainService,
                               SellerAccountPort sellerAccountPort,
                               StockBackfillOutlet stockBackfillOutlet,
                               OrderWriteIdempotency writeIdempotency,
                               BigDecimal feeRate) {
        this(orderDao, orderEventDao, prodItemPort, deliveryPort, splitPort, profileEventPort,
                seckillVoucherPort, idempotencyGuard, monthLocator, idGenerator, hashChainService,
                sellerAccountPort, stockBackfillOutlet, writeIdempotency, feeRate,
                SupplierPickupPort.NO_PICKUP, DeliveryCommand.DEFAULT_RIDER_ACCOUNT_ID);
    }

    // ------------------------------------------------------------------
    // 3.1 下单
    // ------------------------------------------------------------------

    /**
     * 担保下单（{@code POST /trade/orders}）：拉 PROD 商品算总额 → 冻结托管 → 写首条事件。
     *
     * <p>执行顺序：幂等键校验（缺 → {@code 1001}）→ Redis 抢占（占用 → {@code 3008}）→ PROD 读
     * （fail-closed）→ 订单 + 托管 + 首条事件同会话落库（{@code uk_idem} 命中 → {@code 3008}）→
     * 两个 best-effort 出口。首次执行失败（非幂等冲突）释放 Redis 槽位，允许买家重试。</p>
     *
     * @param buyerId        买家账号（{@code X-User-Id}）
     * @param idempotencyKey 客户端 {@code Idempotency-Key}（必填）
     * @param body           请求体（{@code itemId} / {@code qty} / 收货信息三项 / 可选备注）
     * @return 订单号 + 托管状态（{@code FROZEN}）
     */
    public OrderSubmitView create(long buyerId, String idempotencyKey, OrderCreateBody body) {
        String idemKey = requireIdempotencyKey(idempotencyKey);
        String itemId = requireItemId(body);
        int qty = requireQty(body);
        // 收货信息三项必填（Ruling B）：任一缺失/空白 → 400 + 1001，且在抢占幂等槽位之前拒绝
        String receiverName = requireReceiver("receiverName",
                body.receiverName(), MAX_RECEIVER_NAME_LENGTH);
        String receiverPhone = requireReceiver("receiverPhone",
                body.receiverPhone(), MAX_RECEIVER_PHONE_LENGTH);
        String receiverAddress = requireReceiver("receiverAddress",
                body.receiverAddress(), MAX_RECEIVER_ADDRESS_LENGTH);
        // 收货坐标成对可选（任务 3.1 / design D2）：只传一个或越界/超精度 → 400 + 1002，且不落单；
        // 都不传合法（普通下单，只是不建配送单）
        ReceiverCoordinates coordinates = requireReceiverCoordinates(body);

        if (!idempotencyGuard.tryClaim(buyerId, idemKey)) {
            throw idempotencyConflict("同键已被占用", buyerId, idemKey);
        }
        try {
            return doCreate(buyerId, idemKey, itemId, qty, receiverName, receiverPhone, receiverAddress,
                    body.remark(), normalizeVoucher(body.seckillVoucher()), coordinates);
        } catch (TradeBusinessException e) {
            // 3008 是「键确实被占用」的事实：保留槽位，后续重放直接被 Redis 挡下，不再打 DB
            if (e.code() != ErrorCode.IDEMPOTENCY_CONFLICT) {
                idempotencyGuard.release(buyerId, idemKey);
            }
            throw e;
        } catch (RuntimeException e) {
            idempotencyGuard.release(buyerId, idemKey);
            throw e;
        }
    }

    private OrderSubmitView doCreate(long buyerId, String idemKey, String itemId, int qty,
                                     String receiverName, String receiverPhone, String receiverAddress,
                                     String remark, String seckillVoucher, ReceiverCoordinates coordinates) {
        // 8.2 幂等前置：带凭证时先判「同键订单是否已存在」，命中即 3008 且不再调 PROD 核销
        if (seckillVoucher != null) {
            requireNoExistingIdemOrder(buyerId, idemKey);
        }
        ProdItemInfo item = prodItemPort.fetch(itemId);
        requireOnSale(item);
        // 三性校验（一次性/未过期由 PROD 原子取删保证；匹配由本域校验返回的 itemId）
        if (seckillVoucher != null) {
            consumeSeckillVoucher(seckillVoucher, itemId);
        }
        // 任务 7.2：卖家账户由 PROD 的 supplier_binding 权威解析；失败 fail-closed 5002 且不落单
        long sellerId = sellerAccountPort.resolveAccountId(item.sellerId());
        BigDecimal totalAmount = item.price()
                .multiply(BigDecimal.valueOf(qty))
                .setScale(2, RoundingMode.HALF_UP);
        LocalDateTime now = utcNow();
        long orderId = idGenerator.nextId(BIZ_TAG_ORDER);
        long escrowId = idGenerator.nextId(BIZ_TAG_ESCROW);

        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(buyerId);
        order.setSellerId(sellerId);
        order.setItemId(item.itemId());
        order.setItemName(item.itemName());
        order.setQty(qty);
        order.setTotalAmount(totalAmount);
        order.setFeeRate(feeRate);
        order.setRemark(normalizeRemark(remark));
        order.setStatus(STATUS_PENDING_PAYMENT);
        order.setIdemKey(idemKey);
        // 收货信息随订单快照落库（design D3；V2 三列可空，历史行读回 null 不回填）
        order.setReceiverName(receiverName);
        order.setReceiverPhone(receiverPhone);
        order.setReceiverAddress(receiverAddress);
        order.setCreatedAt(now);

        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(escrowId);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(buyerId);
        escrow.setStatus(ESCROW_FROZEN);
        escrow.setAmount(totalAmount);
        escrow.setChannelOrderNo(null);
        escrow.setHash(hashChainService.compute(
                hashChainService.genesisHash(),
                orderId + "|" + escrowId + "|" + totalAmount.toPlainString() + "|" + buyerId,
                now.toInstant(ZoneOffset.UTC)));
        escrow.setCreatedAt(now);

        OrderEventEntity created = event(orderId, EVENT_CREATED, ROLE_CONSUMER, buyerId, null, now);

        try {
            // 同一 session 一次提交：uk_idem 命中时订单/托管/首条事件一起回滚（不产生半成品）
            orderDao.insertWithEscrowAndEvent(order, escrow, created);
        } catch (RuntimeException e) {
            if (seckillVoucher != null) {
                // P-47：凭证已在 PROD 原子核销（已被删除），订单没落库也无法回滚 —— 必须留痕供人工补偿
                log.warn("秒杀凭证已核销、不可回滚：订单落库失败 voucher={} orderId={} buyerId={} cause={}",
                        seckillVoucher, OrderNumbers.toApi(orderId), buyerId, e.toString());
            }
            if (isIdemKeyConflict(e)) {
                // 第 2 层幂等：uk_idem(buyer_id, idem_key) 命中 → 409 + 3008（含「同键不同商品」）
                throw idempotencyConflict("同键已存在订单（uk_idem 命中）", buyerId, idemKey);
            }
            throw e;
        }

        String orderNo = OrderNumbers.toApi(orderId);
        publishProfile(PROFILE_ORDER_CREATED, orderNo, buyerId, item, now);
        // 建配送单在订单事务提交之后（design D3；同 PROFILE 的旁路口径）：失败只记 WARN、不回滚订单
        deliveryWiring.afterOrderCreated(order, item.sellerId(), coordinates.lng(), coordinates.lat());
        log.info("担保下单成功 orderId={} buyerId={} itemId={} qty={} totalAmount={} escrowStatus={}",
                orderNo, buyerId, item.itemId(), qty, totalAmount.toPlainString(), ESCROW_FROZEN);
        return new OrderSubmitView(orderNo, ESCROW_FROZEN);
    }

    // ------------------------------------------------------------------
    // 8.2 秒杀凭证三性校验（Ruling 5 / design D6）
    // ------------------------------------------------------------------

    /**
     * 凭证号归一：空白视为「未携带」（普通下单行为不变）；超 64 字符 → {@code 400 + 1002}。
     *
     * @param raw 请求体 {@code seckillVoucher}
     * @return 归一后的凭证号；未携带返回 {@code null}
     */
    static String normalizeVoucher(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String voucher = raw.trim();
        if (voucher.length() > MAX_VOUCHER_LENGTH) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT,
                    "seckillVoucher 超过 " + MAX_VOUCHER_LENGTH + " 字符");
        }
        return voucher;
    }

    /**
     * 带凭证下单的幂等前置判定（Ruling 5「先走幂等判定，命中即 3008，不再调 PROD」）。
     *
     * <p><b>为什么还要查 DB</b>：第 1 层 Redis 在不可用时 fail-open（design D4 回注），此时同键重放
     * 会走到落库阶段才被 {@code uk_idem} 挡下；若不先判重，重放会先核销第二张凭证再回滚订单，
     * 而凭证已被 PROD 原子取走、无法回滚。逐月点查（{@code createdAt} 只驱动路由）代价与月表数
     * 成正比（本期 ≤3），只在<b>携带凭证</b>时发生，普通下单行为一字不变。</p>
     *
     * @param buyerId 买家账号
     * @param idemKey 幂等键
     * @throws TradeBusinessException 同键订单已存在 → {@code 409 + 3008}
     */
    private void requireNoExistingIdemOrder(long buyerId, String idemKey) {
        for (YearMonth month : monthLocator.orderMonths()) {
            LocalDateTime routing = month.atDay(1).atStartOfDay();
            OrderEntity existing = orderDao.selectByBuyerAndIdemKey(buyerId, idemKey, routing);
            if (existing != null) {
                throw idempotencyConflict("同键已存在订单（凭证下单重放）", buyerId, idemKey);
            }
        }
    }

    /**
     * 调 PROD 原子核销并校验「与 {@code itemId} 匹配」（三性中的匹配项）。
     *
     * <p><b>一次性 / 未过期</b>：凭证由 PROD 侧单条 Lua {@code HMGET}+{@code DEL} 原子取删
     * （C-18），不存在即视为已用或过期，TRADE 不维护已用集合、不自建过期判定。
     * <b>匹配</b>：PROD 返回的 {@code itemId} 必须等于请求 {@code itemId}，不等 → {@code 422 + 3007}。
     * 业务性失败由端口统一翻 3007；依赖不可达/超时/5xx 由端口翻 5002（fail-closed）。</p>
     *
     * <p><b>已知代价（DEVIATION）</b>：核销成功即代表凭证已被 PROD 删除，此后若订单落库失败
     * （DB 故障等），凭证<b>无法回滚</b>；这是 design D6 选「PROD 内部核销」的既定语义。</p>
     *
     * @param voucher 凭证号（非空）
     * @param itemId  下单商品号（必须与凭证商品一致）
     * @throws TradeBusinessException 3007 不匹配 / 3007、5002 由端口给出
     */
    private void consumeSeckillVoucher(String voucher, String itemId) {
        SeckillVoucherResult result = seckillVoucherPort.consume(new SeckillVoucherCommand(voucher));
        if (result == null || result.itemId() == null || result.itemId().isBlank()) {
            // 响应不可信：不能当成核销成功（应已由端口翻 5002，这里只是最后一道兜底）
            throw new TradeBusinessException(ErrorCode.DEPENDENCY_TIMEOUT,
                    "PROD 核销响应缺少 itemId，无法完成三性校验：voucher=" + voucher);
        }
        if (!itemId.equals(result.itemId().trim())) {
            // 凭证已被消费、不可回滚：必须把差异写进日志供人工核对/补偿
            log.warn("秒杀凭证与下单商品不匹配（凭证已被消费、不可回滚）voucher={} requestItemId={} voucherItemId={} actId={}",
                    voucher, itemId, result.itemId(), result.actId());
            throw new TradeBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                    "秒杀凭证与下单商品不匹配：voucher=" + voucher
                            + " requestItemId=" + itemId + " voucherItemId=" + result.itemId());
        }
        log.info("秒杀凭证核销成功 voucher={} actId={} itemId={} quantity={}",
                voucher, result.actId(), result.itemId(), result.quantity());
    }

    // ------------------------------------------------------------------
    // 3.2 支付
    // ------------------------------------------------------------------

    /**
     * 模拟支付（{@code POST .../pay}）：{@code PENDING_PAYMENT → PAID}。
     *
     * <p>不要求 {@code Idempotency-Key}；已 {@code PAID} 重复调用幂等成功并返回首次 {@code paidAt}；
     * 其余状态 {@code 3007}。判定仍以条件更新为准：0 行时再回读一次当前状态，用于区分
     * 「并发下已 PAID（幂等成功）」与「被取消/已发货（3007）」。</p>
     *
     * @param apiOrderId 订单号（{@code O-<雪花 id>}）
     * @param actor      调用者（仅买家本人）
     * @return 支付结果（{@code status=PAID}、{@code simulated=true}、首次 {@code paidAt}）
     */
    public PayView pay(String apiOrderId, OrderActor actor) {
        long orderId = OrderNumbers.parse(apiOrderId);
        OrderEntity order = locate(orderId);
        requireBuyer(order, actor);
        LocalDateTime now = utcNow();

        if (STATUS_PAID.equals(order.getStatus())) {
            return paidView(order);
        }
        // 状态 + PAID 事件同一事务：事件写失败则状态回滚，不出现「已支付但时间轴缺事件」
        int rows = orderDao.updateStatusWithEvent(orderId, STATUS_PENDING_PAYMENT, STATUS_PAID,
                order.getCreatedAt(), event(orderId, EVENT_PAID, ROLE_CONSUMER, actor.userId(), null, now));
        if (rows == 0) {
            OrderEntity latest = orderDao.selectByOrderIdOnly(orderId, order.getCreatedAt());
            if (latest != null && STATUS_PAID.equals(latest.getStatus())) {
                return paidView(latest);
            }
            throw statusNotAllowed("支付", orderId, order.getStatus());
        }
        publishPaid(order, now);
        log.info("模拟支付成功 orderId={} buyerId={} paidAt={}", apiOrderId, actor.userId(), now);
        return new PayView(apiOrderId, STATUS_PAID, now, true);
    }

    /** 已 PAID 的幂等返回：{@code paidAt} 取首条 {@code PAID} 事件的发生时刻（绝不改写）。 */
    private PayView paidView(OrderEntity order) {
        return new PayView(OrderNumbers.toApi(order.getOrderId()), STATUS_PAID, paidAtOf(order), true);
    }

    /**
     * 首次支付时刻 = 首条 {@code PAID} 事件的 {@code occurred_at}（{@code order} 表无 {@code paid_at} 列，
     * 也<b>不允许</b>本组加列——schema 变更不在写域）。
     *
     * <p><b>读不到事件时的回退是确定性的</b>：回退到 {@code order.created_at}，<b>不</b>用「当前时刻」
     * ——那会让每次重复支付返回不同 {@code paidAt}，直接违反契约「重复支付返回首次 paidAt、不改写」
     * （父验收 GAP5）。回退只发生在「已 PAID 但事件缺失」的异常窗口（正常路径两条记录同事务写入），
     * 同时记 WARN 供人工核对。并发重复支付时首次请求可能尚未提交，故先有界等待
     * （{@value #PAID_EVENT_WAIT_MILLIS}ms）。</p>
     */
    private LocalDateTime paidAtOf(OrderEntity order) {
        long orderId = order.getOrderId();
        long deadline = System.nanoTime() + Duration.ofMillis(PAID_EVENT_WAIT_MILLIS).toNanos();
        while (true) {
            OrderEventEntity paid = orderEventDao.selectFirstByOrderIdAndEventType(orderId, EVENT_PAID);
            if (paid != null && paid.getOccurredAt() != null) {
                return paid.getOccurredAt();
            }
            if (System.nanoTime() >= deadline) {
                log.warn("订单已 PAID 但未读到首条 PAID 事件，paidAt 回退为 order.created_at（确定性、不改写）orderId={}",
                        OrderNumbers.toApi(orderId));
                return order.getCreatedAt();
            }
            sleepQuietly(10L);
        }
    }

    // ------------------------------------------------------------------
    // 3.3 取消
    // ------------------------------------------------------------------

    /**
     * 取消待支付订单（{@code POST .../cancel}）：仅 {@code PENDING_PAYMENT → CLOSED}，并释放托管。
     *
     * <p><b>不带幂等键的重载</b>：仅供内部调用与既有单测；HTTP 入口必须走
     * {@link #cancel(String, OrderActor, String)}（契约要求 {@code Idempotency-Key} 必填）。</p>
     *
     * @param apiOrderId 订单号
     * @param actor      调用者（仅买家本人）
     * @return 取消后的订单视图（{@code status=CLOSED}，不含任何库存字段）
     */
    public OrderView cancel(String apiOrderId, OrderActor actor) {
        long orderId = OrderNumbers.parse(apiOrderId);
        return doCancel(apiOrderId, orderId, locate(orderId), actor);
    }

    /**
     * 取消待支付订单（带 {@code Idempotency-Key}，契约入口）。
     *
     * <p><b>幂等作用域 {@code orderId + cancel}</b>（design D6）：同键重放直接返回首次结果，
     * 不再走条件更新、不写第二条时间轴事件；同订单的 accept 即使复用同一把键也互不干扰。
     * <b>先做身份判定再读幂等记录</b>：重放也要过「仅买家本人」，不让其他人凭一把键读到订单视图。</p>
     *
     * @param apiOrderId     订单号
     * @param actor          调用者（仅买家本人）
     * @param idempotencyKey 客户端 {@code Idempotency-Key}（缺失 → {@code 400 + 1001}）
     * @return 首次结果或重放的首次结果（{@code status=CLOSED}）
     */
    public OrderView cancel(String apiOrderId, OrderActor actor, String idempotencyKey) {
        long orderId = OrderNumbers.parse(apiOrderId);
        OrderEntity order = locate(orderId);
        requireBuyer(order, actor);
        String payload = writeIdempotency.execute(OrderWriteIdempotency.OPERATION_CANCEL, orderId,
                idempotencyKey, () -> doCancel(apiOrderId, orderId, order, actor).status());
        if (!STATUS_CLOSED.equals(payload)) {
            throw new TradeBusinessException(ErrorCode.INTERNAL_ERROR,
                    "取消幂等结果不可解析：orderId=" + apiOrderId + " payload=" + payload);
        }
        return toOrderView(order);
    }

    /**
     * 取消的实际业务动作（条件更新 + 托管释放 + 事件 + 回补出口）。
     *
     * <p>条件更新 0 行即 {@code 3007}（重复取消、已支付、已发货…全部落这一条）；成功后托管
     * {@code FROZEN → REFUNDED}（er.md §6.2 既有枚举值，语义是「钱回到买家」）。<b>不回补库存</b>：
     * 回补机制未裁决（{@code P-30} / {@code P-33}），只经 {@link StockBackfillOutlet} 触发一次
     * 「未执行」出口（默认实现记「回补待定 P-30」），响应不含任何库存数字。</p>
     */
    private OrderView doCancel(String apiOrderId, long orderId, OrderEntity order, OrderActor actor) {
        requireBuyer(order, actor);
        LocalDateTime now = utcNow();

        int rows;
        try {
            // 订单 CLOSED + 托管 REFUNDED + CANCELLED 事件同一事务；托管 0 行则整笔回滚
            rows = orderDao.updateStatusWithEscrowAndEvent(orderId, STATUS_PENDING_PAYMENT, STATUS_CLOSED,
                    order.getBuyerId(), order.getCreatedAt(),
                    event(orderId, EVENT_CANCELLED, ROLE_CONSUMER, actor.userId(), null, now));
        } catch (TradeBusinessException e) {
            // 月表路由缺 createdAt 等带码异常原样保留（不被吞成 5000）
            throw e;
        } catch (RuntimeException e) {
            log.error("取消事务失败，订单状态已回滚（不会出现订单已关而托管仍冻结）orderId={} buyerId={} cause={}",
                    apiOrderId, order.getBuyerId(), e.toString());
            throw new TradeBusinessException(ErrorCode.INTERNAL_ERROR,
                    "取消事务失败，订单状态未变更：" + apiOrderId);
        }
        if (rows == 0) {
            throw statusNotAllowed("取消", orderId, order.getStatus());
        }
        log.info("取消成功 orderId={} buyerId={}", apiOrderId, actor.userId());
        // 回补只经单一出口，且同一订单只触发一次（任务 6.1）；出口异常由 outlet 吞掉，不影响取消成功
        stockBackfillOutlet.backfillOnce(orderId, StockBackfillOutlet.TRIGGER_CANCEL);
        order.setStatus(STATUS_CLOSED);
        return toOrderView(order);
    }

    // ------------------------------------------------------------------
    // 3.3 发货
    // ------------------------------------------------------------------

    /**
     * 卖家发货（{@code POST .../ship}）：仅 {@code PAID → SHIPPED}，条件更新 0 行即 {@code 3007}。
     *
     * <p>请求体的 {@code logisticsNo}/{@code carrier} 目前无落库列（{@code order} 表无物流列，
     * 加列不在本组写域），只记日志留痕；响应按契约只回订单号/状态/发货时刻。</p>
     *
     * @param apiOrderId 订单号
     * @param actor      调用者（仅卖家本人）
     * @param body       发货请求（两个字段都可选；{@code null} 视为空）
     * @return 发货结果（{@code status=SHIPPED}、{@code shippedAt}）
     */
    public ShipView ship(String apiOrderId, OrderActor actor, ShipBody body) {
        long orderId = OrderNumbers.parse(apiOrderId);
        OrderEntity order = locate(orderId);
        requireSeller(order, actor);
        LocalDateTime now = utcNow();

        // 状态 + shipped_at + SHIPPED 事件同一事务
        int rows = orderDao.updateStatusWithShippedAtAndEvent(orderId, STATUS_PAID, STATUS_SHIPPED, now,
                order.getCreatedAt(),
                event(orderId, EVENT_SHIPPED, ROLE_MERCHANT, actor.userId(), shipNote(body), now));
        if (rows == 0) {
            throw statusNotAllowed("发货", orderId, order.getStatus());
        }
        if (body != null && (hasText(body.logisticsNo()) || hasText(body.carrier()))) {
            log.info("发货成功 orderId={} sellerId={} logisticsNo={} carrier={}",
                    apiOrderId, actor.userId(), body.logisticsNo(), body.carrier());
        } else {
            log.info("发货成功 orderId={} sellerId={}（未携带物流信息）", apiOrderId, actor.userId());
        }
        return new ShipView(apiOrderId, STATUS_SHIPPED, now);
    }

    // ------------------------------------------------------------------
    // 4.1 / 4.2 到货验收（Ruling 1 / 2 / 3）
    // ------------------------------------------------------------------

    /**
     * 到货验收（{@code POST /trade/orders/{orderId}/accept}）：放款（{@code ACCEPTED}）或拒绝
     * （{@code PARTIAL_REJECT} / {@code FULL_REJECT}）。
     *
     * <p><b>受理状态（Ruling 1）</b>：{@code PENDING_ACCEPTANCE} 直接受理；{@code SHIPPED} 也受理 ——
     * DELIVERY 到货回调在本期缺失，故在同一事务内先 {@code SHIPPED → PENDING_ACCEPTANCE}、
     * 再 {@code PENDING_ACCEPTANCE → COMPLETED/REFUNDING}，<b>不跳过链上状态</b>。第一跳 0 行 → {@code 3007}。
     * 其余状态（含已 COMPLETED / REFUNDING）→ {@code 3007} 且不改任何数据行。</p>
     *
     * <p><b>MFA（Ruling 2）</b>：验收是放款类敏感操作，{@code X-User-Mfa} 必须逐字 {@code "true"}，
     * 否则 {@code 403 + 2003}；<b>先校验身份（买家）再校验 MFA</b>（非买家拿不到 2003 这个
     * 「MFA 缺失」的旁路信息），两者失败都不改任何数据行。</p>
     *
     * <p><b>放款 / 拒绝（Ruling 3 / D8）</b>：{@code ACCEPTED} → 订单 {@code COMPLETED}、托管
     * {@code FROZEN → RELEASED}、调用 {@link SplitPort}（best-effort，失败只记「分账未执行」）、写
     * {@code ACCEPTED} 事件并上报 PROFILE {@code TRADE_ORDER_ACCEPTED}；两个拒绝 → 订单
     * {@code REFUNDING}、<b>托管保持 FROZEN</b>、不调分账、写 {@code REJECTED} 事件，停在中态
     * （退款 operation 不在本期交付面）。</p>
     *
     * <p><b>{@code order.accepted_at}</b> = 验收动作时刻，<b>通过 / 拒绝均写</b>（与
     * {@code AcceptResultView} 注释同一口径，9.1 回写 er.md 时沿用）。</p>
     *
     * @param apiOrderId 订单号（{@code O-<雪花 id>}）
     * @param actor      调用者（仅买家本人；{@code mfa} 必须是逐字 {@code "true"} 的判定结果）
     * @param body       验收请求（{@code result} 三值 + 可选 note）
     * @return 验收结果（{@code status} + {@code action=RELEASE|REFUND}）
     * @throws TradeBusinessException 2002 越权 / 2003 MFA 未通过 / 3007 状态不允许 / 3006 订单不存在
     */
    public AcceptResultView accept(String apiOrderId, OrderActor actor, AcceptBody body) {
        long orderId = OrderNumbers.parse(apiOrderId);
        return doAccept(apiOrderId, orderId, locate(orderId), actor, body);
    }

    /**
     * 到货验收（带 {@code Idempotency-Key}，契约入口；任务 4.1 / 4.2 / design D6）。
     *
     * <p>幂等作用域 {@code orderId + accept}：同键重放返回首次结果（{@code status|action}），
     * <b>不再走两跳状态更新、不再写第二条事件、托管只变更一次</b>。身份与 MFA 闸门在重放时同样生效
     * （先校验再读幂等记录），避免他人凭一把键探测验收结果。</p>
     *
     * @param apiOrderId     订单号
     * @param actor          调用者（仅买家本人且 MFA 通过）
     * @param body           验收请求
     * @param idempotencyKey 客户端 {@code Idempotency-Key}（缺失 → {@code 400 + 1001}）
     * @return 首次结果或重放的首次结果
     */
    public AcceptResultView accept(String apiOrderId, OrderActor actor, AcceptBody body, String idempotencyKey) {
        long orderId = OrderNumbers.parse(apiOrderId);
        OrderEntity order = locate(orderId);
        // Ruling 2：身份先于 MFA —— 非买家一律 2002，拿不到「MFA 未通过」这条旁路
        requireBuyer(order, actor);
        requireMfa(actor, apiOrderId);
        String payload = writeIdempotency.execute(OrderWriteIdempotency.OPERATION_ACCEPT, orderId,
                idempotencyKey, () -> {
                    AcceptResultView view = doAccept(apiOrderId, orderId, order, actor, body);
                    return view.status() + ACCEPT_PAYLOAD_SEPARATOR + view.action();
                });
        return decodeAcceptResult(apiOrderId, payload);
    }

    /** 验收的 MFA 闸门：{@code X-User-Mfa} 必须逐字 {@code "true"}（Ruling 2），否则 {@code 403 + 2003}。 */
    private static void requireMfa(OrderActor actor, String apiOrderId) {
        if (actor == null || !actor.mfa()) {
            throw new TradeBusinessException(ErrorCode.MFA_REQUIRED,
                    "验收为放款类敏感操作，X-User-Mfa 必须为 true：orderId=" + apiOrderId);
        }
    }

    /** 验收幂等结果解码：{@code <status>|<action>}，格式非法按内部错误暴露（不猜状态）。 */
    static AcceptResultView decodeAcceptResult(String apiOrderId, String payload) {
        int separator = payload == null ? -1 : payload.indexOf(ACCEPT_PAYLOAD_SEPARATOR);
        if (separator <= 0 || separator == payload.length() - ACCEPT_PAYLOAD_SEPARATOR.length()) {
            throw new TradeBusinessException(ErrorCode.INTERNAL_ERROR,
                    "验收幂等结果不可解析：orderId=" + apiOrderId + " payload=" + payload);
        }
        return new AcceptResultView(
                apiOrderId,
                payload.substring(0, separator),
                payload.substring(separator + ACCEPT_PAYLOAD_SEPARATOR.length()));
    }

    /** 验收的实际业务动作（状态机 + 托管 + 事件 + 分账/PROFILE 出口）。 */
    private AcceptResultView doAccept(String apiOrderId, long orderId, OrderEntity order,
                                      OrderActor actor, AcceptBody body) {
        // Ruling 2：身份先于 MFA —— 非买家一律 2002，拿不到「MFA 未通过」这条旁路
        OrderAccess.requireBuyer(order, actor);
        requireMfa(actor, apiOrderId);
        String result = requireAcceptResult(body);
        if (body.evidenceKeys() != null && !body.evidenceKeys().isEmpty()) {
            // 证据只留条数：order_event 没有证据列（加列不在本组写域），不伪造成「证据已保存」
            log.info("验收携带证据附件 orderId={} count={}（本期不落库）", apiOrderId, body.evidenceKeys().size());
        }
        String currentStatus = order.getStatus();
        boolean accepted = ACCEPT_ACCEPTED.equals(result);
        boolean twoHop = STATUS_SHIPPED.equals(currentStatus);
        if (!twoHop && !STATUS_PENDING_ACCEPTANCE.equals(currentStatus)) {
            throw statusNotAllowed("验收", orderId, currentStatus);
        }
        String targetStatus = accepted ? STATUS_COMPLETED : STATUS_REFUNDING;
        LocalDateTime now = utcNow();
        OrderEventEntity event = event(orderId,
                accepted ? EVENT_ACCEPTED : EVENT_REJECTED, ROLE_CONSUMER, actor.userId(),
                acceptNote(body, twoHop), now);
        int rows;
        try {
            // 可选的 SHIPPED 第一跳 + 第二跳 + 托管（仅 ACCEPTED）+ 一条事件，同一事务
            rows = orderDao.acceptWithEvent(orderId, twoHop, targetStatus,
                    accepted ? ESCROW_RELEASED : null, order.getBuyerId(), order.getCreatedAt(), now, event);
        } catch (TradeBusinessException e) {
            throw e;
        } catch (RuntimeException e) {
            log.error("验收事务失败，订单与托管状态已回滚（不会出现订单已完成而托管仍冻结）orderId={} buyerId={} cause={}",
                    apiOrderId, order.getBuyerId(), e.toString());
            throw new TradeBusinessException(ErrorCode.INTERNAL_ERROR, "验收事务失败，订单状态未变更：" + apiOrderId);
        }
        if (rows == 0) {
            throw statusNotAllowed("验收", orderId, currentStatus);
        }
        if (accepted) {
            executeSplit(order);
            publishAccepted(order, now);
            log.info("验收通过 orderId={} buyerId={} status={} escrowStatus={} action={}",
                    apiOrderId, actor.userId(), targetStatus, ESCROW_RELEASED, ACTION_RELEASE);
        } else {
            // 拒绝验收停在中态：托管保持 FROZEN，不调分账；退款链路由后续变更承接
            log.info("验收拒绝 orderId={} buyerId={} result={} status={} escrowStatus={}（停在中态，退款链路未交付）",
                    apiOrderId, actor.userId(), result, targetStatus, ESCROW_FROZEN);
        }
        return new AcceptResultView(apiOrderId, targetStatus, accepted ? ACTION_RELEASE : ACTION_REFUND);
    }

    /** 验收结果枚举校验：缺失 → 1001；三值之外 → 1003（不静默按 ACCEPTED 处理）。 */
    private static String requireAcceptResult(AcceptBody body) {
        String result = body == null || body.result() == null ? "" : body.result().trim();
        if (result.isEmpty()) {
            throw new TradeBusinessException(ErrorCode.PARAM_MISSING, "缺少 result");
        }
        if (!ACCEPT_ACCEPTED.equals(result) && !ACCEPT_PARTIAL_REJECT.equals(result)
                && !ACCEPT_FULL_REJECT.equals(result)) {
            throw new TradeBusinessException(ErrorCode.PARAM_RANGE,
                    "验收结果枚举非法：" + result + "（允许 ACCEPTED / PARTIAL_REJECT / FULL_REJECT）");
        }
        return result;
    }

    /**
     * 验收事件备注：用户 note（可空）+ 两跳标记（Ruling 1 要求从 {@code SHIPPED} 起的两跳写明
     * 「由 SHIPPED 两跳」）；写入前按 {@code order_event.note} 列宽截断，避免 500。
     */
    private static String acceptNote(AcceptBody body, boolean twoHop) {
        StringBuilder note = new StringBuilder();
        if (body != null && hasText(body.note())) {
            note.append(body.note().trim());
        }
        if (twoHop) {
            if (!note.isEmpty()) {
                note.append("；");
            }
            note.append("由 SHIPPED 两跳");
        }
        if (note.isEmpty()) {
            return null;
        }
        return note.length() > MAX_EVENT_NOTE_LENGTH ? note.substring(0, MAX_EVENT_NOTE_LENGTH) : note.toString();
    }

    // ------------------------------------------------------------------
    // 共用：月表定位、越权、事件、视图、出向 best-effort
    // ------------------------------------------------------------------

    /**
     * 按订单号定位订单（Ruling 2）：委托 {@link OrderLocator} 对现有月表逐月点查。
     *
     * <p>每张月表一次点查，代价与月表数成正比（本期 ≤3）；<b>不</b>从雪花 ID 推断月份。
     * 查无 → {@code 3006}（404）。查询面复用同一实现，避免「写 3006 / 查 404」两套口径。</p>
     */
    private OrderEntity locate(long orderId) {
        return OrderLocator.locate(orderDao, monthLocator, orderId);
    }

    /** 支付/取消/验收/详情仅买家本人；非本人 → 403 + 2002（在构造业务视图之前抛）。 */
    private static void requireBuyer(OrderEntity order, OrderActor actor) {
        OrderAccess.requireBuyer(order, actor);
    }

    /** 发货仅卖家本人；非本人 → 403 + 2002。监管角色同样不在放行名单（spec 原文）。 */
    private static void requireSeller(OrderEntity order, OrderActor actor) {
        OrderAccess.requireSeller(order, actor);
    }

    private static TradeBusinessException statusNotAllowed(String action, long orderId, String currentStatus) {
        return new TradeBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                action + " 不允许：orderId=" + OrderNumbers.toApi(orderId) + " 当前状态=" + currentStatus);
    }

    private static TradeBusinessException idempotencyConflict(String detail, long buyerId, String idemKey) {
        return new TradeBusinessException(ErrorCode.IDEMPOTENCY_CONFLICT,
                detail + "（buyerId=" + buyerId + "，idemKey=" + idemKey + "）");
    }

    private OrderEventEntity event(long orderId, String eventType, String actorRole, Long actorId,
                                   String note, LocalDateTime at) {
        OrderEventEntity event = new OrderEventEntity();
        event.setEventId(idGenerator.nextId(BIZ_TAG_EVENT));
        event.setOrderId(orderId);
        event.setEventType(eventType);
        event.setActorRole(actorRole);
        event.setActorId(actorId);
        event.setNote(note);
        event.setOccurredAt(at);
        event.setCreatedAt(at);
        return event;
    }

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
                order.getDeliveryOrderId());
    }

    /** PROFILE 事件：{@code bizId} 带事件类型后缀，保证同一订单的多条事件幂等键互不相同。 */
    private void publishProfile(String eventType, String orderNo, long buyerId, ProdItemInfo item,
                                LocalDateTime at) {
        try {
            profileEventPort.publish(new ProfileEventCommand(
                    Long.toString(buyerId),
                    eventType,
                    orderNo + ":" + eventType,
                    at.toInstant(ZoneOffset.UTC),
                    item.category(),
                    item.itemId()));
        } catch (RuntimeException e) {
            log.warn("PROFILE 行为事件上报失败（已降级，不阻断交易）bizId={} eventType={}",
                    orderNo + ":" + eventType, eventType, e);
        }
    }

    /** 支付后的 PROFILE 事件：{@code topicKey} 只能来自 PROD 品类，best-effort 补读，失败不影响支付。 */
    private void publishPaid(OrderEntity order, LocalDateTime at) {
        String category = categoryOf(order.getItemId());
        try {
            profileEventPort.publish(new ProfileEventCommand(
                    Long.toString(order.getBuyerId()),
                    PROFILE_ORDER_PAID,
                    OrderNumbers.toApi(order.getOrderId()) + ":" + PROFILE_ORDER_PAID,
                    at.toInstant(ZoneOffset.UTC),
                    category,
                    order.getItemId()));
        } catch (RuntimeException e) {
            log.warn("PROFILE 行为事件上报失败（已降级，不阻断交易）bizId={} eventType={}",
                    OrderNumbers.toApi(order.getOrderId()) + ":" + PROFILE_ORDER_PAID, PROFILE_ORDER_PAID, e);
        }
    }

    /** 商品品类（PROFILE {@code topicKey} 的唯一来源）：读不到就返回 {@code null}，由端口跳过上报。 */
    private String categoryOf(String itemId) {
        try {
            ProdItemInfo item = prodItemPort.fetch(itemId);
            return item == null ? null : item.category();
        } catch (RuntimeException e) {
            log.warn("取商品品类失败（已降级，事件跳过 topicKey）itemId={} cause={}", itemId, e.toString());
            return null;
        }
    }

    /**
     * 收货坐标校验（任务 3.1 / design D2 / spec「下单收货坐标成对可选」）。
     *
     * <p><b>成对</b>：只传一个 → {@code 400 + 1002}，且<b>不落单</b>（在抢占幂等槽位之前抛出）；
     * 都不传 → 合法，返回全 {@code null}（普通下单，只是不建配送单）。</p>
     * <p><b>范围</b>：经度 {@code -180~180}、纬度 {@code -90~90}，越界 → {@code 400 + 1002}。</p>
     * <p><b>精度</b>：最多 6 位小数（与库列 {@code decimal(10,6)} 同口径）→ 超出即 {@code 400 + 1002}，
     * <b>不四舍五入</b>（截断等于悄悄改写用户选的点）。</p>
     *
     * <p>注意错误码用 {@code 1002}（{@code PARAM_FORMAT}）：spec 明文「400 + 1002」，
     * <b>不是</b> {@code 1003}（{@code PARAM_RANGE}）。</p>
     */
    static ReceiverCoordinates requireReceiverCoordinates(OrderCreateBody body) {
        BigDecimal lng = body == null ? null : body.receiverLng();
        BigDecimal lat = body == null ? null : body.receiverLat();
        if (lng == null && lat == null) {
            return ReceiverCoordinates.NONE;
        }
        if (lng == null || lat == null) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT,
                    "receiverLng 与 receiverLat 必须成对出现（当前 receiverLng=" + lng
                            + "，receiverLat=" + lat + "）");
        }
        requireCoordinateRange("receiverLng", lng, MAX_LNG_ABS);
        requireCoordinateRange("receiverLat", lat, MAX_LAT_ABS);
        requireCoordinateScale("receiverLng", lng);
        requireCoordinateScale("receiverLat", lat);
        return new ReceiverCoordinates(lng, lat);
    }

    /** 经度/纬度绝对值上限校验（经度 180、纬度 90）。 */
    private static void requireCoordinateRange(String field, BigDecimal value, BigDecimal maxAbs) {
        if (value.abs().compareTo(maxAbs) > 0) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT,
                    field + " 超出范围（±" + maxAbs.toPlainString() + "），实际=" + value.toPlainString());
        }
    }

    /** 小数位上限校验：最多 6 位（{@code stripTrailingZeros} 让 {@code 114.5100} 不误判）。 */
    private static void requireCoordinateScale(String field, BigDecimal value) {
        int scale = value.stripTrailingZeros().scale();
        if (scale > MAX_COORDINATE_SCALE) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT,
                    field + " 最多 " + MAX_COORDINATE_SCALE + " 位小数，实际=" + value.toPlainString());
        }
    }

    /**
     * 收货坐标（成对出现时的两个值；都未携带时是 {@link #NONE}）。
     *
     * @param lng 收货点经度（未携带为 {@code null}）
     * @param lat 收货点纬度（未携带为 {@code null}）
     */
    record ReceiverCoordinates(BigDecimal lng, BigDecimal lat) {

        /** 未携带收货坐标（普通下单；不建配送单）。 */
        static final ReceiverCoordinates NONE = new ReceiverCoordinates(null, null);
    }

    /**
     * 验收通过后的分账出口（design D10 / Ruling 3）：best-effort，<b>不阻断验收</b>。
     *
     * <p>SETTLE 已裁、{@code POST /settle/split/execute} 没有接收方，故本期注入桩；桩自身或真实
     * 适配器抛异常时只记 WARN（固定含「分账未执行」），订单已完成/托管已释放不回滚——钱已经放出去，
     * 分账记录失败不能把交易打回验收前。</p>
     */
    private void executeSplit(OrderEntity order) {
        String orderNo = OrderNumbers.toApi(order.getOrderId());
        BigDecimal feeAmount = OrderAmounts.feeAmount(order.getTotalAmount(), order.getFeeRate());
        BigDecimal goodsAmount = OrderAmounts.goodsAmount(order.getTotalAmount(), feeAmount);
        try {
            splitPort.execute(new SplitCommand(orderNo, goodsAmount, feeAmount));
        } catch (RuntimeException e) {
            log.warn("分账未执行（端口异常，已降级、不阻断验收）orderId={} goodsAmount={} feeAmount={} cause={}",
                    orderNo, goodsAmount.toPlainString(), feeAmount.toPlainString(), e.toString());
        }
    }

    /** 验收通过的 PROFILE 行为事件（{@code TRADE_ORDER_ACCEPTED}，best-effort，Ruling 3 / 5.3）。 */
    private void publishAccepted(OrderEntity order, LocalDateTime at) {
        String eventType = PROFILE_ORDER_ACCEPTED;
        try {
            profileEventPort.publish(new ProfileEventCommand(
                    Long.toString(order.getBuyerId()),
                    eventType,
                    OrderNumbers.toApi(order.getOrderId()) + ":" + eventType,
                    at.toInstant(ZoneOffset.UTC),
                    categoryOf(order.getItemId()),
                    order.getItemId()));
        } catch (RuntimeException e) {
            log.warn("PROFILE 行为事件上报失败（已降级，不阻断交易）bizId={} eventType={}",
                    OrderNumbers.toApi(order.getOrderId()) + ":" + eventType, eventType, e);
        }
    }

    // ------------------------------------------------------------------
    // 共用：入参校验
    // ------------------------------------------------------------------

    /** 幂等键：缺失/空白 → {@code 1001}；超 64 字符 → {@code 1002}（契约 maxLength 与列宽一致）。 */
    static String requireIdempotencyKey(String raw) {
        String key = raw == null ? "" : raw.trim();
        if (key.isEmpty()) {
            throw new TradeBusinessException(ErrorCode.PARAM_MISSING, "缺少 Idempotency-Key 请求头");
        }
        if (key.length() > MAX_IDEMPOTENCY_KEY_LENGTH) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT,
                    "Idempotency-Key 超过 " + MAX_IDEMPOTENCY_KEY_LENGTH + " 字符");
        }
        return key;
    }

    private static String requireItemId(OrderCreateBody body) {
        if (body == null || !hasText(body.itemId())) {
            throw new TradeBusinessException(ErrorCode.PARAM_MISSING, "缺少 itemId");
        }
        return body.itemId().trim();
    }

    private static int requireQty(OrderCreateBody body) {
        Integer qty = body == null ? null : body.qty();
        if (qty == null) {
            throw new TradeBusinessException(ErrorCode.PARAM_MISSING, "缺少 qty");
        }
        if (qty < 1) {
            throw new TradeBusinessException(ErrorCode.PARAM_RANGE, "qty 必须 ≥ 1，实际=" + qty);
        }
        return qty;
    }

    /**
     * 收货信息必填校验（任务 3.1 / Ruling B）：{@code null}、空串、纯空白一律视为缺失 →
     * {@code 400 + 1001}；超过列宽 → {@code 400 + 1002}（不落库、不静默截断）。
     *
     * @param field     字段名（错误消息用，与契约字段逐字一致）
     * @param raw       请求体原值
     * @param maxLength 库列宽（V2 migration）
     * @return 去首尾空白后的值
     * @throws TradeBusinessException 缺失 1001 / 超长 1002
     */
    static String requireReceiver(String field, String raw, int maxLength) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) {
            throw new TradeBusinessException(ErrorCode.PARAM_MISSING, "缺少 " + field + "（收货信息三项必填）");
        }
        if (value.length() > maxLength) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT,
                    field + " 超过 " + maxLength + " 字符");
        }
        return value;
    }

    private static String normalizeRemark(String remark) {
        if (!hasText(remark)) {
            return null;
        }
        String trimmed = remark.trim();
        return trimmed.length() > MAX_REMARK_LENGTH ? trimmed.substring(0, MAX_REMARK_LENGTH) : trimmed;
    }

    private static String shipNote(ShipBody body) {
        if (body == null) {
            return null;
        }
        StringBuilder note = new StringBuilder();
        if (hasText(body.logisticsNo())) {
            note.append("物流单号 ").append(body.logisticsNo().trim());
        }
        if (hasText(body.carrier())) {
            if (!note.isEmpty()) {
                note.append(" / ");
            }
            note.append("承运方 ").append(body.carrier().trim());
        }
        return note.isEmpty() ? null : note.toString();
    }

    // ------------------------------------------------------------------
    // 共用：杂项
    // ------------------------------------------------------------------

    /**
     * 在售校验（父验收 GAP2）：PROD 契约 {@code ItemStatus} 五值
     * {@code DRAFT/REVIEWING/LISTED/DELISTED/FORCE_DELISTED}，只有 {@code LISTED} 可下单。
     *
     * <p>商品<b>存在但不可售</b> → {@code 422 + 3007}（状态不允许），<b>不</b>用 404——404 会让前端
     * 以为「商品没了」，而实际是「还没上架/已下架」。</p>
     */
    static void requireOnSale(ProdItemInfo item) {
        if (!ITEM_STATUS_LISTED.equals(item.status())) {
            throw new TradeBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                    "商品非在售状态，不可下单：itemId=" + item.itemId() + " status=" + item.status());
        }
    }

    /**
     * 幂等唯一键冲突判定：cause 链里的 {@link SQLIntegrityConstraintViolationException}（1062）
     * 且约束名是 {@code uk_idem}。
     *
     * <p><b>为什么只认 uk_idem</b>：订单 + 托管 + 事件是同一次 insert，主键/托管唯一键冲突是
     * 程序缺陷（雪花号撞车、托管重复），必须按 500 暴露，不能伪装成「幂等冲突」让买家以为
     * 请求被正常挡下。</p>
     */
    static boolean isIdemKeyConflict(Throwable error) {
        Throwable current = error;
        int depth = 0;
        while (current != null && depth < 8) {
            if (current instanceof SQLIntegrityConstraintViolationException violation) {
                String message = violation.getMessage();
                return message != null && message.contains("uk_idem");
            }
            current = current.getCause();
            depth++;
        }
        return false;
    }

    /** UTC 墙钟、毫秒精度（与 {@code DATETIME(3)} 对齐，避免内存值比库值多出纳秒导致比较不一致）。 */
    private static LocalDateTime utcNow() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    private static void sleepQuietly(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** 当前配置的服务费率（只读视图，供日志/测试用）。 */
    public BigDecimal feeRate() {
        return feeRate;
    }
}