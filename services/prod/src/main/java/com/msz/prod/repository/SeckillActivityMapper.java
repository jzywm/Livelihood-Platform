package com.msz.prod.repository;

import com.msz.prod.pojo.entity.SeckillActivityEntity;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code seckill_activity} 表注解式 Mapper：对应 {@code services/prod/docs/er.md} §6.5 数据字典 /
 * §7.5 表设计说明书（秒杀活动主数据，<b>不分片</b>）。
 *
 * <p><b>索引口径</b>（{@code er.md} §7.5）：{@code PRIMARY KEY(activity_id)}；
 * {@code idx_status_start(status, start_at)}——会场列表（进行中在前、同状态按开抢时间升序，非竞价排序）；
 * {@code idx_item_created(item_id, created_at)}——商品维度秒杀历史。
 * 本表<b>不存库存</b>：{@code totalStock}/{@code remainingStock} 由 {@code SeckillSkuMapper} 求和派生。</p>
 *
 * <p>返回类型一律为 {@code pojo/entity} 或基础类型（G-18）。</p>
 */
public interface SeckillActivityMapper {

    /** {@code er.md} §6.5 的 9 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "activity_id, item_id, seckill_price, purchase_limit, status, "
            + "start_at, end_at, created_at, updated_at";

    /** 活动落库（活动配置写入不在本变更的 operation 面内，供初始化/运维与用例复用）。 */
    @Insert("INSERT INTO seckill_activity (activity_id, item_id, seckill_price, purchase_limit, status, "
            + "start_at, end_at, created_at, updated_at) VALUES (#{activityId}, #{itemId}, #{seckillPrice}, "
            + "#{purchaseLimit}, #{status}, #{startAt}, #{endAt}, #{createdAt}, #{updatedAt})")
    int insert(SeckillActivityEntity activity);

    /** 按主键点查（活动详情；不存在 → 3006）。 */
    @Select("SELECT " + COLUMNS + " FROM seckill_activity WHERE activity_id = #{activityId}")
    SeckillActivityEntity selectById(@Param("activityId") String activityId);

    /** 会场列表单页：同状态按开抢时间升序（{@code idx_status_start}）。 */
    @Select("SELECT " + COLUMNS + " FROM seckill_activity WHERE status = #{status} "
            + "ORDER BY start_at ASC, activity_id ASC LIMIT #{limit} OFFSET #{offset}")
    List<SeckillActivityEntity> selectByStatus(@Param("status") String status,
                                              @Param("limit") int limit,
                                              @Param("offset") int offset);

    /** 商品维度秒杀历史（{@code idx_item_created}）。 */
    @Select("SELECT " + COLUMNS + " FROM seckill_activity WHERE item_id = #{itemId} "
            + "ORDER BY created_at DESC, activity_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<SeckillActivityEntity> selectByItem(@Param("itemId") String itemId,
                                            @Param("limit") int limit,
                                            @Param("offset") int offset);

    /**
     * 状态列校准（60s 任务按与业务判定<b>同一个</b>派生函数回写，只改与时间不一致的行）。
     *
     * @return 1 = 回写成功；0 = 状态已一致或活动不存在
     */
    @Update("UPDATE seckill_activity SET status = #{targetStatus}, updated_at = #{updatedAt} "
            + "WHERE activity_id = #{activityId} AND status = #{expectedStatus}")
    int updateStatus(@Param("activityId") String activityId,
                     @Param("expectedStatus") String expectedStatus,
                     @Param("targetStatus") String targetStatus,
                     @Param("updatedAt") Instant updatedAt);

    /** 单状态总行数（分页 {@code total}；{@code idx_status_start} 最左前缀）。 */
    @Select("SELECT COUNT(*) FROM seckill_activity WHERE status = #{status}")
    long countByStatus(@Param("status") String status);

    /**
     * 多状态单页（会场默认页：进行中在前、预告在后，同状态按开抢时间升序）。
     *
     * <p>排序口径与 {@code er.md} §7.5 {@code idx_status_start} 的用途逐字一致（P-01 非竞价）：
     * 状态序 {@code ONGOING → UPCOMING → ENDED}，同状态 {@code start_at ASC}，再按主键稳定。</p>
     */
    @Select("<script>SELECT " + COLUMNS + " FROM seckill_activity WHERE status IN "
            + "<foreach collection='statuses' item='status' open='(' separator=',' close=')'>#{status}</foreach> "
            + "ORDER BY CASE status WHEN 'ONGOING' THEN 0 WHEN 'UPCOMING' THEN 1 ELSE 2 END, "
            + "start_at ASC, activity_id ASC LIMIT #{limit} OFFSET #{offset}</script>")
    List<SeckillActivityEntity> selectByStatuses(@Param("statuses") List<String> statuses,
                                                 @Param("limit") int limit,
                                                 @Param("offset") int offset);

    /** 多状态总行数（与 {@link #selectByStatuses} 同一筛选口径，供分页 {@code total}）。 */
    @Select("<script>SELECT COUNT(*) FROM seckill_activity WHERE status IN "
            + "<foreach collection='statuses' item='status' open='(' separator=',' close=')'>#{status}</foreach>"
            + "</script>")
    long countByStatuses(@Param("statuses") List<String> statuses);

    /**
     * 状态列与时间不一致的行（60s 校准任务的扫描入口）：三段时间窗与库内状态逐条对比，
     * 只返回需要回写的行，任务侧再用<b>同一个</b>派生函数算出目标状态。
     */
    @Select("SELECT " + COLUMNS + " FROM seckill_activity WHERE "
            + "(start_at > #{now} AND status <> 'UPCOMING') "
            + "OR (start_at <= #{now} AND end_at > #{now} AND status <> 'ONGOING') "
            + "OR (end_at <= #{now} AND status <> 'ENDED') "
            + "ORDER BY updated_at ASC, activity_id ASC LIMIT #{limit}")
    List<SeckillActivityEntity> selectStatusDrifted(@Param("now") Instant now, @Param("limit") int limit);
}