package com.msz.cred.application.merchant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.common.idgen.IdGenerator;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.PriceHistoryItemResult;
import com.msz.cred.pojo.bo.PriceListQueryResult;
import com.msz.cred.pojo.bo.PriceListResult;
import com.msz.cred.pojo.dto.PriceItemRequest;
import com.msz.cred.pojo.dto.PriceListUpdateRequest;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.pojo.entity.PriceList;
import com.msz.cred.repository.MerchantArchiveDao;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PriceListDao;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * CRED-06 / CRED-07 价目公示（{@link MerchantPriceService}）单测：
 * 有历史、无历史、商户不存在 3006、成功插入新版本（PUBLISHED + 价格字符串小数）、
 * 版本过期 3007（不新增行）、未入驻 3005、非本人 2002、入参 1001/1003。
 */
class MerchantPriceServiceTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 10, 30, 0);
    private static final LocalDateTime BEFORE = NOW.minusDays(7);

    private MerchantDao merchantDao;
    private MerchantArchiveDao archiveDao;
    private PriceListDao priceListDao;
    private MerchantPriceService service;

    @BeforeEach
    void setUp() {
        merchantDao = mock(MerchantDao.class);
        archiveDao = mock(MerchantArchiveDao.class);
        priceListDao = mock(PriceListDao.class);
        IdGenerator idGenerator = mock(IdGenerator.class);
        service = new MerchantPriceService(merchantDao, archiveDao, priceListDao, idGenerator);
    }

    private static AuthContext auth(String accountId) {
        return new AuthContext(accountId, Role.MERCHANT, false, null);
    }

    private static Merchant merchant() {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(9001L);
        merchant.setAccountId(1001L);
        merchant.setUpdatedAt(BEFORE);
        return merchant;
    }

    private static PriceList version(int version, LocalDateTime updatedAt) {
        PriceList row = new PriceList();
        row.setMerchantId(9001L);
        row.setVersion(version);
        row.setStatus("PUBLISHED");
        row.setItems(MerchantJson.itemsJson(List.of(
                new PriceItemRequest("农药(除草剂)", "500ml/瓶", "瓶", new BigDecimal("12.50")))));
        row.setUpdatedAt(updatedAt);
        return row;
    }

    private static PriceListUpdateRequest updateRequest(int version, String price) {
        return new PriceListUpdateRequest(List.of(
                new PriceItemRequest("农药(除草剂)", "500ml/瓶", "瓶", new BigDecimal(price))), version);
    }

    @Test
    @DisplayName("有历史：当前版本取 max(version)，history 条数等于库内版本行数")
    void queryWithHistoryReturnsLatestAndAllVersions() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());
        when(priceListDao.selectHistory(9001L)).thenReturn(List.of(
                version(3, NOW), version(2, BEFORE), version(1, BEFORE.minusDays(7))));
        when(priceListDao.selectLatest(9001L)).thenReturn(version(3, NOW));

        PriceListQueryResult result = service.query(9001L);

        assertThat(result.version()).isEqualTo(3);
        assertThat(result.updatedAt()).isEqualTo(NOW);
        assertThat(result.items()).hasSize(1);
        assertThat(result.items().get(0).price()).isEqualTo("12.50");
        assertThat(result.history()).hasSize(3);
        assertThat(result.history()).extracting(PriceHistoryItemResult::version).containsExactly(3, 2, 1);
    }

    @Test
    @DisplayName("无历史：未维护口径 → 空 items + version=archive.price_version + 快照 updatedAt")
    void queryWithoutVersionsUsesEmptyItemsAndSnapshot() {
        MerchantArchive archive = new MerchantArchive();
        archive.setMerchantId(9001L);
        archive.setPriceVersion(0);
        archive.setUpdatedAt(NOW);
        when(merchantDao.selectById(9001L)).thenReturn(merchant());
        when(priceListDao.selectHistory(9001L)).thenReturn(List.of());
        when(priceListDao.selectLatest(9001L)).thenReturn(null);
        when(archiveDao.selectById(9001L)).thenReturn(archive);

        PriceListQueryResult result = service.query(9001L);

        assertThat(result.items()).isEmpty();
        assertThat(result.version()).isZero();
        assertThat(result.updatedAt()).isEqualTo(NOW);
        assertThat(result.history()).isEmpty();
    }

    @Test
    @DisplayName("商户不存在 → 3006")
    void queryMissingMerchantRejectedWith3006() {
        when(merchantDao.selectById(9001L)).thenReturn(null);

        assertThatThrownBy(() -> service.query(9001L))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
    }

    @Test
    @DisplayName("提交更新成功：新版本号 +1、status=PUBLISHED、price 字符串小数、回写版本锁")
    void publishInsertsNewPublishedVersion() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());
        when(priceListDao.selectLatest(9001L)).thenReturn(version(3, BEFORE));

        PriceListResult result = service.publish(auth("1001"), 9001L, updateRequest(3, "12.50"), NOW);

        ArgumentCaptor<PriceList> captor = ArgumentCaptor.forClass(PriceList.class);
        verify(priceListDao).publishVersion(captor.capture(), eq(3));
        PriceList written = captor.getValue();
        assertThat(written.getVersion()).isEqualTo(4);
        assertThat(written.getStatus()).isEqualTo("PUBLISHED");
        assertThat(written.getUpdatedBy()).isEqualTo(1001L);
        assertThat(written.getItems()).contains("\"price\":\"12.50\"");
        assertThat(written.getItems()).doesNotContain("12.5000");
        assertThat(written.getUpdatedAt()).isEqualTo(NOW);

        assertThat(result.version()).isEqualTo(4);
        assertThat(result.items()).hasSize(1);
        assertThat(result.items().get(0).price()).isEqualTo("12.50");
        assertThat(result.updatedAt()).isEqualTo(NOW);
    }

    @Test
    @DisplayName("版本号过期（与当前最大版本不等）→ 3007 且不新增行")
    void publishWithStaleVersionRejectedWith3007() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());
        when(priceListDao.selectLatest(9001L)).thenReturn(version(3, BEFORE));

        assertThatThrownBy(() -> service.publish(auth("1001"), 9001L, updateRequest(2, "12.50"), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        verify(priceListDao, never()).publishVersion(any(), anyInt());
    }

    @Test
    @DisplayName("商户未入驻 → 3005")
    void publishMissingMerchantRejectedWith3005() {
        when(merchantDao.selectById(9001L)).thenReturn(null);

        assertThatThrownBy(() -> service.publish(auth("1001"), 9001L, updateRequest(0, "12.50"), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.MERCHANT_NOT_ONBOARDED);
    }

    @Test
    @DisplayName("非商户本人 → 2002，不写库")
    void publishByNonOwnerRejectedWith2002() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());

        assertThatThrownBy(() -> service.publish(auth("2002"), 9001L, updateRequest(0, "12.50"), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.FORBIDDEN);
        verify(priceListDao, never()).publishVersion(any(), anyInt());
    }

    @Test
    @DisplayName("items / version 缺失 → 1001")
    void publishMissingRequiredFieldsRejectedWith1001() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());

        assertThatThrownBy(() -> service.publish(auth("1001"), 9001L,
                new PriceListUpdateRequest(null, 1), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.PARAM_MISSING);
        assertThatThrownBy(() -> service.publish(auth("1001"), 9001L,
                new PriceListUpdateRequest(List.of(
                        new PriceItemRequest("x", null, null, BigDecimal.ONE)), null), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.PARAM_MISSING);
    }

    @Test
    @DisplayName("价格为负 → 1003")
    void publishNegativePriceRejectedWith1003() {
        when(merchantDao.selectById(9001L)).thenReturn(merchant());

        assertThatThrownBy(() -> service.publish(auth("1001"), 9001L, updateRequest(0, "-0.01"), NOW))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.PARAM_RANGE);
    }
}