package com.msz.delivery.application.location;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.domain.support.GeoDistance;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.vo.RiderRealtimeLocationView;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.1 的<b>用例层</b>验收：{@code RiderRealtimeLocationView} 增收货点与直线距离。
 *
 * <p>覆盖 spec「买家实时位置授权与送达即切断」中与距离相关的三条：</p>
 * <ol>
 *   <li>{@code samePointReturnsZeroDistance} —— 骑手与收货点同点 → {@code distanceMeters=0}，不报错；</li>
 *   <li>{@code normalTwoPointsMatchHaversine} —— 普通两点 → 距离与 {@code GeoDistance.meters(...)}
 *       重算相差不超过 1 米，且等于 {@code Math.round} 的取整值；</li>
 *   <li>{@code missingDropoffCoordinatesDegradeToNull} —— 收货坐标缺失（经度/纬度任一为空）→
 *       {@code dropoff=null} 且 {@code distanceMeters=null}，原有位置字段照常返回、不抛 500；</li>
 *   <li>{@code blankAddressDetailDegradesToNull} —— 收货坐标齐全但 {@code address_detail}
 *       为 null/blank → 同样整组降级，不输出违约的 {@code detail:null}（契约
 *       {@code dropoff.required=[detail,lng,lat]}）。</li>
 * </ol>
 *
 * <p>用真实 {@link RiderLocationStore} + 进程内 Redis 替身（{@link InMemoryStringRedisOps}），
 * 只 mock {@link DeliveryOrderMapper}，不连真库、不连真 Redis。</p>
 */
class RiderLocationQueryServiceTest {

    private static final String ORDER_ID = "D-UT-DIST-1";

    private static final String RIDER_ID = "r_20260901001";

    private static final long CONSUMER_ID = 1001L;

    private static final BigDecimal ADDRESS_LNG = new BigDecimal("114.511000");

    private static final BigDecimal ADDRESS_LAT = new BigDecimal("38.042000");

    private static final String ADDRESS_DETAIL = "裕华区 XX 路 88 号";

    private static final String UPDATED_AT = "2026-11-30T12:00:00Z";

    private DeliveryOrderMapper orderMapper;
    private InMemoryStringRedisOps redisOps;
    private RiderLocationQueryService service;

    @BeforeEach
    void setUp() {
        DeliveryProperties properties = new DeliveryProperties("test-internal-token", 200, 1L, 60L,
                new DeliveryProperties.Redis(""));
        orderMapper = mock(DeliveryOrderMapper.class);
        redisOps = new InMemoryStringRedisOps();
        service = new RiderLocationQueryService(orderMapper,
                new RiderLocationStore(redisOps, properties));
    }

    @Test
    @DisplayName("3.1 骑手与收货点同点 → distanceMeters=0，收货点照常返回")
    void samePointReturnsZeroDistance() {
        DeliveryOrderEntity order = deliveringOrder(ADDRESS_LNG, ADDRESS_LAT);
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order);
        saveLocation(ADDRESS_LNG, ADDRESS_LAT);

        RiderRealtimeLocationView view = service.locate(CONSUMER_ID, ORDER_ID).orElseThrow();

        assertThat(view.distanceMeters()).isEqualTo(0L);
        assertThat(view.dropoff()).isNotNull();
        assertThat(view.dropoff().detail()).isEqualTo(ADDRESS_DETAIL);
        assertThat(view.dropoff().lng()).isEqualByComparingTo(ADDRESS_LNG);
        assertThat(view.dropoff().lat()).isEqualByComparingTo(ADDRESS_LAT);
        assertThat(view.lng()).isEqualByComparingTo(ADDRESS_LNG);
        assertThat(view.lat()).isEqualByComparingTo(ADDRESS_LAT);
    }

    @Test
    @DisplayName("3.1 普通两点 → distanceMeters 与 GeoDistance 重算一致（±1 米）且取整到米")
    void normalTwoPointsMatchHaversine() {
        DeliveryOrderEntity order = deliveringOrder(ADDRESS_LNG, ADDRESS_LAT);
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order);
        BigDecimal riderLng = new BigDecimal("114.516000");
        BigDecimal riderLat = new BigDecimal("38.046000");
        saveLocation(riderLng, riderLat);

        RiderRealtimeLocationView view = service.locate(CONSUMER_ID, ORDER_ID).orElseThrow();

        double recomputed = GeoDistance.meters(
                view.dropoff().lng(), view.dropoff().lat(), view.lng(), view.lat());
        assertThat(view.dropoff()).isNotNull();
        assertThat(view.distanceMeters()).isPositive();
        // 取整口径：恰好是 Math.round(重算值)
        assertThat(view.distanceMeters()).isEqualTo(Math.round(recomputed));
        // spec：与按两点经纬度重算的 Haversine 距离相差不超过 1 米
        assertThat(Math.abs(view.distanceMeters() - recomputed)).isLessThanOrEqualTo(1.0d);
        assertThat(view.lng()).isEqualByComparingTo(riderLng);
        assertThat(view.lat()).isEqualByComparingTo(riderLat);
    }

    @Test
    @DisplayName("3.1 收货坐标缺失 → dropoff / distanceMeters 均为 null，位置照常返回、不抛 500")
    void missingDropoffCoordinatesDegradeToNull() {
        DeliveryOrderEntity order = deliveringOrder(ADDRESS_LNG, ADDRESS_LAT);
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order);
        saveLocation(ADDRESS_LNG, ADDRESS_LAT);

        // 经度缺失
        order.setAddressLng(null);
        assertDegradedButLocationVisible(service.locate(CONSUMER_ID, ORDER_ID).orElseThrow());

        // 纬度缺失（恢复经度，只挖掉纬度）
        order.setAddressLng(ADDRESS_LNG);
        order.setAddressLat(null);
        assertDegradedButLocationVisible(service.locate(CONSUMER_ID, ORDER_ID).orElseThrow());
    }

    @Test
    @DisplayName("3.1 收货坐标齐全但 address_detail 为 null/blank → dropoff/distanceMeters 均为 null，位置照常返回")
    void blankAddressDetailDegradesToNull() {
        DeliveryOrderEntity order = deliveringOrder(ADDRESS_LNG, ADDRESS_LAT);
        when(orderMapper.selectByOrderId(ORDER_ID)).thenReturn(order);
        saveLocation(ADDRESS_LNG, ADDRESS_LAT);

        // 历史脏数据：detail 为 null（DB NOT NULL 挡不住迁移/导入）
        order.setAddressDetail(null);
        assertDegradedButLocationVisible(service.locate(CONSUMER_ID, ORDER_ID).orElseThrow());

        // 历史脏数据：detail 为空白串
        order.setAddressDetail("   ");
        assertDegradedButLocationVisible(service.locate(CONSUMER_ID, ORDER_ID).orElseThrow());
    }

    /** 收货坐标缺失时的统一断言：整组降级为空，但位置三项不受影响。 */
    private static void assertDegradedButLocationVisible(RiderRealtimeLocationView view) {
        assertThat(view.dropoff()).isNull();
        assertThat(view.distanceMeters()).isNull();
        assertThat(view.orderId()).isEqualTo(ORDER_ID);
        assertThat(view.lng()).isEqualByComparingTo(ADDRESS_LNG);
        assertThat(view.lat()).isEqualByComparingTo(ADDRESS_LAT);
        assertThat(view.updatedAt()).isEqualTo(UPDATED_AT);
    }

    /** 配送中的本单：买家 1001、骑手演示编号、收货坐标按入参。 */
    private static DeliveryOrderEntity deliveringOrder(BigDecimal addressLng, BigDecimal addressLat) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(ORDER_ID);
        order.setConsumerId(CONSUMER_ID);
        order.setRiderId(RIDER_ID);
        order.setRiderAccountId(9001L);
        order.setStatus(RiderLocationQueryService.STATUS_DELIVERING);
        order.setVehicleRequired("E_BIKE");
        order.setAddressLng(addressLng);
        order.setAddressLat(addressLat);
        order.setAddressDetail(ADDRESS_DETAIL);
        order.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC));
        return order;
    }

    /** 写入 er.md §6.6 形状的实时位置值（{@code lng}/{@code lat} 为 string(double)）。 */
    private void saveLocation(BigDecimal lng, BigDecimal lat) {
        redisOps.set(RiderLocationStore.key(RIDER_ID), "{\"lng\":\"" + lng.toPlainString()
                + "\",\"lat\":\"" + lat.toPlainString()
                + "\",\"online_status\":\"DELIVERING\",\"vehicle_type\":\"E_BIKE\","
                + "\"current_order_id\":\"" + ORDER_ID + "\","
                + "\"updated_at\":\"" + UPDATED_AT + "\"}", 60);
    }
}