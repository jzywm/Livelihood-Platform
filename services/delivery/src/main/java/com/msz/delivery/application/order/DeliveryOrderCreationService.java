package com.msz.delivery.application.order;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import com.msz.delivery.pojo.dto.DeliveryItemRequest;
import com.msz.delivery.pojo.dto.DeliveryPointRequest;
import com.msz.delivery.pojo.dto.InternalOrderCreateRequest;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.math.BigDecimal;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.exceptions.PersistenceException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 内部建单用例（任务 4.1 / 4.2 / 4.3；契约 {@code POST /delivery/internal/orders}，
 * {@code services/delivery/docs/openapi.yaml} 的 {@code x-external-interfaces}）。
 *
 * <p><b>四件事，按此顺序</b>：</p>
 * <ol>
 *   <li><b>坐标与必填校验</b>（4.3 / design D2）：缺取货点或收货点任一经纬度、经纬度越界
 *       （经度 {@code -180~180}、纬度 {@code -90~90}）→ {@code 400 + 1001}，<b>不落单</b>。
 *       与 {@code @Valid} 同口径兜底：即使调用方绕过 Web 层直接调本用例，也不会写出脏单。</li>
 *   <li><b>幂等重放</b>（D8）：先按 {@code trade_order_id} 回查，命中即返回首次的
 *       {@code orderId}/{@code status}（{@code Idempotency-Key} 相同或不同都一样），<b>不产生第二张单</b>。</li>
 *   <li><b>同键不同意图</b>（R18）：{@code StringRedisOps#setNx("delivery:idem:"+key, tradeOrderId, 86400)}；
 *       已存在且值 ≠ 本次 {@code tradeOrderId} → {@code 409 + 3008}。Redis 抛异常时<b>跳过守卫</b>
 *       继续建单并打 WARN——正确性锚点始终是 {@code uk_trade_order}，不是缓存。</li>
 *   <li><b>建单即配送中</b>（D4）：{@link DeliveryOrderCreationWriter} 在同一事务内写
 *       {@code delivery_order}（{@code status=DELIVERING}）与一条 {@code STATUS_CHANGE}
 *       （{@code operator_type=SYSTEM}）事件；唯一键并发冲突时回查首单返回（不冒 500、不冒 409）。</li>
 * </ol>
 *
 * <p><b>骑手身份</b>（design D3）：{@code rider_account_id} 取请求值；{@code rider_id} 写固定演示值
 * {@value #DEMO_RIDER_ID}（本期不建 {@code rider_profile}，该列只作展示/派单凭据）。</p>
 *
 * <p><b>金额</b>（父 agent 裁决 R4 / 红线 R-01）：契约无 {@code totalAmount}/{@code deliveryFee}，
 * 本类也不写这两列，由库默认 {@code 0.00} 占位——DELIVERY 不计算、不结算金额。</p>
 *
 * <p><b>分层</b>（07 号 G-05）：只依赖 {@code domain} / {@code pojo} / {@code repository} 与
 * {@code _common} 的端口（{@link StringRedisOps} / {@link IdGenerator}），import 不经
 * {@code controller} / {@code infrastructure}。</p>
 */
@Service
public class DeliveryOrderCreationService {

    /** 建单后的唯一可达状态（design D4：建单即配送中）。 */
    public static final String STATUS_DELIVERING = "DELIVERING";

    /**
     * 本期固定演示骑手编号（design D3）：{@code rider_id} 是展示/派单凭据，本期无 {@code rider_profile}
     * 可供分配，取 {@code er.md} / 契约示例值 {@code r_20260901001}；真实派单能力属 33 个不做项。
     */
    public static final String DEMO_RIDER_ID = "r_20260901001";

    /** 系统事件 {@code reason} 逐字文案（D4 / 4.2：注明演示口径，见 P-34）。 */
    public static final String CREATED_REASON = "演示口径：跳过支付/接单/备货，见 P-34";

    /** 幂等键指纹前缀（R18：{@code delivery:idem:{Idempotency-Key}} → {@code tradeOrderId}）。 */
    static final String IDEMPOTENCY_KEY_PREFIX = "delivery:idem:";

    /** 幂等键指纹 TTL 24h（R18）。 */
    static final long IDEMPOTENCY_TTL_SECONDS = 86_400L;

    private static final String ACTION_STATUS_CHANGE = "STATUS_CHANGE";
    private static final String OPERATOR_SYSTEM = "SYSTEM";
    private static final String SYSTEM_OPERATOR_ID = "system";
    private static final BigDecimal LNG_MIN = new BigDecimal("-180");
    private static final BigDecimal LNG_MAX = new BigDecimal("180");
    private static final BigDecimal LAT_MIN = new BigDecimal("-90");
    private static final BigDecimal LAT_MAX = new BigDecimal("90");
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Logger log = LoggerFactory.getLogger(DeliveryOrderCreationService.class);

    private final DeliveryOrderMapper orderMapper;
    private final DeliveryOrderCreationWriter writer;
    private final StringRedisOps redisOps;
    private final IdGenerator idGenerator;

    public DeliveryOrderCreationService(DeliveryOrderMapper orderMapper,
                                       DeliveryOrderCreationWriter writer,
                                       StringRedisOps redisOps,
                                       IdGenerator idGenerator) {
        this.orderMapper = Objects.requireNonNull(orderMapper, "orderMapper");
        this.writer = Objects.requireNonNull(writer, "writer");
        this.redisOps = Objects.requireNonNull(redisOps, "redisOps");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
    }

    /**
     * 受理建单（首次落库 / 同一交易单重放 / 同键不同意图拒绝）。
     *
     * @param request        建单报文（契约七个必填项）
     * @param idempotencyKey {@code Idempotency-Key} 请求头（缺失/空白 → {@code 400 + 1001}）
     * @return 首次落库的配送单；重放时是首次那张单（{@code orderId}/{@code status} 不变）
     * @throws DeliveryBusinessException 1001（必填/坐标缺失或越界）、3008（同键不同意图）
     */
    public DeliveryOrderEntity create(InternalOrderCreateRequest request, String idempotencyKey) {
        validate(request);
        String key = requireIdempotencyKey(idempotencyKey);
        String tradeOrderId = request.tradeOrderId();

        DeliveryOrderEntity existing = orderMapper.selectByTradeOrderId(tradeOrderId);
        if (existing != null) {
            log.info("建单重放：tradeOrderId={} 已存在配送单 {}，直接返回首次结果（不产生第二张单）",
                    tradeOrderId, existing.getOrderId());
            return existing;
        }

        guardSameKeyDifferentIntent(key, tradeOrderId);

        DeliveryOrderEntity order = newOrder(request);
        DeliveryOrderEventEntity event = newCreatedEvent(order);
        try {
            writer.write(order, event);
        } catch (PersistenceException failure) {
            if (isTradeOrderConflict(failure)) {
                DeliveryOrderEntity first = orderMapper.selectByTradeOrderId(tradeOrderId);
                if (first != null) {
                    log.info("建单并发冲突：tradeOrderId={} 命中 uk_trade_order，返回并发胜出的首单 {}",
                            tradeOrderId, first.getOrderId());
                    return first;
                }
            }
            throw failure;
        }
        return order;
    }

    // ── 4.3 必填与坐标校验 ───────────────────────────────────────────────────

    /** 必填面与坐标口径兜底校验（缺任一必填 → 1001；不触库、不触 Redis）。 */
    private static void validate(InternalOrderCreateRequest request) {
        if (request == null) {
            throw missing("请求体缺失");
        }
        if (isBlank(request.tradeOrderId())) {
            throw missing("tradeOrderId 缺失");
        }
        if (request.consumerId() == null) {
            throw missing("consumerId 缺失");
        }
        if (isBlank(request.merchantId())) {
            throw missing("merchantId 缺失");
        }
        if (request.riderAccountId() == null) {
            throw missing("riderAccountId 缺失");
        }
        validatePoint("merchantPickup", request.merchantPickup());
        validatePoint("address", request.address());
        if (request.items() == null || request.items().isEmpty()) {
            throw missing("items 缺失");
        }
        for (DeliveryItemRequest item : request.items()) {
            if (item == null || isBlank(item.itemId()) || item.qty() == null || item.qty() < 1) {
                throw missing("items 元素非法（itemId 必填、qty 最小 1）");
            }
        }
    }

    /** 单点校验：对象、详情、经纬度缺一即 1001；越界同码（契约把越界并入 400 + 1001）。 */
    private static void validatePoint(String field, DeliveryPointRequest point) {
        if (point == null) {
            throw missing(field + " 缺失");
        }
        if (isBlank(point.detail())) {
            throw missing(field + ".detail 缺失");
        }
        if (point.lng() == null || point.lat() == null) {
            throw missing(field + " 经度或纬度缺失");
        }
        if (point.lng().compareTo(LNG_MIN) < 0 || point.lng().compareTo(LNG_MAX) > 0) {
            throw missing(field + ".lng 越界（-180~180）: " + point.lng().toPlainString());
        }
        if (point.lat().compareTo(LAT_MIN) < 0 || point.lat().compareTo(LAT_MAX) > 0) {
            throw missing(field + ".lat 越界（-90~90）: " + point.lat().toPlainString());
        }
    }

    private static String requireIdempotencyKey(String idempotencyKey) {
        if (isBlank(idempotencyKey)) {
            throw missing("Idempotency-Key 缺失");
        }
        return idempotencyKey.trim();
    }

    private static DeliveryBusinessException missing(String detail) {
        return new DeliveryBusinessException(DeliveryErrorCode.PARAM_MISSING, null, detail);
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    // ── R18 同键不同意图守卫 ─────────────────────────────────────────────────

    /**
     * {@code 409 + 3008} 守卫：幂等键指纹已绑定<b>另一个</b> {@code tradeOrderId} 即冲突。
     *
     * <p><b>Redis 不可用时跳过</b>（R18）：守卫只防误用，正确性由 {@code uk_trade_order} 保证；
     * 缓存故障不得阻断核心写入，只打 WARN 留痕。</p>
     */
    private void guardSameKeyDifferentIntent(String idempotencyKey, String tradeOrderId) {
        String redisKey = IDEMPOTENCY_KEY_PREFIX + idempotencyKey;
        try {
            Boolean first = redisOps.setNx(redisKey, tradeOrderId, IDEMPOTENCY_TTL_SECONDS);
            if (Boolean.TRUE.equals(first)) {
                return;
            }
            String boundTradeOrderId = redisOps.get(redisKey);
            if (boundTradeOrderId != null && !boundTradeOrderId.equals(tradeOrderId)) {
                throw new DeliveryBusinessException(DeliveryErrorCode.IDEMPOTENCY_CONFLICT, null,
                        "同一 Idempotency-Key 已绑定其它 tradeOrderId: " + redisKey);
            }
        } catch (DeliveryBusinessException conflict) {
            throw conflict;
        } catch (RuntimeException failure) {
            log.warn("幂等键守卫跳过（Redis 不可用，正确性由 uk_trade_order 保证）：key={} 原因={}",
                    redisKey, failure.toString());
        }
    }

    // ── 行组装 ───────────────────────────────────────────────────────────────

    /** 新建配送单行（{@code status=DELIVERING}、坐标齐全、金额两列不写走库默认 0.00）。 */
    private DeliveryOrderEntity newOrder(InternalOrderCreateRequest request) {
        LocalDateTime now = now();
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(DeliveryOrderNumbers.toApi(idGenerator.nextId()));
        order.setTradeOrderId(request.tradeOrderId());
        order.setConsumerId(request.consumerId());
        order.setMerchantId(request.merchantId());
        order.setMerchantPickupLng(request.merchantPickup().lng());
        order.setMerchantPickupLat(request.merchantPickup().lat());
        order.setMerchantPickupDetail(request.merchantPickup().detail());
        order.setAddressLng(request.address().lng());
        order.setAddressLat(request.address().lat());
        order.setAddressDetail(request.address().detail());
        order.setItems(itemsJson(request.items()));
        order.setStatus(STATUS_DELIVERING);
        order.setRiderId(DEMO_RIDER_ID);
        order.setRiderAccountId(request.riderAccountId());
        order.setCreatedAt(now);
        return order;
    }

    /** 与订单同批落库的 {@code STATUS_CHANGE} 系统事件（D4：初始态无 {@code from_status}）。 */
    private DeliveryOrderEventEntity newCreatedEvent(DeliveryOrderEntity order) {
        DeliveryOrderEventEntity event = new DeliveryOrderEventEntity();
        event.setEventId(idGenerator.nextId("delivery.order.event"));
        event.setOrderId(order.getOrderId());
        event.setAction(ACTION_STATUS_CHANGE);
        event.setFromStatus(null);
        event.setToStatus(STATUS_DELIVERING);
        event.setOperatorType(OPERATOR_SYSTEM);
        event.setOperatorId(SYSTEM_OPERATOR_ID);
        event.setReason(CREATED_REASON);
        event.setOccurredAt(order.getCreatedAt());
        event.setCreatedAt(order.getCreatedAt());
        return event;
    }

    /** 商品清单 → {@code delivery_order.items} 的 JSON 文本（{@code [{itemId, qty}]}）。 */
    private static String itemsJson(List<DeliveryItemRequest> items) {
        try {
            return JSON.writeValueAsString(items);
        } catch (JsonProcessingException failure) {
            throw new IllegalStateException("delivery_order.items 序列化失败", failure);
        }
    }

    /** 服务端 UTC 毫秒时间（与 {@code serverTimezone=UTC} / DATETIME(3) 口径一致，客户端不传时间）。 */
    private static LocalDateTime now() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }

    // ── uk_trade_order 冲突识别 ──────────────────────────────────────────────

    /** 抛出链上是否有「MySQL 1062 + {@code uk_trade_order}」的唯一键冲突（D8 的并发兜底识别点）。 */
    private static boolean isTradeOrderConflict(Throwable failure) {
        Throwable current = failure;
        while (current != null) {
            if (current instanceof SQLException sql
                    && sql.getErrorCode() == 1062
                    && sql.getMessage() != null
                    && sql.getMessage().contains("uk_trade_order")) {
                return true;
            }
            current = current.getCause();
        }
        return false;
    }
}