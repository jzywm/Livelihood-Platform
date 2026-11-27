package com.msz.prod.repository;

import com.msz.prod.pojo.entity.SeckillSkuEntity;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code seckill_sku} 表注解式 Mapper：对应 {@code services/prod/docs/er.md} §6.6 数据字典 /
 * §7.6 表设计说明书（活动库存独立账本，<b>不分片</b>）。
 *
 * <p><b>索引口径</b>（{@code er.md} §7.6）：{@code PRIMARY KEY(seckill_sku_id)}；
 * {@code UNIQUE KEY uk_activity_spec(activity_id, spec)}——「一活动一规格一行」，
 * 同时承担活动维度求和（{@code totalStock}/{@code remainingStock}）的最左前缀，不另建索引。</p>
 *
 * <p><b>并发口径</b>（D22 两套账 / design D9）：热点扣减在 Redis（预热 + Lua），DB 只做<b>最终对账</b>
 * ——{@code sold} 增减一律 {@code WHERE version = ?} 且 {@code version = version + 1}，
 * 0 行即冲突，由用例重读重算（有限次）后仍失败则回补 Redis 并返回 3007；
 * 条件里带 {@code sold + qty <= stock} 由应用层保证 {@code sold ≤ stock}。
 * 本表<b>不动</b> {@code item} 任何字段。</p>
 *
 * <p>返回类型一律为 {@code pojo/entity} 或基础类型（G-18）。</p>
 */
public interface SeckillSkuMapper {

    /** {@code er.md} §6.6 的 8 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "seckill_sku_id, activity_id, spec, stock, sold, version, created_at, updated_at";

    /** 活动库存初始化（分配量 {@code stock} 初始化后不变）。 */
    @Insert("INSERT INTO seckill_sku (seckill_sku_id, activity_id, spec, stock, sold, version, "
            + "created_at, updated_at) VALUES (#{seckillSkuId}, #{activityId}, #{spec}, #{stock}, #{sold}, "
            + "#{version}, #{createdAt}, #{updatedAt})")
    int insert(SeckillSkuEntity seckillSku);

    /** 按主键点查（对账 / 回补前置校验）。 */
    @Select("SELECT " + COLUMNS + " FROM seckill_sku WHERE seckill_sku_id = #{seckillSkuId}")
    SeckillSkuEntity selectById(@Param("seckillSkuId") long seckillSkuId);

    /** 按「活动 + 规格」点查（{@code uk_activity_spec}；无规格传空串）。 */
    @Select("SELECT " + COLUMNS + " FROM seckill_sku WHERE activity_id = #{activityId} AND spec = #{spec}")
    SeckillSkuEntity selectByActivityAndSpec(@Param("activityId") String activityId,
                                             @Param("spec") String spec);

    /** 活动下全部规格行（活动视图对多行求和；表不分片，无跨分片聚合）。 */
    @Select("SELECT " + COLUMNS + " FROM seckill_sku WHERE activity_id = #{activityId} ORDER BY spec ASC")
    List<SeckillSkuEntity> selectByActivity(@Param("activityId") String activityId);

    /**
     * 一批活动的全部规格行（会场列表一次取齐，避免逐活动 N+1 求和）。
     *
     * <p>范围仍是单表：{@code uk_activity_spec} 最左前缀 + {@code IN} 列表，两表均不分片，
     * 无跨分片聚合（{@code er.md} §6.6 / §7.6）。</p>
     */
    @Select("<script>SELECT " + COLUMNS + " FROM seckill_sku WHERE activity_id IN "
            + "<foreach collection='activityIds' item='activityId' open='(' separator=',' close=')'>"
            + "#{activityId}</foreach> ORDER BY activity_id ASC, spec ASC</script>")
    List<SeckillSkuEntity> selectByActivities(@Param("activityIds") List<String> activityIds);

    /** 活动库存总量：{@code totalStock = Σ stock}（{@code uk_activity_spec} 最左前缀）。 */
    @Select("SELECT COALESCE(SUM(stock), 0) FROM seckill_sku WHERE activity_id = #{activityId}")
    long sumStock(@Param("activityId") String activityId);

    /** 活动剩余量：{@code remainingStock = Σ(stock - sold)}，即用户可见承诺的权威来源。 */
    @Select("SELECT COALESCE(SUM(stock - sold), 0) FROM seckill_sku WHERE activity_id = #{activityId}")
    long sumRemaining(@Param("activityId") String activityId);

    /**
     * 最终对账：按 {@code version} 乐观锁累加 {@code sold}（热点在 Redis，库层只落账）。
     *
     * @return 1 = 对账成功；0 = 版本冲突或超出库存（{@code sold + qty > stock}），用例重读重算
     */
    @Update("UPDATE seckill_sku SET sold = sold + #{quantity}, version = version + 1, "
            + "updated_at = #{updatedAt} "
            + "WHERE seckill_sku_id = #{seckillSkuId} AND version = #{version} "
            + "AND sold + #{quantity} <= stock")
    int deduct(@Param("seckillSkuId") long seckillSkuId,
               @Param("quantity") int quantity,
               @Param("version") long version,
               @Param("updatedAt") Instant updatedAt);

    /**
     * 回补（TRADE 超时关单等，机制待 P-30 定档）：同额回退 {@code sold}，仍走乐观锁。
     *
     * @return 1 = 回补成功；0 = 版本冲突或回退后为负（{@code sold < qty}）
     */
    @Update("UPDATE seckill_sku SET sold = sold - #{quantity}, version = version + 1, "
            + "updated_at = #{updatedAt} "
            + "WHERE seckill_sku_id = #{seckillSkuId} AND version = #{version} AND sold >= #{quantity}")
    int restore(@Param("seckillSkuId") long seckillSkuId,
                @Param("quantity") int quantity,
                @Param("version") long version,
                @Param("updatedAt") Instant updatedAt);
}