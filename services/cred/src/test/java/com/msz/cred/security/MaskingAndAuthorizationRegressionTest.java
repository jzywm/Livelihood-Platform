package com.msz.cred.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.cred.application.merchant.MerchantAgeGateService;
import com.msz.cred.application.merchant.MerchantArchiveQueryService;
import com.msz.cred.application.merchant.MerchantAuditService;
import com.msz.cred.application.merchant.MerchantCommitmentService;
import com.msz.cred.application.merchant.MerchantDirectoryService;
import com.msz.cred.application.merchant.MerchantOcrPrecheck;
import com.msz.cred.application.merchant.MerchantOnboardService;
import com.msz.cred.application.merchant.MerchantPriceService;
import com.msz.cred.application.merchant.MerchantProfileUpdateService;
import com.msz.cred.application.merchant.MerchantReviewService;
import com.msz.cred.application.person.PersonArchiveService;
import com.msz.cred.application.person.PersonOnboardService;
import com.msz.cred.application.port.EmpPort;
import com.msz.cred.application.score.ScoreMineService;
import com.msz.cred.application.score.ScoreQueryService;
import com.msz.cred.controller.GlobalExceptionHandler;
import com.msz.cred.controller.MerchantController;
import com.msz.cred.controller.PersonController;
import com.msz.cred.controller.ScoreController;
import com.msz.cred.domain.service.ScoreDimPolicy;
import com.msz.cred.infrastructure.auth.TrustedHeaderAuthFilter;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Commitment;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.pojo.entity.Person;
import com.msz.cred.pojo.entity.PriceList;
import com.msz.cred.repository.CertificateDao;
import com.msz.cred.repository.CommitmentDao;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.MerchantArchiveDao;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PersonDao;
import com.msz.cred.repository.PriceListDao;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 7.3 脱敏与越权回归测试（R-03 / design D5、D6、D14）。
 *
 * <p><b>覆盖范围（三处响应 + 三处越权）</b></p>
 * <ol>
 *   <li>{@code GET /cred/merchants/{merchantId}} 一店一档：{@code license.licenseNo} 为脱敏形态（含
 *       {@code *}），响应体<b>不含</b>明文 {@code licenseNo}（种子值原文）、不含
 *       {@code license_no_hash}/{@code licenseNoHash}、不含 {@code legal_person}/{@code legalPerson}
 *       明文。</li>
 *   <li>{@code GET /cred/persons/{personId}} 人员档案（本人）：{@code name} 为 {@code 李*华} 形态、响应
 *       <b>不含</b> {@code id_no}/{@code idNo}、不含明文身份证号与明文姓名。</li>
 *   <li>{@code GET /cred/scores/{subjectId}} 信用分：响应不含 {@code license_no}/{@code id_no}/
 *       {@code legal_person}/{@code license_no_hash} 任一敏感键（snake/camel 两种拼写）与明文值。</li>
 *   <li>越权三条：非本人维护商户档案、非本人且非监管读人员档案、非监管读核验列表——均断言
 *       <b>HTTP 403 + 信封 {@code code=2002}</b>，且响应体不含目标对象的任何业务字段。</li>
 * </ol>
 *
 * <p><b>装配口径（沿用既有测试，不另造一套）</b>：与 {@code MerchantControllerTest} /
 * {@code PersonControllerTest} 一致，用 {@code MockMvcBuilders.standaloneSetup} + 真实
 * {@link GlobalExceptionHandler} + 真实 {@link TrustedHeaderAuthFilter} + 真实 Jackson 转换器；三个
 * Controller 挂在同一个 MockMvc 上。与既有用例的差别只有一处——<b>应用服务用真实实现</b>（而不是
 * Mockito 替身），这样脱敏发生在被测代码路径上：把 {@code MaskingPolicy} 的调用去掉，本类立刻变红
 * （反向自证，实验记录见 {@code .tmp/fanout/implement-cred-service/G14.log}）。DAO 一律替身，不连
 * 真实 MySQL / Redis（spec「测试不得依赖真实 MySQL / Redis 才能通过」）。</p>
 *
 * <p><b>为什么断言里带「正样本」</b>：只断言「不含敏感字段」在接口整体失败时会假通过，故每条脱敏用例
 * 都先断言 HTTP 200 + 契约字段的具体值与形态（{@code 91130100**********} / {@code 李*华}），再断言
 * 敏感键与明文值缺席。</p>
 */
class MaskingAndAuthorizationRegressionTest {

    // ---------- 种子值：明文一律用「原文」断言缺席（不只断言字段名） ----------

    /** 营业执照号明文（设计种子值，18 位）。 */
    private static final String PLAIN_LICENSE_NO = "91130100MA0XXXXXXX";
    /** 营业执照号脱敏形态（MaskingPolicy：保留前 8 位 + 10 个 *）。 */
    private static final String MASKED_LICENSE_NO = "91130100**********";
    /** 法定代表人姓名明文（L1）。 */
    private static final String PLAIN_LEGAL_PERSON = "张伟华";
    /** 营业执照 HMAC 指纹列值（license_no_hash，永不出现在响应）。 */
    private static final String LICENSE_NO_HASH = "f".repeat(64);
    /** 一店一档公示名称（脱敏后）。 */
    private static final String ARCHIVE_NAME = "张*饭馆";
    /** 人员姓名明文（L1）。 */
    private static final String PLAIN_PERSON_NAME = "李伟华";
    /** 人员姓名脱敏形态（MaskingPolicy：李*华）。 */
    private static final String MASKED_PERSON_NAME = "李*华";
    /** 身份证号明文（L1）。 */
    private static final String PLAIN_ID_NO = "110101199001011234";

    private static final long MERCHANT_ID = 9001L;
    private static final String MERCHANT_NO = "m_9001";
    /** 目标商户的 account_id：与下文的越权调用方账户不同。 */
    private static final long MERCHANT_OWNER_ACCOUNT_ID = 5001L;
    /** 越权调用方账户（非本人）。 */
    private static final String OUTSIDER_ACCOUNT_ID = "1001";

    private static final long PERSON_ID = 7001L;
    private static final String PERSON_NO = "p_7001";
    private static final long PERSON_OWNER_ACCOUNT_ID = 42L;

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 11, 20, 10, 30, 0);
    private static final String TRACE_ID = "trace-7.3-regression";

    private MerchantDao merchantDao;
    private MerchantArchiveDao merchantArchiveDao;
    private PriceListDao priceListDao;
    private CommitmentDao commitmentDao;
    private CertificateDao certificateDao;
    private CreditScoreDao creditScoreDao;
    private PersonDao personDao;
    private EmpPort empPort;
    private MerchantAuditService auditService;
    private MerchantOcrPrecheck ocrPrecheck;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        merchantDao = mock(MerchantDao.class);
        merchantArchiveDao = mock(MerchantArchiveDao.class);
        priceListDao = mock(PriceListDao.class);
        commitmentDao = mock(CommitmentDao.class);
        certificateDao = mock(CertificateDao.class);
        creditScoreDao = mock(CreditScoreDao.class);
        personDao = mock(PersonDao.class);
        empPort = mock(EmpPort.class);
        auditService = mock(MerchantAuditService.class);
        ocrPrecheck = mock(MerchantOcrPrecheck.class);

        MerchantController merchantController = new MerchantController(
                mock(MerchantOnboardService.class),
                mock(MerchantDirectoryService.class),
                auditService,
                new MerchantArchiveQueryService(merchantDao, merchantArchiveDao, priceListDao, commitmentDao),
                new MerchantProfileUpdateService(merchantDao, merchantArchiveDao, certificateDao, ocrPrecheck),
                mock(MerchantPriceService.class),
                mock(MerchantCommitmentService.class),
                mock(MerchantAgeGateService.class),
                mock(MerchantReviewService.class));
        PersonController personController = new PersonController(
                mock(PersonOnboardService.class),
                new PersonArchiveService(personDao, certificateDao, creditScoreDao, empPort));
        ScoreController scoreController = new ScoreController(
                new ScoreQueryService(creditScoreDao),
                new ScoreMineService(creditScoreDao, merchantDao, personDao));

        ObjectMapper mapper = Jackson2ObjectMapperBuilder.json()
                .featuresToDisable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
                .build();
        mockMvc = MockMvcBuilders
                .standaloneSetup(merchantController, personController, scoreController)
                .setControllerAdvice(new GlobalExceptionHandler())
                .setMessageConverters(new MappingJackson2HttpMessageConverter(mapper))
                .addFilters(new TrustedHeaderAuthFilter())
                .build();
    }

    // ==================== 1. 一店一档：脱敏 + 不泄漏 ====================

    @Test
    @DisplayName("GET /cred/merchants/{id}：licenseNo 脱敏，响应无明文 licenseNo / license_no_hash / legal_person")
    void merchantDetailExposesMaskedLicenseOnly() throws Exception {
        givenMerchantDetail(licenseJson(MASKED_LICENSE_NO, "2030-12-31"));

        MvcResult result = mockMvc.perform(authenticated(get("/cred/merchants/" + MERCHANT_NO),
                        OUTSIDER_ACCOUNT_ID, "CONSUMER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.archive.merchantId").value(MERCHANT_NO))
                .andExpect(jsonPath("$.data.archive.license.licenseNo").value(MASKED_LICENSE_NO))
                .andExpect(jsonPath("$.data.archive.license.validTo").value("2030-12-31"))
                .andReturn();

        String json = body(result);
        // 正样本：证照号是脱敏形态（含 *，且不等于明文）。
        assertThat(json).contains("\"licenseNo\":\"" + MASKED_LICENSE_NO + "\"");
        assertThat(MASKED_LICENSE_NO).contains("*").isNotEqualTo(PLAIN_LICENSE_NO);
        // 门槛一：明文证件号（种子值原文）不出现。
        assertThat(json).doesNotContain(PLAIN_LICENSE_NO);
        // 门槛二：指纹列（snake + camel 两种拼写）不出现，其值也不出现。
        assertThat(json).doesNotContain("license_no_hash", "licenseNoHash", LICENSE_NO_HASH);
        // 门槛三：法人姓名（字段名与明文）不出现。
        assertThat(json).doesNotContain("legal_person", "legalPerson", PLAIN_LEGAL_PERSON);
        // 附带：身份证号字段同样不属于一店一档。
        assertThat(json).doesNotContain("id_no", "idNo");
    }

    @Test
    @DisplayName("GET /cred/merchants/{id}：快照缺 license_json 时回落脱敏，仍不出现明文 licenseNo")
    void merchantDetailFallsBackToMaskingWhenSnapshotMissing() throws Exception {
        // 快照未落（license_json 为 null）→ 应用层必须对 merchant.license_no 现场脱敏，而不是原样输出。
        givenMerchantDetail(null);

        MvcResult result = mockMvc.perform(authenticated(get("/cred/merchants/" + MERCHANT_NO),
                        OUTSIDER_ACCOUNT_ID, "CONSUMER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.archive.license.licenseNo").value(MASKED_LICENSE_NO))
                .andReturn();

        String json = body(result);
        assertThat(json).doesNotContain(PLAIN_LICENSE_NO);
        assertThat(json).doesNotContain("license_no_hash", "licenseNoHash", LICENSE_NO_HASH);
        assertThat(json).doesNotContain("legal_person", "legalPerson", PLAIN_LEGAL_PERSON);
    }

    // ==================== 2. 人员档案：姓名脱敏 + 无身份证号 ====================

    @Test
    @DisplayName("GET /cred/persons/{id}：本人读取 name 为 李*华、无 id_no/idNo、无明文身份证号与姓名")
    void selfPersonDetailMasksNameAndDropsIdNo() throws Exception {
        givenPersonArchive();
        when(empPort.employmentHistory(PERSON_NO)).thenReturn(List.of());

        MvcResult result = mockMvc.perform(authenticated(get("/cred/persons/" + PERSON_NO),
                        Long.toString(PERSON_OWNER_ACCOUNT_ID), "WORKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.personId").value(PERSON_NO))
                .andExpect(jsonPath("$.data.name").value(MASKED_PERSON_NAME))
                .andExpect(jsonPath("$.data.occupation").value("厨师"))
                .andReturn();

        String json = body(result);
        // 正样本：姓名是脱敏形态（保留首尾、中间打星）。
        assertThat(json).contains("\"name\":\"" + MASKED_PERSON_NAME + "\"");
        assertThat(MASKED_PERSON_NAME).contains("*").isNotEqualTo(PLAIN_PERSON_NAME);
        // 门槛一：身份证号字段（snake + camel）不出现，明文值也不出现。
        assertThat(json).doesNotContain("id_no", "idNo");
        assertThat(json).doesNotContain(PLAIN_ID_NO);
        // 门槛二：明文姓名不出现。
        assertThat(json).doesNotContain(PLAIN_PERSON_NAME);
        // 附带：信用分以外的敏感键同样不应出现。
        assertThat(json).doesNotContain("license_no", "licenseNo", "licenseNoHash", "legalPerson");
    }

    // ==================== 3. 信用分：无敏感键、无明文值 ====================

    @Test
    @DisplayName("GET /cred/scores/{subjectId}：响应不含 license_no/id_no/legal_person/license_no_hash 任一敏感键与明文值")
    void creditScoreResponseHasNoSensitiveKeysOrPlainValues() throws Exception {
        when(creditScoreDao.select("MERCHANT", 1L)).thenReturn(scoreRow("MERCHANT", 1L, "90"));

        MvcResult result = mockMvc.perform(authenticated(get("/cred/scores/m_1"),
                        OUTSIDER_ACCOUNT_ID, "CONSUMER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                // 正样本：确实是信用分响应（否则「不含敏感键」会假通过）。
                .andExpect(jsonPath("$.data.subjectId").value("m_1"))
                .andExpect(jsonPath("$.data.subjectType").value("MERCHANT"))
                .andExpect(jsonPath("$.data.dims").isArray())
                .andExpect(jsonPath("$.data.score").isNumber())
                .andReturn();

        String json = body(result);
        // 敏感键：snake_case 与 camelCase 两种拼写都必须缺席。
        assertThat(json).doesNotContain("license_no", "licenseNo", "license_no_hash", "licenseNoHash");
        assertThat(json).doesNotContain("id_no", "idNo", "legal_person", "legalPerson");
        // 敏感值：三处种子的明文原文都必须缺席。
        assertThat(json).doesNotContain(PLAIN_LICENSE_NO, PLAIN_LEGAL_PERSON, PLAIN_PERSON_NAME, PLAIN_ID_NO);
    }

    // ==================== 4. 越权：2002 + 不返回目标对象任何业务字段 ====================

    @Test
    @DisplayName("PUT /cred/merchants/{id}：非本人 → 403 + 2002，响应体无目标商户任何业务字段")
    void nonOwnerMerchantUpdateRejectedWith2002() throws Exception {
        when(merchantDao.selectById(MERCHANT_ID)).thenReturn(merchant());

        MvcResult result = mockMvc.perform(authenticated(put("/cred/merchants/" + MERCHANT_NO)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"scope\":\"新经营范围\"}"),
                        OUTSIDER_ACCOUNT_ID, "MERCHANT"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").isEmpty())
                .andReturn();

        assertNoMerchantBusinessFields(body(result));
        // 越权不得触达写库路径。
        verify(merchantDao, never()).updateProfile(any(), any(), any());
    }

    @Test
    @DisplayName("GET /cred/persons/{id}：非本人且非监管 → 403 + 2002，响应体无该人员任何业务字段")
    void nonSelfNonRegulatorPersonReadRejectedWith2002() throws Exception {
        givenPersonArchive();

        MvcResult result = mockMvc.perform(authenticated(get("/cred/persons/" + PERSON_NO),
                        "999", "MERCHANT"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").isEmpty())
                .andReturn();

        String json = body(result);
        assertThat(json).doesNotContain("\"personId\"", "\"occupation\"", "\"healthCert\"",
                "\"skillCerts\"", "\"employmentHistory\"", "\"creditScore\"");
        assertThat(json).doesNotContain(PERSON_NO, MASKED_PERSON_NAME, PLAIN_PERSON_NAME, "厨师", PLAIN_ID_NO);
        // 越权在读取证照/履历/信用分之前就抛出：这些依赖一次都不该被调用。
        verifyNoInteractions(certificateDao, empPort);
    }

    @Test
    @DisplayName("GET /cred/merchants/audit：非监管角色 → 403 + 2002，不返回任何商户行")
    void nonRegulatorAuditListRejectedWith2002() throws Exception {
        MvcResult result = mockMvc.perform(authenticated(get("/cred/merchants/audit"),
                        OUTSIDER_ACCOUNT_ID, "MERCHANT"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").isEmpty())
                .andReturn();

        String json = body(result);
        assertThat(json).doesNotContain("\"list\"", "\"total\"", "\"merchantId\"", "\"anomalyTags\"",
                "\"certStatus\"", "\"industry\"", "\"creditScore\"");
        assertThat(json).doesNotContain(MERCHANT_NO, ARCHIVE_NAME, "证照临期");
        // 非监管不该进入应用层：一次都不该被调用。
        verifyNoInteractions(auditService);
    }

    // ==================== 夹具 ====================

    /** 一店一档数据：merchant 行带明文 L1/L2（模拟读库解密后），archive 行按给定 license_json。 */
    private void givenMerchantDetail(String licenseJson) {
        when(merchantDao.selectById(MERCHANT_ID)).thenReturn(merchant());
        when(merchantArchiveDao.selectById(MERCHANT_ID)).thenReturn(archive(licenseJson));

        PriceList latest = new PriceList();
        latest.setMerchantId(MERCHANT_ID);
        latest.setVersion(3);
        latest.setItems("[{\"name\":\"农药(除草剂)\",\"spec\":\"500ml/瓶\",\"unit\":\"瓶\","
                + "\"price\":\"12.50\"}]");
        latest.setUpdatedAt(NOW);
        when(priceListDao.selectLatest(MERCHANT_ID)).thenReturn(latest);

        Commitment commitment = new Commitment();
        commitment.setMerchantId(MERCHANT_ID);
        commitment.setStatus("COMMITTED");
        commitment.setUpdatedAt(NOW);
        when(commitmentDao.selectByMerchantId(MERCHANT_ID)).thenReturn(commitment);
    }

    /** 人员档案数据：person 行带明文姓名与身份证号，证照/信用分各有 1 行。 */
    private void givenPersonArchive() {
        Person person = new Person();
        person.setPersonId(PERSON_ID);
        person.setAccountId(PERSON_OWNER_ACCOUNT_ID);
        person.setName(PLAIN_PERSON_NAME);
        person.setIdNo(PLAIN_ID_NO);
        person.setOccupation("厨师");
        person.setAuditStatus("PENDING");
        when(personDao.selectById(PERSON_ID)).thenReturn(person);

        Certificate health = new Certificate();
        health.setCertificateId(1L);
        health.setSubjectType("PERSON");
        health.setSubjectId(PERSON_ID);
        health.setCertType("HEALTH_CERT");
        health.setAuditStatus("APPROVED");
        health.setCertStatus("VALID");
        health.setValidTo(LocalDate.of(2027, 1, 31));
        Certificate skill = new Certificate();
        skill.setCertificateId(2L);
        skill.setSubjectType("PERSON");
        skill.setSubjectId(PERSON_ID);
        skill.setCertType("SKILL_CERT");
        skill.setCertName("中式烹调师（中级）");
        skill.setAuditStatus("PENDING");
        skill.setCertStatus("VALID");
        when(certificateDao.selectBySubject("PERSON", PERSON_ID)).thenReturn(List.of(health, skill));

        when(creditScoreDao.select("PERSON", PERSON_ID)).thenReturn(scoreRow("PERSON", PERSON_ID, "88"));
    }

    /** 商户行：L2 证件号与 L1 法人姓名都是明文（读库解密后的形态），指纹列有值。 */
    private static Merchant merchant() {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(MERCHANT_ID);
        merchant.setAccountId(MERCHANT_OWNER_ACCOUNT_ID);
        merchant.setName(PLAIN_LEGAL_PERSON);
        merchant.setCategory("餐饮");
        merchant.setLicenseNo(PLAIN_LICENSE_NO);
        merchant.setLicenseNoHash(LICENSE_NO_HASH);
        merchant.setLegalPerson(PLAIN_LEGAL_PERSON);
        merchant.setScope("餐饮服务");
        merchant.setContact("13800000000");
        merchant.setAuditStatus("APPROVED");
        merchant.setAgeGateRestricted(true);
        merchant.setAgeGateUpdatedAt(NOW);
        merchant.setUpdatedAt(NOW);
        return merchant;
    }

    private static MerchantArchive archive(String licenseJson) {
        MerchantArchive archive = new MerchantArchive();
        archive.setMerchantId(MERCHANT_ID);
        archive.setName(ARCHIVE_NAME);
        archive.setCategory("餐饮");
        archive.setLicenseJson(licenseJson);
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

    /** {@code merchant_archive.license_json} 的 JSON 文本（本类的包不能调 {@code MerchantJson}）。 */
    private static String licenseJson(String licenseNo, String validTo) {
        return "{\"licenseNo\":\"" + licenseNo + "\",\"validTo\":\"" + validTo + "\"}";
    }

    private static CreditScore scoreRow(String subjectType, long subjectId, String score) {
        CreditScore row = new CreditScore();
        row.setSubjectType(subjectType);
        row.setSubjectId(subjectId);
        row.setScore(new BigDecimal(score));
        row.setDims(ScoreDimPolicy.defaultDimsJson(new BigDecimal(score)));
        row.setDeductions("[]");
        row.setVersion(1);
        row.setUpdatedSource("TICKET");
        row.setUpdatedAt(NOW);
        return row;
    }

    private static MockHttpServletRequestBuilder authenticated(MockHttpServletRequestBuilder builder,
                                                               String accountId, String role) {
        return builder
                .header(TrustedHeaderAuthFilter.USER_ID_HEADER, accountId)
                .header(TrustedHeaderAuthFilter.USER_ROLE_HEADER, role)
                .header(TraceId.HEADER_NAME, TRACE_ID);
    }

    private static String body(MvcResult result) throws Exception {
        return result.getResponse().getContentAsString(StandardCharsets.UTF_8);
    }

    /** 越权响应不得出现目标商户的任何业务字段（字段名 + 值双重断言）。 */
    private static void assertNoMerchantBusinessFields(String json) {
        assertThat(json).doesNotContain("\"merchantId\"", "\"archive\"", "\"license\"",
                "\"priceList\"", "\"commitment\"", "\"ageGate\"", "\"updatedAt\"",
                "\"licenseNo\"", "\"legalPerson\"", "\"licenseNoHash\"",
                "\"punishments\"", "\"inspections\"", "\"anomalyTags\"");
        assertThat(json).doesNotContain(MERCHANT_NO, ARCHIVE_NAME, PLAIN_LICENSE_NO,
                PLAIN_LEGAL_PERSON, MASKED_LICENSE_NO, LICENSE_NO_HASH, "2030-12-31");
    }
}
