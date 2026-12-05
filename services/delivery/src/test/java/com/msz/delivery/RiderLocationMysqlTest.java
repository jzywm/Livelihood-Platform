package com.msz.delivery;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.evidence.HashChainEntry;
import com.msz.common.evidence.HashChainService;
import com.msz.common.redis.StringRedisOps;
import com.msz.delivery.application.track.TrackAppendResult;
import com.msz.delivery.application.track.TrackChainWriter;
import com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryTrackAnchorEntity;
import com.msz.delivery.pojo.entity.DeliveryTrackEntity;
import com.msz.delivery.repository.DeliveryOrderMapper;
import com.msz.delivery.repository.DeliveryTrackAnchorMapper;
import com.msz.delivery.repository.DeliveryTrackMapper;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 任务 5.1 / 5.2 / 5.3 的<b>真库</b>验收（MySQL 3307，root 空口令；父 agent 裁决 R3）。
 *
 * <p><b>默认跳过</b>：设 {@code DELIVERY_IT_MYSQL=true} 启用（与 {@code TRADE_IT_MYSQL}、
 * {@code InternalOrderMysqlTest} 同口径）。每次运行重建独立库 {@code delivery_it_rider}
 * （不碰 {@code delivery_it} / {@code delivery_it_boot} / {@code delivery_it_order}），
 * 用生产迁移脚本 `classpath:db/migration` 跑 Flyway。</p>
 *
 * <p><b>覆盖</b>：</p>
 * <ul>
 *   <li>5.1 四分支：心跳成功（实时位置刷新 + 买家可读 + 轨迹 1 点）、非本单骑手 403+2002、
 *       非配送中 422+3007（STATUS_NOT_ALLOWED）、去重窗口内重复 429+2004（轨迹点数不变）；</li>
 *   <li>5.1 坐标越界（G18/G2）：经度 {@code 180.5}、纬度 {@code -90.5} 各一条 → 400+1001，
 *       且不落轨迹、不写 Redis；</li>
 *   <li>5.2 三断言：两点链按「前链 + 行数据 + 时间戳」重算通过（G18/G3：行数据取<b>DB 读回的原始
 *       列值</b>，并对该单两点硬编码期望串逐点比对，不再用生产 {@code TrackRowData.of} 自证）；
 *       并发两次写入后锚点等于最后一点哈希且校验通过；相邻重复点不重复入链；</li>
 *   <li>5.3 四分支：本单买家 200（经纬度 + updatedAt）、他人 403+2002、DELIVERED 422+3007
 *       （LOCATION_NOT_VISIBLE）、CANCELLED 422+3007，后三者响应体均不含经纬度。</li>
 * </ul>
 *
 * <p><b>G18/G5 关于直改状态的说明</b>：本期没有配送单取消接口（4 公开 + 1 内部 operation 里没有
 * cancel），{@code CANCELLED} 由交易域/运营外部系统置位；{@code DELIVERED} 虽可由骑手送达接口写入，
 * 但本类只验证「位置可见性随状态切断」，故这两处用 JDBC 直接把状态改成目标态，等价于外部系统置位，
 * 不是绕过被测接口——被测接口是 {@code GET .../rider-location} 的状态闸门。</p>
 */
@EnabledIfEnvironmentVariable(named = "DELIVERY_IT_MYSQL", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = {
        "spring.datasource.url=jdbc:mysql://127.0.0.1:3307/delivery_it_rider?useUnicode=true"
                + "&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true",
        "spring.datasource.username=root",
        "spring.datasource.password=",
        "spring.flyway.baseline-on-migrate=true",
        "delivery.internal-token=it-internal-token",
        "delivery.heartbeat-dedupe-seconds=60",
        "delivery.rider-loc-ttl-seconds=60"
})
@AutoConfigureMockMvc
class RiderLocationMysqlTest {

    /** 集成测试专用库（每次运行重建）；与 4 组的 {@code delivery_it_order} 等互不干扰。 */
    private static final String DATABASE = "delivery_it_rider";

    /** 建库连接（不带库名）：Hikari 建池即取连接，故库必须先存在。 */
    private static final String SERVER_URL =
            "jdbc:mysql://127.0.0.1:3307/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";

    private static final String HEARTBEAT_PATH = "/delivery/rider/location";

    private static final String RIDER_ID = "r_20260901001";

    private static final long CONSUMER_ID = 1001L;

    private static final long RIDER_ACCOUNT_ID = 9001L;

    static {
        if ("true".equalsIgnoreCase(System.getenv("DELIVERY_IT_MYSQL"))) {
            try (Connection connection = DriverManager.getConnection(SERVER_URL, "root", "");
                 Statement statement = connection.createStatement()) {
                statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
                statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
            } catch (SQLException e) {
                throw new ExceptionInInitializerError(e);
            }
        }
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private DeliveryOrderMapper orderMapper;

    @Autowired
    private DeliveryTrackMapper trackMapper;

    @Autowired
    private DeliveryTrackAnchorMapper anchorMapper;

    @Autowired
    private TrackChainWriter trackChainWriter;

    @Autowired
    private HashChainService hashChainService;

    @Autowired
    private StringRedisOps stringRedisOps;

    @Autowired
    private DataSource dataSource;

    private JdbcTemplate jdbc;

    @BeforeEach
    void cleanState() {
        jdbc = new JdbcTemplate(dataSource);
        jdbc.update("DELETE FROM delivery_track_anchor");
        jdbc.update("DELETE FROM delivery_track");
        jdbc.update("DELETE FROM delivery_order_event");
        jdbc.update("DELETE FROM delivery_order");
        if (stringRedisOps instanceof InMemoryStringRedisOps inMemory) {
            inMemory.clear();
        }
    }

    // ── 5.1 心跳四分支 + 5.3 买家可见 ───────────────────────────────────────

    @Test
    @DisplayName("5.1 心跳成功 → 200/受理；实时位置可被买家读到；轨迹 1 点且锚点=该点哈希")
    void heartbeatRefreshesLocationAndBuyerSeesIt() throws Exception {
        insertOrder("D-IT-RL-1", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");

        heartbeat("D-IT-RL-1", RIDER_ACCOUNT_ID, "114.511", "38.042")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.orderId").value("D-IT-RL-1"))
                .andExpect(jsonPath("$.data.acceptedAt").isNotEmpty());

        assertThat(trackMapper.countByOrderId("D-IT-RL-1")).isEqualTo(1);
        DeliveryTrackAnchorEntity anchor = anchor("D-IT-RL-1");
        List<DeliveryTrackEntity> tracks = trackMapper.selectByOrderId("D-IT-RL-1");
        assertThat(anchor.getLastHash()).isEqualTo(tracks.get(0).getHash());
        assertThat(stringRedisOps.get("rider:loc:" + RIDER_ID))
                .contains("114.511000").contains("\"current_order_id\":\"D-IT-RL-1\"");

        mockMvc.perform(get("/delivery/orders/D-IT-RL-1/rider-location")
                        .header("X-User-Id", Long.toString(CONSUMER_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.lng").value(114.511))
                .andExpect(jsonPath("$.data.lat").value(38.042))
                .andExpect(jsonPath("$.data.updatedAt").isNotEmpty());
    }

    @Test
    @DisplayName("5.1 非本单骑手上报 → 403 + 2002，实时位置不写、轨迹 0 点")
    void nonRiderHeartbeatIsForbidden() throws Exception {
        insertOrder("D-IT-RL-2", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");

        heartbeat("D-IT-RL-2", 9999L, "114.511", "38.042")
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(2002));

        assertThat(trackMapper.countByOrderId("D-IT-RL-2")).isZero();
        assertThat(stringRedisOps.get("rider:loc:" + RIDER_ID)).isNull();
    }

    @Test
    @DisplayName("5.1 订单已送达仍上报 → 422 + 3007，reason=STATUS_NOT_ALLOWED，轨迹 0 点")
    void nonDeliveringOrderRejectsHeartbeat() throws Exception {
        insertOrder("D-IT-RL-3", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERED");

        heartbeat("D-IT-RL-3", RIDER_ACCOUNT_ID, "114.511", "38.042")
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("STATUS_NOT_ALLOWED"));

        assertThat(trackMapper.countByOrderId("D-IT-RL-3")).isZero();
    }

    @Test
    @DisplayName("5.1 去重窗口（60s）内第二次心跳 → 429 + 2004，轨迹点数保持 1")
    void duplicateHeartbeatIsRateLimited() throws Exception {
        insertOrder("D-IT-RL-4", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");

        heartbeat("D-IT-RL-4", RIDER_ACCOUNT_ID, "114.511", "38.042")
                .andExpect(status().isOk());
        heartbeat("D-IT-RL-4", RIDER_ACCOUNT_ID, "114.512", "38.043")
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value(2004));

        assertThat(trackMapper.countByOrderId("D-IT-RL-4"))
                .as("超频心跳不得追加轨迹").isEqualTo(1);
    }

    // ── 5.1 坐标越界（G18/G2：经纬度范围校验，验收实测 lng=999/lat=999 曾 200） ──────────

    @Test
    @DisplayName("5.1 经度越界 lng=180.5 → 400 + 1001，不落轨迹、不写 Redis")
    void outOfRangeLngHeartbeatIsRejected() throws Exception {
        insertOrder("D-IT-RL-12", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");

        heartbeat("D-IT-RL-12", RIDER_ACCOUNT_ID, "180.5", "38.042")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        assertThat(trackMapper.countByOrderId("D-IT-RL-12"))
                .as("非法经度不得入链").isZero();
        assertThat(stringRedisOps.get("rider:loc:" + RIDER_ID))
                .as("非法经度不得刷新实时位置").isNull();
    }

    @Test
    @DisplayName("5.1 纬度越界 lat=-90.5 → 400 + 1001，不落轨迹、不写 Redis")
    void outOfRangeLatHeartbeatIsRejected() throws Exception {
        insertOrder("D-IT-RL-13", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");

        heartbeat("D-IT-RL-13", RIDER_ACCOUNT_ID, "114.511", "-90.5")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        assertThat(trackMapper.countByOrderId("D-IT-RL-13"))
                .as("非法纬度不得入链").isZero();
        assertThat(stringRedisOps.get("rider:loc:" + RIDER_ID))
                .as("非法纬度不得刷新实时位置").isNull();
    }

    // ── 5.2 轨迹存证链 ──────────────────────────────────────────────────────

    @Test
    @DisplayName("5.2 两点链可重算：行数据取 DB 原始列值并硬编码期望串，逐点 compute 与存储 hash 相等，锚点=末点")
    void twoPointChainRecomputes() {
        DeliveryOrderEntity order = insertOrder("D-IT-RL-5", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");

        TrackAppendResult first = trackChainWriter.append(order.getOrderId(), order.getCreatedAt(),
                new BigDecimal("114.511"), new BigDecimal("38.042"));
        TrackAppendResult second = trackChainWriter.append(order.getOrderId(), order.getCreatedAt(),
                new BigDecimal("114.512"), new BigDecimal("38.043"));

        assertThat(first.appended()).isTrue();
        assertThat(second.appended()).isTrue();

        List<DeliveryTrackEntity> tracks = trackMapper.selectByOrderId(order.getOrderId());
        assertThat(tracks).hasSize(2);
        assertThat(tracks.get(1).getHash()).as("第二点的前链必须是第一点").isNotEqualTo(tracks.get(0).getHash());

        // G18/G3：行数据不再由生产 TrackRowData.of 拼（那样口径写错也会自洽通过），
        // 而是把 DB 读回的原始列值照 er.md §6.3 的 orderId|lng|lat 口径拼起来，并硬编码期望串。
        List<String> rawRows = rawRowData(order.getOrderId());
        assertThat(rawRows)
                .as("行数据 = DB 原始列值，decimal(10,6) 定长 6 位小数")
                .containsExactly(
                        "D-IT-RL-5|114.511000|38.042000",
                        "D-IT-RL-5|114.512000|38.043000");

        // 逐点用公共 HashChainService 从创世哈希起算，与库里存的 hash 直接比对（不经本服务的任何拼串工具）。
        String prevHash = hashChainService.genesisHash();
        for (int i = 0; i < rawRows.size(); i++) {
            String computed = hashChainService.compute(prevHash, rawRows.get(i),
                    tracks.get(i).getAt().toInstant(ZoneOffset.UTC));
            assertThat(computed)
                    .as("第 %d 点按 DB 原始列值重算的 hash 必须等于落库值", i)
                    .isEqualTo(tracks.get(i).getHash());
            prevHash = computed;
        }

        verifyChain(order.getOrderId(), tracks);
        assertThat(anchor(order.getOrderId()).getLastHash())
                .as("链锚点等于最后一点哈希").isEqualTo(tracks.get(1).getHash());
    }

    @Test
    @DisplayName("5.2 并发两次写入不断链：两点串行入链、锚点=最后一点、重算校验通过")
    void concurrentWritesKeepChainAndAnchor() throws Exception {
        DeliveryOrderEntity order = insertOrder("D-IT-RL-6", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");
        String orderId = order.getOrderId();
        LocalDateTime createdAt = order.getCreatedAt();

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<TrackAppendResult>> futures = new ArrayList<>();
        try {
            futures.add(pool.submit(() -> {
                start.await();
                return trackChainWriter.append(orderId, createdAt,
                        new BigDecimal("114.511"), new BigDecimal("38.042"));
            }));
            futures.add(pool.submit(() -> {
                start.await();
                return trackChainWriter.append(orderId, createdAt,
                        new BigDecimal("114.512"), new BigDecimal("38.043"));
            }));
            start.countDown();
            for (Future<TrackAppendResult> future : futures) {
                assertThat(future.get(20, TimeUnit.SECONDS).appended()).isTrue();
            }
        } finally {
            pool.shutdownNow();
        }

        List<DeliveryTrackEntity> tracks = trackMapper.selectByOrderId(orderId);
        assertThat(tracks).as("两次并发心跳都入链").hasSize(2);
        verifyChain(orderId, tracks);
        assertThat(anchor(orderId).getLastHash())
                .as("并发后锚点必须等于最后一点哈希（行锁串行化）")
                .isEqualTo(tracks.get(1).getHash());
    }

    @Test
    @DisplayName("5.2 相邻重复点不重复入链：同经纬度紧邻第二次返回既有结果，点数与锚点不变")
    void adjacentDuplicatePointIsNotAppended() {
        DeliveryOrderEntity order = insertOrder("D-IT-RL-7", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");

        TrackAppendResult first = trackChainWriter.append(order.getOrderId(), order.getCreatedAt(),
                new BigDecimal("114.511"), new BigDecimal("38.042"));
        TrackAppendResult duplicate = trackChainWriter.append(order.getOrderId(), order.getCreatedAt(),
                new BigDecimal("114.511000"), new BigDecimal("38.042000"));

        assertThat(first.appended()).isTrue();
        assertThat(duplicate.appended()).isFalse();
        assertThat(duplicate.hash()).isEqualTo(first.hash());

        List<DeliveryTrackEntity> tracks = trackMapper.selectByOrderId(order.getOrderId());
        assertThat(tracks).hasSize(1);
        assertThat(anchor(order.getOrderId()).getLastHash())
                .isEqualTo(tracks.get(0).getHash());
    }

    // ── 5.3 买家实时位置四分支 ──────────────────────────────────────────────

    @Test
    @DisplayName("5.3 非本单买家 → 403 + 2002，响应体不含经纬度")
    void otherBuyerIsForbidden() throws Exception {
        insertOrder("D-IT-RL-8", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");
        heartbeat("D-IT-RL-8", RIDER_ACCOUNT_ID, "114.511", "38.042").andExpect(status().isOk());

        mockMvc.perform(get("/delivery/orders/D-IT-RL-8/rider-location")
                        .header("X-User-Id", "2002"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(2002))
                .andExpect(content().string(not(containsString("114.511"))))
                .andExpect(content().string(not(containsString("38.042"))));
    }

    @Test
    @DisplayName("5.3 送达后买家再查 → 422 + 3007，reason=LOCATION_NOT_VISIBLE，不返回最后一次位置")
    void deliveredOrderHidesLocation() throws Exception {
        insertOrder("D-IT-RL-9", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");
        heartbeat("D-IT-RL-9", RIDER_ACCOUNT_ID, "114.511", "38.042").andExpect(status().isOk());
        // G18/G5：本期没有「取消/关闭」类接口来把状态推离 DELIVERING；CANCELLED 由外部系统置位，
        // DELIVERED 虽可由骑手送达接口写入，但本用例只验证「位置可见性随状态切断」这一条闸门，
        // 故这里用 JDBC 直接把状态置成目标态，等价于外部系统置位，被测接口仍是下面的 rider-location 查询。
        jdbc.update("UPDATE delivery_order SET status = ? WHERE order_id = ?", "DELIVERED", "D-IT-RL-9");

        mockMvc.perform(get("/delivery/orders/D-IT-RL-9/rider-location")
                        .header("X-User-Id", Long.toString(CONSUMER_ID)))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("LOCATION_NOT_VISIBLE"))
                .andExpect(content().string(not(containsString("114.511"))))
                .andExpect(content().string(not(containsString("38.042"))));
    }

    @Test
    @DisplayName("5.3 取消后买家再查 → 422 + 3007，reason=LOCATION_NOT_VISIBLE，不返回位置")
    void cancelledOrderHidesLocation() throws Exception {
        insertOrder("D-IT-RL-10", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");
        heartbeat("D-IT-RL-10", RIDER_ACCOUNT_ID, "114.511", "38.042").andExpect(status().isOk());
        // G18/G5：本期**没有取消接口**（4 公开 + 1 内部 operation 里没有 cancel），CANCELLED 只可能由
        // 交易域/运营等外部系统置位；要验「取消后位置不可见」，只能在用例里直改库造出该状态，
        // 不改测试逻辑。
        jdbc.update("UPDATE delivery_order SET status = ? WHERE order_id = ?", "CANCELLED", "D-IT-RL-10");

        mockMvc.perform(get("/delivery/orders/D-IT-RL-10/rider-location")
                        .header("X-User-Id", Long.toString(CONSUMER_ID)))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3007))
                .andExpect(jsonPath("$.data.reason").value("LOCATION_NOT_VISIBLE"))
                .andExpect(content().string(not(containsString("114.511"))))
                .andExpect(content().string(not(containsString("38.042"))));
    }

    @Test
    @DisplayName("5.3/D6 Accept=text/event-stream 本期忽略（SSE 后置）：仍返回 200 JSON 位置")
    void acceptEventStreamStillReturnsJson() throws Exception {
        insertOrder("D-IT-RL-11", CONSUMER_ID, RIDER_ACCOUNT_ID, "DELIVERING");
        heartbeat("D-IT-RL-11", RIDER_ACCOUNT_ID, "114.511", "38.042").andExpect(status().isOk());

        mockMvc.perform(get("/delivery/orders/D-IT-RL-11/rider-location")
                        .header("X-User-Id", Long.toString(CONSUMER_ID))
                        .accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.data.lng").value(114.511));
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    /** 直插一张配送单（绕过内部建单，专注本组行为）；金额两列走库默认 0.00（R4）。 */
    private DeliveryOrderEntity insertOrder(String orderId, long consumerId, long riderAccountId,
                                            String status) {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId(orderId);
        order.setTradeOrderId("O-IT-" + orderId);
        order.setConsumerId(consumerId);
        order.setMerchantId("m_it");
        order.setMerchantPickupLng(new BigDecimal("114.510000"));
        order.setMerchantPickupLat(new BigDecimal("38.040000"));
        order.setMerchantPickupDetail("测试取货点");
        order.setAddressLng(new BigDecimal("114.520000"));
        order.setAddressLat(new BigDecimal("38.050000"));
        order.setAddressDetail("测试收货地址");
        order.setItems("[{\"itemId\":\"item_it\",\"qty\":1}]");
        order.setStatus(status);
        order.setRiderId(RIDER_ID);
        order.setRiderAccountId(riderAccountId);
        order.setCreatedAt(LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS));
        assertThat(orderMapper.insert(order)).isEqualTo(1);
        return order;
    }

    /** 按「订单月（订单 created_at 的 YYYYMM）」取锚点行。 */
    private DeliveryTrackAnchorEntity anchor(String orderId) {
        DeliveryOrderEntity order = orderMapper.selectByOrderId(orderId);
        return anchorMapper.selectByOrderIdAndMonth(orderId, TrackChainWriter.monthOf(order.getCreatedAt()));
    }

    /**
     * 把库里的原始列值拼成哈希「行数据」（{@code er.md} §6.3 的 {@code orderId|lng|lat} 口径）。
     *
     * <p><b>为什么不复用生产 {@code TrackRowData.of}</b>（G18/G3）：用它重算等于拿被测实现自证——
     * 拼串口径改错了，写链和校验会一起错、断言照样通过。这里直接 {@code rs.getString} 取
     * {@code delivery_track} 的原始列值（{@code decimal(10,6)} 定长 6 位），校验侧完全独立于生产拼串。</p>
     *
     * @param orderId 配送单号
     * @return 按 {@code at, track_id} 升序的行数据串
     */
    private List<String> rawRowData(String orderId) {
        return jdbc.query(
                "SELECT order_id, lng, lat FROM delivery_track WHERE order_id = ? ORDER BY `at`, track_id",
                (rs, rowNum) -> rs.getString("order_id") + "|" + rs.getString("lng") + "|"
                        + rs.getString("lat"),
                orderId);
    }

    /**
     * 独立重算整链（创世哈希起算）：行数据取 DB 原始列值，断链即抛 {@code ChainVerificationException}。
     *
     * @param orderId 配送单号（与轨迹行 {@code order_id} 一致）
     * @param tracks  该单轨迹点（ORM 读回，只提供 {@code at}/哈希，不参与行数据拼接）
     */
    private void verifyChain(String orderId, List<DeliveryTrackEntity> tracks) {
        List<String> rawRows = rawRowData(orderId);
        assertThat(rawRows).as("DB 原始行数必须与 ORM 读回的点数一致").hasSameSizeAs(tracks);
        List<HashChainEntry> chain = new ArrayList<>();
        for (int i = 0; i < tracks.size(); i++) {
            chain.add(new HashChainEntry(
                    orderId,
                    rawRows.get(i),
                    tracks.get(i).getAt().toInstant(ZoneOffset.UTC),
                    tracks.get(i).getHash()));
        }
        hashChainService.verify(chain);
    }

    private org.springframework.test.web.servlet.ResultActions heartbeat(
            String orderId, long userId, String lng, String lat) throws Exception {
        String body = "{\"orderId\":\"" + orderId + "\",\"lng\":" + lng
                + ",\"lat\":" + lat + ",\"at\":\"2026-11-30T12:00:00Z\"}";
        return mockMvc.perform(post(HEARTBEAT_PATH)
                .contentType(MediaType.APPLICATION_JSON)
                .header("X-User-Id", Long.toString(userId))
                .content(body));
    }
}