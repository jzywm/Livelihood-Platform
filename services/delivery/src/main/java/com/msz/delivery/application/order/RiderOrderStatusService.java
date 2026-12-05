package com.msz.delivery.application.order;

import com.msz.common.idgen.IdGenerator;
import com.msz.delivery.application.location.RiderLocationStore;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.model.DeliveryErrorReason;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import com.msz.delivery.domain.support.GeoDistance;
import com.msz.delivery.pojo.bo.RiderLocationSnapshot;
import com.msz.delivery.pojo.dto.RiderOrderStatusRequest;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.pojo.vo.RiderOrderStatusView;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 骑手取货/送达上报用例（任务 7.1 / 7.2 / 7.3；契约
 * {@code POST /delivery/rider/orders/{orderId}/status}，{@code services/delivery/docs/openapi.yaml}）。
 *
 * <p><b>判定顺序（先鉴权，后读距离/写状态；任一拒绝都不产生事件与状态变更）</b>：</p>
 * <ol>
 *   <li>必填面兜底：{@code orderId}/{@code action} 缺失 → {@code 400 + 1001}；</li>
 *   <li>订单不存在 → {@code 404 + 3006}；</li>
 *   <li>非本单骑手（{@code X-User-Id != delivery_order.rider_account_id}，含未分配）
 *       → {@code 403 + 2002}（R19 / design D3，<b>在读取位置与写库之前</b>）；</li>
 *   <li>动作不是 {@code PICKUP}/{@code DELIVERED}，或订单非 {@code DELIVERING}
 *       → {@code 422 + 3007} 且 {@code reason=STATUS_NOT_ALLOWED}（design D4：只允许
 *       {@code DELIVERING → DELIVERED} 一条前进边）；</li>
 *   <li>围栏校验（7.3）：取骑手最近位置 {@code rider:loc:{rider_id}}（er.md §6.6，即 5.1 心跳写入的
 *       那一份），按 Haversine 算与<b>取货点</b>（{@code PICKUP}）或<b>送达点</b>（{@code DELIVERED}）
 *       的球面距离；距离 {@code >} {@code delivery.geofence-radius-m} → {@code 422 + 3007} 且
 *       {@code reason=GEOFENCE_FAILED}，<b>状态与事件都不变</b>。距离 {@code <=} 半径即通过
 *       （父 agent 裁决：正好等于阈值算成功，判定唯一落在 {@link GeoDistance#within}）；</li>
 *   <li>受理：{@code PICKUP} 写 {@code RIDER_PICKUP} 事件（状态仍 {@code DELIVERING}）；
 *       {@code DELIVERED} 在<b>同一事务</b>内推进状态并写 {@code RIDER_DELIVER} 事件
 *       （{@link RiderOrderStatusWriter}），随后清空 Redis 的 {@code current_order_id}
 *       （7.2；买家可见性由 {@code RiderLocationQueryService} 的既有 {@code DELIVERING} 闸门负责，
 *       本类不新增「已送达」分支）。</li>
 * </ol>
 *
 * <p><b>位置不可读的口径</b>：Redis 故障或骑手尚未上报位置时无法证明「在围栏内」，按 fail-closed
 * 判 {@code GEOFENCE_FAILED}（不冒 500、不放行）。这与 5.4「读取失败降级为位置暂不可用」不冲突：
 * 那条是<b>展示</b>降级，这里是<b>写入</b>闸门，无法校验即不得改状态。</p>
 *
 * <p><b>事件字段</b>（er.md §6.2）：{@code action=RIDER_PICKUP/RIDER_DELIVER}、
 * {@code operator_type=RIDER}、{@code operator_id=骑手账号}、
 * {@code from_status=DELIVERING}（取货无状态变更时 {@code to_status} 同为 {@code DELIVERING}）、
 * {@code to_status=DELIVERED}（送达）、{@code reason} 记录本次业务原因（含实测距离与阈值）。
 * 围栏拒绝时<b>不写事件</b>。</p>
 *
 * <p><b>分层</b>（07 号 G-05）：只 import {@code domain}/{@code pojo}/{@code repository}/
 * {@code config} 与 {@code _common} 端口。</p>
 */
@Service
public class RiderOrderStatusService {

    /** 已取货动作（契约 {@code RiderStatusAction}）。 */
    public static final String ACTION_PICKUP = "PICKUP";

    /** 已送达动作（契约 {@code RiderStatusAction}）。 */
    public static final String ACTION_DELIVERED = "DELIVERED";

    /** 上报前的唯一合法状态（design D4：建单即 {@code DELIVERING}）。 */
    public static final String STATUS_DELIVERING = "DELIVERING";

    /** 送达后的状态（design D4：本期唯一可达的前进态）。 */
    public static final String STATUS_DELIVERED = "DELIVERED";

    /** 取货事件动作（er.md §6.2 事件枚举）。 */
    public static final String EVENT_RIDER_PICKUP = "RIDER_PICKUP";

    /** 送达事件动作（er.md §6.2 事件枚举）。 */
    public static final String EVENT_RIDER_DELIVER = "RIDER_DELIVER";

    /** 骑手操作方（er.md §6.2 {@code operator_type} 枚举）。 */
    public static final String OPERATOR_RIDER = "RIDER";

    private static final Logger log = LoggerFactory.getLogger(RiderOrderStatusService.class);

    private final DeliveryOrderMapper orderMapper;
    private final RiderLocationStore locationStore;
    private final RiderOrderStatusWriter writer;
    private final IdGenerator idGenerator;
    private final DeliveryProperties properties;

    public RiderOrderStatusService(DeliveryOrderMapper orderMapper,
                                   RiderLocationStore locationStore,
                                   RiderOrderStatusWriter writer,
                                   IdGenerator idGenerator,
                                   DeliveryProperties properties) {
        this.orderMapper = Objects.requireNonNull(orderMapper, "orderMapper");
        this.locationStore = Objects.requireNonNull(locationStore, "locationStore");
        this.writer = Objects.requireNonNull(writer, "writer");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
        this.properties = Objects.requireNonNull(properties, "properties");
    }

    /**
     * 受理一次骑手取货/送达上报。
     *
     * @param riderAccountId 调用方账号（网关注入的 {@code X-User-Id}，已解析为 long）
     * @param orderId        配送单号（路径参数）
     * @param request        上报报文（{@code action} 必填）
     * @return 上报后的 {@code orderId} + {@code status}
     * @throws DeliveryBusinessException 1001 / 3006 / 2002 / 3007（{@code STATUS_NOT_ALLOWED}
     *         或 {@code GEOFENCE_FAILED}）
     */
    public RiderOrderStatusView report(long riderAccountId, String orderId,
                                       RiderOrderStatusRequest request) {
        validate(orderId, request);
        String action = request.action().trim();

        DeliveryOrderEntity order = orderMapper.selectByOrderId(orderId);
        if (order == null) {
            throw new DeliveryBusinessException(DeliveryErrorCode.OBJECT_NOT_FOUND, null,
                    "配送单不存在: " + orderId);
        }
        // R19 / D3：先鉴权——越权请求不得读位置、不得写状态或事件
        if (order.getRiderAccountId() == null || order.getRiderAccountId() != riderAccountId) {
            throw new DeliveryBusinessException(DeliveryErrorCode.FORBIDDEN, null,
                    "非本单骑手：riderAccountId=" + riderAccountId + " orderId=" + order.getOrderId());
        }
        if (!STATUS_DELIVERING.equals(order.getStatus())) {
            throw new DeliveryBusinessException(DeliveryErrorCode.STATUS_NOT_ALLOWED,
                    DeliveryErrorReason.STATUS_NOT_ALLOWED,
                    "订单非配送中，拒绝上报: orderId=" + orderId + " status=" + order.getStatus());
        }
        boolean pickup = ACTION_PICKUP.equals(action);
        if (!pickup && !ACTION_DELIVERED.equals(action)) {
            throw new DeliveryBusinessException(DeliveryErrorCode.STATUS_NOT_ALLOWED,
                    DeliveryErrorReason.STATUS_NOT_ALLOWED,
                    "非法上报动作（仅 PICKUP / DELIVERED）: action=" + action + " orderId=" + orderId);
        }

        checkGeofence(order, pickup);

        LocalDateTime now = serverNow();
        String toStatus = pickup ? STATUS_DELIVERING : STATUS_DELIVERED;
        DeliveryOrderEventEntity event = newEvent(order, riderAccountId, action, toStatus, now);
        if (pickup) {
            writer.recordPickup(event);
            return new RiderOrderStatusView(order.getOrderId(), STATUS_DELIVERING);
        }
        writer.markDelivered(order.getOrderId(), STATUS_DELIVERING, STATUS_DELIVERED, event);
        clearCurrentOrderQuietly(order);
        return new RiderOrderStatusView(order.getOrderId(), STATUS_DELIVERED);
    }

    // ── 7.3 围栏校验 ─────────────────────────────────────────────────────────

    /**
     * 围栏校验：骑手最近位置与取货点/送达点的球面距离必须 {@code <= 半径}。
     *
     * <p>{@code PICKUP} 对 {@code merchant_pickup_lng/lat}，{@code DELIVERED} 对
     * {@code address_lng/lat}（er.md §6.1 的真实列名）。位置不可读、目标坐标缺失都按
     * {@code GEOFENCE_FAILED} fail-closed（拒绝不产生任何写入）。</p>
     */
    private void checkGeofence(DeliveryOrderEntity order, boolean pickup) {
        BigDecimal targetLng = pickup ? order.getMerchantPickupLng() : order.getAddressLng();
        BigDecimal targetLat = pickup ? order.getMerchantPickupLat() : order.getAddressLat();
        String point = pickup ? "取货点" : "送达点";
        if (targetLng == null || targetLat == null) {
            throw geofenceFailed(order, point, "订单缺少" + point + "坐标，无法完成围栏校验", -1.0d);
        }

        Optional<RiderLocationSnapshot> position;
        try {
            position = locationStore.find(order.getRiderId());
        } catch (RuntimeException failure) {
            log.warn("骑手实时位置读取失败，围栏校验按失败拒绝（fail-closed）: orderId={} 原因={}",
                    order.getOrderId(), failure.toString());
            position = Optional.empty();
        }
        if (position.isEmpty()) {
            throw geofenceFailed(order, point, "骑手最近位置不可用（未上报或已过期），无法完成围栏校验", -1.0d);
        }

        RiderLocationSnapshot snapshot = position.get();
        double distance = GeoDistance.meters(
                snapshot.lng(), snapshot.lat(), targetLng, targetLat);
        int radius = properties.effectiveGeofenceRadiusM();
        if (!GeoDistance.within(distance, radius)) {
            throw geofenceFailed(order, point, "超出围栏", distance);
        }
        log.debug("围栏校验通过: orderId={} {}={}m 半径={}m", order.getOrderId(), point,
                String.format(Locale.ROOT, "%.1f", distance), radius);
    }

    private static DeliveryBusinessException geofenceFailed(DeliveryOrderEntity order, String point,
                                                           String cause, double distance) {
        String measured = distance < 0
                ? "距离=不可测"
                : String.format(Locale.ROOT, "距离=%.1fm", distance);
        return new DeliveryBusinessException(DeliveryErrorCode.STATUS_NOT_ALLOWED,
                DeliveryErrorReason.GEOFENCE_FAILED,
                "围栏校验失败(" + cause + "): orderId=" + order.getOrderId() + " " + point
                        + " " + measured);
    }

    // ── 7.2 送达联动：清空 Redis current_order_id ────────────────────────────

    /**
     * 送达后清空实时位置里的 {@code current_order_id}（er.md §6.6）。
     *
     * <p><b>为什么降级</b>：买家可见性的权威判定是数据库 {@code status}（
     * {@code RiderLocationQueryService} 的 {@code DELIVERING} 闸门，R10）；Redis 只是运行时标记，
     * 写失败不得让已经落库的送达失败（与 5.4「Redis 不可用不阻断核心写入」同一姿态），
     * 只打 WARN 留痕。</p>
     */
    private void clearCurrentOrderQuietly(DeliveryOrderEntity order) {
        try {
            locationStore.clearCurrentOrderId(order.getRiderId());
        } catch (RuntimeException failure) {
            log.warn("送达后清空 current_order_id 降级（Redis 不可用）: orderId={} 原因={}",
                    order.getOrderId(), failure.toString());
        }
    }

    // ── 事件组装 ─────────────────────────────────────────────────────────────

    /**
     * 组装骑手事件（er.md §6.2）：{@code RIDER_PICKUP} / {@code RIDER_DELIVER}，
     * {@code operator_type=RIDER}、{@code operator_id=骑手账号}。
     *
     * <p>取货不改变状态，{@code from_status}/{@code to_status} 同为 {@code DELIVERING}
     * （时间轴的 {@code status} 仍是可读的当前态）；送达为 {@code DELIVERING → DELIVERED}。</p>
     */
    private DeliveryOrderEventEntity newEvent(DeliveryOrderEntity order, long riderAccountId,
                                              String action, String toStatus, LocalDateTime now) {
        boolean pickup = ACTION_PICKUP.equals(action);
        DeliveryOrderEventEntity event = new DeliveryOrderEventEntity();
        event.setEventId(idGenerator.nextId("delivery.order.event"));
        event.setOrderId(order.getOrderId());
        event.setAction(pickup ? EVENT_RIDER_PICKUP : EVENT_RIDER_DELIVER);
        event.setFromStatus(STATUS_DELIVERING);
        event.setToStatus(toStatus);
        event.setOperatorType(OPERATOR_RIDER);
        event.setOperatorId(Long.toString(riderAccountId));
        event.setReason(pickup
                ? "骑手取货上报：已在取货点围栏内（" + properties.effectiveGeofenceRadiusM() + "m）"
                : "骑手送达上报：已在送达点围栏内（" + properties.effectiveGeofenceRadiusM() + "m）");
        event.setOccurredAt(now);
        event.setCreatedAt(now);
        return event;
    }

    // ── 必填兜底与时间 ───────────────────────────────────────────────────────

    /** 必填面兜底（Controller 的 {@code @Valid} 之外，直接调用用例也不会写脏数据）。 */
    private static void validate(String orderId, RiderOrderStatusRequest request) {
        if (orderId == null || orderId.isBlank()) {
            throw missing("orderId 缺失");
        }
        if (request == null) {
            throw missing("请求体缺失");
        }
        if (request.action() == null || request.action().isBlank()) {
            throw missing("action 缺失");
        }
    }

    private static DeliveryBusinessException missing(String detail) {
        return new DeliveryBusinessException(DeliveryErrorCode.PARAM_MISSING, null, detail);
    }

    /** 服务端 UTC 毫秒时间（与 {@code serverTimezone=UTC} / DATETIME(3) 口径一致）。 */
    private static LocalDateTime serverNow() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }
}