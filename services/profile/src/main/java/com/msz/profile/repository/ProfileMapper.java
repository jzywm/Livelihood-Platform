package com.msz.profile.repository;

import com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.profile.pojo.entity.Profile;
import java.time.LocalDateTime;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Result;
import org.apache.ibatis.annotations.Results;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code profile} 表注解式 Mapper（{@code er.md} §6.1 / §7.1，不分片，1:1 账户）：列名与类型逐条
 * 对齐，全部 SQL 单表、显式列清单、无 {@code SELECT *}。
 *
 * <p><b>密文列（design D3）</b>：{@code tags} / {@code sources} 一律经
 * {@link EncryptedStringTypeHandler} 加解密（写入用 {@code typeHandler=}，读取用 {@code @Result}）；
 * 两者是 {@code er.md} §6.1 的 JSON 列，密文按 JSON 字符串存放（见 TypeHandler 类注释）。
 * 查询只按 {@code account_id}，密文不参与检索。</p>
 *
 * <p><b>幂等插入</b>：{@code insert} 带 {@code ON DUPLICATE KEY UPDATE account_id = account_id}，
 * 主键（1:1 账户）已存在时不新增、不改写既有行、也不抛唯一键异常。<b>注意</b>：MySQL Connector/J
 * 默认 {@code CLIENT_FOUND_ROWS} 下重复插入的返回行数可能是 1（不是 0），因此本方法返回值
 * <b>不能</b>作为「是否已存在」的判据——存在性一律用 {@link #selectByAccountId} 回读。</p>
 *
 * <p><b>时间</b>：{@code created_at} / {@code updated_at} 允许由调用方显式给值，否则落库默认
 * {@code CURRENT_TIMESTAMP(3)}；{@code deleted_at} / {@code cleanup_deadline} 由软删语句写入。</p>
 */
public interface ProfileMapper {

    /** 密文列绑定的 TypeHandler 全限定名（注解 SQL 里不能写类引用，只能写字符串）。 */
    String ENC = "com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler";

    /**
     * 按账户点查画像（唯一查询口径：{@code account_id}，design D3 不做密文检索）。
     *
     * @return 无画像返回 null（调用方按「无画像」降级，不报 5xx）
     */
    @Select("SELECT account_id, tags, sources, auth_status, interests, occupation, city, status, "
            + "deleted_at, cleanup_deadline, created_at, updated_at "
            + "FROM profile WHERE account_id = #{accountId}")
    @Results({
            @Result(column = "tags", property = "tags", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "sources", property = "sources", typeHandler = EncryptedStringTypeHandler.class)
    })
    Profile selectByAccountId(@Param("accountId") long accountId);

    /**
     * 画像建档插入（12 列逐列对齐 {@code er.md} §6.1；未给的状态/时间落库默认值）。
     *
     * <p>重复建档不新增、不改写既有行（{@code ON DUPLICATE KEY UPDATE 主键=主键}）；返回行数受
     * Connector/J {@code CLIENT_FOUND_ROWS} 口径影响，存在性判断请回读 {@link #selectByAccountId}。</p>
     */
    @Insert("INSERT INTO profile (account_id, tags, sources, auth_status, interests, occupation, city, "
            + "status, deleted_at, cleanup_deadline, created_at, updated_at) VALUES ("
            + "#{accountId}, "
            + "#{tags,typeHandler=" + ENC + "}, "
            + "#{sources,typeHandler=" + ENC + "}, "
            + "COALESCE(#{authStatus}, 'ENABLED'), #{interests}, #{occupation}, #{city}, "
            + "COALESCE(#{status}, 'ACTIVE'), #{deletedAt}, #{cleanupDeadline}, "
            + "COALESCE(#{createdAt}, CURRENT_TIMESTAMP(3)), "
            + "COALESCE(#{updatedAt}, CURRENT_TIMESTAMP(3))) "
            + "ON DUPLICATE KEY UPDATE account_id = account_id")
    int insert(Profile profile);

    /**
     * 标签重算 / 主动完善：更新 {@code tags} / {@code interests} / {@code occupation} / {@code city}
     * 与 {@code updated_at}（{@code er.md} §6.1；来源快照与四权状态另有独立语句）。
     *
     * @return 受影响行数；0 = 画像不存在（存在性由应用层先判，本层不臆造新码）
     */
    @Update("UPDATE profile SET tags = #{tags,typeHandler=" + ENC + "}, interests = #{interests}, "
            + "occupation = #{occupation}, city = #{city}, updated_at = #{updatedAt} "
            + "WHERE account_id = #{accountId}")
    int updateProfile(Profile profile);

    /**
     * 来源与授权状态快照：授权/撤回后刷新 {@code sources} 与 {@code updated_at}。
     *
     * @return 受影响行数；0 = 画像不存在
     */
    @Update("UPDATE profile SET sources = #{sources,typeHandler=" + ENC + "}, "
            + "updated_at = #{updatedAt} WHERE account_id = #{accountId}")
    int updateSources(@Param("accountId") long accountId,
                      @Param("sources") String sources,
                      @Param("updatedAt") LocalDateTime updatedAt);

    /**
     * 四权-关闭/重新开启个性化：{@code auth_status} 切 {@code ENABLED/DISABLED}。
     *
     * @return 受影响行数；0 = 画像不存在
     */
    @Update("UPDATE profile SET auth_status = #{authStatus}, updated_at = #{updatedAt} "
            + "WHERE account_id = #{accountId}")
    int updateAuthStatus(@Param("accountId") long accountId,
                         @Param("authStatus") String authStatus,
                         @Param("updatedAt") LocalDateTime updatedAt);

    /**
     * 四权-删除画像：软关闭（{@code status=DELETED} + {@code deleted_at} + {@code cleanup_deadline}），
     * 不物理删除（{@code er.md} §3 / §7.1）。
     *
     * @return 受影响行数；0 = 画像不存在
     */
    @Update("UPDATE profile SET status = 'DELETED', deleted_at = #{deletedAt}, "
            + "cleanup_deadline = #{cleanupDeadline}, updated_at = #{updatedAt} "
            + "WHERE account_id = #{accountId}")
    int softDelete(@Param("accountId") long accountId,
                   @Param("deletedAt") LocalDateTime deletedAt,
                   @Param("cleanupDeadline") LocalDateTime cleanupDeadline,
                   @Param("updatedAt") LocalDateTime updatedAt);
}