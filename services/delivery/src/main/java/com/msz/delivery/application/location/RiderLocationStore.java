package com.msz.delivery.application.location;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.domain.support.TrackRowData;
import com.msz.delivery.pojo.bo.RiderLocationSnapshot;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 实时位置 Redis 读写（er.md §6.6：{@code rider:loc:{rider_id}}，TTL 取
 * {@code delivery.rider-loc-ttl-seconds}，design D10 用 {@link StringRedisOps#set}）。
 *
 * <p><b>键与内层字段照 er.md §6.6</b>：{@code lng} / {@code lat}（string(double)）、
 * {@code online_status}（配送中恒 {@code DELIVERING}）、{@code vehicle_type}（取订单车型要求）、
 * {@code current_order_id}（当前配送单）。另加 {@code updated_at}——契约
 * {@code RiderRealtimeLocation.updatedAt} 是必填项，而 er.md 的字段清单没有时间列；
 * 不引额外键、只在该值内补一个字段（DEVIATION 已在交付说明登记）。</p>
 *
 * <p><b>异常不吞</b>：Redis 故障一律向上抛，由用例层统一降级（design12 §九 / 任务 5.4：
 * 实时位置读取失败返回「位置暂不可用」、心跳受理与轨迹写入不受影响）；本类不假装写成功。</p>
 *
 * <p><b>送达联动</b>（任务 7.2）：{@link #clearCurrentOrderId(String)} 只清 {@code current_order_id}
 * 一个字段；「送达后位置不可见」仍由 {@code RiderLocationQueryService} 的既有 {@code DELIVERING}
 * 闸门判定（R10），不在本类新增「已送达」分支。</p>
 *
 * <p><b>分层</b>（07 号 G-05）：只 import {@code _common} 端口与 {@code pojo}/{@code config}，
 * 不 import {@code controller}/{@code infrastructure}。</p>
 */
@Service
public class RiderLocationStore {

    /** 实时位置键前缀（er.md §6.6，键 {@code rider:loc:{rider_id}}；{@code rider_id} 是 {@code r_} 前缀业务号）。 */
    public static final String KEY_PREFIX = "rider:loc:";

    /** 配送中的在线状态值（er.md §6.6：{@code ONLINE}/{@code DELIVERING}/{@code OFFLINE}）。 */
    public static final String ONLINE_STATUS_DELIVERING = "DELIVERING";

    private static final Logger log = LoggerFactory.getLogger(RiderLocationStore.class);
    private static final ObjectMapper JSON = new ObjectMapper();

    private final StringRedisOps redisOps;
    private final DeliveryProperties properties;

    public RiderLocationStore(StringRedisOps redisOps, DeliveryProperties properties) {
        this.redisOps = Objects.requireNonNull(redisOps, "redisOps");
        this.properties = Objects.requireNonNull(properties, "properties");
    }

    /**
     * 覆盖写实时位置并续期 TTL（每次心跳刷新同键）。
     *
     * @param order     当前配送单（取 {@code rider_id}/{@code order_id}/{@code vehicle_required}）
     * @param lng       经度（归一到数据库精度后存储）
     * @param lat       纬度（同上）
     * @param updatedAt 位置更新时间（UTC，ISO-8601 带 {@code Z}）
     */
    public void save(DeliveryOrderEntity order, BigDecimal lng, BigDecimal lat, String updatedAt) {
        Objects.requireNonNull(order, "order");
        String riderId = order.getRiderId();
        if (riderId == null || riderId.isBlank()) {
            // DELIVERING 的订单必有 rider_id（er.md §6.1：空 = 待派单）；缺失只影响买家看位置，
            // 不阻断心跳受理与轨迹入链（任务的 5.4 姿态：实时位置属可降级能力）。
            log.warn("订单缺少 rider_id，跳过实时位置写入（轨迹仍入链）: orderId={}", order.getOrderId());
            return;
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        // er.md §6.6：lng / lat 以 string(double) 存
        payload.put("lng", TrackRowData.coordinate(lng).toPlainString());
        payload.put("lat", TrackRowData.coordinate(lat).toPlainString());
        payload.put("online_status", ONLINE_STATUS_DELIVERING);
        payload.put("vehicle_type", order.getVehicleRequired());
        payload.put("current_order_id", order.getOrderId());
        payload.put("updated_at", updatedAt);
        redisOps.set(key(riderId), toJson(payload), properties.effectiveRiderLocTtlSeconds());
    }

    /**
     * 清空实时位置值里的 {@code current_order_id}（任务 7.2：送达后联动，er.md §6.6
     * 「current_order_id 当前配送单（配送中时有值）」）。
     *
     * <p><b>只删这一个字段</b>：{@code lng}/{@code lat}/{@code online_status}/{@code vehicle_type}/
     * {@code updated_at} 原样保留，键与 TTL 也不动——送达切断的是「买家还能不能看」，
     * 由数据库状态在 {@code RiderLocationQueryService} 闸门处判定；本方法只负责把
     * 「该骑手还在送这张单」这个运行时标记清掉，避免下一张单的心跳到来前留下过期归属。</p>
     *
     * <p><b>键不存在即无事发生</b>（从未上报 / TTL 已过期）；值不是 JSON 对象属于脏数据，
     * 抛 {@link IllegalStateException} 交调用方降级，不假装清空成功。</p>
     *
     * @param riderId 骑手编号（{@code r_} 前缀）；缺失/空白时视为无位置
     */
    public void clearCurrentOrderId(String riderId) {
        if (riderId == null || riderId.isBlank()) {
            return;
        }
        String raw = redisOps.get(key(riderId));
        if (raw == null) {
            return;
        }
        JsonNode node = fromJson(raw);
        if (!(node instanceof ObjectNode object)) {
            throw new IllegalStateException("实时位置值不是 JSON 对象，无法清空 current_order_id: " + raw);
        }
        object.remove("current_order_id");
        redisOps.set(key(riderId), object.toString(), properties.effectiveRiderLocTtlSeconds());
    }

    /**
     * 读取骑手实时位置。
     *
     * @param riderId 骑手编号（{@code r_} 前缀）；缺失/空白时视为无位置
     * @return 位置快照；键不存在（未上报 / TTL 过期）返回空
     */
    public Optional<RiderLocationSnapshot> find(String riderId) {
        if (riderId == null || riderId.isBlank()) {
            return Optional.empty();
        }
        String raw = redisOps.get(key(riderId));
        if (raw == null) {
            return Optional.empty();
        }
        JsonNode node = fromJson(raw);
        return Optional.of(new RiderLocationSnapshot(
                new BigDecimal(node.path("lng").asText()),
                new BigDecimal(node.path("lat").asText()),
                node.path("updated_at").asText()));
    }

    /** 实时位置键（{@code rider:loc:{rider_id}}）。 */
    public static String key(String riderId) {
        return KEY_PREFIX + riderId;
    }

    private static String toJson(Map<String, Object> payload) {
        try {
            return JSON.writeValueAsString(payload);
        } catch (JsonProcessingException failure) {
            throw new IllegalStateException("实时位置序列化失败", failure);
        }
    }

    private static JsonNode fromJson(String raw) {
        try {
            return JSON.readTree(raw);
        } catch (JsonProcessingException failure) {
            throw new IllegalStateException("实时位置值不是合法 JSON: " + raw, failure);
        }
    }
}