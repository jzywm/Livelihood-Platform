package com.msz.prod.application.item;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.prod.controller.GlobalExceptionHandler;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.ItemSubmitOutcome;
import com.msz.prod.pojo.dto.ItemCreateBody;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.support.WriteFixture;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;

/**
 * 任务 7.2 验收：{@code POST /prod/items} 的校验链与落库（test-plan {@code UT-A03}~{@code UT-A07}）。
 *
 * <p>覆盖：受理成功返回 {@code item_} 前缀 + {@code REVIEWING}；批号格式非法 {@code 1002}；
 * 检测报告过期 {@code 3003}；供应商未入驻 {@code 422 + 3005}；批号不做存在性校验
 * （{@code 3006} 在本 operation 不产生）；归属不符/无绑定 {@code 403 + 2002}；失败均不落库。</p>
 */
class ItemSubmitTest {

    private static final long ACCOUNT_A = 100001L;

    private static final String KEY = "idem-key-submit-1";

    private WriteFixture fixture;

    private ItemSubmitFlow flow;

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @BeforeEach
    void setUp() {
        fixture = new WriteFixture();
        flow = fixture.submit();
    }

    @Test
    @DisplayName("UT-A03 受理成功：item_ 前缀 + REVIEWING，supplier_id 取绑定解析值")
    void acceptedSubmitReturnsReviewingAndPersistsRow() {
        ItemSubmitOutcome outcome = flow.submit(ACCOUNT_A, KEY, validBody("s_1"));

        assertThat(outcome.itemId()).isEqualTo("item_1").startsWith("item_");
        assertThat(outcome.status()).isEqualTo("REVIEWING");
        assertThat(fixture.items.rowCount()).isEqualTo(1);
        assertThat(fixture.idGenerator.tags()).containsExactly("item");

        ItemEntity row = fixture.items.row(1L);
        assertThat(row).isNotNull();
        assertThat(row.getSupplierId()).isEqualTo("s_1");
        assertThat(row.getStatus()).isEqualTo("REVIEWING");
        assertThat(row.getBatchId()).isEqualTo("b_20260901001");
        assertThat(row.getCategory()).isEqualTo("农资");
        assertThat(row.getName()).isEqualTo("小麦种子");
        assertThat(row.getPrice()).isEqualByComparingTo("128.00");
        assertThat(row.getUnit()).isEqualTo("袋");
        assertThat(row.getCreatedAt()).isNotNull();
        assertThat(row.getUpdatedAt()).isNotNull();
        assertThat(row.getReportKeys()).contains("oss/report-1.pdf");
        assertThat(row.getImageKeys()).contains("oss/img-1.jpg");
    }

    @Test
    @DisplayName("UT-A04 批号格式非法 → 1002 且不落库")
    void invalidBatchFormatIsRejectedWith1002() {
        List<String> illegalBatches = List.of(
                "20260901001",        // 缺 b_ 前缀
                "b_2026090",          // 日期不足 8 位
                "b_2026090100A",      // 序号非数字
                "b_20261332001",      // 日期不存在
                "b_20260901",         // 缺序号
                "b_20260901001-1");   // 多余分隔符

        for (String batchId : illegalBatches) {
            ProdBusinessException failure = catchThrowableOfType(
                    () -> flow.submit(ACCOUNT_A, KEY + batchId, bodyWithBatch("s_1", batchId)),
                    ProdBusinessException.class);
            assertThat(failure).as("批号 %s 应被 1002 拦截", batchId).isNotNull();
            assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
            assertThat(mappedStatus(failure.code())).isEqualTo(HttpStatus.BAD_REQUEST);
        }
        assertThat(fixture.items.rowCount()).isZero();
    }

    @Test
    @DisplayName("UT-A05 检测报告过期 → 3003 且不落库；未过期/纯字符串放行")
    void expiredReportIsRejectedWith3003() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.submit(ACCOUNT_A, KEY,
                        bodyWithReports("s_1", List.<Object>of(Map.of(
                                "key", "oss/report-old.pdf",
                                "expiredAt", "2020-01-01T00:00:00Z")))),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.LICENSE_FAILED);
        assertThat(mappedStatus(failure.code())).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
        assertThat(fixture.items.rowCount()).isZero();

        ItemSubmitOutcome accepted = flow.submit(ACCOUNT_A, KEY + "-future",
                bodyWithReports("s_1", List.<Object>of(
                        Map.of("key", "oss/report-new.pdf", "expiredAt", "2099-01-01T00:00:00Z"),
                        "oss/report-plain.pdf")));
        assertThat(accepted.status()).isEqualTo("REVIEWING");
        assertThat(fixture.items.rowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("UT-A06 供应商未入驻（supplier_binding 查无）→ 422 + 3005，不落库")
    void unregisteredSupplierIsRejectedWith422And3005() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.submit(ACCOUNT_A, KEY, validBody("s_unknown")),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.MERCHANT_NOT_ONBOARDED);
        assertThat(mappedStatus(failure.code())).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
        assertThat(fixture.items.rowCount()).isZero();
    }

    @Test
    @DisplayName("UT-A07 批号只校验格式、不校验存在性：3006 在本 operation 不产生")
    void batchExistenceIsNotChecked() {
        ItemSubmitOutcome outcome = flow.submit(ACCOUNT_A, KEY, bodyWithBatch("s_1", "b_20991231001"));

        assertThat(outcome.status()).isEqualTo("REVIEWING");
        assertThat(fixture.items.row(1L).getBatchId()).isEqualTo("b_20991231001");
    }

    @Test
    @DisplayName("归属不符/无绑定/绑定停用 → 403 + 2002，不落库")
    void ownershipFailuresAre403With2002() {
        // 100002 绑定 s_2，却提交 s_1（伪造他人归属）
        ProdBusinessException mismatch = catchThrowableOfType(
                () -> flow.submit(100002L, KEY, validBody("s_1")), ProdBusinessException.class);
        assertThat(mismatch).isNotNull();
        assertThat(mismatch.code()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(mappedStatus(mismatch.code())).isEqualTo(HttpStatus.FORBIDDEN);

        // 100003 未登记
        ProdBusinessException notBound = catchThrowableOfType(
                () -> flow.submit(100003L, KEY, validBody("s_1")), ProdBusinessException.class);
        assertThat(notBound).isNotNull();
        assertThat(notBound.code()).isEqualTo(ErrorCode.FORBIDDEN);

        // 100004 绑定 DISABLED（视为未绑定）
        ProdBusinessException disabled = catchThrowableOfType(
                () -> flow.submit(100004L, KEY, validBody("s_4")), ProdBusinessException.class);
        assertThat(disabled).isNotNull();
        assertThat(disabled.code()).isEqualTo(ErrorCode.FORBIDDEN);

        assertThat(fixture.items.rowCount()).isZero();
    }

    @Test
    @DisplayName("必填/价格/长度非法 → 1002，不落库")
    void malformedFieldsAreRejectedWith1002() {
        List<ItemCreateBody> illegalBodies = List.of(
                bodyWithPrice("s_1", null),
                bodyWithPrice("s_1", "abc"),
                bodyWithPrice("s_1", "-1.00"),
                new ItemCreateBody("s_1", "农资", "b_20260901001", null, "  ", "袋", "1.00", "袋", null),
                new ItemCreateBody("s_1", "", "b_20260901001", null, "商品", "袋", "1.00", "袋", null),
                new ItemCreateBody("s_1", "农资", "b_20260901001", null, "商".repeat(101), "袋",
                        "1.00", "袋", null));

        int index = 0;
        for (ItemCreateBody body : illegalBodies) {
            String key = KEY + index;
            ProdBusinessException failure = catchThrowableOfType(
                    () -> flow.submit(ACCOUNT_A, key, body), ProdBusinessException.class);
            assertThat(failure).as("第 %d 个非法请求体应被 1002 拦截", index).isNotNull();
            assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
            index++;
        }
        assertThat(fixture.items.rowCount()).isZero();
    }

    @Test
    @DisplayName("JSON 列：空数组按 NULL 落库，非空数组按 JSON 文本落库")
    void jsonColumnsAreSerializedOrNull() {
        ItemCreateBody body = new ItemCreateBody("s_1", "农资", "b_20260901001", List.of(),
                "小麦种子", null, "128.00", null, List.of());

        flow.submit(ACCOUNT_A, KEY, body);

        ItemEntity row = fixture.items.row(1L);
        assertThat(row.getReportKeys()).isNull();
        assertThat(row.getImageKeys()).isNull();
    }

    private HttpStatus mappedStatus(int code) {
        ResponseEntity<Envelope<Object>> response =
                handler.handleBusiness(new ProdBusinessException(code, "test"), new MockHttpServletRequest());
        return HttpStatus.valueOf(response.getStatusCode().value());
    }

    private static ItemCreateBody validBody(String supplierId) {
        return new ItemCreateBody(supplierId, "农资", "b_20260901001",
                List.<Object>of(Map.of("key", "oss/report-1.pdf", "expiredAt", "2099-01-01T00:00:00Z")),
                "小麦种子", "50kg/袋", "128.00", "袋", List.of("oss/img-1.jpg"));
    }

    private static ItemCreateBody bodyWithBatch(String supplierId, String batchId) {
        return new ItemCreateBody(supplierId, "农资", batchId, null,
                "小麦种子", null, "128.00", "袋", null);
    }

    private static ItemCreateBody bodyWithReports(String supplierId, List<Object> reports) {
        return new ItemCreateBody(supplierId, "农资", "b_20260901001", reports,
                "小麦种子", null, "128.00", "袋", null);
    }

    private static ItemCreateBody bodyWithPrice(String supplierId, String price) {
        return new ItemCreateBody(supplierId, "农资", "b_20260901001", null,
                "小麦种子", null, price, "袋", null);
    }

    @Test
    @DisplayName("时间字段：受理写入 createdAt / updatedAt（UTC）")
    void timestampsAreWrittenOnAccept() {
        flow.submit(ACCOUNT_A, KEY, validBody("s_1"));

        ItemEntity row = fixture.items.row(1L);
        assertThat(row.getCreatedAt()).isBeforeOrEqualTo(Instant.now());
        assertThat(row.getUpdatedAt()).isEqualTo(row.getCreatedAt());
    }
}