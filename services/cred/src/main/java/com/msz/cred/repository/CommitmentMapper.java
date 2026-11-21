package com.msz.cred.repository;

import com.msz.cred.pojo.entity.Commitment;
import java.time.LocalDateTime;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code commitment} 表注解式 Mapper（`er.md` §6.4 / §7.4，与 merchant 1:1、不分片）。
 *
 * <p><b>状态机</b>：{@code COMMITTED ⇄ REVOKED}；撤销时 {@code reason} 必填并留痕（`er.md` §7.4）。
 * 迁移语句把当前状态写进 {@code WHERE status = #{expectedStatus}}：并发/非法迁移命中 0 行，
 * DAO 翻译成 3007（状态冲突，design D13 既有码）。</p>
 *
 * <p><b>无密文列</b>：本表无敏感字段。</p>
 */
public interface CommitmentMapper {

    /** 首次标注（主键复用 merchant_id）。 */
    @Insert("INSERT INTO commitment (merchant_id, commit_type, status, reason, committed_at, updated_at) "
            + "VALUES (#{merchantId}, #{commitType}, #{status}, #{reason}, #{committedAt}, #{updatedAt})")
    int insert(Commitment commitment);

    /** 按商户点查（一店一档聚合）。 */
    @Select("SELECT merchant_id, commit_type, status, reason, committed_at, updated_at "
            + "FROM commitment WHERE merchant_id = #{merchantId}")
    Commitment selectByMerchantId(@Param("merchantId") long merchantId);

    /**
     * 状态机条件迁移（标注 ⇄ 撤销）。
     *
     * <p>当前状态锁写进 {@code WHERE status = #{expectedStatus}}：状态已变（并发撤销/重复标注）时
     * 0 行，DAO 翻译成 3007；撤销原因随同一条 UPDATE 写入，不会出现「状态已变、原因未留」的半更新。</p>
     *
     * @return 1 = 迁移成功；0 = 当前状态不等于 {@code expectedStatus}（DAO 翻译 3007）
     */
    @Update("UPDATE commitment SET status = #{status}, reason = #{reason}, updated_at = #{updatedAt} "
            + "WHERE merchant_id = #{merchantId} AND status = #{expectedStatus}")
    int updateStatus(@Param("merchantId") long merchantId,
                     @Param("expectedStatus") String expectedStatus,
                     @Param("status") String status,
                     @Param("reason") String reason,
                     @Param("updatedAt") LocalDateTime updatedAt);
}