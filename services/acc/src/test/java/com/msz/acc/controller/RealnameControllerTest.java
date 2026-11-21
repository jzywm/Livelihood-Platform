package com.msz.acc.controller;

import com.msz.acc.pojo.bo.CallbackResult;
import com.msz.acc.application.port.RealnameChannelPort;
import com.msz.acc.application.port.SignatureVerifier;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.pojo.entity.RealnameRecord;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.RealnameRecordMapper;
import com.msz.common.idgen.IdGenerator;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * RealnameController 分支补齐测试（5.1 契约的补充面）：register/status/nfc/callback 的
 * 参数缺失 1001、枚举非法 1003、对象不存在 3006、未实名 3001、幂等命中 acc_ 前缀与脱敏出口。
 * 流程（final 类）以真实 bean 运行，仅 @MockBean 叶子依赖（mapper/端口/idgen/验签器）。
 */
@SpringBootTest
@AutoConfigureMockMvc
class RealnameControllerTest {

    private static final String TOKEN = "Bearer " + TestJwt.token("1001", "CONSUMER", true);

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private RealnameRecordMapper realnameRecordMapper;

    @MockBean
    private AccountMapper accountMapper;

    @MockBean
    private RealnameChannelPort realnameChannelPort;

    @MockBean
    private SignatureVerifier signatureVerifier;

    @MockBean
    private IdGenerator idGenerator;

    @Test
    @DisplayName("register：mobile 缺失 → 1001")
    void ut_registerMissingMobileRejected() throws Exception {
        mockMvc.perform(post("/acc/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"CONSUMER\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));
    }

    @Test
    @DisplayName("register：role 缺失 → 1001")
    void ut_registerMissingRoleRejected() throws Exception {
        mockMvc.perform(post("/acc/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mobile\":\"13800138000\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));
    }

    @Test
    @DisplayName("register：role 枚举非法 → 1003")
    void ut_registerInvalidRoleRejected() throws Exception {
        mockMvc.perform(post("/acc/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mobile\":\"13800138000\",\"role\":\"HACKER\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1003));
    }

    @Test
    @DisplayName("register：首次发起返回 bizId/authorizeUrl/REALNAMING（accountId 为空）")
    void ut_registerFirstTimeReturnsBizId() throws Exception {
        when(accountMapper.selectByMobileHash(anyString())).thenReturn(null);
        when(idGenerator.nextId()).thenReturn(1L);
        when(realnameChannelPort.requestAuthorization(eq("rz_1"), eq("13800138000"), eq("CONSUMER")))
                .thenReturn("https://open.weixin.qq.com/a");

        mockMvc.perform(post("/acc/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mobile\":\"13800138000\",\"role\":\"CONSUMER\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.bizId").value("rz_1"))
                .andExpect(jsonPath("$.data.realNameStatus").value("REALNAMING"))
                .andExpect(jsonPath("$.data.accountId").doesNotExist());
    }

    @Test
    @DisplayName("register：未知 captchaToken → 1003（一次性凭证校验透传）")
    void ut_registerUnknownCaptchaTokenRejected() throws Exception {
        when(accountMapper.selectByMobileHash(anyString())).thenReturn(null);
        mockMvc.perform(post("/acc/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mobile\":\"13800138000\",\"role\":\"CONSUMER\",\"captchaToken\":\"ct_unknown\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1003));
    }

    @Test
    @DisplayName("status：业务单不存在 → 3006/404")
    void ut_statusUnknownBizIdRejected() throws Exception {
        when(realnameRecordMapper.selectByBizId("rz_x")).thenReturn(null);
        mockMvc.perform(get("/acc/realname/status").param("bizId", "rz_x"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(3006));
    }

    @Test
    @DisplayName("status：已实名返回 acc_ 前缀与脱敏姓名/证件号")
    void ut_statusReturnsMaskedRealname() throws Exception {
        RealnameRecord record = new RealnameRecord();
        record.setBizId("rz_1");
        record.setStatus("REALNAMED");
        record.setAccountId(777L);
        record.setChannel("WECHAT");
        record.setOpenId("openid-1");
        record.setName("张三丰");
        record.setIdNo("130123199001011234");
        record.setCreatedAt(Instant.parse("2026-01-01T00:00:00Z"));
        when(realnameRecordMapper.selectByBizId("rz_1")).thenReturn(record);

        mockMvc.perform(get("/acc/realname/status").param("bizId", "rz_1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.accountId").value("acc_777"))
                .andExpect(jsonPath("$.data.realName").value("张*丰"))
                .andExpect(jsonPath("$.data.idNo").value("1301**********1234"));
    }

    @Test
    @DisplayName("nfc：idCard 缺失 → 1001")
    void ut_nfcMissingIdCardRejected() throws Exception {
        mockMvc.perform(post("/acc/realname/nfc").with(TestIdentity.consumer())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"faceToken\":\"ft_1\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));
    }

    @Test
    @DisplayName("nfc：账户不存在 → 3006/404")
    void ut_nfcAccountNotFoundRejected() throws Exception {
        when(accountMapper.selectById(1001L)).thenReturn(null);
        mockMvc.perform(post("/acc/realname/nfc").with(TestIdentity.consumer())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"idCard\":\"110101199001011234\",\"faceToken\":\"ft_1\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(3006));
    }

    @Test
    @DisplayName("nfc：未完成基础实名 → 3001/422")
    void ut_nfcNotRealnamedRejected() throws Exception {
        AccountEntity account = new AccountEntity();
        account.setAccountId(1001L);
        account.setRealNameStatus("UNREALNAMED");
        when(accountMapper.selectById(1001L)).thenReturn(account);
        mockMvc.perform(post("/acc/realname/nfc").with(TestIdentity.consumer())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"idCard\":\"110101199001011234\",\"faceToken\":\"ft_1\"}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(3001));
    }

    @Test
    @DisplayName("nfc：M2 占位返回 BASE")
    void ut_nfcPlaceholderReturnsBase() throws Exception {
        AccountEntity account = new AccountEntity();
        account.setAccountId(1001L);
        account.setRealNameStatus("REALNAMED");
        when(accountMapper.selectById(1001L)).thenReturn(account);
        mockMvc.perform(post("/acc/realname/nfc").with(TestIdentity.consumer())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"idCard\":\"110101199001011234\",\"faceToken\":\"ft_1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.realNameLevel").value("BASE"));
    }

    @Test
    @DisplayName("callback：无内部 Token → 403")
    void ut_callbackWithoutInternalTokenForbidden() throws Exception {
        mockMvc.perform(post("/acc/realname/callback").contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("callback：内部 Token 通过但 bizId 缺失 → 1001")
    void ut_callbackMissingBizIdRejected() throws Exception {
        mockMvc.perform(post("/acc/realname/callback")
                        .header("X-Internal-Token", "acc-internal-test-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(1001));
    }

    @Test
    @DisplayName("callback：受理成功返回 acc_ 前缀账户（真实流程 + 叶子 mock）")
    void ut_callbackAcceptedReturnsAccount() throws Exception {
        RealnameRecord record = new RealnameRecord();
        record.setBizId("rz_1");
        record.setStatus("REALNAMING");
        record.setChannel("WECHAT");
        record.setOpenId("pending_rz_1");
        record.setName("");
        record.setIdNo("");
        record.setCreatedAt(Instant.parse("2026-01-01T00:00:00Z"));
        when(realnameRecordMapper.selectByBizId("rz_1")).thenReturn(record);
        when(signatureVerifier.verify(anyString(), anyString())).thenReturn(true);
        when(idGenerator.nextId()).thenReturn(888L);

        long now = Instant.now().getEpochSecond();
        String body = "{\"bizId\":\"rz_1\",\"openId\":\"openid-1\",\"name\":\"张三\","
                + "\"idNo\":\"110101199001011234\",\"pass\":true,\"sign\":\"sig\","
                + "\"timestamp\":" + now + ",\"nonce\":\"nonce1234\"}";
        mockMvc.perform(post("/acc/realname/callback")
                        .header("X-Internal-Token", "acc-internal-test-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.status").value("REALNAMED"))
                .andExpect(jsonPath("$.data.accountId").value("acc_888"));
    }
}
