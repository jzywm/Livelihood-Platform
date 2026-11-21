package com.msz.cred.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.msz.common.web.TraceId;
import com.msz.cred.application.person.PersonArchiveService;
import com.msz.cred.application.person.PersonOnboardService;
import com.msz.cred.application.port.AccPort;
import com.msz.cred.application.port.AicorePort;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.application.port.EmpPort;
import com.msz.cred.controller.support.CredRequests;
import com.msz.cred.domain.model.Role;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.pojo.entity.Person;
import com.msz.cred.pojo.vo.PersonDetailView;
import com.msz.cred.repository.CertificateDao;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.PersonDao;
import com.msz.common.idgen.IdGenerator;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * {@link PersonController} 接入层单测（MockMvc standalone）：CRED-10 建档返回 {@code p_} 前缀 + PENDING、
 * 3001/3010/1001 错误码；CRED-11 本人/监管/他人三条授权路径与 3006；响应脱敏（无 {@code id_no}、
 * 无明文姓名）与 {@code employmentHistory: []}。
 */
class PersonControllerTest {

    private static final String TRACE_ID = "trace-abc.1";
    private static final long PERSON_ID = 7001L;
    private static final long OWNER_ACCOUNT_ID = 42L;

    private PersonDao personDao;
    private CertificateDao certificateDao;
    private CreditScoreDao creditScoreDao;
    private EmpPort empPort;
    private AccPort accPort;
    private AicorePort aicorePort;
    private IdGenerator idGenerator;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        personDao = mock(PersonDao.class);
        certificateDao = mock(CertificateDao.class);
        creditScoreDao = mock(CreditScoreDao.class);
        empPort = mock(EmpPort.class);
        accPort = mock(AccPort.class);
        aicorePort = mock(AicorePort.class);
        idGenerator = mock(IdGenerator.class);

        PersonOnboardService onboardService =
                new PersonOnboardService(personDao, accPort, aicorePort, idGenerator);
        PersonArchiveService archiveService =
                new PersonArchiveService(personDao, certificateDao, creditScoreDao, empPort);
        ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());
        mockMvc = MockMvcBuilders
                .standaloneSetup(new PersonController(onboardService, archiveService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .setMessageConverters(new MappingJackson2HttpMessageConverter(objectMapper))
                .build();
    }

    @Test
    @DisplayName("POST /cred/persons：返回 p_ 前缀 + PENDING，枚举与 p_ 前缀不依赖 controller 层 domain 类型")
    void onboardReturnsPrefixedPersonIdAndPending() throws Exception {
        when(accPort.realnameProfile("42")).thenReturn(verifiedAdult());
        when(idGenerator.nextId()).thenReturn(PERSON_ID);
        when(aicorePort.submitOcr(anyString(), anyString())).thenReturn("stub-ocr-task");

        mockMvc.perform(post("/cred/persons")
                        .requestAttr(CredRequests.ATTR_AUTH_CONTEXT, auth("42", Role.WORKER))
                        .header(TraceId.HEADER_NAME, TRACE_ID)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"occupation\":\"厨师\",\"healthCertKeys\":[\"health/a.jpg\"],"
                                + "\"skillCertKeys\":[\"skill/a.jpg\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.personId").value("p_7001"))
                .andExpect(jsonPath("$.data.auditStatus").value("PENDING"))
                .andExpect(jsonPath("$.traceId").value(TRACE_ID));
    }

    @Test
    @DisplayName("POST /cred/persons：实名未完成 → HTTP 422 + 3001，不落库")
    void onboardIncompleteRealnameIs3001() throws Exception {
        when(accPort.realnameProfile("42")).thenReturn(new AccPort.RealnameProfile(
                AccPort.RealnameState.INCOMPLETE, LocalDate.of(1990, 1, 1), "李伟华", "110101199001011234"));

        mockMvc.perform(post("/cred/persons")
                        .requestAttr(CredRequests.ATTR_AUTH_CONTEXT, auth("42", Role.WORKER))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"occupation\":\"厨师\",\"healthCertKeys\":[\"health/a.jpg\"]}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3001));

        verifyNoInteractions(personDao);
    }

    @Test
    @DisplayName("POST /cred/persons：年龄 <16 → HTTP 422 + 3010，不落库")
    void onboardMinorIs3010() throws Exception {
        when(accPort.realnameProfile("42")).thenReturn(new AccPort.RealnameProfile(
                AccPort.RealnameState.VERIFIED, LocalDate.now().minusYears(15),
                "李伟华", "110101199001011234"));

        mockMvc.perform(post("/cred/persons")
                        .requestAttr(CredRequests.ATTR_AUTH_CONTEXT, auth("42", Role.WORKER))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"occupation\":\"厨师\",\"healthCertKeys\":[\"health/a.jpg\"]}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3010));

        verifyNoInteractions(personDao);
    }

    @Test
    @DisplayName("POST /cred/persons：缺职业 → HTTP 400 + 1001")
    void onboardMissingOccupationIs1001() throws Exception {
        mockMvc.perform(post("/cred/persons")
                        .requestAttr(CredRequests.ATTR_AUTH_CONTEXT, auth("42", Role.WORKER))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"healthCertKeys\":[\"health/a.jpg\"]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));

        verifyNoInteractions(accPort, personDao);
    }

    @Test
    @DisplayName("GET /cred/persons/{id}：本人可读，name 为脱敏形态、无 id_no、employmentHistory 为 []")
    void selfDetailIsMaskedWithoutIdNo() throws Exception {
        givenArchivedPerson();
        when(empPort.employmentHistory(anyString())).thenReturn(List.of());

        MvcResult result = mockMvc.perform(get("/cred/persons/p_7001")
                        .requestAttr(CredRequests.ATTR_AUTH_CONTEXT, auth("42", Role.WORKER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.personId").value("p_7001"))
                .andExpect(jsonPath("$.data.name").value("李*华"))
                .andExpect(jsonPath("$.data.occupation").value("厨师"))
                .andExpect(jsonPath("$.data.employmentHistory").isArray())
                .andExpect(jsonPath("$.data.employmentHistory").isEmpty())
                .andReturn();

        String body = result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(body).contains("\"employmentHistory\":[]");
        assertThat(body).doesNotContain("\"id_no\"").doesNotContain("\"idNo\"");
        assertThat(body).doesNotContain("110101199001011234").doesNotContain("李伟华");
        assertThat(Arrays.stream(PersonDetailView.class.getRecordComponents())
                .map(component -> component.getName()))
                .doesNotContain("idNo", "id_no");
    }

    @Test
    @DisplayName("GET /cred/persons/{id}：REGULATOR 可读他人档案")
    void regulatorReadsOtherPerson() throws Exception {
        givenArchivedPerson();

        mockMvc.perform(get("/cred/persons/p_7001")
                        .requestAttr(CredRequests.ATTR_AUTH_CONTEXT, auth("999", Role.REGULATOR)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("李*华"));
    }

    @Test
    @DisplayName("GET /cred/persons/{id}：他人（非本人非监管）→ HTTP 403 + 2002，响应不含任何业务字段")
    void otherPersonIs2002() throws Exception {
        givenArchivedPerson();

        MvcResult result = mockMvc.perform(get("/cred/persons/p_7001")
                        .requestAttr(CredRequests.ATTR_AUTH_CONTEXT, auth("999", Role.MERCHANT)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(2002))
                .andReturn();

        assertThat(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .doesNotContain("李*华").doesNotContain("厨师").doesNotContain("p_7001");
    }

    @Test
    @DisplayName("GET /cred/persons/{id}：档案不存在 → HTTP 404 + 3006")
    void unknownPersonIs3006() throws Exception {
        when(personDao.selectById(PERSON_ID)).thenReturn(null);

        mockMvc.perform(get("/cred/persons/p_7001")
                        .requestAttr(CredRequests.ATTR_AUTH_CONTEXT, auth("42", Role.WORKER)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(3006));
    }

    private void givenArchivedPerson() {
        Person person = new Person();
        person.setPersonId(PERSON_ID);
        person.setAccountId(OWNER_ACCOUNT_ID);
        person.setName("李伟华");
        person.setIdNo("110101199001011234");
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
        when(certificateDao.selectBySubject(anyString(), anyLong())).thenReturn(List.of(health, skill));

        CreditScore score = new CreditScore();
        score.setSubjectType("PERSON");
        score.setSubjectId(PERSON_ID);
        score.setScore(new BigDecimal("88.00"));
        when(creditScoreDao.select(anyString(), anyLong())).thenReturn(score);
    }

    private static AuthContext auth(String accountId, Role role) {
        return new AuthContext(accountId, role, false, "jti-" + accountId);
    }

    private static AccPort.RealnameProfile verifiedAdult() {
        return new AccPort.RealnameProfile(AccPort.RealnameState.VERIFIED,
                LocalDate.of(1990, 1, 1), "李伟华", "110101199001011234");
    }
}