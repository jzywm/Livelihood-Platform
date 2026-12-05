package com.msz.acc.application;

import com.msz.acc.application.port.SignatureVerifier;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.pojo.entity.RealnameRecord;
import com.msz.acc.domain.service.RealnameStatusMachine;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.RealnameRecordMapper;
import com.msz.common.idgen.IdGenerator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.apache.ibatis.exceptions.PersistenceException;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.sql.SQLIntegrityConstraintViolationException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import com.msz.acc.pojo.bo.CallbackResult;
import com.msz.acc.pojo.dto.RealnameCallbackRequest;

/**
 * RealnameCallbackFlowTest（UT-A04~A07 口径）：验签失败 4001 拒收且状态不变；
 * 重放同 bizId（已 REALNAMED）幂等返回原 accountId；open_id 判重命中返回原账户；
 * pass=false 保持 REALNAMING 可重试；pass=true 建户 + REALNAMED + callback_at/account_id/open_id/name/id_no 回填；
 * suspendOnChannelUnavailable → SUSPENDED；时间戳超窗 1003。
 */
class RealnameCallbackFlowTest {

    private static final Instant NOW = Instant.parse("2026-01-15T00:00:00Z");

    private FakeSignatureVerifier signatureVerifier;
    private RealnameRecordMapper realnameRecordMapper;
    private AccountMapper accountMapper;
    private IdGenerator idGenerator;
    private RealnameCallbackFlow flow;

    @BeforeEach
    void setUp() {
        signatureVerifier = new FakeSignatureVerifier();
        realnameRecordMapper = mock(RealnameRecordMapper.class);
        accountMapper = mock(AccountMapper.class);
        idGenerator = mock(IdGenerator.class);
        Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
        flow = new RealnameCallbackFlow(signatureVerifier, realnameRecordMapper, accountMapper,
                idGenerator, new RealnameStatusMachine(), clock);
    }

    @Test
    @DisplayName("UT-A05: 验签失败 4001 拒收且状态不变")
    void ut_signatureFailureRejected() {
        signatureVerifier.result = false;
        when(realnameRecordMapper.selectByBizId("rz_1")).thenReturn(record("rz_1", "REALNAMING"));

        assertThatThrownBy(() -> flow.handle(validRequest()))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(4001));

        verify(accountMapper, never()).insert(any());
        verify(realnameRecordMapper, never()).updateCallback(any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("UT-A06: 重放同 bizId（已 REALNAMED）→ 幂等返回原 accountId")
    void ut_replaySameBizIdReturnsOriginalAccount() {
        RealnameRecord already = record("rz_1", "REALNAMED");
        already.setAccountId(777L);
        when(realnameRecordMapper.selectByBizId("rz_1")).thenReturn(already);

        CallbackResult result = flow.handle(validRequest());

        assertThat(result.status()).isEqualTo("REALNAMED");
        assertThat(result.accountId()).isEqualTo(777L);
        verify(accountMapper, never()).insert(any());
    }

    @Test
    @DisplayName("UT-A04: open_id 判重命中其他 bizId 且已 REALNAMED → 返回原账户")
    void ut_openIdDuplicateReturnsOriginalAccount() {
        when(realnameRecordMapper.selectByBizId("rz_1")).thenReturn(record("rz_1", "REALNAMING"));
        RealnameRecord other = record("rz_other", "REALNAMED");
        other.setAccountId(555L);
        when(realnameRecordMapper.selectByOpenId("openid-1")).thenReturn(other);

        CallbackResult result = flow.handle(validRequest());

        assertThat(result.status()).isEqualTo("REALNAMED");
        assertThat(result.accountId()).isEqualTo(555L);
        verify(accountMapper, never()).insert(any());
    }

    @Test
    @DisplayName("UT-A07: pass=false → 保持 REALNAMING 可重试")
    void ut_passFalseKeepsRealnaming() {
        when(realnameRecordMapper.selectByBizId("rz_1")).thenReturn(record("rz_1", "REALNAMING"));
        when(realnameRecordMapper.selectByOpenId("openid-1")).thenReturn(null);

        RealnameCallbackRequest req = new RealnameCallbackRequest(
                "rz_1", "openid-1", "张三", "110101199001011234", false, "sig", NOW.getEpochSecond(), "nonce1234");

        CallbackResult result = flow.handle(req);

        assertThat(result.status()).isEqualTo("REALNAMING");
        assertThat(result.accountId()).isNull();
        verify(realnameRecordMapper).updateCallback("rz_1", "REALNAMING", null, NOW,
                "pending_rz_1", "", "");
        verify(accountMapper, never()).insert(any());
    }

    @Test
    @DisplayName("pass=true → 建户 + REALNAMED + callback_at 回填 + account_id 回填 + mobile_hash 回填")
    void ut_passTrueCreatesAccountAndBackfills() {
        RealnameRecord pending = record("rz_1", "REALNAMING");
        pending.setMobileHash("f".repeat(64));
        when(realnameRecordMapper.selectByBizId("rz_1")).thenReturn(pending);
        when(realnameRecordMapper.selectByOpenId("openid-1")).thenReturn(null);
        when(idGenerator.nextId()).thenReturn(888L);

        CallbackResult result = flow.handle(validRequest());

        assertThat(result.status()).isEqualTo("REALNAMED");
        assertThat(result.accountId()).isEqualTo(888L);

        ArgumentCaptor<AccountEntity> captor = ArgumentCaptor.forClass(AccountEntity.class);
        verify(accountMapper).insert(captor.capture());
        AccountEntity created = captor.getValue();
        assertThat(created.getAccountId()).isEqualTo(888L);
        assertThat(created.getRole()).isEqualTo("CONSUMER");
        assertThat(created.getRealNameStatus()).isEqualTo("REALNAMED");
        assertThat(created.getMobile()).isEmpty();
        // D12：account.mobile_hash 从注册写入的业务单回填，登录才能按指纹命中。
        assertThat(created.getMobileHash()).isEqualTo("f".repeat(64));
        assertThat(created.getRealName()).isEqualTo("张三");
        assertThat(created.getIdNo()).isEqualTo("110101199001011234");

        verify(realnameRecordMapper).updateCallback("rz_1", "REALNAMED", 888L, NOW,
                "openid-1", "张三", "110101199001011234");
    }

    @Test
    @DisplayName("D12 历史数据：业务单无 mobile_hash 时建户不崩，账户 mobile_hash 保持 NULL")
    void ut_missingMobileHashOnHistoricalRecordKeepsNull() {
        RealnameRecord historical = record("rz_hist", "REALNAMING");
        historical.setMobileHash(null);
        when(realnameRecordMapper.selectByBizId("rz_hist")).thenReturn(historical);
        when(realnameRecordMapper.selectByOpenId("openid-1")).thenReturn(null);
        when(idGenerator.nextId()).thenReturn(889L);

        RealnameCallbackRequest req = new RealnameCallbackRequest(
                "rz_hist", "openid-1", "张三", "110101199001011234", true, "sig",
                NOW.getEpochSecond(), "nonce1234");

        CallbackResult result = flow.handle(req);

        assertThat(result.status()).isEqualTo("REALNAMED");
        assertThat(result.accountId()).isEqualTo(889L);
        ArgumentCaptor<AccountEntity> captor = ArgumentCaptor.forClass(AccountEntity.class);
        verify(accountMapper).insert(captor.capture());
        assertThat(captor.getValue().getMobileHash()).isNull();
        assertThat(captor.getValue().getMobile()).isEmpty();
    }

    @Test
    @DisplayName("D12 同手机号多业务单：按 mobile_hash 命中既有账户 → 复用并更新实名，不 insert")
    void ut_sameMobileReusesExistingAccount() {
        String mobileHash = "a".repeat(64);
        RealnameRecord second = record("rz_2", "REALNAMING");
        second.setMobileHash(mobileHash);
        when(realnameRecordMapper.selectByBizId("rz_2")).thenReturn(second);
        when(realnameRecordMapper.selectByOpenId("openid-2")).thenReturn(null);
        AccountEntity existing = new AccountEntity();
        existing.setAccountId(777L);
        when(accountMapper.selectByMobileHash(mobileHash)).thenReturn(existing);

        CallbackResult result = flow.handle(request("rz_2", "openid-2"));

        assertThat(result.status()).isEqualTo("REALNAMED");
        assertThat(result.accountId()).isEqualTo(777L);
        verify(accountMapper, never()).insert(any());
        verify(accountMapper).updateRealname(777L, "REALNAMED", "张三", "110101199001011234");
        verify(realnameRecordMapper).updateCallback("rz_2", "REALNAMED", 777L, NOW,
                "openid-2", "张三", "110101199001011234");
    }

    @Test
    @DisplayName("D12 并发唯一键兜底：insert 撞 uk_mobile_hash → 回查同指纹账户并复用，不抛 500")
    void ut_uniqueKeyRaceFallsBackToExistingAccount() {
        String mobileHash = "b".repeat(64);
        RealnameRecord record = record("rz_3", "REALNAMING");
        record.setMobileHash(mobileHash);
        when(realnameRecordMapper.selectByBizId("rz_3")).thenReturn(record);
        when(realnameRecordMapper.selectByOpenId("openid-3")).thenReturn(null);
        AccountEntity raced = new AccountEntity();
        raced.setAccountId(778L);
        // 第一次 select 未命中 → 尝试 insert；insert 撞唯一键后用当前读命中并发建好的账户。
        when(accountMapper.selectByMobileHash(mobileHash)).thenReturn(null);
        when(accountMapper.selectByMobileHashForUpdate(mobileHash)).thenReturn(raced);
        when(idGenerator.nextId()).thenReturn(999L);
        doThrow(new PersistenceException(new SQLIntegrityConstraintViolationException("uk_mobile_hash")))
                .when(accountMapper).insert(any());

        CallbackResult result = flow.handle(request("rz_3", "openid-3"));

        assertThat(result.status()).isEqualTo("REALNAMED");
        assertThat(result.accountId()).isEqualTo(778L);
        verify(accountMapper).updateRealname(778L, "REALNAMED", "张三", "110101199001011234");
        verify(realnameRecordMapper).updateCallback("rz_3", "REALNAMED", 778L, NOW,
                "openid-3", "张三", "110101199001011234");
    }

    @Test
    @DisplayName("D12 唯一键兜底只兜 mobile_hash：回查不到账户时原样上抛，不吞 open_id 冲突")
    void ut_nonMobileHashConflictIsNotSwallowed() {
        RealnameRecord record = record("rz_4", "REALNAMING");
        record.setMobileHash("c".repeat(64));
        when(realnameRecordMapper.selectByBizId("rz_4")).thenReturn(record);
        when(realnameRecordMapper.selectByOpenId("openid-4")).thenReturn(null);
        when(accountMapper.selectByMobileHash("c".repeat(64))).thenReturn(null);
        when(idGenerator.nextId()).thenReturn(1000L);
        doThrow(new PersistenceException(new SQLIntegrityConstraintViolationException("uk_open_id")))
                .when(accountMapper).insert(any());

        assertThatThrownBy(() -> flow.handle(request("rz_4", "openid-4")))
                .isInstanceOf(PersistenceException.class);
    }

    @Test
    @DisplayName("UT-A02: suspendOnChannelUnavailable → SUSPENDED")
    void ut_suspendOnChannelUnavailable() {
        when(realnameRecordMapper.selectByBizId("rz_1")).thenReturn(record("rz_1", "REALNAMING"));

        CallbackResult result = flow.suspendOnChannelUnavailable("rz_1");

        assertThat(result.status()).isEqualTo("SUSPENDED");
        verify(realnameRecordMapper).updateCallback("rz_1", "SUSPENDED", null, NOW,
                "pending_rz_1", "", "");
    }

    @Test
    @DisplayName("时间戳超窗（±300s）→ 1003")
    void ut_timestampOutOfWindowRejected() {
        RealnameCallbackRequest req = new RealnameCallbackRequest(
                "rz_1", "openid-1", "张三", "110101199001011234", true, "sig",
                NOW.getEpochSecond() - 301L, "nonce1234");

        assertThatThrownBy(() -> flow.handle(req))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(1003));
        verify(realnameRecordMapper, never()).selectByBizId(any());
    }

    @Test
    @DisplayName("回调 nonce 过短（<8）→ 1003")
    void ut_nonceTooShortRejected() {
        RealnameCallbackRequest req = new RealnameCallbackRequest(
                "rz_1", "openid-1", "张三", "110101199001011234", true, "sig",
                NOW.getEpochSecond(), "1234567");

        assertThatThrownBy(() -> flow.handle(req))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(1003));
        verify(realnameRecordMapper, never()).selectByBizId(any());
    }

    @Test
    @DisplayName("回调 nonce 过长（>64）→ 1003")
    void ut_nonceTooLongRejected() {
        RealnameCallbackRequest req = new RealnameCallbackRequest(
                "rz_1", "openid-1", "张三", "110101199001011234", true, "sig",
                NOW.getEpochSecond(), "n".repeat(65));

        assertThatThrownBy(() -> flow.handle(req))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(1003));
        verify(realnameRecordMapper, never()).selectByBizId(any());
    }

    private RealnameCallbackRequest validRequest() {
        return request("rz_1", "openid-1");
    }

    private RealnameCallbackRequest request(String bizId, String openId) {
        return new RealnameCallbackRequest(
                bizId, openId, "张三", "110101199001011234", true, "sig",
                NOW.getEpochSecond(), "nonce1234");
    }

    private static RealnameRecord record(String bizId, String status) {
        RealnameRecord record = new RealnameRecord();
        record.setBizId(bizId);
        record.setStatus(status);
        record.setChannel("WECHAT");
        record.setOpenId("pending_" + bizId);
        record.setName("");
        record.setIdNo("");
        record.setCreatedAt(Instant.parse("2026-01-01T00:00:00Z"));
        return record;
    }

    private static final class FakeSignatureVerifier implements SignatureVerifier {
        private boolean result = true;

        @Override
        public boolean verify(String payload, String sign) {
            return result;
        }
    }
}
