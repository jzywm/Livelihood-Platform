package com.msz.acc.application;

import com.msz.acc.application.port.CaptchaPort;
import com.msz.acc.application.port.ChannelQueryResult;
import com.msz.acc.application.port.RealnameChannelPort;
import com.msz.acc.application.port.SignatureVerifier;
import com.msz.acc.application.support.HmacFingerprint;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.pojo.entity.RealnameRecord;
import com.msz.acc.domain.service.RealnameStatusMachine;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.RealnameRecordMapper;
import com.msz.common.idgen.IdGenerator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import com.msz.acc.pojo.bo.RegisterResult;

/**
 * RegisterFlowTest（4.1）：合法注册返回 bizId/authorizeUrl/REALNAMING 且落 record；
 * mobile 非法 1002；captchaToken 已用 1003；mobile_hash 命中 REALNAMED 幂等返回原 accountId 与同一非空
 * bizId/authorizeUrl（D-ACC-03）。
 */
class RegisterFlowTest {

    private static final Instant NOW = Instant.parse("2026-01-15T00:00:00Z");

    private CaptchaPort captchaPort;
    private RealnameChannelPort realnameChannelPort;
    private AccountMapper accountMapper;
    private RealnameRecordMapper realnameRecordMapper;
    private IdGenerator idGenerator;
    private HmacFingerprint hmacFingerprint;
    private RealnameCallbackFlow realnameCallbackFlow;
    private Clock clock;
    private RegisterFlow flow;

    @BeforeEach
    void setUp() {
        captchaPort = mock(CaptchaPort.class);
        realnameChannelPort = mock(RealnameChannelPort.class);
        accountMapper = mock(AccountMapper.class);
        realnameRecordMapper = mock(RealnameRecordMapper.class);
        idGenerator = mock(IdGenerator.class);
        hmacFingerprint = new HmacFingerprint("test-secret");
        clock = Clock.fixed(NOW, ZoneOffset.UTC);
        realnameCallbackFlow = new RealnameCallbackFlow(
                mock(SignatureVerifier.class), realnameRecordMapper, accountMapper, idGenerator,
                new RealnameStatusMachine(), clock);
        flow = newFlow(realnameChannelPort);
    }

    private RegisterFlow newFlow(RealnameChannelPort port) {
        return new RegisterFlow(captchaPort, port, realnameCallbackFlow,
                accountMapper, realnameRecordMapper, idGenerator, hmacFingerprint, clock);
    }

    @Test
    @DisplayName("注册发起：返回 bizId/authorizeUrl/REALNAMING 且落 record")
    void ut_registerReturnsBizIdAuthorizeUrlAndRealnaming() {
        when(idGenerator.nextId()).thenReturn(123L);
        when(realnameChannelPort.requestAuthorization("rz_123", "13800138000", "CONSUMER"))
                .thenReturn("https://auth.example/authorize");

        RegisterResult result = flow.register("13800138000", "CONSUMER", "vt_ok");

        assertThat(result.bizId()).isEqualTo("rz_123");
        assertThat(result.authorizeUrl()).isEqualTo("https://auth.example/authorize");
        assertThat(result.realNameStatus()).isEqualTo("REALNAMING");
        assertThat(result.accountId()).isNull();
        assertThat(result.idempotent()).isFalse();

        verify(captchaPort).consumeToken("vt_ok");
        ArgumentCaptor<RealnameRecord> captor = ArgumentCaptor.forClass(RealnameRecord.class);
        verify(realnameRecordMapper).insert(captor.capture());
        assertThat(captor.getValue().getBizId()).isEqualTo("rz_123");
        assertThat(captor.getValue().getStatus()).isEqualTo("REALNAMING");
        assertThat(captor.getValue().getChannel()).isEqualTo("WECHAT");
        assertThat(captor.getValue().getOpenId()).isEqualTo("pending_rz_123");
        assertThat(captor.getValue().getName()).isEmpty();
        assertThat(captor.getValue().getIdNo()).isEmpty();
        // D12：注册已知手机号，必须把指纹留在业务单上供回调建户回填。
        assertThat(captor.getValue().getMobileHash())
                .isEqualTo(hmacFingerprint.hmacSha256Hex("13800138000"))
                .hasSize(64);
    }

    @Test
    @DisplayName("mobile 非法 → 1002")
    void ut_invalidMobileRejected() {
        assertThatThrownBy(() -> flow.register("12345", "CONSUMER", "vt"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(1002));
        verify(realnameRecordMapper, never()).insert(any());
    }

    @Test
    @DisplayName("captchaToken 已用 → 1003")
    void ut_consumedCaptchaTokenRejected() {
        doThrow(new AccBusinessException(1003, "captchaToken 已用"))
                .when(captchaPort).consumeToken("used-token");

        assertThatThrownBy(() -> flow.register("13800138000", "CONSUMER", "used-token"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(1003));
        verify(realnameRecordMapper, never()).insert(any());
    }

    @Test
    @DisplayName("mobile_hash 命中 REALNAMED → 幂等返回原 accountId + 同一非空 bizId/authorizeUrl，不再调通道")
    void ut_mobileHashHitReturnsIdempotent() {
        AccountEntity existing = new AccountEntity();
        existing.setAccountId(999L);
        existing.setRealNameStatus("REALNAMED");
        when(accountMapper.selectByMobileHash(anyString())).thenReturn(existing);
        RealnameRecord realnamed = new RealnameRecord();
        realnamed.setBizId("rz_123");
        realnamed.setAccountId(999L);
        realnamed.setStatus("REALNAMED");
        when(realnameRecordMapper.selectByAccountIdAndStatus(999L, "REALNAMED"))
                .thenReturn(List.of(realnamed));
        when(realnameChannelPort.authorizeUrlOf("rz_123"))
                .thenReturn("https://auth.example/authorize?bizId=rz_123");

        RegisterResult result = flow.register("13800138000", "CONSUMER", "vt");

        assertThat(result.accountId()).isEqualTo(999L);
        assertThat(result.idempotent()).isTrue();
        assertThat(result.realNameStatus()).isEqualTo("REALNAMED");
        assertThat(result.bizId()).isNotBlank().isEqualTo("rz_123");
        assertThat(result.authorizeUrl()).isNotBlank()
                .isEqualTo("https://auth.example/authorize?bizId=rz_123");
        verify(accountMapper).selectByMobileHash(hmacFingerprint.hmacSha256Hex("13800138000"));
        verify(realnameRecordMapper).selectByAccountIdAndStatus(999L, "REALNAMED");
        verify(realnameChannelPort, never()).requestAuthorization(any(), any(), any());
        verify(realnameRecordMapper, never()).insert(any());
    }

    @Test
    @DisplayName("D-ACC-03：首次注册与幂等命中两次调用返回同一非空 bizId/authorizeUrl")
    void ut_registerThenIdempotentHitReturnsSameNonEmptyBizIdAndAuthorizeUrl() {
        TemplateRealnameChannel channel = new TemplateRealnameChannel();
        RegisterFlow registerFlow = newFlow(channel);
        when(idGenerator.nextId()).thenReturn(123L);

        // ① 首次注册：bizId 落 record，authorizeUrl 由 bizId + 模板拼接
        RegisterResult first = registerFlow.register("13800138000", "CONSUMER", "vt_first");
        assertThat(first.bizId()).isEqualTo("rz_123");
        assertThat(first.authorizeUrl())
                .isEqualTo("https://auth.example/authorize?bizId=rz_123");
        assertThat(first.accountId()).isNull();
        assertThat(first.idempotent()).isFalse();
        assertThat(channel.authorizeRequests).isEqualTo(1);
        assertThat(first.bizId()).isNotBlank();
        assertThat(first.authorizeUrl()).isNotBlank();

        // ② 模拟回调建户回填：同一业务单 account_id=999 → REALNAMED
        AccountEntity existing = new AccountEntity();
        existing.setAccountId(999L);
        existing.setRealNameStatus("REALNAMED");
        when(accountMapper.selectByMobileHash(anyString())).thenReturn(existing);
        RealnameRecord realnamed = new RealnameRecord();
        realnamed.setBizId(first.bizId());
        realnamed.setAccountId(999L);
        realnamed.setStatus("REALNAMED");
        when(realnameRecordMapper.selectByAccountIdAndStatus(999L, "REALNAMED"))
                .thenReturn(List.of(realnamed));

        // ③ 幂等命中：同一 bizId + 同一 authorizeUrl，且不再发 authorize 请求
        RegisterResult second = registerFlow.register("13800138000", "CONSUMER", "vt_second");
        assertThat(second.idempotent()).isTrue();
        assertThat(second.accountId()).isEqualTo(999L);
        assertThat(second.realNameStatus()).isEqualTo("REALNAMED");
        assertThat(second.bizId()).isNotBlank().isEqualTo(first.bizId());
        assertThat(second.authorizeUrl()).isNotBlank().isEqualTo(first.authorizeUrl());
        assertThat(channel.authorizeRequests).isEqualTo(1);
        verify(captchaPort).consumeToken("vt_second");
        verify(realnameRecordMapper).insert(any());
    }

    @Test
    @DisplayName("通道不可用 4001：刚插入的 record 置 SUSPENDED 后上抛 4001")
    void ut_channelUnavailableSuspendsInsertedRecordThenThrows() {
        when(idGenerator.nextId()).thenReturn(123L);
        doThrow(new AccBusinessException(4001, "实名通道不可用"))
                .when(realnameChannelPort).requestAuthorization("rz_123", "13800138000", "CONSUMER");
        RealnameRecord inserted = new RealnameRecord();
        inserted.setBizId("rz_123");
        inserted.setChannel("WECHAT");
        inserted.setOpenId("pending_rz_123");
        inserted.setName("");
        inserted.setIdNo("");
        inserted.setStatus("REALNAMING");
        inserted.setLevel("BASE");
        inserted.setCreatedAt(NOW);
        when(realnameRecordMapper.selectByBizId("rz_123")).thenReturn(inserted);

        assertThatThrownBy(() -> flow.register("13800138000", "CONSUMER", "vt"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(4001));

        verify(realnameRecordMapper).insert(any());
        verify(realnameRecordMapper).updateCallback("rz_123", "SUSPENDED", null, NOW,
                "pending_rz_123", "", "");
    }

    /** 通道测试替身：与 RealnameChannelGateway 同构（模板拼接 bizId），用于证明两次调用逐字相同。 */
    private static final class TemplateRealnameChannel implements RealnameChannelPort {

        private static final String TEMPLATE = "https://auth.example/authorize?bizId={bizId}";

        private int authorizeRequests;

        @Override
        public String requestAuthorization(String bizId, String mobile, String role) {
            authorizeRequests++;
            return authorizeUrlOf(bizId);
        }

        @Override
        public String authorizeUrlOf(String bizId) {
            return TEMPLATE.replace("{bizId}", bizId);
        }

        @Override
        public ChannelQueryResult queryResult(String bizId) {
            throw new UnsupportedOperationException("测试替身不实现通道回查");
        }
    }
}
