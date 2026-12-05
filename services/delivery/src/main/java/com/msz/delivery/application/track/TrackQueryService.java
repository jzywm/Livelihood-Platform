package com.msz.delivery.application.track;

import com.msz.common.evidence.HashChainService;
import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryTrackAnchorEntity;
import com.msz.delivery.pojo.entity.DeliveryTrackEntity;
import com.msz.delivery.pojo.vo.TrackPointView;
import com.msz.delivery.pojo.vo.TrackResultView;
import com.msz.delivery.repository.DeliveryOrderMapper;
import com.msz.delivery.repository.DeliveryTrackAnchorMapper;
import com.msz.delivery.repository.DeliveryTrackMapper;
import java.util.List;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 买家轨迹查询用例（任务 6.1 / 6.2 / 6.3；契约
 * {@code GET /delivery/orders/{orderId}/track}）。
 *
 * <p><b>判定顺序（拒绝分支一律不返回任何轨迹点字段）</b>：</p>
 * <ol>
 *   <li>订单不存在 → {@code 404 + 3006}；</li>
 *   <li>非本单买家（{@code X-User-Id != delivery_order.consumer_id}）→ {@code 403 + 2002}，
 *       <b>不读轨迹表</b>（6.2：响应体不得出现 {@code points}/{@code hash}/{@code chainTail} 等字段）；</li>
 *   <li>授权通过后才解析 {@code cursor}/{@code limit} 并读轨迹。</li>
 * </ol>
 *
 * <p><b>身份口径（R19）</b>：缺失/非法 {@code X-User-Id} 由接入层 {@code DeliveryCallers.requireUserId}
 * 判为未认证 {@code 401 + 2001}，<b>不进本用例</b>；本用例收到的永远是已解析的账号号。</p>
 *
 * <p><b>6.3 服务端定位（不接受客户端时间/月份）</b>：轨迹所属「订单月」只由
 * {@code delivery_order.created_at} 推导（{@link TrackChainWriter#monthOf}，与写侧锚点同源），
 * 客户端传入的 {@code month}/{@code date}/{@code from}/{@code to} 一律不参与任何定位——接入层
 * 显式接收后丢弃（见 {@code OrderTrackController}）。本期单表（design D5），订单月只用于定位
 * {@code delivery_track_anchor} 行；启用按月分表时改由路由层按同一订单月选表。</p>
 *
 * <p><b>分段</b>：键集分页（{@code (at, track_id)} 游标，见 {@link TrackCursor}），取
 * {@code limit + 1} 条判断 {@code hasMore}，多出的一条不返回。{@code limit} 缺省 200、上限 500
 * （契约 {@code default: 200 / maximum: 500}）：超上限截到 500，{@code <= 0} 视为非法入参
 * {@code 400 + 1001}。</p>
 *
 * <p><b>无轨迹</b>：{@code 200} + {@code points=[]} + {@code hasMore=false}，<b>不是 404</b>
 * （spec「无轨迹返回空集」）。</p>
 *
 * <p><b>链哈希</b>：{@code chainTail}/{@code hash} 取
 * {@code delivery_track_anchor.last_hash}（链尾），{@code chainHead} 取创世哈希（链起点，即锚点
 * 首次写入前的可推导值）；无锚点行时三者均缺省（契约可空，design「Open Questions」末条）。
 * 排序与哈希均以<b>服务端时间</b>为准，客户端 {@code at} 从不参与。</p>
 *
 * <p><b>分层</b>（07 号 G-05）：只 import {@code domain}/{@code pojo}/{@code repository} 与
 * {@code _common}。</p>
 */
@Service
public class TrackQueryService {

    /** 契约 {@code limit} 的默认值（分段上限 200 点）。 */
    public static final int DEFAULT_LIMIT = 200;

    /** 契约 {@code limit} 的上限（超过按 500 截断）。 */
    public static final int MAX_LIMIT = 500;

    private static final Logger log = LoggerFactory.getLogger(TrackQueryService.class);

    private final DeliveryOrderMapper orderMapper;
    private final DeliveryTrackMapper trackMapper;
    private final DeliveryTrackAnchorMapper anchorMapper;
    private final HashChainService hashChainService;

    public TrackQueryService(DeliveryOrderMapper orderMapper,
                             DeliveryTrackMapper trackMapper,
                             DeliveryTrackAnchorMapper anchorMapper,
                             HashChainService hashChainService) {
        this.orderMapper = Objects.requireNonNull(orderMapper, "orderMapper");
        this.trackMapper = Objects.requireNonNull(trackMapper, "trackMapper");
        this.anchorMapper = Objects.requireNonNull(anchorMapper, "anchorMapper");
        this.hashChainService = Objects.requireNonNull(hashChainService, "hashChainService");
    }

    /**
     * 查询本单轨迹的一段。
     *
     * @param consumerId 调用方账号（网关注入的 {@code X-User-Id}，已由接入层解析；缺身份在接入层
     *                   即 {@code 401 + 2001}，R19）
     * @param orderId    配送单号
     * @param cursor     上一页的 {@code nextCursor}；{@code null}/空白 = 从第一段开始
     * @param limit      本段点数上限；{@code null} = 200，超过 500 截到 500，{@code <= 0} 拒绝
     * @return 轨迹段（含每点哈希、链头/链尾、{@code nextCursor}、{@code hasMore}）
     * @throws DeliveryBusinessException 403（非本单买家）、404（订单不存在）、
     *                                  400（游标非法 / limit 非法）
     */
    public TrackResultView query(long consumerId, String orderId, String cursor, Integer limit) {
        DeliveryOrderEntity order = orderMapper.selectByOrderId(orderId);
        if (order == null) {
            throw new DeliveryBusinessException(DeliveryErrorCode.OBJECT_NOT_FOUND, null,
                    "配送单不存在: " + orderId);
        }
        if (order.getConsumerId() != consumerId) {
            throw new DeliveryBusinessException(DeliveryErrorCode.FORBIDDEN, null,
                    "非本单买家：consumerId=" + consumerId + " orderId=" + orderId);
        }

        int pageSize = pageSize(limit);
        // 6.3：订单月只由订单 created_at 推导（与写侧锚点同源），客户端月份参数不参与
        String orderMonth = TrackChainWriter.monthOf(order.getCreatedAt());
        DeliveryTrackAnchorEntity anchor = anchorMapper.selectByOrderIdAndMonth(orderId, orderMonth);

        List<DeliveryTrackEntity> rows = readRows(orderId, cursor, pageSize + 1);
        boolean hasMore = rows.size() > pageSize;
        List<DeliveryTrackEntity> page = hasMore ? rows.subList(0, pageSize) : rows;

        List<TrackPointView> points = page.stream()
                .map(track -> new TrackPointView(track.getLng(), track.getLat(),
                        TrackTimeFormat.isoUtc(track.getAt()), track.getHash()))
                .toList();

        String nextCursor = hasMore
                ? TrackCursor.encode(page.get(page.size() - 1).getAt(),
                        page.get(page.size() - 1).getTrackId())
                : null;
        String chainTail = anchor == null ? null : anchor.getLastHash();
        String chainHead = anchor == null ? null : hashChainService.genesisHash();

        log.debug("轨迹分段查询 orderId={} consumerId={} limit={} hasMore={} 本段点数={}",
                orderId, consumerId, pageSize, hasMore, points.size());
        return new TrackResultView(orderId, points, chainTail, chainHead, chainTail, nextCursor, hasMore);
    }

    /**
     * 解析 {@code limit}：缺省 200；{@code > 500} 截到 500；{@code <= 0} 拒绝（契约 {@code minimum: 1}）。
     *
     * @param limit 客户端入参
     * @return 生效的本段上限（1..500）
     * @throws DeliveryBusinessException 1001（{@code limit <= 0}）
     */
    private static int pageSize(Integer limit) {
        if (limit == null) {
            return DEFAULT_LIMIT;
        }
        if (limit <= 0) {
            throw new DeliveryBusinessException(DeliveryErrorCode.PARAM_MISSING, null,
                    "limit 必须为正整数（契约 minimum: 1）: " + limit);
        }
        return Math.min(limit, MAX_LIMIT);
    }

    /**
     * 读一段轨迹：首页走 {@code selectFirstPage}，带游标走键集续页。
     *
     * @param orderId    配送单号
     * @param cursor     客户端游标（{@code null}/空白 = 首页）
     * @param fetchLimit 取数条数（本段上限 + 1）
     * @return 升序轨迹行（最多 {@code fetchLimit} 条）
     */
    private List<DeliveryTrackEntity> readRows(String orderId, String cursor, int fetchLimit) {
        if (cursor == null || cursor.isBlank()) {
            return trackMapper.selectFirstPage(orderId, fetchLimit);
        }
        TrackCursor.Position position = TrackCursor.decode(cursor.trim());
        return trackMapper.selectPageAfter(orderId, position.at(), position.trackId(), fetchLimit);
    }
}