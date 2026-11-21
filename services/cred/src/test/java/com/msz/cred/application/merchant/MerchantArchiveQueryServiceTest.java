package com.msz.cred.application.merchant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantDetailResult;
import com.msz.cred.pojo.dto.PriceItemRequest;
import com.msz.cred.pojo.entity.Commitment;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.pojo.entity.PriceList;
import com.msz.cred.repository.CommitmentDao;
import com.msz.cred.repository.MerchantArchiveDao;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PriceListDao;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * CRED-04 一店一档聚合（{@link MerchantArchiveQueryService}）单测：
 * 四块装配、{@code license.licenseNo} 脱敏、商户不存在 3006。
 *
 * <p>「{@code legal_person}/{@code license_no_hash} 不出现」在结构上由
 * {@link com.msz.cred.pojo.bo.MerchantArchiveResult} 的字段集保证（不含这两个字段），
 * 响应级断言在 {@code MerchantControllerTest}。</p>
 */
class MerchantArchiveQueryServiceTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 10, 30, 0);

    private MerchantDao merchantDao;
    private MerchantArchiveDao archiveDao;
    private PriceListDao priceListDao;
    private CommitmentDao commitmentDao;
    private MerchantArchiveQueryService service;

    @BeforeEach
    void setUp() {
        merchantDao = mock(MerchantDao.class);
        archiveDao = mock(MerchantArchiveDao.class);
        priceListDao = mock(PriceListDao.class);
        commitmentDao = mock(CommitmentDao.class);
        service = new MerchantArchiveQueryService(merchantDao, archiveDao, priceListDao, commitmentDao);
    }

    private static Merchant merchant() {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(9001L);
        merchant.setAccountId(1001L);
        merchant.setName("张*华");
        merchant.setCategory("餐饮");
        merchant.setLicenseNo("91130100MA0XXXXXXX");
        merchant.setLegalPerson("张伟华");
        merchant.setLicenseNoHash("f".repeat(64));
        merchant.setAgeGateRestricted(true);
        merchant.setAgeGateUpdatedAt(NOW);
        merchant.setUpdatedAt(NOW);
        return merchant;
    }

    private static MerchantArchive archive() {
        MerchantArchive archive = new MerchantArchive();
        archive.setMerchantId(9001L);
        archive.setName("张*饭馆");
        archive.setCategory("餐饮");
        archive.setLicenseJson(MerchantJson.licenseJson(
                "91130100**********", LocalDate.parse("2030-12-31")));
        archive.setPunishments("[\"警告：未公示价目\"]");
        archive.setInspections("[\"合格\"]");
        archive.setComplaintRate(new BigDecimal("0.01"));
        archive.setReviewRate(new BigDecimal("0.95"));
        archive.setCreditScore(new BigDecimal("90.00"));
        archive.setAnomalyTags("[\"证照临期\"]");
        archive.setPriceVersion(3);
        archive.setUpdatedAt(NOW);
        return archive;
    }

    @Test
    @DisplayName("四块装配：archive + priceList + commitment + ageGate 一次返回，证照号脱敏")
    void detailAssemblesFourBlocks() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());
        when(archiveDao.selectById(9001L)).thenReturn(archive());
        PriceList latest = new PriceList();
        latest.setMerchantId(9001L);
        latest.setVersion(3);
        latest.setItems(MerchantJson.itemsJson(List.of(
                new PriceItemRequest("农药(除草剂)", "500ml/瓶", "瓶", new BigDecimal("12.50")))));
        latest.setUpdatedAt(NOW);
        when(priceListDao.selectLatest(9001L)).thenReturn(latest);
        Commitment commitment = new Commitment();
        commitment.setMerchantId(9001L);
        commitment.setStatus("COMMITTED");
        commitment.setUpdatedAt(NOW);
        when(commitmentDao.selectByMerchantId(9001L)).thenReturn(commitment);

        MerchantDetailResult result = service.detail(9001L);

        assertThat(result.archive().merchantId()).isEqualTo("m_9001");
        assertThat(result.archive().name()).isEqualTo("张*饭馆");
        assertThat(result.archive().category()).isEqualTo("餐饮");
        assertThat(result.archive().license().licenseNo()).isEqualTo("91130100**********");
        assertThat(result.archive().license().licenseNo()).doesNotContain("MA0XXXXXXX");
        assertThat(result.archive().license().validTo()).isEqualTo(LocalDate.parse("2030-12-31"));
        assertThat(result.archive().punishments()).containsExactly("警告：未公示价目");
        assertThat(result.archive().inspections()).containsExactly("合格");
        assertThat(result.archive().anomalyTags()).containsExactly("证照临期");
        assertThat(result.archive().creditScore()).isEqualByComparingTo("90.00");

        assertThat(result.priceList().version()).isEqualTo(3);
        assertThat(result.priceList().items()).hasSize(1);
        assertThat(result.priceList().items().get(0).price()).isEqualTo("12.50");
        assertThat(result.priceList().updatedAt()).isEqualTo(NOW);

        assertThat(result.commitment().status()).isEqualTo("COMMITTED");
        assertThat(result.commitment().updatedAt()).isEqualTo(NOW);

        assertThat(result.ageGate().restricted()).isTrue();
        assertThat(result.ageGate().updatedAt()).isEqualTo(NOW);
    }

    @Test
    @DisplayName("无价目版本行 → 空 items + version=archive.price_version + 快照时间；无承诺 → commitment 为 null")
    void detailWithoutPricesOrCommitment() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());
        when(archiveDao.selectById(9001L)).thenReturn(archive());
        when(priceListDao.selectLatest(9001L)).thenReturn(null);
        when(commitmentDao.selectByMerchantId(9001L)).thenReturn(null);

        MerchantDetailResult result = service.detail(9001L);

        assertThat(result.priceList().items()).isEmpty();
        assertThat(result.priceList().version()).isEqualTo(3);
        assertThat(result.priceList().updatedAt()).isEqualTo(NOW);
        assertThat(result.commitment()).isNull();
    }

    @Test
    @DisplayName("商户不存在 → 3006（HTTP 404）")
    void missingMerchantRejectedWith3006() {
        when(merchantDao.selectById(9001L)).thenReturn(null);

        assertThatThrownBy(() -> service.detail(9001L))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
    }

    @Test
    @DisplayName("一店一档缺失（1:1 破坏）→ 3006")
    void missingArchiveRejectedWith3006() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());
        when(archiveDao.selectById(9001L)).thenReturn(null);

        assertThatThrownBy(() -> service.detail(9001L))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
    }
}