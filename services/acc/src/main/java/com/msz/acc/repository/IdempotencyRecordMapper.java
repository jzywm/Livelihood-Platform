package com.msz.acc.repository;

import com.msz.common.idempotency.IdempotencyRecord;
import org.apache.ibatis.annotations.Arg;
import org.apache.ibatis.annotations.ConstructorArgs;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.Instant;

/**
 * acc_idempotency_record Mapper（注解式）：INSERT IGNORE 抢占幂等槽位，uk_idempotency_key 为唯一事实源。
 *
 * <p>行载体是公共模型 {@link IdempotencyRecord}——acc 不再保留私有幂等实体（design D4）；
 * record 没有 setter，故以 {@link ConstructorArgs} 按列名显式映射到规范构造器，
 * acc 侧只剩 {@link JdbcIdempotencyStore} 这一层存储适配。</p>
 */
public interface IdempotencyRecordMapper {

    @Insert("INSERT IGNORE INTO acc_idempotency_record (biz_scene, idempotency_key, response_code, response_payload) "
            + "VALUES (#{bizScene}, #{idempotencyKey}, #{responseCode}, #{responsePayload})")
    int insertIgnore(@Param("bizScene") String bizScene,
                     @Param("idempotencyKey") String idempotencyKey,
                     @Param("responseCode") int responseCode,
                     @Param("responsePayload") String responsePayload);

    @Select("SELECT * FROM acc_idempotency_record WHERE idempotency_key = #{idempotencyKey}")
    @ConstructorArgs({
            @Arg(column = "idempotency_key", javaType = String.class),
            @Arg(column = "biz_scene", javaType = String.class),
            @Arg(column = "response_code", javaType = int.class),
            @Arg(column = "response_payload", javaType = String.class),
            @Arg(column = "created_at", javaType = Instant.class)
    })
    IdempotencyRecord selectByKey(@Param("idempotencyKey") String idempotencyKey);

    /**
     * 回填首次结果：仅当槽位仍处于占位态（payload 为空）时写入，等价于 {@link
     * com.msz.common.idempotency.IdempotencyStore#complete} 的「首次写入生效」口径。
     */
    @Update("UPDATE acc_idempotency_record SET response_code = #{responseCode}, response_payload = #{responsePayload} "
            + "WHERE idempotency_key = #{idempotencyKey} "
            + "AND (response_payload IS NULL OR response_payload = '')")
    int updateResult(@Param("idempotencyKey") String idempotencyKey,
                     @Param("responseCode") int responseCode,
                     @Param("responsePayload") String responsePayload);
}
