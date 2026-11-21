package com.msz.cred.repository;

import com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.cred.pojo.entity.Person;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Result;
import org.apache.ibatis.annotations.Results;
import org.apache.ibatis.annotations.Select;

/**
 * {@code person} 表注解式 Mapper（`er.md` §6.5 / §7.5，一人一档、不分片）。
 *
 * <p><b>密文列（R-03）</b>：{@code name} / {@code id_no} 为 L1，一律经
 * {@link EncryptedStringTypeHandler} 加解密。{@code id_no} 密文不可检索，本 Mapper 不提供
 * 按证件号查询（design 风险项；契约也没有）。</p>
 *
 * <p><b>履历不落库</b>：雇佣履历权威在 EMP {@code employment}，本表没有该列（`er.md` §6.5 表后说明）。</p>
 */
public interface PersonMapper {

    /** 密文列绑定的 TypeHandler 全限定名。 */
    String ENC = "com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler";

    /**
     * 一人一档插入（8 列逐列对齐 `er.md` §6.5）。
     *
     * <p>{@code ON DUPLICATE KEY UPDATE person_id = person_id}：{@code uk_account} 命中时返回 0 行
     * 而不改写既有档案，DAO 据此翻译成 3008（一账户一人员，重复建档被拒）。</p>
     *
     * @return 1 = 新增成功；0 = {@code account_id} 已有档案（DAO 翻译 3008）
     */
    @Insert("INSERT INTO person (person_id, account_id, name, id_no, occupation, audit_status, "
            + "created_at, updated_at) VALUES (#{personId}, #{accountId}, "
            + "#{name,typeHandler=" + ENC + "}, #{idNo,typeHandler=" + ENC + "}, "
            + "#{occupation}, #{auditStatus}, #{createdAt}, #{updatedAt}) "
            + "ON DUPLICATE KEY UPDATE person_id = person_id")
    int insert(Person person);

    /** 按主键点查（人员档案点查）。 */
    @Select("SELECT person_id, account_id, name, id_no, occupation, audit_status, created_at, updated_at "
            + "FROM person WHERE person_id = #{personId}")
    @Results({
            @Result(column = "name", property = "name", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "id_no", property = "idNo", typeHandler = EncryptedStringTypeHandler.class)
    })
    Person selectById(@Param("personId") long personId);

    /** 按 ACC 账户点查（{@code uk_account}；我的信用分按登录主体定位用）。 */
    @Select("SELECT person_id, account_id, name, id_no, occupation, audit_status, created_at, updated_at "
            + "FROM person WHERE account_id = #{accountId}")
    @Results({
            @Result(column = "name", property = "name", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "id_no", property = "idNo", typeHandler = EncryptedStringTypeHandler.class)
    })
    Person selectByAccountId(@Param("accountId") long accountId);
}