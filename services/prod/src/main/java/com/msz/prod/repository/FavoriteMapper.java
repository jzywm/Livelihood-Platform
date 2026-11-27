package com.msz.prod.repository;

import com.msz.common.sharding.ShardingKey;
import com.msz.prod.pojo.entity.FavoriteEntity;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code favorite} 表注解式 Mapper：对应 {@code services/prod/docs/er.md} §6.2 数据字典 /
 * §7.2 表设计说明书（收藏，<b>按月分表</b>）。
 *
 * <p><b>分表口径</b>（{@code er.md} §5.2 / §5.3）：物理表 {@code favorite_YYYYMM}，分片键
 * {@code account_id} + {@code created_at}；SQL 里一律写<b>裸表名 {@code favorite}</b>，
 * 由 {@code com.msz.common.sharding.MonthlyShardingInterceptor} 按 {@code createdAt} 的 <b>UTC 月份</b>
 * 改写为 {@code favorite_YYYYMM}（只含月份、无 account 段，UT-B11）。</p>
 *
 * <p><b>声明与本接口的约束</b>：所有月表方法必须标
 * {@code @ShardingKey(accountIdField = "accountId", createdAtField = "createdAt")}，参数名与声明一致，
 * 且 {@code createdAt} 必须是 {@link Instant}（拦截器只接受 {@code Instant}/{@code LocalDateTime}）；
 * 漏带 {@code createdAt} 时拦截器抛 {@code IllegalStateException}，由
 * {@code controller/GlobalExceptionHandler} 翻 1003/400（不得落 500）。</p>
 *
 * <p><b>索引口径</b>（{@code er.md} §7.2）：{@code PRIMARY KEY(favorite_id)}；
 * {@code idx_account_created(account_id, created_at)}——我的收藏列表 + 分片键剪枝；
 * {@code UNIQUE KEY uk_account_target(account_id, target_type, target_id)}——同月重复收藏 3007。</p>
 *
 * <p>返回类型一律为 {@code pojo/entity} 或基础类型（G-18）。</p>
 */
public interface FavoriteMapper {

    /** {@code er.md} §6.2 的 6 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "favorite_id, account_id, target_type, target_id, name, created_at";

    /**
     * 收藏落库（写作路由：{@code created_at} 的 UTC 月份）。
     *
     * <p>同月重复收藏由 {@code uk_account_target} 拒绝（0 行 → 用例翻 3007）；{@code favoriteId}
     * 由全局号源拼 {@code fav_} 前缀，不依赖月表主键。</p>
     */
    @ShardingKey(accountIdField = "accountId", createdAtField = "createdAt")
    @Insert("INSERT INTO favorite (favorite_id, account_id, target_type, target_id, name, created_at) "
            + "VALUES (#{favoriteId}, #{accountId}, #{targetType}, #{targetId}, #{name}, #{createdAt})")
    int insert(@Param("favoriteId") String favoriteId,
               @Param("accountId") long accountId,
               @Param("targetType") String targetType,
               @Param("targetId") String targetId,
               @Param("name") String name,
               @Param("createdAt") Instant createdAt);

    /** 同月重复收藏判定（{@code uk_account_target} 三列等值，单表单次查询）。 */
    @ShardingKey(accountIdField = "accountId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM favorite WHERE account_id = #{accountId} "
            + "AND target_type = #{targetType} AND target_id = #{targetId}")
    FavoriteEntity selectByAccountAndTarget(@Param("accountId") long accountId,
                                            @Param("targetType") String targetType,
                                            @Param("targetId") String targetId,
                                            @Param("createdAt") Instant createdAt);

    /** 我的收藏列表单页（{@code idx_account_created}；跨月由用例逐月分表查询后在应用层归并）。 */
    @ShardingKey(accountIdField = "accountId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM favorite WHERE account_id = #{accountId} "
            + "ORDER BY created_at DESC, favorite_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<FavoriteEntity> selectByAccount(@Param("accountId") long accountId,
                                         @Param("createdAt") Instant createdAt,
                                         @Param("limit") int limit,
                                         @Param("offset") int offset);

    /** 我的收藏单表总数（跨月 total 由用例逐月相加，仍是单表 {@code SELECT COUNT(*)}）。 */
    @ShardingKey(accountIdField = "accountId", createdAtField = "createdAt")
    @Select("SELECT COUNT(*) FROM favorite WHERE account_id = #{accountId}")
    long countByAccount(@Param("accountId") long accountId,
                        @Param("createdAt") Instant createdAt);

    /**
     * 我的收藏列表单页 + 类型筛选（{@code idx_account_created} 左前缀 {@code account_id}，
     * {@code target_type} 做行过滤；仍是单表查询）。
     */
    @ShardingKey(accountIdField = "accountId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM favorite WHERE account_id = #{accountId} "
            + "AND target_type = #{targetType} "
            + "ORDER BY created_at DESC, favorite_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<FavoriteEntity> selectByAccountAndType(@Param("accountId") long accountId,
                                                @Param("targetType") String targetType,
                                                @Param("createdAt") Instant createdAt,
                                                @Param("limit") int limit,
                                                @Param("offset") int offset);

    /** 我的收藏单表总数 + 类型筛选（跨月 total 由用例逐月相加）。 */
    @ShardingKey(accountIdField = "accountId", createdAtField = "createdAt")
    @Select("SELECT COUNT(*) FROM favorite WHERE account_id = #{accountId} "
            + "AND target_type = #{targetType}")
    long countByAccountAndType(@Param("accountId") long accountId,
                               @Param("targetType") String targetType,
                               @Param("createdAt") Instant createdAt);
}