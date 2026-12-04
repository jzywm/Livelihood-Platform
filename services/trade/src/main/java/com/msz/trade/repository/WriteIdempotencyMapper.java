package com.msz.trade.repository;

import com.msz.trade.pojo.entity.WriteIdempotencyEntity;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code trade_write_idempotency} 表注解式 Mapper（任务 4.1 / 4.2 / design D6 / Ruling G12）。
 *
 * <p><b>不分片</b>：幂等记录不按月切分（键里已经带订单号），SQL 不携带 {@code createdAt}，
 * 也不注册任何月表拦截器。</p>
 *
 * <p><b>四个操作对应 {@code _common} 的 {@code IdempotencyStore}</b>：</p>
 * <ul>
 *   <li>{@link #insertIgnore} —— {@code claim}：主键冲突即「已抢占」，返回 0 行；</li>
 *   <li>{@link #markDone} —— {@code complete}：仅当仍为 {@code IN_PROGRESS} 时回填结果，
 *       首次写入生效、不覆盖已有结果；</li>
 *   <li>{@link #selectByKey} —— {@code find}：{@code state=IN_PROGRESS} 即占位态；</li>
 *   <li>{@link #deleteByKey} —— {@code release}：首次执行失败时释放，使同键可重试。</li>
 * </ul>
 *
 * <p>列清单显式书写（禁 {@code SELECT *}）；返回类型是 {@code pojo/entity}（07 号 G-18）。</p>
 */
public interface WriteIdempotencyMapper {

    /** 显式列清单（V3 七列）。 */
    String COLUMNS = "idem_key, order_id, operation, state, result_snapshot, created_at, expires_at";

    /**
     * 抢占幂等槽位（{@code INSERT IGNORE}；主键冲突返回 0）。
     *
     * @param entity 待写入记录（{@code state=IN_PROGRESS}、{@code result_snapshot=null}）
     * @return 1 = 抢到（首次执行）；0 = 该键已存在
     */
    @Insert("INSERT IGNORE INTO trade_write_idempotency (" + COLUMNS + ") VALUES ("
            + "#{idemKey}, #{orderId}, #{operation}, #{state}, #{resultSnapshot}, "
            + "#{createdAt}, #{expiresAt})")
    int insertIgnore(WriteIdempotencyEntity entity);

    /**
     * 回填首次结果（仅当仍为 {@code IN_PROGRESS}）。
     *
     * @param idemKey        幂等键
     * @param resultSnapshot 首次结果快照（非空）
     * @return 影响行数（1 = 回填成功；0 = 已被回填 / 行不存在）
     */
    @Update("UPDATE trade_write_idempotency SET state = 'DONE', result_snapshot = #{resultSnapshot} "
            + "WHERE idem_key = #{idemKey} AND state = 'IN_PROGRESS'")
    int markDone(@Param("idemKey") String idemKey, @Param("resultSnapshot") String resultSnapshot);

    /** 按幂等键点查（无记录返回 {@code null}）。 */
    @Select("SELECT " + COLUMNS + " FROM trade_write_idempotency WHERE idem_key = #{idemKey}")
    WriteIdempotencyEntity selectByKey(@Param("idemKey") String idemKey);

    /** 删除一条幂等记录（首次执行失败时释放槽位）。 */
    @Delete("DELETE FROM trade_write_idempotency WHERE idem_key = #{idemKey}")
    int deleteByKey(@Param("idemKey") String idemKey);
}