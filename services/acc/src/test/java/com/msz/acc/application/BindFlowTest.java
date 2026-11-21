package com.msz.acc.application;

import com.msz.acc.application.port.PaymentChannelPort;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.pojo.entity.WalletBinding;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.IdempotencyRecordMapper;
import com.msz.acc.repository.JdbcIdempotencyStore;
import com.msz.acc.repository.WalletBindingMapper;
import com.msz.common.idempotency.IdempotencyRecord;
import com.msz.common.idgen.IdGenerator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * BindFlowTest（UT-C01~C06 口径）：未实名 3001；户名与实名不符 3002；通道失败 4002 可重试（不落脏数据、同 key）；
 * 重复绑定幂等返回原 bindingId 复用原行；解绑 markUnbound；越权解绑他人 binding 2002；
 * 公共幂等执行器同 key 第二次返回首次结果；replace 换绑（不存在 3006/属主 2002/旧行 UNBOUND+新通道复用或插入）。
 */
class BindFlowTest {

    private static final Instant NOW = Instant.parse("2026-01-15T00:00:00Z");

    private AccountMapper accountMapper;
    private WalletBindingMapper walletBindingMapper;
    private FakePaymentChannelPort paymentChannelPort;
    private IdempotencyRecordMapper idempotencyRecordMapper;
    private IdGenerator idGenerator;
    private BindFlow flow;

    @BeforeEach
    void setUp() {
        accountMapper = mock(AccountMapper.class);
        walletBindingMapper = mock(WalletBindingMapper.class);
        paymentChannelPort = new FakePaymentChannelPort();
        idempotencyRecordMapper = mock(IdempotencyRecordMapper.class);
        idGenerator = mock(IdGenerator.class);
        Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
        flow = new BindFlow(accountMapper, walletBindingMapper, paymentChannelPort,
                new JdbcIdempotencyStore(idempotencyRecordMapper), idGenerator, clock);
    }

    @Test
    @DisplayName("UT-C01: 绑定成功（实名一致）")
    void ut_bindSuccess() {
        when(accountMapper.selectById(1L)).thenReturn(account(1L, "REALNAMED", "张三"));
        when(walletBindingMapper.selectByAccountAndChannel(1L, "WECHAT")).thenReturn(null);
        when(idempotencyRecordMapper.insertIgnore(anyString(), anyString(), anyInt(), anyString())).thenReturn(1);
        when(idGenerator.nextId()).thenReturn(10L);

        String bindingId = flow.bind(1L, "WECHAT", "6222021234567890", "张三", "k1");

        assertThat(bindingId).isEqualTo("bnd_10");
        ArgumentCaptor<WalletBinding> captor = ArgumentCaptor.forClass(WalletBinding.class);
        verify(walletBindingMapper).insert(captor.capture());
        WalletBinding inserted = captor.getValue();
        assertThat(inserted.getBindingId()).isEqualTo("bnd_10");
        assertThat(inserted.getStatus()).isEqualTo("BOUND");
        assertThat(inserted.getPayeeAccount()).isEqualTo("6222021234567890");
        assertThat(inserted.getPayeeName()).isEqualTo("张三");
    }

    @Test
    @DisplayName("未实名 → 3001")
    void ut_notRealnamedRejected() {
        when(accountMapper.selectById(1L)).thenReturn(account(1L, "REALNAMING", "张三"));

        assertThatThrownBy(() -> flow.bind(1L, "WECHAT", "6222021234567890", "张三", "k1"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(3001));
        verify(walletBindingMapper, never()).insert(any());
    }

    @Test
    @DisplayName("UT-C03: 户名与实名不符 → 3002")
    void ut_payeeNameMismatchRejected() {
        when(accountMapper.selectById(1L)).thenReturn(account(1L, "REALNAMED", "张三"));

        assertThatThrownBy(() -> flow.bind(1L, "WECHAT", "6222021234567890", "李四", "k1"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(3002));
        verify(walletBindingMapper, never()).insert(any());
    }

    @Test
    @DisplayName("UT-C04: 通道失败 4002 可重试（同 key），不污染幂等槽位、不落脏数据")
    void ut_channelFailureRetryable() {
        when(accountMapper.selectById(1L)).thenReturn(account(1L, "REALNAMED", "张三"));
        when(walletBindingMapper.selectByAccountAndChannel(1L, "WECHAT")).thenReturn(null);
        when(idempotencyRecordMapper.insertIgnore(anyString(), anyString(), anyInt(), anyString())).thenReturn(1);
        paymentChannelPort.fail = true;

        assertThatThrownBy(() -> flow.bind(1L, "WECHAT", "6222021234567890", "张三", "k-fail"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(4002));
        verify(walletBindingMapper, never()).insert(any());
        verify(idempotencyRecordMapper, never()).insertIgnore(anyString(), anyString(), anyInt(), anyString());

        // 通道恢复后同 Idempotency-Key 重试成功（4002 未占槽位）
        paymentChannelPort.fail = false;
        when(idGenerator.nextId()).thenReturn(20L);
        assertThat(flow.bind(1L, "WECHAT", "6222021234567890", "张三", "k-fail"))
                .isEqualTo("bnd_20");
        verify(walletBindingMapper).insert(any());
        verify(idempotencyRecordMapper).insertIgnore(anyString(), anyString(), anyInt(), anyString());
    }

    @Test
    @DisplayName("UT-C02: 重复绑定幂等返回原 bindingId 复用原行")
    void ut_duplicateBindReusesExistingRow() {
        when(accountMapper.selectById(1L)).thenReturn(account(1L, "REALNAMED", "张三"));
        WalletBinding existing = new WalletBinding();
        existing.setBindingId("bnd_existing");
        existing.setAccountId(1L);
        existing.setChannel("WECHAT");
        when(walletBindingMapper.selectByAccountAndChannel(1L, "WECHAT")).thenReturn(existing);
        when(idempotencyRecordMapper.insertIgnore(anyString(), anyString(), anyInt(), anyString())).thenReturn(1);

        String bindingId = flow.bind(1L, "WECHAT", "6222021234567890", "张三", "k-dup");

        assertThat(bindingId).isEqualTo("bnd_existing");
        verify(walletBindingMapper).markBound("bnd_existing");
        verify(walletBindingMapper, never()).insert(any());
    }

    @Test
    @DisplayName("UT-C05: 解绑置 UNBOUND（markUnbound）")
    void ut_unbindMarksUnbound() {
        WalletBinding binding = new WalletBinding();
        binding.setBindingId("bnd_1");
        binding.setAccountId(1L);
        when(walletBindingMapper.selectById("bnd_1")).thenReturn(binding);

        flow.unbind(1L, "bnd_1");

        verify(walletBindingMapper).markUnbound("bnd_1", NOW);
    }

    @Test
    @DisplayName("UT-C08: 越权解绑他人 binding → 2002")
    void ut_unbindOtherAccountForbidden() {
        WalletBinding binding = new WalletBinding();
        binding.setBindingId("bnd_1");
        binding.setAccountId(2L);
        when(walletBindingMapper.selectById("bnd_1")).thenReturn(binding);

        assertThatThrownBy(() -> flow.unbind(1L, "bnd_1"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(2002));
        verify(walletBindingMapper, never()).markUnbound(anyString(), any());
    }

    @Test
    @DisplayName("UT-C07: 同 key 第二次返回首次结果")
    void ut_idempotencyKeyReturnsFirstResult() {
        when(accountMapper.selectById(1L)).thenReturn(account(1L, "REALNAMED", "张三"));
        when(walletBindingMapper.selectByAccountAndChannel(1L, "WECHAT")).thenReturn(null);
        when(idGenerator.nextId()).thenReturn(30L);
        when(idempotencyRecordMapper.insertIgnore(anyString(), anyString(), anyInt(), anyString()))
                .thenReturn(1, 0);
        IdempotencyRecord record = new IdempotencyRecord("k-idem", "bind", 0, "bnd_30", NOW);
        when(idempotencyRecordMapper.selectByKey("k-idem")).thenReturn(record);

        String first = flow.bind(1L, "WECHAT", "6222021234567890", "张三", "k-idem");
        String second = flow.bind(1L, "WECHAT", "6222021234567890", "张三", "k-idem");

        assertThat(first).isEqualTo("bnd_30");
        assertThat(second).isEqualTo("bnd_30");
        verify(walletBindingMapper, times(1)).insert(any());
    }

    @Test
    @DisplayName("replace：bindingId 不存在 → 3006")
    void ut_replaceMissingBindingRejected() {
        when(accountMapper.selectById(1L)).thenReturn(account(1L, "REALNAMED", "张三"));
        when(walletBindingMapper.selectById("bnd_missing")).thenReturn(null);

        assertThatThrownBy(() -> flow.replace(1L, "bnd_missing", "ALIPAY", "6222021234567890", "张三", "k1"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(3006));
        verify(walletBindingMapper, never()).markUnbound(anyString(), any());
        verify(walletBindingMapper, never()).insert(any());
    }

    @Test
    @DisplayName("replace：属主不符（他人 binding）→ 2002")
    void ut_replaceOtherAccountForbidden() {
        when(accountMapper.selectById(1L)).thenReturn(account(1L, "REALNAMED", "张三"));
        WalletBinding old = new WalletBinding();
        old.setBindingId("bnd_other");
        old.setAccountId(2L);
        old.setChannel("WECHAT");
        when(walletBindingMapper.selectById("bnd_other")).thenReturn(old);

        assertThatThrownBy(() -> flow.replace(1L, "bnd_other", "ALIPAY", "6222021234567890", "张三", "k1"))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(2002));
        verify(walletBindingMapper, never()).markUnbound(anyString(), any());
        verify(walletBindingMapper, never()).insert(any());
    }

    @Test
    @DisplayName("replace happy path：旧行 UNBOUND + 新通道 BOUND（插入新行）")
    void ut_replaceHappyPath() {
        when(accountMapper.selectById(1L)).thenReturn(account(1L, "REALNAMED", "张三"));
        WalletBinding old = new WalletBinding();
        old.setBindingId("bnd_old");
        old.setAccountId(1L);
        old.setChannel("WECHAT");
        when(walletBindingMapper.selectById("bnd_old")).thenReturn(old);
        when(walletBindingMapper.selectByAccountAndChannel(1L, "ALIPAY")).thenReturn(null);
        when(idempotencyRecordMapper.insertIgnore(anyString(), anyString(), anyInt(), anyString())).thenReturn(1);
        when(idGenerator.nextId()).thenReturn(50L);

        String newBindingId = flow.replace(1L, "bnd_old", "ALIPAY", "6222021234567890", "张三", "k-replace");

        assertThat(newBindingId).isEqualTo("bnd_50");
        verify(walletBindingMapper).markUnbound("bnd_old", NOW);
        verify(walletBindingMapper).insert(any());
        verify(walletBindingMapper, never()).markBound(anyString());
    }

    @Test
    @DisplayName("replace 复用：新通道已有行 → markBound 复用（每通道至多一行 BOUND）")
    void ut_replaceReusesExistingChannelRow() {
        when(accountMapper.selectById(1L)).thenReturn(account(1L, "REALNAMED", "张三"));
        WalletBinding old = new WalletBinding();
        old.setBindingId("bnd_old");
        old.setAccountId(1L);
        old.setChannel("WECHAT");
        when(walletBindingMapper.selectById("bnd_old")).thenReturn(old);
        WalletBinding alipay = new WalletBinding();
        alipay.setBindingId("bnd_alipay");
        alipay.setAccountId(1L);
        alipay.setChannel("ALIPAY");
        when(walletBindingMapper.selectByAccountAndChannel(1L, "ALIPAY")).thenReturn(alipay);
        when(idempotencyRecordMapper.insertIgnore(anyString(), anyString(), anyInt(), anyString())).thenReturn(1);

        String result = flow.replace(1L, "bnd_old", "ALIPAY", "6222021234567890", "张三", "k-replace");

        assertThat(result).isEqualTo("bnd_alipay");
        verify(walletBindingMapper).markUnbound("bnd_old", NOW);
        verify(walletBindingMapper).markBound("bnd_alipay");
        verify(walletBindingMapper, never()).insert(any());
    }

    private static AccountEntity account(long id, String realNameStatus, String realName) {
        AccountEntity account = new AccountEntity();
        account.setAccountId(id);
        account.setRealNameStatus(realNameStatus);
        account.setRealName(realName);
        return account;
    }

    private static final class FakePaymentChannelPort implements PaymentChannelPort {
        private boolean fail;

        @Override
        public void verifyPayee(long accountId, String channel, String payeeAccount, String realName) {
            if (fail) {
                throw new AccBusinessException(4002, "通道失败 / 超时");
            }
        }
    }
}
