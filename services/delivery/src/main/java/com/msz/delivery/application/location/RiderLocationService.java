package com.msz.delivery.application.location;

import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.application.track.TrackChainWriter;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.model.DeliveryErrorReason;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import com.msz.delivery.pojo.dto.RiderLocationRequest;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.vo.RiderLocationAckView;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 骑手位置心跳用例（任务 5.1；契约 {@code POST /delivery/rider/location}）。
 *
 * <p><b>判定顺序（一旦拒绝就不产生任何副作用）</b>：</p>
 * <ol>
 *   <li>必填面兜底：{@code orderId}/{@code lng}/{@code lat} 缺失 → {@code 400 + 1001}；</li>
 *   <li>订单不存在 → {@code 404 + 3006}；</li>
 *   <li>非本单骑手（{@code X-User-Id != delivery_order.rider_account_id}，含未分配骑手）
 *       → {@code 403 + 2002}（design D3，越权即拒）；</li>
 *   <li>订单非 {@code DELIVERING}（送达/取消后）→ {@code 422 + 3007} 且
 *       {@code reason=STATUS_NOT_ALLOWED}；</li>
 *   <li>同骑手去重窗口内重复心跳 → {@code 429 + 2004}，<b>不追加轨迹、不刷新位置</b>
 *       （D11：{@code setNx("rider:hb:{riderId}", 服务端毫秒, 窗口秒)} 失败即限流）；</li>
 *   <li>受理：刷新 Redis 实时位置（{@code rider:loc:{rider_id}}，TTL 取配置）→ 轨迹入链
 *       （同一事务：锁锚点 → 追加点 → 更新链尾，{@link TrackChainWriter}）。</li>
 * </ol>
 *
 * <p><b>Redis 降级（任务 5.4）</b>：去重与位置写入的 Redis 异常只打 WARN，不改变受理结果——
 * 去重退化为「不去重」、实时位置退化为「不可读」，轨迹写入（数据库）照常完成；只有数据库失败
 * 才会让本次心跳失败。这与 design「Redis 不可用时不阻断核心写入」同姿态。</p>
 *
 * <p><b>时间</b>：{@code acceptedAt}、{@code delivery_track.at}、哈希链时间戳都用服务端 UTC 时刻；
 * 客户端 {@code at} 只作契约兼容字段，不参与去重与哈希（design 风险条：客户端 at 可伪造）。</p>
 *
 * <p><b>分层</b>（07 号 G-05）：只 import {@code domain}/{@code pojo}/{@code repository}/{@code config}
 * 与 {@code _common} 端口，不 import {@code controller}/{@code infrastructure}。</p>
 */
@Service
public class RiderLocationService {

    /** 心跳去重键前缀（D11：{@code rider:hb:{riderId}}）。 */
    public static final String HEARTBEAT_KEY_PREFIX = "rider:hb:";

    /** 可上报心跳的唯一订单状态（本期建单即 {@code DELIVERING}，design D4）。 */
    public static final String STATUS_DELIVERING = "DELIVERING";

    private static final Logger log = LoggerFactory.getLogger(RiderLocationService.class);

    private final DeliveryOrderMapper orderMapper;
    private final StringRedisOps redisOps;
    private final DeliveryProperties properties;
    private final RiderLocationStore locationStore;
    private final TrackChainWriter trackChainWriter;

    public RiderLocationService(DeliveryOrderMapper orderMapper,
                                StringRedisOps redisOps,
                                DeliveryProperties properties,
                                RiderLocationStore locationStore,
                                TrackChainWriter trackChainWriter) {
        this.orderMapper = Objects.requireNonNull(orderMapper, "orderMapper");
        this.redisOps = Objects.requireNonNull(redisOps, "redisOps");
        this.properties = Objects.requireNonNull(properties, "properties");
        this.locationStore = Objects.requireNonNull(locationStore, "locationStore");
        this.trackChainWriter = Objects.requireNonNull(trackChainWriter, "trackChainWriter");
    }

    /**
     * 受理一次骑手位置心跳。
     *
     * @param riderAccountId 调用方账号（网关注入的 {@code X-User-Id}，已解析为 long）
     * @param request        心跳报文
     * @return 受理结果（{@code orderId} + 服务端 {@code acceptedAt}）
     * @throws DeliveryBusinessException 1001 / 3006 / 2002 / 3007 / 2004
     */
    public RiderLocationAckView report(long riderAccountId, RiderLocationRequest request) {
        validate(request);
        DeliveryOrderEntity order = orderMapper.selectByOrderId(request.orderId());
        if (order == null) {
            throw new DeliveryBusinessException(DeliveryErrorCode.OBJECT_NOT_FOUND, null,
                    "配送单不存在: " + request.orderId());
        }
        if (order.getRiderAccountId() == null || order.getRiderAccountId() != riderAccountId) {
            throw new DeliveryBusinessException(DeliveryErrorCode.FORBIDDEN, null,
                    "非本单骑手：riderAccountId=" + riderAccountId + " orderId=" + order.getOrderId());
        }
        if (!STATUS_DELIVERING.equals(order.getStatus())) {
            throw new DeliveryBusinessException(DeliveryErrorCode.STATUS_NOT_ALLOWED,
                    DeliveryErrorReason.STATUS_NOT_ALLOWED,
                    "订单非配送中，拒绝心跳: orderId=" + order.getOrderId() + " status=" + order.getStatus());
        }
        if (!admitHeartbeat(order.getRiderId())) {
            throw new DeliveryBusinessException(DeliveryErrorCode.RATE_LIMITED, null,
                    "心跳去重窗口内重复上报: riderId=" + order.getRiderId());
        }

        LocalDateTime now = serverNow();
        String updatedAt = LocationTimeFormat.isoUtc(now);

        degradeQuietly("实时位置写入", order.getOrderId(), () -> locationStore.save(order, request.lng(), request.lat(), updatedAt));

        trackChainWriter.append(order.getOrderId(), order.getCreatedAt(), request.lng(), request.lat());

        return new RiderLocationAckView(order.getOrderId(), updatedAt);
    }

    /**
     * 心跳去重（D11）：窗口内同骑手只放行一次。
     *
     * <p>Redis 不可用（抛异常）或返回 {@code null} 时<b>放行</b>（降级为不去重），并打 WARN；
     * 去重只是限流辅助，不得让 Redis 故障把心跳整体拒绝。</p>
     *
     * @param riderId 骑手编号（{@code rider:hb:{riderId}} 的键成分）
     * @return {@code true} 受理；{@code false} 窗口内重复
     */
    private boolean admitHeartbeat(String riderId) {
        if (riderId == null || riderId.isBlank()) {
            log.warn("订单缺少 rider_id，心跳去重降级为不去重");
            return true;
        }
        try {
            Boolean first = redisOps.setNx(HEARTBEAT_KEY_PREFIX + riderId,
                    Long.toString(System.currentTimeMillis()),
                    properties.effectiveHeartbeatDedupeSeconds());
            return !Boolean.FALSE.equals(first);
        } catch (RuntimeException failure) {
            log.warn("心跳去重降级为不去重（Redis 不可用）: riderId={} 原因={}", riderId, failure.toString());
            return true;
        }
    }

    /** 实时位置写入失败只降级，不影响心跳受理与轨迹写入（任务 5.4）。 */
    private static void degradeQuietly(String action, String orderId, Runnable work) {
        try {
            work.run();
        } catch (RuntimeException failure) {
            log.warn("{}降级（Redis 不可用，位置暂不可用）: orderId={} 原因={}", action, orderId, failure.toString());
        }
    }

    /** 服务端必填兜底（Controller 的 {@code @Valid} 之外，直接调用用例也不会写脏数据）。 */
    private static void validate(RiderLocationRequest request) {
        if (request == null) {
            throw missing("请求体缺失");
        }
        if (request.orderId() == null || request.orderId().isBlank()) {
            throw missing("orderId 缺失");
        }
        if (request.lng() == null || request.lat() == null) {
            throw missing("lng 或 lat 缺失");
        }
    }

    private static DeliveryBusinessException missing(String detail) {
        return new DeliveryBusinessException(DeliveryErrorCode.PARAM_MISSING, null, detail);
    }

    /** 服务端 UTC 毫秒时间（去重值、受理时间与哈希链时间同源）。 */
    private static LocalDateTime serverNow() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }
}