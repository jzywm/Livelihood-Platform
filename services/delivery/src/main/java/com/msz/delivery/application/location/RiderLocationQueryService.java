package com.msz.delivery.application.location;

import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.model.DeliveryErrorReason;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import com.msz.delivery.domain.support.GeoDistance;
import com.msz.delivery.pojo.bo.RiderLocationSnapshot;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.vo.DropoffView;
import com.msz.delivery.pojo.vo.RiderRealtimeLocationView;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.util.Objects;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 买家实时位置查询用例（任务 5.3 / 5.4；契约
 * {@code GET /delivery/orders/{orderId}/rider-location}）。
 *
 * <p><b>判定顺序（拒绝分支一律不返回任何位置）</b>：</p>
 * <ol>
 *   <li>订单不存在 → {@code 404 + 3006}；</li>
 *   <li>非本单买家（{@code X-User-Id != delivery_order.consumer_id}）→ {@code 403 + 2002}；</li>
 *   <li>订单非 {@code DELIVERING}（含 {@code DELIVERED}、{@code CANCELLED}）→ {@code 422 + 3007}
 *       且 {@code reason=LOCATION_NOT_VISIBLE}，<b>不返回最后一次位置</b>（R10：送达即切断）；</li>
 *   <li>仅配送中才读 Redis {@code rider:loc:{rider_id}}，返回经纬度、{@code updatedAt}、
 *       收货点 {@code dropoff} 与直线距离 {@code distanceMeters}。</li>
 * </ol>
 *
 * <p><b>距离口径（任务 3.1 / design D2、D4）</b>：鉴权分支已经加载了订单实体，
 * {@code address_lng/address_lat} 与 Redis 快照坐标都在手边，因此直接复用
 * {@link GeoDistance#meters(java.math.BigDecimal, java.math.BigDecimal, java.math.BigDecimal,
 * java.math.BigDecimal)}（Haversine 球面直线）算一次，{@link Math#round(double)} 取整到米，
 * 与围栏校验同一套算法；<b>不落库、不做路由级距离、不引入跨层依赖</b>。
 * 收货坐标为空（任一为 {@code null}）或收货地址详情为空/blank（历史脏数据）时整组降级：
 * {@code dropoff=null} 且 {@code distanceMeters=null}，原有位置字段照常返回，不抛 500
 * （design Risks + 契约 {@code dropoff.required=[detail,lng,lat]}）。</p>
 *
 * <p><b>Redis 不可用（任务 5.4）</b>：读取异常只打 WARN 并返回空位置，由接入层用
 * {@code 200 + message=位置暂不可用} 表达（不返回 500）；空位置与「从未上报/TTL 过期」同形。</p>
 *
 * <p><b>SSE</b>：本期只一次性 JSON 返回，{@code Accept: text/event-stream} 不改变行为
 * （design D6：开关后置，前端短轮询兜底）。</p>
 *
 * <p><b>分层</b>（07 号 G-05）：只 import {@code domain}/{@code pojo}/{@code repository}。</p>
 */
@Service
public class RiderLocationQueryService {

    /** 买家可见实时位置的唯一订单状态。 */
    public static final String STATUS_DELIVERING = "DELIVERING";

    private static final Logger log = LoggerFactory.getLogger(RiderLocationQueryService.class);

    private final DeliveryOrderMapper orderMapper;
    private final RiderLocationStore locationStore;

    public RiderLocationQueryService(DeliveryOrderMapper orderMapper, RiderLocationStore locationStore) {
        this.orderMapper = Objects.requireNonNull(orderMapper, "orderMapper");
        this.locationStore = Objects.requireNonNull(locationStore, "locationStore");
    }

    /**
     * 查询买家可见的骑手实时位置。
     *
     * @param consumerId 调用方账号（网关注入的 {@code X-User-Id}）
     * @param orderId    配送单号
     * @return 位置视图；Redis 不可用或尚无位置时为空（接入层回 {@code 200 + 位置暂不可用}）
     * @throws DeliveryBusinessException 3006（订单不存在）/ 2002（非本单买家）/ 3007（非配送中）
     */
    public Optional<RiderRealtimeLocationView> locate(long consumerId, String orderId) {
        DeliveryOrderEntity order = orderMapper.selectByOrderId(orderId);
        if (order == null) {
            throw new DeliveryBusinessException(DeliveryErrorCode.OBJECT_NOT_FOUND, null,
                    "配送单不存在: " + orderId);
        }
        if (order.getConsumerId() != consumerId) {
            throw new DeliveryBusinessException(DeliveryErrorCode.FORBIDDEN, null,
                    "非本单买家：consumerId=" + consumerId + " orderId=" + orderId);
        }
        if (!STATUS_DELIVERING.equals(order.getStatus())) {
            throw new DeliveryBusinessException(DeliveryErrorCode.STATUS_NOT_ALLOWED,
                    DeliveryErrorReason.LOCATION_NOT_VISIBLE,
                    "订单已离开配送中，位置不可见: orderId=" + orderId + " status=" + order.getStatus());
        }
        try {
            return locationStore.find(order.getRiderId())
                    .map(snapshot -> toView(order, snapshot));
        } catch (RuntimeException failure) {
            log.warn("实时位置读取降级（Redis 不可用，位置暂不可用）: orderId={} 原因={}",
                    orderId, failure.toString());
            return Optional.empty();
        }
    }

    /** 组装视图：位置四项恒有，收货点与距离按收货坐标是否齐全决定（缺失整组为 {@code null}）。 */
    private static RiderRealtimeLocationView toView(DeliveryOrderEntity order, RiderLocationSnapshot snapshot) {
        DropoffView dropoff = toDropoff(order);
        return new RiderRealtimeLocationView(order.getOrderId(), snapshot.lng(), snapshot.lat(),
                snapshot.updatedAt(), dropoff, toDistanceMeters(dropoff, snapshot));
    }

    /**
     * 收货点视图；{@code address_lng}/{@code address_lat} 任一为空，或 {@code address_detail}
     * 为空/blank，即整组降级（design Risks + 契约硬约束）。
     *
     * <p><b>为什么 detail 也参与降级</b>：契约 {@code RiderRealtimeLocation.dropoff} 的
     * {@code required} 是 {@code [detail, lng, lat]}、{@code detail} 为 string，输出
     * {@code detail:null} 即违约；DB {@code NOT NULL} 只挡正常写入，历史脏数据/迁移态仍可能漏出。
     * 页面文案是「距收货地址 x.x km」，没有收货地址就不该显示距离，故与坐标缺失同支处理
     * （父 agent 裁决：整组降级，极少数脏数据不显示距离可接受）。</p>
     *
     * <p>不打印 {@code detail}（design Risks：日志只记 {@code orderId} 与距离）。</p>
     */
    private static DropoffView toDropoff(DeliveryOrderEntity order) {
        if (order.getAddressLng() == null || order.getAddressLat() == null
                || order.getAddressDetail() == null || order.getAddressDetail().isBlank()) {
            return null;
        }
        return new DropoffView(order.getAddressDetail(), order.getAddressLng(), order.getAddressLat());
    }

    /**
     * 骑手到收货点的直线距离（Haversine，米，{@code Math.round} 取整）。
     *
     * <p>收货点缺失、或快照经纬度异常为空时返回 {@code null}（不抛 500）；同点返回 {@code 0}。</p>
     */
    private static Long toDistanceMeters(DropoffView dropoff, RiderLocationSnapshot snapshot) {
        if (dropoff == null || snapshot.lng() == null || snapshot.lat() == null) {
            return null;
        }
        return Math.round(GeoDistance.meters(
                dropoff.lng(), dropoff.lat(), snapshot.lng(), snapshot.lat()));
    }
}