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
import com.msz.cred.pojo.bo.MerchantPageResult;
import com.msz.cred.pojo.bo.MerchantArchivePageRow;
import com.msz.cred.pojo.bo.MerchantSummaryResult;
import com.msz.cred.repository.MerchantArchiveDao;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * CRED-02 找好店（{@link MerchantDirectoryService}）单测：筛选组合、稳定分页不重不漏、分页夹紧。
 *
 * <p>排序与分页完全由 Mapper 的 {@code ORDER BY credit_score DESC, merchant_id ASC} 承载，
 * 本层只做参数下推与投影；测试以「mock 按稳定序返回」+「两页拼接无重复、无遗漏」验证不重不漏。</p>
 */
class MerchantDirectoryServiceTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 10, 30, 0);

    private MerchantArchiveDao archiveDao;
    private MerchantDirectoryService service;

    @BeforeEach
    void setUp() {
        archiveDao = mock(MerchantArchiveDao.class);
        service = new MerchantDirectoryService(archiveDao);
    }

    private static MerchantArchivePageRow row(long merchantId, String category, String name,
                                              String creditScore) {
        return row(merchantId, category, name, creditScore, 0L);
    }

    private static MerchantArchivePageRow row(long merchantId, String category, String name,
                                              String creditScore, long totalCount) {
        MerchantArchivePageRow archive = new MerchantArchivePageRow();
        archive.setMerchantId(merchantId);
        archive.setName(name);
        archive.setCategory(category);
        archive.setCreditScore(new BigDecimal(creditScore));
        archive.setReviewRate(new BigDecimal("0.95"));
        archive.setComplaintRate(new BigDecimal("0.01"));
        archive.setTotalCount(totalCount);
        return archive;
    }

    @Test
    @DisplayName("品类 + 关键词 + 信用分下限三路组合筛选：下推参数与投影均按契约")
    void filterCombinationPushedDownAndProjected() {
        BigDecimal minScore = new BigDecimal("85");
        when(archiveDao.selectPageWithTotal("餐饮", "%100\\%\\_x%", minScore, 20, 20))
                .thenReturn(List.of(row(9001L, "餐饮", "张*饭馆", "90.00", 7L)));

        MerchantPageResult result = service.list(" 餐饮 ", "100%_x", minScore, 2, 20);

        verify(archiveDao).selectPageWithTotal("餐饮", "%100\\%\\_x%", minScore, 20, 20);
        verify(archiveDao, never()).count(any(), any(), any());
        assertThat(result.total()).isEqualTo(7L);
        assertThat(result.page()).isEqualTo(2);
        assertThat(result.pageSize()).isEqualTo(20);
        MerchantSummaryResult item = result.list().get(0);
        assertThat(item.merchantId()).isEqualTo("m_9001");
        assertThat(item.name()).isEqualTo("张*饭馆");
        assertThat(item.category()).isEqualTo("餐饮");
        assertThat(item.creditScore()).isEqualByComparingTo("90.00");
        assertThat(item.reviewRate()).isEqualByComparingTo("0.95");
        assertThat(item.complaintRate()).isEqualByComparingTo("0.01");
    }

    @Test
    @DisplayName("稳定分页：按信用分降序 + 商户号升序切两页，不重不漏")
    void stablePaginationHasNoGapsOrDuplicates() {
        List<MerchantArchivePageRow> ordered = List.of(
                row(4L, "餐饮", "d", "90", 4L),
                row(3L, "餐饮", "c", "90", 4L),
                row(2L, "餐饮", "b", "80", 4L),
                row(1L, "餐饮", "a", "70", 4L));
        when(archiveDao.selectPageWithTotal(null, null, null, 0, 2))
                .thenReturn(ordered.subList(0, 2));
        when(archiveDao.selectPageWithTotal(null, null, null, 2, 2))
                .thenReturn(ordered.subList(2, 4));

        List<MerchantSummaryResult> collected = new ArrayList<>();
        collected.addAll(service.list(null, null, null, 1, 2).list());
        collected.addAll(service.list(null, null, null, 2, 2).list());

        assertThat(collected).extracting(MerchantSummaryResult::merchantId)
                .containsExactly("m_4", "m_3", "m_2", "m_1");
        assertThat(collected).hasSize(4).doesNotHaveDuplicates();
    }

    @Test
    @DisplayName("分页归一（R-15）：应用层原样下推接入层已归一的 page/pageSize，不二次夹紧")
    void normalizedPagingForwardedAsIs() {
        when(archiveDao.selectPageWithTotal(null, null, null, 100, 100)).thenReturn(List.of());
        when(archiveDao.count(null, null, null)).thenReturn(0L);

        MerchantPageResult result = service.list(null, null, null, 2, 100);

        verify(archiveDao).selectPageWithTotal(null, null, null, 100, 100);
        verify(archiveDao).count(null, null, null);
        assertThat(result.page()).isEqualTo(2);
        assertThat(result.pageSize()).isEqualTo(100);
    }

    @Test
    @DisplayName("page=Integer.MAX_VALUE：offset 用 long 计算且越界不查分页查询，返回空页 + 正确 total")
    void overflowPageReturnsEmptyPageWithoutPagingQuery() {
        when(archiveDao.count(null, null, null)).thenReturn(42L);

        MerchantPageResult result = service.list(null, null, null, Integer.MAX_VALUE, 100);

        assertThat(result.list()).isEmpty();
        assertThat(result.total()).isEqualTo(42L);
        assertThat(result.page()).isEqualTo(Integer.MAX_VALUE);
        assertThat(result.pageSize()).isEqualTo(100);
        // offset = (MAX_VALUE-1)*100 远超 int 范围：不得下推成分页查询，否则会变成负 OFFSET → SQL 语法错
        verify(archiveDao, never()).selectPageWithTotal(any(), any(), any(), anyInt(), anyInt());
        verify(archiveDao).count(null, null, null);
    }

    @Test
    @DisplayName("minScore 超出契约 0~100 → 1003，不查库")
    void minScoreOutOfRangeRejectedWith1003() {
        assertThatThrownBy(() -> service.list(null, null, new BigDecimal("101"), 1, 20))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.PARAM_RANGE);
        assertThatThrownBy(() -> service.list(null, null, new BigDecimal("-1"), 1, 20))
                .isInstanceOf(CredBusinessException.class);
    }
}
