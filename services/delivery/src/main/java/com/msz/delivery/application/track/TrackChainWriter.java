package com.msz.delivery.application.track;

import com.msz.common.evidence.HashChainService;
import com.msz.common.idgen.IdGenerator;
import com.msz.delivery.domain.support.TrackRowData;
import com.msz.delivery.pojo.entity.DeliveryTrackAnchorEntity;
import com.msz.delivery.pojo.entity.DeliveryTrackEntity;
import com.msz.delivery.repository.DeliveryTrackAnchorMapper;
import com.msz.delivery.repository.DeliveryTrackMapper;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 轨迹存证链的唯一写入口（任务 5.2；er.md §6.3 / §6.7；design D9）。
 *
 * <p><b>一个事务四步</b>：</p>
 * <ol>
 *   <li>{@code insertIfAbsent} 建锚点行（首点时 {@code last_hash = 创世哈希}）；</li>
 *   <li>{@code selectForUpdate} 对 {@code (order_id, month)} 行加排他锁——同单写入<b>串行</b>，
 *       <b>不用 Redis 锁</b>（D9：Redis 不可用不得阻断核心写库）；</li>
 *   <li>读取该单最后一点，判断「相邻重复点」：同经纬度且紧邻 → 直接返回既有链尾，不新增点；</li>
 *   <li>{@code hash = HashChainService.compute(last_hash, 行数据, 时间戳)} → INSERT 轨迹点 →
 *       {@code UPDATE anchor.last_hash/updated_at}。两步同事务，任一失败整笔回滚，不会出现
 *       「点已入链但链尾没动」。</li>
 * </ol>
 *
 * <p><b>不用 {@code @Transactional} 的坑</b>：事务注解只在经 Spring 代理的外部调用上生效，
 * {@link com.msz.delivery.application.location.RiderLocationService} 通过注入的本 Bean 调用，
 * 不会自调用，边界稳定。</p>
 *
 * <p><b>哈希口径</b>：行数据由 {@link TrackRowData} 生成（{@code orderId|lng|lat}，经纬度归一到
 * 6 位小数），时间戳是服务端 UTC 时刻（{@code at} 与哈希输入同一时刻）；客户端 {@code at} 不参与。
 * 不自行实现 SHA-256——一律走 {@code _common} 的 {@link HashChainService}。</p>
 *
 * <p><b>分层</b>（07 号 G-05）：只 import {@code domain}/{@code pojo}/{@code repository} 与
 * {@code _common}。</p>
 */
@Service
public class TrackChainWriter {

    /** 订单月格式（{@code month char(6)}，按订单 {@code created_at} 的 UTC 墙钟，er.md §6.7）。 */
    private static final DateTimeFormatter MONTH_FORMAT = DateTimeFormatter.ofPattern("yyyyMM");

    private final DeliveryTrackMapper trackMapper;
    private final DeliveryTrackAnchorMapper anchorMapper;
    private final IdGenerator idGenerator;
    private final HashChainService hashChainService;

    public TrackChainWriter(DeliveryTrackMapper trackMapper,
                            DeliveryTrackAnchorMapper anchorMapper,
                            IdGenerator idGenerator,
                            HashChainService hashChainService) {
        this.trackMapper = Objects.requireNonNull(trackMapper, "trackMapper");
        this.anchorMapper = Objects.requireNonNull(anchorMapper, "anchorMapper");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
        this.hashChainService = Objects.requireNonNull(hashChainService, "hashChainService");
    }

    /**
     * 追加一个轨迹点（同事务：锁锚点 → 判重 → 入链 → 更新链尾）。
     *
     * @param orderId        配送单号
     * @param orderCreatedAt 订单 {@code created_at}（UTC 墙钟；订单月 {@code YYYYMM} 的取值来源）
     * @param lng            原始经度（内部归一到 6 位小数后才入链/落库）
     * @param lat            原始纬度（同上）
     * @return 追加结果（{@code appended=false} 表示相邻重复点被跳过）
     */
    @Transactional
    public TrackAppendResult append(String orderId, LocalDateTime orderCreatedAt,
                                    BigDecimal lng, BigDecimal lat) {
        Objects.requireNonNull(orderId, "orderId");
        Objects.requireNonNull(orderCreatedAt, "orderCreatedAt");
        Objects.requireNonNull(lng, "lng");
        Objects.requireNonNull(lat, "lat");

        String month = monthOf(orderCreatedAt);
        BigDecimal chainLng = TrackRowData.coordinate(lng);
        BigDecimal chainLat = TrackRowData.coordinate(lat);
        LocalDateTime now = serverNow();

        anchorMapper.insertIfAbsent(orderId, month, hashChainService.genesisHash(), now);
        DeliveryTrackAnchorEntity anchor = anchorMapper.selectForUpdate(orderId, month);
        if (anchor == null) {
            throw new IllegalStateException("轨迹锚点行锁定失败（insertIfAbsent 后仍不存在）: orderId="
                    + orderId + " month=" + month);
        }

        DeliveryTrackEntity last = trackMapper.selectLatestByOrderId(orderId);
        if (last != null && last.getLng() != null && last.getLat() != null
                && last.getLng().compareTo(chainLng) == 0
                && last.getLat().compareTo(chainLat) == 0) {
            return new TrackAppendResult(false, last.getHash(), last.getAt());
        }

        String hash = hashChainService.compute(anchor.getLastHash(),
                TrackRowData.of(orderId, chainLng, chainLat),
                now.toInstant(ZoneOffset.UTC));

        DeliveryTrackEntity track = new DeliveryTrackEntity();
        track.setTrackId(idGenerator.nextId());
        track.setOrderId(orderId);
        track.setLng(chainLng);
        track.setLat(chainLat);
        track.setAt(now);
        track.setHash(hash);
        track.setCreatedAt(now);
        trackMapper.insert(track);
        anchorMapper.updateLastHash(orderId, month, hash, now);

        return new TrackAppendResult(true, hash, now);
    }

    /**
     * 订单月（{@code YYYYMM}）：取订单 {@code created_at} 的 UTC 墙钟月份，与「分表路由用订单创建时间」
     * 同源（er.md §6.7 / §5.3）。
     *
     * @param orderCreatedAt 订单创建时间（UTC 墙钟）
     * @return 6 位订单月
     */
    public static String monthOf(LocalDateTime orderCreatedAt) {
        return orderCreatedAt.format(MONTH_FORMAT);
    }

    /** 服务端 UTC 毫秒时间（与 DATETIME(3) / {@code serverTimezone=UTC} 口径一致）。 */
    static LocalDateTime serverNow() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }
}