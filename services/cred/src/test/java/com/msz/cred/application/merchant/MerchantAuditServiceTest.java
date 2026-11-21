package com.msz.cred.application.merchant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantAuditItemResult;
import com.msz.cred.pojo.bo.MerchantAuditPageResult;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.repository.MerchantArchiveDao;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * CRED-03 监管核验列表（{@link MerchantAuditService}）单测：
 * {@code industry}（同义 {@code category}）/ {@code certStatus} 筛选、{@code anomalyTags} 与
 * {@code updatedAt} 输出、非法枚举值 1003。
 *
 * <p>{@code certStatus} 由 {@code license_json.validTo} 按 design D9 推导（{@code CertificatePolicy}
 * 的 30 天常量）：{@code 2025-12-31 → EXPIRED}、{@code 2026-02-01 → EXPIRING}、
 * {@code 2027-12-31 → VALID}（基准日 {@value #TODAY_TEXT}）。</p>
 */
class MerchantAuditServiceTest {

    private static final String TODAY_TEXT = "2026-01-15";
    private static final LocalDate TODAY = LocalDate.parse(TODAY_TEXT);
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 10, 30, 0);

    private MerchantArchiveDao archiveDao;
    private MerchantAuditService service;

    @BeforeEach
    void setUp() {
        archiveDao = mock(MerchantArchiveDao.class);
        service = new MerchantAuditService(archiveDao);
    }

    private static MerchantArchive row(long merchantId, String category, LocalDate validTo,
                                       String anomalyTags) {
        MerchantArchive archive = new MerchantArchive();
        archive.setMerchantId(merchantId);
        archive.setName("张*饭馆");
        archive.setCategory(category);
        archive.setLicenseJson(MerchantJson.licenseJson("91130100**********", validTo));
        archive.setCreditScore(new BigDecimal("90.00"));
        archive.setAnomalyTags(anomalyTags);
        archive.setUpdatedAt(NOW);
        return archive;
    }

    @Test
    @DisplayName("industry（=category）筛选：走原生分页，industry/anomalyTags/updatedAt 逐项投影")
    void industryFilterUsesNativePaging() {
        when(archiveDao.selectPage("餐饮", "%饭%", null, 0, 20))
                .thenReturn(List.of(row(9001L, "餐饮", LocalDate.parse("2027-12-31"), "[\"证照临期\"]")));
        when(archiveDao.count("餐饮", "%饭%", null)).thenReturn(2L);

        MerchantAuditPageResult result = service.audit("餐饮", null, "饭", 1, 20, TODAY);

        assertThat(result.total()).isEqualTo(2L);
        assertThat(result.page()).isEqualTo(1);
        assertThat(result.pageSize()).isEqualTo(20);
        MerchantAuditItemResult item = result.list().get(0);
        assertThat(item.merchantId()).isEqualTo("m_9001");
        assertThat(item.name()).isEqualTo("张*饭馆");
        assertThat(item.industry()).isEqualTo("餐饮");
        assertThat(item.certStatus()).isEqualTo("VALID");
        assertThat(item.creditScore()).isEqualByComparingTo("90.00");
        assertThat(item.anomalyTags()).containsExactly("证照临期");
        assertThat(item.updatedAt()).isEqualTo(NOW);
    }

    @Test
    @DisplayName("certStatus=EXPIRING 筛选：只保留临期行，total 为匹配数")
    void certStatusExpiringFilterKeepsOnlyExpiringRows() {
        when(archiveDao.selectPage(null, null, null, 0, MerchantAuditService.CERT_STATUS_SCAN_LIMIT))
                .thenReturn(List.of(
                        row(1L, "餐饮", LocalDate.parse("2027-12-31"), "[]"),
                        row(2L, "餐饮", LocalDate.parse("2026-02-01"), "[]"),
                        row(3L, "网吧", LocalDate.parse("2025-12-31"), "[]")));

        MerchantAuditPageResult result = service.audit(null, "EXPIRING", null, 1, 20, TODAY);

        assertThat(result.total()).isEqualTo(1L);
        assertThat(result.list()).extracting(MerchantAuditItemResult::merchantId)
                .containsExactly("m_2");
        assertThat(result.list().get(0).certStatus()).isEqualTo("EXPIRING");
    }

    @Test
    @DisplayName("certStatus=EXPIRED 筛选：过期行命中，且分页切片按 page/pageSize 生效")
    void certStatusExpiredFilterSlicesPage() {
        when(archiveDao.selectPage(null, null, null, 0, MerchantAuditService.CERT_STATUS_SCAN_LIMIT))
                .thenReturn(List.of(
                        row(1L, "餐饮", LocalDate.parse("2025-12-31"), "[]"),
                        row(2L, "网吧", LocalDate.parse("2025-06-30"), "[]"),
                        row(3L, "餐饮", LocalDate.parse("2027-12-31"), "[]")));

        MerchantAuditPageResult firstPage = service.audit(null, "EXPIRED", null, 1, 1, TODAY);
        MerchantAuditPageResult secondPage = service.audit(null, "EXPIRED", null, 2, 1, TODAY);

        assertThat(firstPage.total()).isEqualTo(2L);
        assertThat(firstPage.list()).extracting(MerchantAuditItemResult::merchantId)
                .containsExactly("m_1");
        assertThat(secondPage.list()).extracting(MerchantAuditItemResult::merchantId)
                .containsExactly("m_2");
    }

    @Test
    @DisplayName("非法 certStatus 枚举值 → 1003，不查库")
    void invalidCertStatusRejectedWith1003() {
        assertThatThrownBy(() -> service.audit(null, "FOO", null, 1, 20, TODAY))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.PARAM_RANGE);
    }

    @Test
    @DisplayName("分页归一（R-15）：应用层原样下推接入层已归一的 page/pageSize，不二次夹紧")
    void normalizedPagingForwardedAsIs() {
        when(archiveDao.selectPage(null, null, null, 300, 100)).thenReturn(List.of());
        when(archiveDao.count(null, null, null)).thenReturn(0L);

        MerchantAuditPageResult result = service.audit(null, null, null, 4, 100, TODAY);

        verify(archiveDao).selectPage(null, null, null, 300, 100);
        assertThat(result.page()).isEqualTo(4);
        assertThat(result.pageSize()).isEqualTo(100);
    }

    @Test
    @DisplayName("page=Integer.MAX_VALUE：offset 用 long 计算且越界不查分页查询，返回空页 + 正确 total")
    void overflowPageReturnsEmptyPageWithoutPagingQuery() {
        when(archiveDao.count(null, null, null)).thenReturn(7L);

        MerchantAuditPageResult result = service.audit(null, null, null, Integer.MAX_VALUE, 100, TODAY);

        assertThat(result.list()).isEmpty();
        assertThat(result.total()).isEqualTo(7L);
        assertThat(result.page()).isEqualTo(Integer.MAX_VALUE);
        assertThat(result.pageSize()).isEqualTo(100);
        verify(archiveDao, never()).selectPage(any(), any(), any(), anyInt(), anyInt());
        verify(archiveDao).count(null, null, null);
    }

    @Test
    @DisplayName("page=Integer.MAX_VALUE 且带 certStatus：窗口切片用 long 换算，不溢出成负下标、返回空页")
    void overflowPageWithCertStatusSlicesWithoutOverflow() {
        when(archiveDao.selectPage(null, null, null, 0, MerchantAuditService.CERT_STATUS_SCAN_LIMIT))
                .thenReturn(List.of(row(1L, "餐饮", LocalDate.parse("2027-12-31"), "[]")));

        MerchantAuditPageResult result = service.audit(null, "VALID", null, Integer.MAX_VALUE, 100, TODAY);

        assertThat(result.list()).isEmpty();
        // total 仍为窗口内的匹配数：越界只影响切片，不改写 total
        assertThat(result.total()).isEqualTo(1L);
        assertThat(result.page()).isEqualTo(Integer.MAX_VALUE);
    }
}