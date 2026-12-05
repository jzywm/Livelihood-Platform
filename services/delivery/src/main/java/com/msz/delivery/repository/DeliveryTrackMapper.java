package com.msz.delivery.repository;

import com.msz.common.sharding.ShardingKey;
import com.msz.delivery.pojo.entity.DeliveryTrackEntity;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code delivery_track} 表注解式 Mapper（er.md v1.3 §6.3 / §7.3，<b>本期单表</b>）。
 *
 * <p><b>只增不改</b>（P-02）：轨迹行写入后不得 UPDATE / DELETE；本接口只有追加与读取。
 * 哈希链计算、锚点行锁与串行写属任务 5.2（design D9：{@code SELECT ... FOR UPDATE} 锁
 * {@code delivery_track_anchor}，不引 Redis 锁），本接口只提供原子 INSERT 与定位查询。</p>
 *
 * <p><b>单表与分表预留</b>（design D5 / er.md §5.2、§5.3）：本期物理表就是 {@code delivery_track}，
 * 不注册 {@code MonthlyShardingInterceptor}；目标形态为按月分表，分片键 {@code order_id} +
 * 路由键「订单 {@code created_at}」。{@code @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")}
 * 为预留声明——{@code _common} 无 {@code orderCreatedAtField} 属性；<b>行内 {@code created_at} 是写入时间、
 * 不是路由键</b>，启用分表时必须传订单的 {@code created_at}。</p>
 *
 * <p>返回类型一律 {@code pojo/entity} 或基础类型（07 号 G-18）；列清单显式书写，禁 {@code SELECT *}。</p>
 */
@Mapper
public interface DeliveryTrackMapper {

    /** er.md §6.3 的 7 列，显式列清单（{@code at} 为函数名，统一加反引号）。 */
    String COLUMNS = "track_id, order_id, lng, lat, `at`, hash, created_at";

    /** 轨迹点追加（只增不改；同一临界区内先锁锚点行再 INSERT，见任务 5.2）。 */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Insert("INSERT INTO delivery_track (track_id, order_id, lng, lat, `at`, hash, created_at) "
            + "VALUES (#{trackId}, #{orderId}, #{lng}, #{lat}, #{at}, #{hash}, #{createdAt})")
    int insert(DeliveryTrackEntity track);

    /** 单订单轨迹点（{@code idx_order_at}：按定位时间升序，再以 track_id 稳定排序）。 */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM delivery_track WHERE order_id = #{orderId} "
            + "ORDER BY `at` ASC, track_id ASC")
    List<DeliveryTrackEntity> selectByOrderId(@Param("orderId") String orderId);

    /** 单订单轨迹点数（「心跳超频不追加轨迹」等断言）。 */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT COUNT(*) FROM delivery_track WHERE order_id = #{orderId}")
    long countByOrderId(@Param("orderId") String orderId);

    /**
     * 该订单最后一条轨迹点（链尾判断「相邻重复点不重复入链」用）。
     *
     * <p>在 {@code TrackChainWriter} 内、锚点行锁持有期间调用：同单写入已串行，读到的一定是
     * 当前链尾。排序与 {@link #selectByOrderId} 一致（{@code at} 升序的逆序 + {@code track_id}
     * 稳定次序），保证「最后一点」口径唯一。</p>
     *
     * @param orderId 配送单号
     * @return 最后一条轨迹点；无轨迹时 {@code null}
     */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM delivery_track WHERE order_id = #{orderId} "
            + "ORDER BY `at` DESC, track_id DESC LIMIT 1")
    DeliveryTrackEntity selectLatestByOrderId(@Param("orderId") String orderId);

    /**
     * 轨迹分段首页（任务 6.1；{@code idx_order_at} 走 {@code order_id, at}）。
     *
     * <p>排序与 {@link #selectByOrderId} 完全一致：{@code at} 升序、{@code track_id} 升序（同一
     * {@code at} 的毫秒内多点靠雪花 ID 稳定排序，不重复、不丢点）。{@code fetchLimit} 由用例层传
     * 「本段上限 + 1」，多取的一条只用于判断 {@code hasMore}，<b>不返回给客户端</b>。</p>
     *
     * @param orderId    配送单号（分片键）
     * @param fetchLimit 取数条数（{@code limit + 1}）
     * @return 本段（最多 {@code fetchLimit} 条）按定位时间升序的轨迹点
     */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM delivery_track WHERE order_id = #{orderId} "
            + "ORDER BY `at` ASC, track_id ASC LIMIT #{fetchLimit}")
    List<DeliveryTrackEntity> selectFirstPage(@Param("orderId") String orderId,
                                              @Param("fetchLimit") int fetchLimit);

    /**
     * 轨迹分段续页（任务 6.1）：键集分页（keyset），游标编码上段最后一点的
     * {@code (at, track_id)}，条件为 {@code (at, track_id) > (afterAt, afterTrackId)}。
     *
     * <p><b>为什么是键集而不是 OFFSET</b>：轨迹只增不改（P-02），OFFSET 在并发追加时会漏点/重点；
     * 键集分页以「上一段末点」为锚，翻页期间新增的点只会在后续段出现，已返回的点不会重复。
     * 排序与首页一致，保证分段结果可拼接成完整升序轨迹。</p>
     *
     * @param orderId       配送单号（分片键）
     * @param afterAt       上段末点的定位时间（{@code at}）
     * @param afterTrackId  上段末点的 {@code track_id}（同一毫秒内的稳定次序）
     * @param fetchLimit    取数条数（{@code limit + 1}）
     * @return 严格位于游标之后的轨迹点（升序，最多 {@code fetchLimit} 条）
     */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM delivery_track WHERE order_id = #{orderId} "
            + "AND (`at` > #{afterAt} OR (`at` = #{afterAt} AND track_id > #{afterTrackId})) "
            + "ORDER BY `at` ASC, track_id ASC LIMIT #{fetchLimit}")
    List<DeliveryTrackEntity> selectPageAfter(@Param("orderId") String orderId,
                                              @Param("afterAt") LocalDateTime afterAt,
                                              @Param("afterTrackId") long afterTrackId,
                                              @Param("fetchLimit") int fetchLimit);
}