package com.msz.cred.repository;

import com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.cred.pojo.entity.Merchant;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Result;
import org.apache.ibatis.annotations.Results;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code merchant} 表注解式 Mapper（`er.md` §6.1 / §7.1，不分片）：列名与类型逐条对齐，
 * 全部 SQL 单表、显式列清单、无 {@code SELECT *}（任务 1.5）。
 *
 * <p><b>密文列（R-03）</b>：{@code name}/{@code legal_person}（L1）与 {@code license_no}/{@code contact}
 * （L2）一律经 {@link EncryptedStringTypeHandler} 加解密；{@code license_no_hash} 是 HMAC 指纹，
 * 只用于入驻幂等比对，SQL 中照常按值绑定（接口层不得把它放进响应）。</p>
 *
 * <p><b>幂等插入</b>：{@code insert} 带 {@code ON DUPLICATE KEY UPDATE merchant_id = merchant_id}，
 * 唯一键（{@code uk_account} / {@code uk_license_no}）命中时返回 0 行而不改写既有行；
 * DAO 据此翻译成 3008（design D13 既有码，重复入驻被拒）。</p>
 */
public interface MerchantMapper {

    /** 密文列绑定的 TypeHandler 全限定名（注解 SQL 里不能写类引用，只能写字符串）。 */
    String ENC = "com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler";

    /**
     * 入驻建档插入（14 列逐列对齐 `er.md` §6.1）。
     *
     * @return 1 = 新增成功；0 = 唯一键命中既有行（重复入驻，DAO 翻译 3008）
     */
    @Insert("INSERT INTO merchant (merchant_id, account_id, name, category, license_no, license_no_hash, "
            + "legal_person, scope, contact, audit_status, age_gate_restricted, age_gate_updated_at, "
            + "created_at, updated_at) VALUES ("
            + "#{merchantId}, #{accountId}, "
            + "#{name,typeHandler=" + ENC + "}, #{category}, "
            + "#{licenseNo,typeHandler=" + ENC + "}, #{licenseNoHash}, "
            + "#{legalPerson,typeHandler=" + ENC + "}, #{scope}, "
            + "#{contact,typeHandler=" + ENC + "}, #{auditStatus}, #{ageGateRestricted}, "
            + "#{ageGateUpdatedAt}, #{createdAt}, #{updatedAt}) "
            + "ON DUPLICATE KEY UPDATE merchant_id = merchant_id")
    int insert(Merchant merchant);

    /** 按主键点查（一店一档聚合 / 档案维护的前置校验）。 */
    @Select("SELECT merchant_id, account_id, name, category, license_no, license_no_hash, legal_person, "
            + "scope, contact, audit_status, age_gate_restricted, age_gate_updated_at, created_at, updated_at "
            + "FROM merchant WHERE merchant_id = #{merchantId}")
    @Results({
            @Result(column = "name", property = "name", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "license_no", property = "licenseNo", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "legal_person", property = "legalPerson",
                    typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "contact", property = "contact", typeHandler = EncryptedStringTypeHandler.class)
    })
    Merchant selectById(@Param("merchantId") long merchantId);

    /** 按 ACC 账户点查（一账户一商户，{@code uk_account}）。 */
    @Select("SELECT merchant_id, account_id, name, category, license_no, license_no_hash, legal_person, "
            + "scope, contact, audit_status, age_gate_restricted, age_gate_updated_at, created_at, updated_at "
            + "FROM merchant WHERE account_id = #{accountId}")
    @Results({
            @Result(column = "name", property = "name", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "license_no", property = "licenseNo", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "legal_person", property = "legalPerson",
                    typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "contact", property = "contact", typeHandler = EncryptedStringTypeHandler.class)
    })
    Merchant selectByAccountId(@Param("accountId") long accountId);

    /**
     * 按营业执照 HMAC 指纹点查（入驻幂等键，{@code uk_license_no}）。
     *
     * <p>密文列无法按值检索（design 风险项），去重只走 {@code license_no_hash}。</p>
     */
    @Select("SELECT merchant_id, account_id, name, category, license_no, license_no_hash, legal_person, "
            + "scope, contact, audit_status, age_gate_restricted, age_gate_updated_at, created_at, updated_at "
            + "FROM merchant WHERE license_no_hash = #{licenseNoHash}")
    @Results({
            @Result(column = "name", property = "name", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "license_no", property = "licenseNo", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "legal_person", property = "legalPerson",
                    typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "contact", property = "contact", typeHandler = EncryptedStringTypeHandler.class)
    })
    Merchant selectByLicenseNoHash(@Param("licenseNoHash") String licenseNoHash);

    /**
     * 按核验状态分页（design D2：命中既有 {@code idx_audit (audit_status, created_at)}）。
     *
     * <p>{@code WHERE audit_status = #{auditStatus} ORDER BY created_at ASC, merchant_id ASC}：
     * 核验状态筛选只按列过滤，不携带 {@code certStatus}/{@code industry}/{@code keyword} 条件
     * （后三者的语义与 {@code merchant_archive} 路径保持一致，不在本查询下推）。</p>
     *
     * @param auditStatus 核验状态字面量（PENDING/APPROVED/REJECTED；由应用层校验）
     * @param limit       每页条数（接入层已归一，≤100）
     * @param offset      偏移量（应用层用 long 换算后仅在此范围内下推）
     */
    @Select("SELECT merchant_id, account_id, name, category, license_no, license_no_hash, legal_person, "
            + "scope, contact, audit_status, age_gate_restricted, age_gate_updated_at, created_at, updated_at "
            + "FROM merchant WHERE audit_status = #{auditStatus} "
            + "ORDER BY created_at ASC, merchant_id ASC LIMIT #{limit} OFFSET #{offset}")
    @Results({
            @Result(column = "name", property = "name", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "license_no", property = "licenseNo", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "legal_person", property = "legalPerson",
                    typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "contact", property = "contact", typeHandler = EncryptedStringTypeHandler.class)
    })
    List<Merchant> selectByAuditStatus(@Param("auditStatus") String auditStatus,
                                       @Param("limit") int limit,
                                       @Param("offset") int offset);

    /** 与 {@link #selectByAuditStatus} 同条件的总数（仅按 {@code audit_status} 计数）。 */
    @Select("SELECT COUNT(*) FROM merchant WHERE audit_status = #{auditStatus}")
    long countByAuditStatus(@Param("auditStatus") String auditStatus);

    /**
     * 档案维护：更新经营信息（名称/类目/经营范围/联系方式）与留痕时间。
     *
     * @return 受影响行数；0 = 商户不存在（存在性由应用层先判 3005，本层不臆造新码）
     */
    @Update("UPDATE merchant SET name = #{name,typeHandler=" + ENC + "}, category = #{category}, "
            + "scope = #{scope}, contact = #{contact,typeHandler=" + ENC + "}, updated_at = #{updatedAt} "
            + "WHERE merchant_id = #{merchantId}")
    int updateProfile(Merchant merchant);

    /**
     * 核验状态机条件更新：只允许 {@code PENDING → APPROVED / REJECTED}（`er.md` §3 状态机）。
     *
     * <p>状态锁写进 {@code WHERE audit_status = #{expectedStatus}}：并发重复核验时后到者命中 0 行，
     * DAO 翻译成 3007（状态冲突），不会把已终态的行改回别的状态。</p>
     *
     * @return 1 = 迁移成功；0 = 当前状态不等于 {@code expectedStatus}（DAO 翻译 3007）
     */
    @Update("UPDATE merchant SET audit_status = #{auditStatus}, updated_at = #{updatedAt} "
            + "WHERE merchant_id = #{merchantId} AND audit_status = #{expectedStatus}")
    int updateAuditStatus(@Param("merchantId") long merchantId,
                          @Param("expectedStatus") String expectedStatus,
                          @Param("auditStatus") String auditStatus,
                          @Param("updatedAt") LocalDateTime updatedAt);

    /**
     * A-09 禁购标记（`er.md` §6.1 {@code age_gate_restricted} / {@code age_gate_updated_at}）。
     *
     * @return 受影响行数；0 = 商户不存在（存在性由应用层先判 3005）
     */
    @Update("UPDATE merchant SET age_gate_restricted = #{restricted}, "
            + "age_gate_updated_at = #{updatedAt}, updated_at = #{updatedAt} "
            + "WHERE merchant_id = #{merchantId}")
    int updateAgeGate(@Param("merchantId") long merchantId,
                      @Param("restricted") boolean restricted,
                      @Param("updatedAt") LocalDateTime updatedAt);
}
