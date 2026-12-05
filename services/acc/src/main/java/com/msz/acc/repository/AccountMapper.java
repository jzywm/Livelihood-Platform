package com.msz.acc.repository;

import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.infrastructure.crypto.EncryptedStringTypeHandler;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Result;
import org.apache.ibatis.annotations.Results;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.Instant;

/**
 * account Mapper（注解式）：L1 字段 mobile/real_name/id_no 经 EncryptedStringTypeHandler 加解密。
 */
public interface AccountMapper {

    String ENC = "com.msz.acc.infrastructure.crypto.EncryptedStringTypeHandler";

    @Insert("INSERT INTO account (account_id, mobile, role, real_name_status, wallet_status, real_name, id_no, "
            + "mobile_hash, created_at, closed_at, close_reason) VALUES ("
            + "#{accountId}, "
            + "#{mobile,typeHandler=" + ENC + "}, "
            + "#{role}, #{realNameStatus}, #{walletStatus}, "
            + "#{realName,typeHandler=" + ENC + "}, "
            + "#{idNo,typeHandler=" + ENC + "}, "
            + "#{mobileHash}, #{createdAt}, #{closedAt}, #{closeReason})")
    int insert(AccountEntity account);

    @Select("SELECT * FROM account WHERE account_id = #{accountId}")
    @Results({
            @Result(column = "mobile", property = "mobile", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "real_name", property = "realName", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "id_no", property = "idNo", typeHandler = EncryptedStringTypeHandler.class)
    })
    AccountEntity selectById(@Param("accountId") long accountId);

    @Select("SELECT * FROM account WHERE mobile_hash = #{mobileHash}")
    @Results({
            @Result(column = "mobile", property = "mobile", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "real_name", property = "realName", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "id_no", property = "idNo", typeHandler = EncryptedStringTypeHandler.class)
    })
    AccountEntity selectByMobileHash(@Param("mobileHash") String mobileHash);

    /**
     * 回调建户复用既有账户时更新实名身份（D12 同手机号多业务单）：只改状态/姓名/证件号，
     * 不动 mobile、mobile_hash、role、wallet_status 与创建时间。
     */
    @Update("UPDATE account SET real_name_status = #{realNameStatus}, "
            + "real_name = #{realName,typeHandler=" + ENC + "}, "
            + "id_no = #{idNo,typeHandler=" + ENC + "} "
            + "WHERE account_id = #{accountId}")
    int updateRealname(@Param("accountId") long accountId,
                       @Param("realNameStatus") String realNameStatus,
                       @Param("realName") String realName,
                       @Param("idNo") String idNo);

    /**
     * 唯一键竞态兜底用的**当前读**（`FOR UPDATE`）：REPEATABLE READ 下普通 SELECT 可能仍走旧快照，
     * 看不到并发事务刚提交的账户；锁定读读取最新已提交版本，并在对方未提交时等待其提交。
     */
    @Select("SELECT * FROM account WHERE mobile_hash = #{mobileHash} FOR UPDATE")
    @Results({
            @Result(column = "mobile", property = "mobile", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "real_name", property = "realName", typeHandler = EncryptedStringTypeHandler.class),
            @Result(column = "id_no", property = "idNo", typeHandler = EncryptedStringTypeHandler.class)
    })
    AccountEntity selectByMobileHashForUpdate(@Param("mobileHash") String mobileHash);

    @Update("UPDATE account SET closed_at = #{closedAt}, close_reason = #{closeReason} WHERE account_id = #{accountId}")
    int softClose(@Param("accountId") long accountId,
                  @Param("closeReason") String closeReason,
                  @Param("closedAt") Instant closedAt);
}
