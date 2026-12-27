package com.msz.cred.application.score;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.CreditScoreSummary;
import com.msz.cred.pojo.bo.ScoreDeductionItem;
import com.msz.cred.pojo.entity.CreditScore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link ScoreMineService} 单测（CRED-13）：两类角色定位、无档案 3006、扣分明细透出 {@code appealable}。
 *
 * <p>身份唯一来源是 {@link AuthContext}（接入层从可信头解析）——本类没有任何「指定他人身份」的入口。</p>
 */
class ScoreMineServiceTest {

    private static final String DEDUCTIONS_JSON = "[{\"reason\":\"投诉办结扣分\",\"points\":-2,"
            + "\"at\":\"2026-01-10T09:00:00Z\",\"appealable\":true},"
            + "{\"reason\":\"超时未整改\",\"points\":-5,\"at\":\"2026-02-01T09:00:00Z\"}]";

    private ScoreTestSupport.FakeCreditScoreDao creditScoreDao;
    private ScoreTestSupport.FakeMerchantDao merchantDao;
    private ScoreTestSupport.FakePersonDao personDao;
    private ScoreMineService service;

    @BeforeEach
    void setUp() {
        creditScoreDao = new ScoreTestSupport.FakeCreditScoreDao();
        merchantDao = new ScoreTestSupport.FakeMerchantDao();
        personDao = new ScoreTestSupport.FakePersonDao();
        service = new ScoreMineService(creditScoreDao, merchantDao, personDao);
    }

    @Test
    @DisplayName("MERCHANT 角色 → 定位 merchant.account_id 对应商户主体（m_ 前缀）")
    void merchantRoleResolvesMerchantProfile() {
        merchantDao.put(ScoreTestSupport.merchant(9001L, 5001L, "张记饭馆", "餐饮"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 9001L, "92"));

        CreditScoreSummary summary = service.mine(auth("5001", Role.MERCHANT));

        assertThat(summary.subjectType()).isEqualTo("MERCHANT");
        assertThat(summary.subjectId()).isEqualTo("m_9001");
        assertThat(summary.score()).isEqualByComparingTo("92");
        assertThat(summary.dims()).hasSize(2);
    }

    @Test
    @DisplayName("WORKER 角色 → 定位 person.account_id 对应人员主体（p_ 前缀）")
    void workerRoleResolvesPersonProfile() {
        personDao.put(ScoreTestSupport.person(9002L, 5002L, "李伟华"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("PERSON", 9002L, "80"));

        CreditScoreSummary summary = service.mine(auth("5002", Role.WORKER));

        assertThat(summary.subjectType()).isEqualTo("PERSON");
        assertThat(summary.subjectId()).isEqualTo("p_9002");
    }

    @Test
    @DisplayName("CONSUMER 角色同样定位 person.account_id")
    void consumerRoleResolvesPersonProfile() {
        personDao.put(ScoreTestSupport.person(9003L, 5003L, "王芳"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("PERSON", 9003L, "75"));

        assertThat(service.mine(auth("5003", Role.CONSUMER)).subjectId()).isEqualTo("p_9003");
    }

    @Test
    @DisplayName("商户角色只看商户档案：账户只有人员档案 → 3006")
    void merchantRoleIgnoresPersonProfile() {
        personDao.put(ScoreTestSupport.person(9004L, 5004L, "王芳"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("PERSON", 9004L, "75"));

        assertThatThrownBy(() -> service.mine(auth("5004", Role.MERCHANT)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("无对应档案 → 3006")
    void missingProfileReturns3006() {
        assertThatThrownBy(() -> service.mine(auth("7777", Role.MERCHANT)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
        assertThatThrownBy(() -> service.mine(auth("7777", Role.WORKER)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("档案存在但 credit_score 无该主体行 → 3006")
    void profileWithoutScoreRowReturns3006() {
        merchantDao.put(ScoreTestSupport.merchant(9005L, 5005L, "张记饭馆", "餐饮"));

        assertThatThrownBy(() -> service.mine(auth("5005", Role.MERCHANT)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("无档案角色（REGULATOR / SUPPLIER）→ 3006，不返回任何业务字段")
    void rolesWithoutProfileReturn3006() {
        assertThatThrownBy(() -> service.mine(auth("5006", Role.REGULATOR)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
        assertThatThrownBy(() -> service.mine(auth("5006", Role.SUPPLIER)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("账户号非十进制（如开发态 acc_test）→ 3006，不当作参数错误")
    void nonNumericAccountReturns3006() {
        assertThatThrownBy(() -> service.mine(auth("acc_test", Role.MERCHANT)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("deductions：逐项透出 appealable；缺省视为可申诉")
    void deductionsExposeAppealable() {
        merchantDao.put(ScoreTestSupport.merchant(9007L, 5007L, "张记饭馆", "餐饮"));
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 9007L, "60");
        row.setDeductions(DEDUCTIONS_JSON);
        creditScoreDao.put(row);

        CreditScoreSummary summary = service.mine(auth("5007", Role.MERCHANT));

        assertThat(summary.deductions()).hasSize(2);
        ScoreDeductionItem first = summary.deductions().get(0);
        assertThat(first.reason()).isEqualTo("投诉办结扣分");
        assertThat(first.points()).isEqualByComparingTo("-2");
        assertThat(first.at()).isEqualTo("2026-01-10T09:00:00Z");
        assertThat(first.appealable()).isTrue();
        assertThat(summary.deductions().get(1).appealable())
                .as("未写 appealable 的扣分默认可申诉")
                .isTrue();
    }

    @Test
    @DisplayName("deductions：显式 appealable=false 原样透出（不回写、不篡改）")
    void deductionsPreserveExplicitFalse() {
        merchantDao.put(ScoreTestSupport.merchant(9008L, 5008L, "张记饭馆", "餐饮"));
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 9008L, "60");
        row.setDeductions("[{\"reason\":\"已过申诉期\",\"points\":-3,"
                + "\"at\":\"2026-01-01T00:00:00Z\",\"appealable\":false}]");
        creditScoreDao.put(row);

        assertThat(service.mine(auth("5008", Role.MERCHANT)).deductions().get(0).appealable()).isFalse();
    }

    @Test
    @DisplayName("deductions JSON 损坏 → 5001")
    void corruptedDeductionsReturns5001() {
        merchantDao.put(ScoreTestSupport.merchant(9009L, 5009L, "张记饭馆", "餐饮"));
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 9009L, "60");
        row.setDeductions("not-an-array");
        creditScoreDao.put(row);

        assertThatThrownBy(() -> service.mine(auth("5009", Role.MERCHANT)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.DB_ERROR));
    }

    private static AuthContext auth(String accountId, Role role) {
        return new AuthContext(accountId, role, false, "jti-test");
    }
}
