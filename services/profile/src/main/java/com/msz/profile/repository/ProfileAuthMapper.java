package com.msz.profile.repository;

import com.msz.profile.pojo.entity.ProfileAuth;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code profile_auth} 表注解式 Mapper（{@code er.md} §6.2 / §7.2，不分片）：7 列逐条对齐，
 * 全部 SQL 单表、显式列清单、无 {@code SELECT *}。
 *
 * <p><b>幂等（{@code uk_account_source}）</b>：一行一（账户 × 数据源）生命周期复用。{@code insert}
 * 带 {@code ON DUPLICATE KEY UPDATE auth_id = auth_id}，唯一键命中时不新增、不改写既有行、也不抛
 * 唯一键异常，调用方据此改走 {@link #updateAuthorization}（授权/撤回复用原行，不新增、不删行）；
 * 撤回置 {@code authorized=false} + {@code revoked_at}。返回行数受 Connector/J
 * {@code CLIENT_FOUND_ROWS} 口径影响，<b>不能</b>作为「是否已存在」的判据——存在性用
 * {@link #selectByAccountAndSource} 回读。</p>
 *
 * <p>本表无 L1 密文列，不挂加密 TypeHandler。</p>
 */
public interface ProfileAuthMapper {

    /** 按（账户 × 数据源）点查授权记录（{@code uk_account_source}）。 */
    @Select("SELECT auth_id, account_id, source_type, authorized, revoked_at, created_at, updated_at "
            + "FROM profile_auth WHERE account_id = #{accountId} AND source_type = #{sourceType}")
    ProfileAuth selectByAccountAndSource(@Param("accountId") long accountId,
                                         @Param("sourceType") String sourceType);

    /** 按账户列全部授权记录（六类来源的当前授权状态，GET /profile/me 的 sources 口径）。 */
    @Select("SELECT auth_id, account_id, source_type, authorized, revoked_at, created_at, updated_at "
            + "FROM profile_auth WHERE account_id = #{accountId} ORDER BY source_type")
    List<ProfileAuth> selectByAccountId(@Param("accountId") long accountId);

    /**
     * 首次授权插入（7 列逐列对齐 {@code er.md} §6.2）。
     *
     * <p>（账户 × 数据源）已存在时不新增、不改写既有行；返回行数受 Connector/J
     * {@code CLIENT_FOUND_ROWS} 口径影响，存在性判断请回读 {@link #selectByAccountAndSource}。</p>
     */
    @Insert("INSERT INTO profile_auth (auth_id, account_id, source_type, authorized, revoked_at, "
            + "created_at, updated_at) VALUES ("
            + "#{authId}, #{accountId}, #{sourceType}, #{authorized}, #{revokedAt}, "
            + "COALESCE(#{createdAt}, CURRENT_TIMESTAMP(3)), "
            + "COALESCE(#{updatedAt}, CURRENT_TIMESTAMP(3))) "
            + "ON DUPLICATE KEY UPDATE auth_id = auth_id")
    int insert(ProfileAuth profileAuth);

    /**
     * 切换该来源的授权状态（授权 / 撤回），并留痕 {@code revoked_at} 与 {@code updated_at}。
     *
     * @return 受影响行数；0 = （账户 × 数据源）不存在
     */
    @Update("UPDATE profile_auth SET authorized = #{authorized}, revoked_at = #{revokedAt}, "
            + "updated_at = #{updatedAt} WHERE account_id = #{accountId} AND source_type = #{sourceType}")
    int updateAuthorization(@Param("accountId") long accountId,
                            @Param("sourceType") String sourceType,
                            @Param("authorized") boolean authorized,
                            @Param("revokedAt") LocalDateTime revokedAt,
                            @Param("updatedAt") LocalDateTime updatedAt);
}