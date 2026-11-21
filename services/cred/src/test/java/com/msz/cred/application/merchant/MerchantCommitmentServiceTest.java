package com.msz.cred.application.merchant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.CommitmentResult;
import com.msz.cred.pojo.dto.CommitmentUpdateRequest;
import com.msz.cred.pojo.entity.Commitment;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.repository.CommitmentDao;
import com.msz.cred.repository.MerchantDao;
import java.time.LocalDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * CRED-08 禁入承诺（{@link MerchantCommitmentService}）单测：
 * 首次标注、撤销留痕（reason/updatedAt）、非娱乐类目 3007、缺原因 1001、非本人 2002。
 */
class MerchantCommitmentServiceTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 10, 30, 0);
    private static final LocalDateTime BEFORE = NOW.minusDays(1);

    private MerchantDao merchantDao;
    private CommitmentDao commitmentDao;
    private MerchantCommitmentService service;

    @BeforeEach
    void setUp() {
        merchantDao = mock(MerchantDao.class);
        commitmentDao = mock(CommitmentDao.class);
        service = new MerchantCommitmentService(merchantDao, commitmentDao);
    }

    private static AuthContext auth(String accountId, Role role) {
        return new AuthContext(accountId, role, false, null);
    }

    private static Merchant merchant(String category, long accountId) {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(9001L);
        merchant.setAccountId(accountId);
        merchant.setCategory(category);
        return merchant;
    }

    private static Commitment existing(String status) {
        Commitment commitment = new Commitment();
        commitment.setMerchantId(9001L);
        commitment.setCommitType(MerchantCommitmentService.COMMIT_TYPE_MINOR_ENTRY);
        commitment.setStatus(status);
        commitment.setCommittedAt(BEFORE);
        commitment.setUpdatedAt(BEFORE);
        return commitment;
    }

    @Test
    @DisplayName("首次标注：插入 COMMITTED，committed_at/updated_at 留痕，commit_type 固定「未成年人禁入」")
    void firstCommitInsertsCommittedRow() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant("歌舞娱乐", 1001L));
        when(commitmentDao.selectByMerchantId(9001L)).thenReturn(null);

        CommitmentResult result = service.update(auth("1001", Role.MERCHANT), 9001L,
                new CommitmentUpdateRequest(true, null), NOW);

        ArgumentCaptor<Commitment> captor = ArgumentCaptor.forClass(Commitment.class);
        verify(commitmentDao).save(captor.capture(), org.mockito.ArgumentMatchers.isNull());
        Commitment written = captor.getValue();
        assertThat(written.getStatus()).isEqualTo("COMMITTED");
        assertThat(written.getCommitType()).isEqualTo("未成年人禁入");
        assertThat(written.getReason()).isNull();
        assertThat(written.getCommittedAt()).isEqualTo(NOW);
        assertThat(written.getUpdatedAt()).isEqualTo(NOW);
        assertThat(result.status()).isEqualTo("COMMITTED");
        assertThat(result.updatedAt()).isEqualTo(NOW);
    }

    @Test
    @DisplayName("撤销留痕：COMMITTED → REVOKED，reason 与 updated_at 落库，committed_at 保留首次时间")
    void revokeWritesReasonAndKeepsCommittedAt() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant("网吧", 1001L));
        when(commitmentDao.selectByMerchantId(9001L)).thenReturn(existing("COMMITTED"));

        CommitmentResult result = service.update(auth("1001", Role.MERCHANT), 9001L,
                new CommitmentUpdateRequest(false, "整改完成，恢复营业"), NOW);

        ArgumentCaptor<Commitment> captor = ArgumentCaptor.forClass(Commitment.class);
        verify(commitmentDao).save(captor.capture(), org.mockito.ArgumentMatchers.eq("COMMITTED"));
        Commitment written = captor.getValue();
        assertThat(written.getStatus()).isEqualTo("REVOKED");
        assertThat(written.getReason()).isEqualTo("整改完成，恢复营业");
        assertThat(written.getCommittedAt()).isEqualTo(BEFORE);
        assertThat(written.getUpdatedAt()).isEqualTo(NOW);
        assertThat(result.status()).isEqualTo("REVOKED");
    }

    @Test
    @DisplayName("非娱乐/网吧类目（餐饮）→ 3007，且不新增行")
    void nonEntertainmentCategoryRejectedWith3007() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant("餐饮", 1001L));

        assertThatThrownBy(() -> service.update(auth("1001", Role.MERCHANT), 9001L,
                new CommitmentUpdateRequest(true, null), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        verify(commitmentDao, never()).save(any(), any());
    }

    @Test
    @DisplayName("撤销缺 reason → 1001，不写库")
    void revokeWithoutReasonRejectedWith1001() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant("网吧", 1001L));

        assertThatThrownBy(() -> service.update(auth("1001", Role.MERCHANT), 9001L,
                new CommitmentUpdateRequest(false, "  "), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.PARAM_MISSING);
        verify(commitmentDao, never()).save(any(), any());
    }

    @Test
    @DisplayName("非本人且非监管 → 2002，不写库")
    void nonOwnerRejectedWith2002() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant("网吧", 1001L));

        assertThatThrownBy(() -> service.update(auth("2002", Role.MERCHANT), 9001L,
                new CommitmentUpdateRequest(true, null), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.FORBIDDEN);
        verify(commitmentDao, never()).save(any(), any());
    }

    @Test
    @DisplayName("监管可代标注（2002 豁免）")
    void regulatorCanCommitForMerchant() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant("网吧", 1001L));
        when(commitmentDao.selectByMerchantId(9001L)).thenReturn(null);

        CommitmentResult result = service.update(auth("9002", Role.REGULATOR), 9001L,
                new CommitmentUpdateRequest(true, null), NOW);

        assertThat(result.status()).isEqualTo("COMMITTED");
    }

    @Test
    @DisplayName("无既有标注时撤销 → 3007（状态机不允许凭空进入 REVOKED）")
    void revokeWithoutExistingCommitmentRejectedWith3007() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant("网吧", 1001L));
        when(commitmentDao.selectByMerchantId(9001L)).thenReturn(null);

        assertThatThrownBy(() -> service.update(auth("1001", Role.MERCHANT), 9001L,
                new CommitmentUpdateRequest(false, "撤销"), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
    }
}