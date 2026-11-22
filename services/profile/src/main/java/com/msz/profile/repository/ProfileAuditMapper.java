package com.msz.profile.repository;

import com.msz.profile.pojo.entity.ProfileAudit;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code profile_audit} 表注解式 Mapper（{@code er.md} §6.3 / §7.3，不分片，<b>只增不改</b>）：
 * 6 列逐条对齐，全部 SQL 单表、显式列清单、无 {@code SELECT *}。
 *
 * <p><b>只增不改（红线）</b>：本接口只声明 INSERT 与 SELECT，<b>不得</b>出现任何 UPDATE / DELETE
 * 语句（{@code er.md} §3 / §7.3；spec「审计记录不可修改」）。库层写权限回收与 WORM/哈希链留待
 * 后续变更。</p>
 *
 * <p><b>分页</b>：本人审计按 {@code idx_account_created(account_id, created_at)} 倒序；
 * {@code pageSize} 上限由应用层夹紧（平台 {@code PageResult} 口径），本层只做 LIMIT/OFFSET。</p>
 */
public interface ProfileAuditMapper {

    /**
     * 追加一条审计（唯一写路径；时间由调用方给定或落库默认）。
     *
     * @return 1 = 写入成功
     */
    @Insert("INSERT INTO profile_audit (audit_id, account_id, action, detail, snapshot, created_at) "
            + "VALUES (#{auditId}, #{accountId}, #{action}, #{detail}, #{snapshot}, "
            + "COALESCE(#{createdAt}, CURRENT_TIMESTAMP(3)))")
    int insert(ProfileAudit profileAudit);

    /**
     * 按账户分页查询（{@code created_at} 倒序，同刻用 {@code audit_id} 倒序保证稳定）。
     *
     * @param accountId 账户 ID（本人可见，越权由应用层判 2002）
     * @param offset    起始偏移（从 0 开始）
     * @param limit     每页条数（已由应用层夹紧上限）
     */
    @Select("SELECT audit_id, account_id, action, detail, snapshot, created_at "
            + "FROM profile_audit WHERE account_id = #{accountId} "
            + "ORDER BY created_at DESC, audit_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<ProfileAudit> selectPage(@Param("accountId") long accountId,
                                  @Param("offset") long offset,
                                  @Param("limit") int limit);

    /** 按账户统计审计总条数（分页 total）。 */
    @Select("SELECT COUNT(*) FROM profile_audit WHERE account_id = #{accountId}")
    long countByAccountId(@Param("accountId") long accountId);
}