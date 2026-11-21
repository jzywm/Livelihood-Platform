package com.msz.cred.application.person;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.application.port.EmpPort;
import com.msz.cred.domain.model.CertType;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.service.MaskingPolicy;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.PersonArchiveResult;
import com.msz.cred.pojo.bo.PersonEmploymentResult;
import com.msz.cred.pojo.bo.PersonHealthCertResult;
import com.msz.cred.pojo.bo.PersonSkillCertResult;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.pojo.entity.Person;
import com.msz.cred.repository.CertificateDao;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.PersonDao;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import org.springframework.stereotype.Service;

/**
 * 人员档案点查用例（CRED-11 / A-06）：本域档案 + 证照聚合 + EMP 履历只读聚合 + 信用分只读引用。
 *
 * <p><b>授权（design D14）</b>：只允许「{@code X-User-Id} == {@code person.account_id}」或角色
 * {@code REGULATOR}；其余一律 2002，且<b>在读取证照/履历/信用分之前</b>就抛出——越权响应天然不含目标
 * 对象的任何业务字段。本变更不实现「授权雇主」视角（D14 决议）。</p>
 *
 * <p><b>脱敏（R-03 / design D5）</b>：{@code name} 经 {@link MaskingPolicy#maskName} 输出（{@code 李*华}），
 * {@code id_no} 不进入结果类型（结构上不可能泄漏）。</p>
 *
 * <p><b>不存在 → 3006</b>：人员档案不存在时抛 3006（HTTP 404，由统一错误出口映射）。
 * <b>履历不落库</b>：权威在 EMP，经 {@link EmpPort} 只读聚合，stub 返回空列表时结果即空列表（非 null）。</p>
 */
@Service
public class PersonArchiveService {

    private final PersonDao personDao;
    private final CertificateDao certificateDao;
    private final CreditScoreDao creditScoreDao;
    private final EmpPort empPort;

    public PersonArchiveService(PersonDao personDao, CertificateDao certificateDao,
                                CreditScoreDao creditScoreDao, EmpPort empPort) {
        this.personDao = Objects.requireNonNull(personDao, "personDao");
        this.certificateDao = Objects.requireNonNull(certificateDao, "certificateDao");
        this.creditScoreDao = Objects.requireNonNull(creditScoreDao, "creditScoreDao");
        this.empPort = Objects.requireNonNull(empPort, "empPort");
    }

    /**
     * 点查人员档案聚合。
     *
     * @param personId 库内 {@code person_id}（入参前缀已由接入层解析）
     * @param auth     鉴权上下文（账户号 + 角色）
     * @return 脱敏后的档案聚合结果（集合字段非 null）
     * @throws CredBusinessException 档案不存在（3006）；既非本人也非 {@code REGULATOR}（2002）
     */
    public PersonArchiveResult detail(long personId, AuthContext auth) {
        Objects.requireNonNull(auth, "auth");
        Person person = personDao.selectById(personId);
        if (person == null) {
            throw new CredBusinessException(ErrorCode.OBJECT_NOT_FOUND, "人员档案不存在（3006）：" + personId);
        }
        if (!isSelf(person, auth) && !isRegulator(auth)) {
            throw new CredBusinessException(ErrorCode.FORBIDDEN, "仅本人或监管角色可查看该人员档案（2002）");
        }

        String businessNo = BusinessNo.PERSON.format(personId);
        List<Certificate> certificates = certificateDao.selectBySubject(SubjectType.PERSON.code(), personId);
        List<Certificate> rows = certificates == null ? List.of() : certificates;

        PersonHealthCertResult healthCert = null;
        List<PersonSkillCertResult> skillCerts = new ArrayList<>();
        for (Certificate row : rows) {
            Optional<CertType> certType = CertType.from(row.getCertType());
            if (certType.isEmpty()) {
                continue;
            }
            switch (certType.get()) {
                case HEALTH_CERT -> {
                    if (healthCert == null) {
                        healthCert = new PersonHealthCertResult(row.getAuditStatus(), row.getValidTo());
                    }
                }
                case SKILL_CERT -> skillCerts.add(
                        new PersonSkillCertResult(row.getCertName(), row.getAuditStatus()));
                default -> {
                    // 商户证照（LICENSE/PERMIT）不属于人员档案聚合范围（er.md §6.6 subject_type 隔离）。
                }
            }
        }

        return new PersonArchiveResult(
                businessNo,
                MaskingPolicy.maskName(person.getName()),
                person.getOccupation(),
                healthCert,
                skillCerts,
                employmentHistory(businessNo),
                creditScore(personId));
    }

    /** 本人判定：{@code X-User-Id}（ACC 账户号）与 {@code person.account_id} 相等。 */
    private static boolean isSelf(Person person, AuthContext auth) {
        return Long.toString(person.getAccountId()).equals(auth.accountId());
    }

    /** 监管判定（design D14）：角色必须是 {@code REGULATOR}，不认其他角色。 */
    private static boolean isRegulator(AuthContext auth) {
        return auth.role() == Role.REGULATOR;
    }

    /** EMP 履历只读聚合（不落库）：端口回传空/缺值时不造数据，返回空列表。 */
    private List<PersonEmploymentResult> employmentHistory(String businessNo) {
        List<String> summaries = empPort.employmentHistory(businessNo);
        List<PersonEmploymentResult> history = new ArrayList<>();
        if (summaries == null) {
            return history;
        }
        for (String summary : summaries) {
            if (summary != null) {
                // EMP 端口当前只回传摘要字符串；起止日期待真实接口结构化管理（见 NEEDS）。
                history.add(new PersonEmploymentResult(summary, null, null));
            }
        }
        return history;
    }

    /** 信用分只读引用（{@code credit_score} 是唯一权威存储）；无记录时返回 null，不臆造分值。 */
    private BigDecimal creditScore(long personId) {
        CreditScore score = creditScoreDao.select(SubjectType.PERSON.code(), personId);
        return score == null ? null : score.getScore();
    }
}