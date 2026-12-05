package com.msz.delivery.repository;

import com.msz.common.sharding.ShardingKey;
import com.msz.delivery.pojo.entity.DeliveryTrackAnchorEntity;
import java.time.LocalDateTime;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code delivery_track_anchor} 表注解式 Mapper（er.md v1.3 §6.7 / §7.8，X-18，<b>本期单表</b>）。
 *
 * <p><b>写路径只有一条</b>（任务 5.2 / design D9）：{@code insertIfAbsent} 先保证
 * {@code (order_id, month)} 行存在（首点建锚点，初始 {@code last_hash = 创世哈希}）→
 * {@code selectForUpdate} 取行锁 → 追加轨迹点 → {@code updateLastHash} 更新链尾；
 * 四步由 {@code application/track/TrackChainWriter} 的<b>同一事务</b>编排。本接口刻意不提供
 * 「不加锁的 UPDATE」，避免出现绕过行锁的第二条写路径。</p>
 *
 * <p><b>为什么初始值是创世哈希</b>：{@code HashChainService.verify} 以
 * {@code hashChainService.genesisHash()} 作为首行的前链基准；锚点初始值取同一创世哈希，
 * 第一个点才能用 {@code last_hash} 直接作为前链输入，读回校验也无需特判「首行」。</p>
 *
 * <p><b>单表与分表预留</b>（design D5 / er.md §5.2）：本期物理表就是 {@code delivery_track_anchor}，
 * 不注册 {@code MonthlyShardingInterceptor}；设计目标形态为随 {@code delivery_track} 同月分表，
 * {@code month} 取订单 {@code created_at} 的 {@code YYYYMM}。{@code @ShardingKey} 为预留声明
 * （{@code businessKeyField = "orderId"} 对应分片键 {@code order_id}）。</p>
 *
 * <p>返回类型一律 {@code pojo/entity}（07 号 G-18）；列清单显式书写，禁 {@code SELECT *}。</p>
 */
@Mapper
public interface DeliveryTrackAnchorMapper {

    /** er.md §6.7 的 4 列，显式列清单（{@code month} 为函数名，统一加反引号）。 */
    String COLUMNS = "order_id, `month`, last_hash, updated_at";

    /** 按 {@code (order_id, month)} 定位链尾（{@code PRIMARY KEY} 点查）；无该行返回 {@code null}。 */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM delivery_track_anchor "
            + "WHERE order_id = #{orderId} AND `month` = #{month}")
    DeliveryTrackAnchorEntity selectByOrderIdAndMonth(@Param("orderId") String orderId,
                                                      @Param("month") String month);

    /**
     * 保证锚点行存在（首点建锚点）：命中 {@code PRIMARY KEY} 时忽略，返回 0。
     *
     * <p>{@code INSERT IGNORE} 让并发首点也不会因重复键失败：先到的事务插入并持有行锁，
     * 后到的事务等待其提交后返回 0，随后 {@link #selectForUpdate} 读到已提交的链尾。</p>
     *
     * @param orderId  配送单号
     * @param month    订单月 {@code YYYYMM}
     * @param lastHash 初始链尾（{@code HashChainService#genesisHash()}）
     * @param updatedAt 建行时间（服务端 UTC）
     * @return 1 = 新建；0 = 已存在
     */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Insert("INSERT IGNORE INTO delivery_track_anchor (order_id, `month`, last_hash, updated_at) "
            + "VALUES (#{orderId}, #{month}, #{lastHash}, #{updatedAt})")
    int insertIfAbsent(@Param("orderId") String orderId,
                       @Param("month") String month,
                       @Param("lastHash") String lastHash,
                       @Param("updatedAt") LocalDateTime updatedAt);

    /**
     * 对 {@code (order_id, month)} 行加排他锁（{@code SELECT ... FOR UPDATE}，design D9）。
     *
     * <p>同一订单的轨迹追加在此串行：持锁期间读到的 {@code last_hash} 一定是已提交的链尾，
     * 「追加点 + 更新链尾」因此不会断链。调用方必须处在事务中，否则行锁随语句结束释放。</p>
     *
     * @param orderId 配送单号
     * @param month   订单月 {@code YYYYMM}
     * @return 被锁定的锚点行（{@code insertIfAbsent} 之后必非 {@code null}）
     */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM delivery_track_anchor "
            + "WHERE order_id = #{orderId} AND `month` = #{month} FOR UPDATE")
    DeliveryTrackAnchorEntity selectForUpdate(@Param("orderId") String orderId,
                                              @Param("month") String month);

    /**
     * 更新链尾（只更新 {@code last_hash}/{@code updated_at}，er.md §6.7「不删除」）。
     *
     * <p>写成 {@code INSERT ... ON DUPLICATE KEY UPDATE}（而非裸 {@code UPDATE}）是为了让本表所有写路径
     * 都保持「注解式 INSERT + 单表 SQL」的既有约束（{@code DeliveryMapperShardingDeclarationTest}）；
     * 调用时 {@link #insertIfAbsent} 已保证行存在且在 {@link #selectForUpdate} 持锁中，因此等价于更新。
     * 本接口不单独暴露事务边界。</p>
     *
     * @param orderId   配送单号
     * @param month     订单月 {@code YYYYMM}
     * @param lastHash  最新链尾哈希（最后一条轨迹点的 {@code hash}）
     * @param updatedAt 追加时间（服务端 UTC）
     * @return 影响行数（MySQL 对「值未变」也可能返回 0，调用方不依赖该返回值）
     */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Insert("INSERT INTO delivery_track_anchor (order_id, `month`, last_hash, updated_at) "
            + "VALUES (#{orderId}, #{month}, #{lastHash}, #{updatedAt}) "
            + "ON DUPLICATE KEY UPDATE last_hash = #{lastHash}, updated_at = #{updatedAt}")
    int updateLastHash(@Param("orderId") String orderId,
                       @Param("month") String month,
                       @Param("lastHash") String lastHash,
                       @Param("updatedAt") LocalDateTime updatedAt);
}