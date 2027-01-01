package com.msz.cred.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.msz.common.api.ErrorCode;
import com.msz.cred.application.merchant.MerchantAgeGateService;
import com.msz.cred.application.merchant.MerchantArchiveQueryService;
import com.msz.cred.application.merchant.MerchantAuditService;
import com.msz.cred.application.merchant.MerchantCommitmentService;
import com.msz.cred.application.merchant.MerchantDirectoryService;
import com.msz.cred.application.merchant.MerchantOnboardService;
import com.msz.cred.application.merchant.MerchantPriceService;
import com.msz.cred.application.merchant.MerchantProfileUpdateService;
import com.msz.cred.application.merchant.MerchantReviewService;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.infrastructure.auth.TrustedHeaderAuthFilter;
import com.msz.cred.pojo.bo.AgeGateResult;
import com.msz.cred.pojo.bo.CommitmentResult;
import com.msz.cred.pojo.bo.MerchantArchiveResult;
import com.msz.cred.pojo.bo.MerchantAuditItemResult;
import com.msz.cred.pojo.bo.MerchantAuditPageResult;
import com.msz.cred.pojo.bo.MerchantDetailResult;
import com.msz.cred.pojo.bo.MerchantLicenseInfo;
import com.msz.cred.pojo.bo.MerchantPageResult;
import com.msz.cred.pojo.bo.MerchantReviewResult;
import com.msz.cred.pojo.bo.MerchantSubmitResult;
import com.msz.cred.pojo.bo.MerchantSummaryResult;
import com.msz.cred.pojo.bo.MerchantUpdateResult;
import com.msz.cred.pojo.bo.PriceHistoryItemResult;
import com.msz.cred.pojo.bo.PriceItemResult;
import com.msz.cred.pojo.bo.PriceListQueryResult;
import com.msz.cred.pojo.bo.PriceListResult;
import com.msz.cred.pojo.dto.PriceListUpdateRequest;
import com.msz.cred.pojo.dto.MerchantReviewRequest;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * {@link MerchantController} 的接入层测试（CRED-01~09 共 8 个 operation）：
 * 信封结构、HTTP 状态 × 业务码映射、traceId 透传、分页夹紧（接入层唯一归一）、P-18/P-20「不实现」字段缺席、
 * 脱敏输出与越权响应「不含目标对象任何业务字段」。
 *
 * <p><b>不用 {@code @WebMvcTest}</b>：CRED 的 {@code @SpringBootApplication} 依赖真实 Hikari / Flyway /
 * Lettuce 与 {@code CRED_CRYPTO_KEY}（design D5），切片测试会强行连真实 MySQL / Redis，与 spec
 * 「测试不得依赖真实 MySQL / Redis」相悖。故用 {@code standaloneSetup} + 真实
 * {@link GlobalExceptionHandler} + 真实 {@link TrustedHeaderAuthFilter}：走真实 DispatcherServlet
 * 的异常解析与 Jackson 序列化，鉴权头也按生产口径生效。</p>
 */
class MerchantControllerTest {

    private static final String TRACE_ID = "5f2b9c1e-7a4d_4e8b.9a11";
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 15, 10, 30, 0);
    private static final String MERCHANT_ID = "m_9001";

    private MerchantOnboardService onboardService;
    private MerchantDirectoryService directoryService;
    private MerchantAuditService auditService;
    private MerchantArchiveQueryService archiveQueryService;
    private MerchantProfileUpdateService profileUpdateService;
    private MerchantPriceService priceService;
    private MerchantCommitmentService commitmentService;
    private MerchantAgeGateService ageGateService;
    private MerchantReviewService reviewService;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        onboardService = mock(MerchantOnboardService.class);
        directoryService = mock(MerchantDirectoryService.class);
        auditService = mock(MerchantAuditService.class);
        archiveQueryService = mock(MerchantArchiveQueryService.class);
        profileUpdateService = mock(MerchantProfileUpdateService.class);
        priceService = mock(MerchantPriceService.class);
        commitmentService = mock(MerchantCommitmentService.class);
        ageGateService = mock(MerchantAgeGateService.class);
        reviewService = mock(MerchantReviewService.class);
        MerchantController controller = new MerchantController(
                onboardService, directoryService, auditService, archiveQueryService,
                profileUpdateService, priceService, commitmentService, ageGateService, reviewService);

        ObjectMapper mapper = Jackson2ObjectMapperBuilder.json()
                .featuresToDisable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
                .build();
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .setMessageConverters(new MappingJackson2HttpMessageConverter(mapper))
                .addFilters(new TrustedHeaderAuthFilter())
                .build();
    }

    private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder merchant(
            org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder builder) {
        return builder
                .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "1001")
                .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "MERCHANT")
                .header("X-Request-Id", TRACE_ID);
    }

    private static String body(MvcResult result) throws Exception {
        return result.getResponse().getContentAsString(StandardCharsets.UTF_8);
    }

    private static MerchantDetailResult detailResult() {
        MerchantArchiveResult archive = new MerchantArchiveResult(
                MERCHANT_ID, "张*饭馆", "餐饮",
                new MerchantLicenseInfo("91130100**********", LocalDate.parse("2030-12-31")),
                List.of("警告：未公示价目"), List.of("合格"),
                new BigDecimal("0.01"), new BigDecimal("0.95"), new BigDecimal("90.00"),
                List.of("证照临期"));
        PriceListResult priceList = new PriceListResult(
                List.of(new PriceItemResult("农药(除草剂)", "500ml/瓶", "瓶", "12.50")), 3, NOW);
        CommitmentResult commitment = new CommitmentResult("COMMITTED", NOW);
        AgeGateResult ageGate = new AgeGateResult(true, NOW);
        return new MerchantDetailResult(archive, priceList, commitment, ageGate);
    }

    @Test
    @DisplayName("CRED-01 入驻成功：Envelope.data 回 m_ 前缀 + PENDING，traceId 透传")
    void onboardReturnsEnvelopeWithPrefixedMerchantId() throws Exception {
        when(onboardService.onboard(any(), any(), any()))
                .thenReturn(new MerchantSubmitResult(MERCHANT_ID, "PENDING"));

        MvcResult result = mockMvc.perform(merchant(post("/cred/merchant"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"licenseNo\":\"91130100MA0XXXXXXX\","
                                + "\"licenseImageKey\":\"cert/oss/2026/01/license001.jpg\","
                                + "\"legalPerson\":\"张伟华\",\"scope\":\"餐饮服务\",\"category\":\"餐饮\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.merchantId").value(MERCHANT_ID))
                .andExpect(jsonPath("$.data.auditStatus").value("PENDING"))
                .andExpect(jsonPath("$.traceId").value(TRACE_ID))
                .andReturn();

        assertThat(body(result)).doesNotContain("legalPerson", "91130100MA0XXXXXXX");
    }

    @Test
    @DisplayName("CRED-01 实名未完成 3001 → 422 统一信封，响应体不含任何业务字段")
    void onboardRealnameIncompleteMapsTo422() throws Exception {
        when(onboardService.onboard(any(), any(), any()))
                .thenThrow(new CredBusinessException(ErrorCode.REALNAME_INCOMPLETE, "实名未完成"));

        MvcResult result = mockMvc.perform(merchant(post("/cred/merchant"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"licenseNo\":\"91130100MA0XXXXXXX\","
                                + "\"licenseImageKey\":\"k\",\"legalPerson\":\"张伟华\","
                                + "\"scope\":\"餐饮服务\",\"category\":\"餐饮\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(ErrorCode.REALNAME_INCOMPLETE))
                .andExpect(jsonPath("$.data").isEmpty())
                .andReturn();

        assertThat(body(result)).doesNotContain(MERCHANT_ID, "PENDING", "91130100MA0XXXXXXX");
    }

    @Test
    @DisplayName("CRED-02 找好店：pageSize=500 被夹紧 100，且响应无 P-18 不实现字段（商品卡/位置/sort）")
    void listClampsPageSizeAndHasNoP18Fields() throws Exception {
        when(directoryService.list(any(), any(), any(), anyInt(), anyInt()))
                .thenReturn(new MerchantPageResult(
                        List.of(new MerchantSummaryResult(MERCHANT_ID, "张*饭馆", "餐饮",
                                new BigDecimal("90.00"), new BigDecimal("0.95"), new BigDecimal("0.01"))),
                        1L, 1, 100));

        MvcResult result = mockMvc.perform(merchant(get("/cred/merchants"))
                        .param("page", "1").param("pageSize", "500")
                        .param("category", "餐饮").param("minScore", "85"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pageSize").value(100))
                .andExpect(jsonPath("$.data.page").value(1))
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.list[0].merchantId").value(MERCHANT_ID))
                .andExpect(jsonPath("$.data.list[0].creditScore").value(90.00))
                .andReturn();

        String json = body(result);
        // 口径 P-18：契约无商品卡/位置/自定义排序字段，本变更按「缺失字段不实现并标注口径」处置。
        assertThat(json).doesNotContain("goodsCard", "goodsCards", "position", "location", "sort");
    }

    @Test
    @DisplayName("CRED-03 非监管读核验列表 → 403 + 2002，且不返回任何商户行")
    void auditByNonRegulatorRejectedWith2002() throws Exception {
        MvcResult result = mockMvc.perform(get("/cred/merchants/audit")
                        .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "1001")
                        .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "MERCHANT")
                        .header("X-Request-Id", TRACE_ID))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").isEmpty())
                .andReturn();

        verify(auditService, never()).audit(any(), any(), any(), any(), anyInt(), anyInt(), any());
        assertThat(body(result)).doesNotContain(MERCHANT_ID, "list", "证照临期");
    }

    @Test
    @DisplayName("CRED-03 监管读核验列表 → 200，含 anomalyTags 与 updatedAt")
    void auditByRegulatorReturnsList() throws Exception {
        when(auditService.audit(any(), any(), any(), any(), anyInt(), anyInt(), any()))
                .thenReturn(new MerchantAuditPageResult(
                        List.of(new MerchantAuditItemResult(MERCHANT_ID, "张*饭馆", "餐饮",
                                "VALID", new BigDecimal("90.00"), List.of("证照临期"), NOW,
                                null, null, null, null)),
                        1L, 1, 20));

        mockMvc.perform(get("/cred/merchants/audit")
                        .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "9002")
                        .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "REGULATOR")
                        .header("X-Request-Id", TRACE_ID))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.list[0].merchantId").value(MERCHANT_ID))
                .andExpect(jsonPath("$.data.list[0].industry").value("餐饮"))
                .andExpect(jsonPath("$.data.list[0].certStatus").value("VALID"))
                .andExpect(jsonPath("$.data.list[0].anomalyTags[0]").value("证照临期"))
                .andExpect(jsonPath("$.data.list[0].updatedAt").value("2026-01-15T10:30:00"));
    }

    @Test
    @DisplayName("CRED-03 监管带 auditStatus=PENDING：透传 auditStatus，响应含四字段且执照号/法人脱敏")
    void auditWithAuditStatusReturnsFourNewFields() throws Exception {
        when(auditService.audit(eq(null), eq(null), eq("PENDING"), eq(null), anyInt(), anyInt(), any()))
                .thenReturn(new MerchantAuditPageResult(
                        List.of(new MerchantAuditItemResult(MERCHANT_ID, "张*饭馆", "餐饮",
                                "VALID", new BigDecimal("90.00"), List.of(), NOW,
                                "PENDING", "91130100**********", "张*",
                                LocalDateTime.of(2026, 1, 10, 9, 0, 0))),
                        1L, 1, 20));

        MvcResult result = mockMvc.perform(get("/cred/merchants/audit")
                        .param("auditStatus", "PENDING")
                        .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "9002")
                        .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "REGULATOR")
                        .header("X-Request-Id", TRACE_ID))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.list[0].auditStatus").value("PENDING"))
                .andExpect(jsonPath("$.data.list[0].licenseNo").value("91130100**********"))
                .andExpect(jsonPath("$.data.list[0].legalPerson").value("张*"))
                .andExpect(jsonPath("$.data.list[0].submittedAt").value("2026-01-10T09:00:00"))
                .andReturn();

        assertThat(body(result)).doesNotContain("91130100123456789X", "张三");
    }

    @Test
    @DisplayName("CRED-03 非法 auditStatus → 400 + 1003（业务异常映射），不返回商户行")
    void auditWithInvalidAuditStatusMapsTo400() throws Exception {
        when(auditService.audit(any(), any(), eq("EXPIRED"), any(), anyInt(), anyInt(), any()))
                .thenThrow(new CredBusinessException(ErrorCode.PARAM_RANGE, "auditStatus 不是合法枚举值"));

        MvcResult result = mockMvc.perform(get("/cred/merchants/audit")
                        .param("auditStatus", "EXPIRED")
                        .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "9002")
                        .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "REGULATOR")
                        .header("X-Request-Id", TRACE_ID))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_RANGE))
                .andExpect(jsonPath("$.data").isEmpty())
                .andReturn();

        assertThat(body(result)).doesNotContain(MERCHANT_ID, "list");
    }

    @Test
    @DisplayName("CRED-10 监管审核 APPROVE → 200，回 merchantId/auditStatus/reviewedAt，透传 traceId")
    void reviewByRegulatorReturnsResult() throws Exception {
        when(reviewService.review(eq(9001L), any(), any()))
                .thenReturn(new MerchantReviewResult(MERCHANT_ID, "APPROVED", NOW));

        mockMvc.perform(post("/cred/merchants/m_9001/review")
                        .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "9002")
                        .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "REGULATOR")
                        .header("X-Request-Id", TRACE_ID)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"APPROVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.merchantId").value(MERCHANT_ID))
                .andExpect(jsonPath("$.data.auditStatus").value("APPROVED"))
                .andExpect(jsonPath("$.data.reviewedAt").value("2026-01-15T10:30:00"))
                .andExpect(jsonPath("$.traceId").value(TRACE_ID));

        ArgumentCaptor<MerchantReviewRequest> captor = ArgumentCaptor.forClass(MerchantReviewRequest.class);
        verify(reviewService).review(eq(9001L), captor.capture(), any());
        assertThat(captor.getValue().action()).isEqualTo("APPROVE");
    }

    @Test
    @DisplayName("CRED-10 非监管角色审核 → 403 + 2002，data 空且不调用用例")
    void reviewByNonRegulatorRejectedWith2002() throws Exception {
        MvcResult result = mockMvc.perform(post("/cred/merchants/m_9001/review")
                        .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "1001")
                        .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "MERCHANT")
                        .header("X-Request-Id", TRACE_ID)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"APPROVE\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").isEmpty())
                .andReturn();

        verify(reviewService, never()).review(anyLong(), any(), any());
        assertThat(body(result)).doesNotContain(MERCHANT_ID, "APPROVED");
    }

    @Test
    @DisplayName("CRED-10 缺 X-User-Id → 401 + 2001，不调用用例")
    void reviewWithoutUserIdRejectedWith2001() throws Exception {
        mockMvc.perform(post("/cred/merchants/m_9001/review")
                        .header("X-Request-Id", TRACE_ID)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"APPROVE\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(ErrorCode.UNAUTHORIZED));

        verify(reviewService, never()).review(anyLong(), any(), any());
    }

    @Test
    @DisplayName("CRED-10 缺 action → 400 + 1002，不返回审核结果")
    void reviewWithMissingActionMapsTo400() throws Exception {
        when(reviewService.review(eq(9001L), any(), any()))
                .thenThrow(new CredBusinessException(ErrorCode.PARAM_FORMAT, "action 取值非法"));

        MvcResult result = mockMvc.perform(post("/cred/merchants/m_9001/review")
                        .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "9002")
                        .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "REGULATOR")
                        .header("X-Request-Id", TRACE_ID)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_FORMAT))
                .andExpect(jsonPath("$.data").isEmpty())
                .andReturn();

        assertThat(body(result)).doesNotContain(MERCHANT_ID, "APPROVED");
    }

    @Test
    @DisplayName("CRED-10 REJECT 缺 reason → 400 + 1002")
    void reviewRejectWithoutReasonMapsTo400() throws Exception {
        when(reviewService.review(eq(9001L), any(), any()))
                .thenThrow(new CredBusinessException(ErrorCode.PARAM_FORMAT, "reason 必填"));

        mockMvc.perform(post("/cred/merchants/m_9001/review")
                        .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "9002")
                        .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "REGULATOR")
                        .header("X-Request-Id", TRACE_ID)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"REJECT\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_FORMAT));
    }

    @Test
    @DisplayName("CRED-10 merchantId 前缀不匹配（p_）→ 400 + 1002，不调用用例")
    void reviewWithWrongMerchantIdPrefixMapsTo400() throws Exception {
        mockMvc.perform(post("/cred/merchants/p_9001/review")
                        .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "9002")
                        .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "REGULATOR")
                        .header("X-Request-Id", TRACE_ID)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"APPROVE\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_FORMAT));
    }

    @Test
    @DisplayName("CRED-04 一店一档：四块齐备、证照号脱敏、无 legalPerson/licenseNoHash、无 P-20 入口标识")
    void detailAssemblesFourBlocksWithoutSensitiveFields() throws Exception {
        when(archiveQueryService.detail(9001L)).thenReturn(detailResult());

        MvcResult result = mockMvc.perform(merchant(get("/cred/merchants/m_9001")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.archive.license.licenseNo").value("91130100**********"))
                .andExpect(jsonPath("$.data.archive.license.validTo").value("2030-12-31"))
                .andExpect(jsonPath("$.data.priceList.version").value(3))
                .andExpect(jsonPath("$.data.priceList.items[0].price").value("12.50"))
                .andExpect(jsonPath("$.data.commitment.status").value("COMMITTED"))
                .andExpect(jsonPath("$.data.ageGate.restricted").value(true))
                .andReturn();

        String json = body(result);
        // R-03 / design D5：法人姓名、指纹列、明文证件号一律不出现在任何响应中。
        assertThat(json).doesNotContain("legalPerson", "legal_person", "licenseNoHash",
                "91130100MA0XXXXXXX");
        // 口径 P-20：不做本人视图分叉与入口标识。
        assertThat(json).doesNotContain("selfView", "ownerView", "entryMark", "sourceEntry");
    }

    @Test
    @DisplayName("CRED-04 商户不存在 → 404 + 3006，data 为 null")
    void detailMissingMerchantMapsTo404() throws Exception {
        when(archiveQueryService.detail(9001L))
                .thenThrow(new CredBusinessException(ErrorCode.OBJECT_NOT_FOUND, "商户不存在"));

        mockMvc.perform(merchant(get("/cred/merchants/m_9001")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(ErrorCode.OBJECT_NOT_FOUND))
                .andExpect(jsonPath("$.data").isEmpty());
    }

    @Test
    @DisplayName("CRED-05 本人维护成功：回 merchantId + updatedAt")
    void updateProfileReturnsUpdatedAt() throws Exception {
        when(profileUpdateService.update(any(), eq(9001L), any(), any()))
                .thenReturn(new MerchantUpdateResult(MERCHANT_ID, NOW));

        mockMvc.perform(merchant(put("/cred/merchants/m_9001"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scope\":\"新范围\",\"contact\":\"13800000000\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.merchantId").value(MERCHANT_ID))
                .andExpect(jsonPath("$.data.updatedAt").value("2026-01-15T10:30:00"));
    }

    @Test
    @DisplayName("CRED-05 非本人 → 403 + 2002，响应体不含目标对象业务字段")
    void updateProfileByNonOwnerRejectedWith2002() throws Exception {
        when(profileUpdateService.update(any(), eq(9001L), any(), any()))
                .thenThrow(new CredBusinessException(ErrorCode.FORBIDDEN, "仅商户本人可维护档案"));

        MvcResult result = mockMvc.perform(merchant(put("/cred/merchants/m_9001"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scope\":\"新范围\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").isEmpty())
                .andReturn();

        assertThat(body(result)).doesNotContain(MERCHANT_ID, "张*饭馆", "91130100MA0XXXXXXX");
    }

    @Test
    @DisplayName("CRED-06 价目查询：price 为字符串小数（\"12.50\" 而非 12.5/12.5000）且含 history")
    void priceQueryReturnsStringDecimalAndHistory() throws Exception {
        when(priceService.query(9001L)).thenReturn(new PriceListQueryResult(
                List.of(new PriceItemResult("农药(除草剂)", "500ml/瓶", "瓶", "12.50")), 3, NOW,
                List.of(new PriceHistoryItemResult(3, NOW),
                        new PriceHistoryItemResult(2, NOW.minusDays(7)),
                        new PriceHistoryItemResult(1, NOW.minusDays(14)))));

        MvcResult result = mockMvc.perform(merchant(get("/cred/merchants/m_9001/price")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.version").value(3))
                .andExpect(jsonPath("$.data.items[0].price").value("12.50"))
                .andExpect(jsonPath("$.data.history", hasSize(3)))
                .andReturn();

        String json = body(result);
        assertThat(json).contains("\"price\":\"12.50\"");
        assertThat(json).doesNotContain("\"price\":12.5", "12.5000");
    }

    @Test
    @DisplayName("CRED-07 价目维护成功：新版本号 + 价格字符串小数")
    void publishPriceReturnsNewVersion() throws Exception {
        when(priceService.publish(any(), eq(9001L), any(), any())).thenReturn(
                new PriceListResult(List.of(new PriceItemResult("农药(除草剂)", "500ml/瓶", "瓶", "12.50")),
                        4, NOW));

        MvcResult result = mockMvc.perform(merchant(put("/cred/merchants/m_9001/price"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"name\":\"农药(除草剂)\",\"spec\":\"500ml/瓶\","
                                + "\"unit\":\"瓶\",\"price\":12.50}],\"version\":3}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.version").value(4))
                .andExpect(jsonPath("$.data.items[0].price").value("12.50"))
                .andReturn();

        assertThat(body(result)).contains("\"price\":\"12.50\"").doesNotContain("12.5000");
    }

    @Test
    @DisplayName("CRED-07 价目维护：请求 price 为 JSON 字符串小数时按 BigDecimal 解析，响应仍为字符串小数")
    void publishPriceAcceptsStringDecimal() throws Exception {
        when(priceService.publish(any(), eq(9001L), any(), any())).thenReturn(
                new PriceListResult(List.of(new PriceItemResult("农药(除草剂)", "500ml/瓶", "瓶", "12.50")),
                        4, NOW));

        MvcResult result = mockMvc.perform(merchant(put("/cred/merchants/m_9001/price"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"name\":\"农药(除草剂)\",\"spec\":\"500ml/瓶\","
                                + "\"unit\":\"瓶\",\"price\":\"12.50\"}],\"version\":3}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].price").value("12.50"))
                .andReturn();

        ArgumentCaptor<PriceListUpdateRequest> captor = ArgumentCaptor.forClass(PriceListUpdateRequest.class);
        verify(priceService).publish(any(), eq(9001L), captor.capture(), any());
        assertThat(captor.getValue().items().get(0).price()).isEqualByComparingTo(new BigDecimal("12.50"));
        assertThat(body(result)).contains("\"price\":\"12.50\"").doesNotContain("12.5000");
    }

    @Test
    @DisplayName("CRED-07 版本过期 3007 → 422，不返回任何版本数据")
    void publishStaleVersionMapsTo422() throws Exception {
        when(priceService.publish(any(), eq(9001L), any(), any()))
                .thenThrow(new CredBusinessException(ErrorCode.STATUS_NOT_ALLOWED, "版本冲突"));

        MvcResult result = mockMvc.perform(merchant(put("/cred/merchants/m_9001/price"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"name\":\"x\",\"price\":1}],\"version\":2}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(ErrorCode.STATUS_NOT_ALLOWED))
                .andReturn();

        assertThat(body(result)).doesNotContain("items", "\"version\":4");
    }

    @Test
    @DisplayName("CRED-08 承诺标注成功：status 与请求一致")
    void commitmentReturnsStatus() throws Exception {
        when(commitmentService.update(any(), eq(9001L), any(), any()))
                .thenReturn(new CommitmentResult("COMMITTED", NOW));

        mockMvc.perform(merchant(put("/cred/merchants/m_9001/commitment"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"commit\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("COMMITTED"))
                .andExpect(jsonPath("$.data.updatedAt").value("2026-01-15T10:30:00"));
    }

    @Test
    @DisplayName("CRED-09 禁购标记成功：restricted=true")
    void ageGateReturnsRestricted() throws Exception {
        when(ageGateService.update(any(), eq(9001L), any(), any()))
                .thenReturn(new AgeGateResult(true, NOW));

        mockMvc.perform(merchant(put("/cred/merchants/m_9001/age-gate"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"restricted\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.restricted").value(true));
    }

    @Test
    @DisplayName("缺 X-User-Id → 401 + 2001（身份过滤器统一拦截，统一信封）")
    void missingUserIdRejectedWith2001() throws Exception {
        mockMvc.perform(get("/cred/merchants/m_9001").header("X-Request-Id", TRACE_ID))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(ErrorCode.UNAUTHORIZED))
                .andExpect(jsonPath("$.data").isEmpty());
    }

    @Test
    @DisplayName("未知角色 → 403 + 2002（身份过滤器统一拦截）")
    void unknownRoleRejectedWith2002() throws Exception {
        mockMvc.perform(get("/cred/merchants/m_9001")
                        .header(TrustedHeaderAuthFilter.USER_ID_HEADER, "1001")
                        .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, "NOBODY"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN));
    }
}
