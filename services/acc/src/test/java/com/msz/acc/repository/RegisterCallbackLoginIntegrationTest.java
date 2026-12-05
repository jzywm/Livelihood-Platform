package com.msz.acc.repository;

import com.msz.acc.application.SessionFlow;
import com.msz.acc.infrastructure.auth.AuthException;
import com.msz.acc.pojo.bo.CallbackResult;
import com.msz.acc.pojo.bo.RegisterResult;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.pojo.entity.RealnameRecord;
import com.msz.acc.testsupport.RealnameJourney;
import org.apache.ibatis.session.SqlSession;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * D12 集成测试（真实库 + 真实 Mapper/Flow）：注册 → 签名回调建户 → 同手机号登录。
 *
 * <p>回归的是「回调报文契约不含 mobile，导致 account.mobile_hash 为 NULL，登录按指纹查不到账户」
 * 这一压测四跳断点：注册把指纹写进 {@code realname_record.mobile_hash}，回调建户回填
 * {@code account.mobile_hash}，{@code SessionFlow#login} 的 {@code selectByMobileHash} 才能命中。</p>
 */
class RegisterCallbackLoginIntegrationTest extends AbstractDbTest {

    private static final String MOBILE = "13900000001";
    private static final String OPEN_ID = "openid-g9-journey-1";
    private static final String NAME = "张三";
    private static final String ID_NO = "110101199001011234";

    @Test
    @DisplayName("注册 → 回调建户 → 同手机号登录成功（拿到 accessToken），重复回调不产生第二行")
    void registerCallbackThenSameMobileLoginSucceeds() throws Exception {
        try (RealnameJourney journey = new RealnameJourney(sqlSessionFactory)) {
            // ① 注册：拿到 bizId，指纹必须已随业务单落库
            RegisterResult registered = journey.register(MOBILE);
            assertThat(registered.bizId()).isNotBlank().startsWith("rz_");
            assertThat(registered.realNameStatus()).isEqualTo("REALNAMING");
            assertThat(registered.idempotent()).isFalse();

            RealnameRecord pending = journey.record(registered.bizId());
            assertThat(pending).isNotNull();
            assertThat(pending.getMobileHash())
                    .as("注册已知手机号，必须把 HMAC 指纹写入 realname_record（D12）")
                    .isEqualTo(journey.fingerprintOf(MOBILE))
                    .hasSize(64);
            assertThat(pending.getAccountId()).isNull();

            // ② 签名回调建户：account.mobile 仍为空串，mobile_hash 从业务单回填
            CallbackResult callback = journey.callback(registered.bizId(), OPEN_ID, NAME, ID_NO);
            assertThat(callback.status()).isEqualTo("REALNAMED");
            assertThat(callback.accountId()).isNotNull();

            AccountEntity created = journey.accountByMobile(MOBILE);
            assertThat(created).as("回调建户后必须能按手机号指纹查到账户").isNotNull();
            assertThat(created.getAccountId()).isEqualTo(callback.accountId());
            assertThat(created.getMobile()).isEmpty();
            assertThat(created.getMobileHash()).isEqualTo(journey.fingerprintOf(MOBILE));
            assertThat(created.getRealNameStatus()).isEqualTo("REALNAMED");
            assertThat(created.getWalletStatus()).isEqualTo("ACTIVE");
            assertThat(countAccountsByMobileHash(journey.fingerprintOf(MOBILE))).isEqualTo(1);

            // ③ 同手机号登录：SessionFlow 按 mobile_hash 查询恰好命中，签发双 token
            SessionFlow.LoginOutcome login = journey.login(MOBILE);
            assertThat(login.accountId()).isEqualTo(callback.accountId());
            assertThat(login.accessToken()).isNotBlank();
            assertThat(login.refreshToken()).isNotBlank();
            assertThat(login.familyId()).startsWith("fam_");

            // ④ 重复回调幂等：同 bizId 返回原账户，uk_mobile_hash 不产生第二行
            CallbackResult replay = journey.callback(registered.bizId(), OPEN_ID, NAME, ID_NO);
            assertThat(replay.accountId()).isEqualTo(callback.accountId());
            assertThat(countAccountsByMobileHash(journey.fingerprintOf(MOBILE))).isEqualTo(1);
            assertThat(countAccounts()).isEqualTo(1);
        }
    }

    @Test
    @DisplayName("同一手机号回调前二次注册：两次回调均 200，仅 1 个账户，两条业务单回填同一 account_id")
    void twoRegistrationsSameMobileReuseOneAccount() throws Exception {
        try (RealnameJourney journey = new RealnameJourney(sqlSessionFactory)) {
            RegisterResult first = journey.register(MOBILE);
            RegisterResult second = journey.register(MOBILE);
            assertThat(first.bizId()).isNotBlank().isNotEqualTo(second.bizId());

            CallbackResult callback1 = journey.callback(first.bizId(), OPEN_ID + "-a", NAME, ID_NO);
            CallbackResult callback2 = journey.callback(second.bizId(), OPEN_ID + "-b", "李四", ID_NO);

            assertThat(callback1.status()).isEqualTo("REALNAMED");
            assertThat(callback2.status()).isEqualTo("REALNAMED");
            assertThat(callback2.accountId())
                    .as("第二个业务单回调必须复用第一个业务单建好的账户，而不是撞 uk_mobile_hash 报 500")
                    .isEqualTo(callback1.accountId());

            assertThat(countAccountsByMobileHash(journey.fingerprintOf(MOBILE))).isEqualTo(1);
            assertThat(countAccounts()).isEqualTo(1);
            AccountEntity account = journey.accountByMobile(MOBILE);
            assertThat(account.getRealNameStatus()).isEqualTo("REALNAMED");
            assertThat(account.getRealName()).as("复用路径同步更新实名信息").isEqualTo("李四");

            RealnameRecord record1 = journey.record(first.bizId());
            RealnameRecord record2 = journey.record(second.bizId());
            assertThat(record1.getAccountId()).isEqualTo(callback1.accountId());
            assertThat(record2.getAccountId()).isEqualTo(callback1.accountId());
            assertThat(record1.getStatus()).isEqualTo("REALNAMED");
            assertThat(record2.getStatus()).isEqualTo("REALNAMED");

            SessionFlow.LoginOutcome login = journey.login(MOBILE);
            assertThat(login.accountId()).isEqualTo(callback1.accountId());
            assertThat(login.accessToken()).isNotBlank();
        }
    }

    @Test
    @DisplayName("历史数据 mobile_hash 为空：回调建户不崩，account.mobile_hash 保持 NULL")
    void historicalRecordWithoutMobileHashCreatesAccountWithNullHash() throws Exception {
        String bizId = "rz_g9_historical";
        seedHistoricalRecord(bizId, "openid-g9-historical-1");

        try (RealnameJourney journey = new RealnameJourney(sqlSessionFactory)) {
            CallbackResult callback = journey.callback(bizId, "openid-g9-historical-1", NAME, ID_NO);

            assertThat(callback.status()).isEqualTo("REALNAMED");
            assertThat(callback.accountId()).isNotNull();
            AccountEntity created = journey.account(callback.accountId());
            assertThat(created).isNotNull();
            assertThat(created.getMobile()).isEmpty();
            assertThat(created.getMobileHash())
                    .as("历史业务单无指纹时保持 NULL（不得抛异常或臆造指纹）")
                    .isNull();
            assertThat(journey.accountByMobile(MOBILE)).isNull();
            // 历史数据修复前，同手机号登录仍应按既有口径 401/2001（不是崩溃或 5xx）
            assertThatThrownBy(() -> journey.login(MOBILE)).isInstanceOf(AuthException.class);
        }
    }

    /** 造一条「V4 之前」的实名业务单：mobile_hash 为空。 */
    private static void seedHistoricalRecord(String bizId, String openId) {
        try (SqlSession session = openSession()) {
            RealnameRecord record = new RealnameRecord();
            record.setBizId(bizId);
            record.setChannel("WECHAT");
            record.setOpenId(openId);
            record.setName(NAME);
            record.setIdNo(ID_NO);
            record.setMobileHash(null);
            record.setStatus("REALNAMING");
            record.setLevel("BASE");
            record.setCreatedAt(Instant.parse("2026-01-01T00:00:00Z"));
            session.getMapper(RealnameRecordMapper.class).insert(record);
        }
    }

    private static long countAccountsByMobileHash(String mobileHash) throws Exception {
        return scalar("SELECT COUNT(*) FROM account WHERE mobile_hash = ?", mobileHash);
    }

    private static long countAccounts() throws Exception {
        return scalar("SELECT COUNT(*) FROM account");
    }

    private static long scalar(String sql, Object... args) throws Exception {
        try (Connection c = dataSource.getConnection(); PreparedStatement ps = c.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) {
                ps.setObject(i + 1, args[i]);
            }
            try (ResultSet rs = ps.executeQuery()) {
                assertThat(rs.next()).isTrue();
                return rs.getLong(1);
            }
        }
    }
}