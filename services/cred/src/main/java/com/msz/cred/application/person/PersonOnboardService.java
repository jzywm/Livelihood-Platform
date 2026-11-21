package com.msz.cred.application.person;

import com.msz.common.api.ErrorCode;
import com.msz.common.idgen.IdGenerator;
import com.msz.cred.application.port.AccPort;
import com.msz.cred.application.port.AicorePort;
import com.msz.cred.domain.model.AuditStatus;
import com.msz.cred.domain.model.CertType;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.service.CertificatePolicy;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.PersonSubmitResult;
import com.msz.cred.pojo.dto.PersonOnboardRequest;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Person;
import com.msz.cred.repository.PersonDao;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.Period;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 一人一档建档用例（CRED-10 / A-06）：校准入参 → 实名闸门（3001）→ 年龄闸门（3010）→
 * 组装 {@code person} + 逐张 {@code certificate} → 交 {@link PersonDao#onboard} 原子落库。
 *
 * <p><b>三道闸门都在落库之前</b>：3001（实名未完成）、3010（年龄 &lt;16）、1001/1002/1003（入参）任一
 * 命中即抛 {@code CredBusinessException}，此时<b>不取号、不调 DAO</b>——「不落库」由调用顺序保证，
 * 单测以 {@code verifyNoInteractions(personDao, idGenerator)} 固定。</p>
 *
 * <p><b>年龄来源</b>：{@code er.md} §6.5 的 {@code person} 表与 openapi 请求体都没有出生日期字段，
 * 年龄唯一来源是实名回传（{@link AccPort.RealnameProfile#birthDate()}，spec「实名回传的年龄小于 16」）。
 * 回传缺出生日期 → 无法判定年龄，按「实名信息不完整」抛 3001（不凭空拦截、不臆造字段）。</p>
 *
 * <p><b>姓名/证件号来源（R-02）</b>：均取实名回传（{@link AccPort.RealnameProfile#name()} /
 * {@link AccPort.RealnameProfile#idNo()}），落库时经既有 {@code EncryptedStringTypeHandler} 写入 L1 密文列
 * （应用层<b>不手工加密/脱敏</b>）；回传缺任一值 → 按「实名信息不完整」抛 3001 且不落库。输出侧
 * {@code id_no} 永不出现在任何响应中（R-03），姓名一律经 {@code MaskingPolicy} 脱敏。</p>
 *
 * <p><b>证照映射</b>：健康证/技能证逐张一行 {@code certificate}，{@code subject_type=PERSON}、
 * {@code subject_id=person_id}、{@code cert_status} 按 {@code valid_to} 推导（design D9，建档无有效期输入
 * → {@code VALID}）、{@code audit_status=PENDING}；证书名称暂缺（契约未提供人员证照名称入参）。
 * {@code ocr_result} <b>一律留 NULL</b>：AICORE 仍是返回任务号的 stub，任务号不是 OCR 结果 JSON，
 * 写入 JSON 列只会在真实库失败（R-13 全波次统一口径）；提交失败只记 WARN、不阻断建档（design D11）。</p>
 *
 * <p>事务边界不在本类（design D3）：两表原子写与重复建档 3008 由 DAO 单 session 一次 commit 承担。</p>
 */
@Service
public class PersonOnboardService {

    /** 最低从业年龄（spec：年龄小于 16 → 3010，C-01 防童工联动）。 */
    public static final int MINIMUM_AGE = 16;

    /** 职业长度上限（{@code er.md} §6.5：{@code occupation varchar(50)}、openapi {@code maxLength: 50}）。 */
    public static final int OCCUPATION_MAX_LENGTH = 50;

    private static final Logger log = LoggerFactory.getLogger(PersonOnboardService.class);

    private final PersonDao personDao;
    private final AccPort accPort;
    private final AicorePort aicorePort;
    private final IdGenerator idGenerator;

    public PersonOnboardService(PersonDao personDao, AccPort accPort, AicorePort aicorePort,
                                IdGenerator idGenerator) {
        this.personDao = Objects.requireNonNull(personDao, "personDao");
        this.accPort = Objects.requireNonNull(accPort, "accPort");
        this.aicorePort = Objects.requireNonNull(aicorePort, "aicorePort");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
    }

    /**
     * 建档（以当天为年龄判定基准日）。
     *
     * @param accountId 登录账户号（{@code X-User-Id}）
     * @param request   建档入参（openapi {@code PersonOnboardRequest}）
     * @return {@code p_} 前缀档案号 + {@code PENDING} 核验状态
     * @throws CredBusinessException 入参非法（1001/1002/1003）、实名未完成（3001）、年龄 &lt;16（3010）、
     *                              重复建档（3008，由 DAO 抛）
     */
    public PersonSubmitResult onboard(String accountId, PersonOnboardRequest request) {
        return onboard(accountId, request, LocalDate.now());
    }

    /**
     * 建档（显式基准日，便于单测固定「今天」；生产调用 {@link #onboard(String, PersonOnboardRequest)}）。
     *
     * @param today 年龄判定基准日（非 null）
     */
    PersonSubmitResult onboard(String accountId, PersonOnboardRequest request, LocalDate today) {
        Objects.requireNonNull(today, "today");
        validate(request);
        long accountIdValue = parseAccountId(accountId);
        AccPort.RealnameProfile realname = accPort.realnameProfile(accountId);
        if (realname == null || realname.state() != AccPort.RealnameState.VERIFIED) {
            throw new CredBusinessException(ErrorCode.REALNAME_INCOMPLETE, "实名未完成，不能建立人员档案（3001）");
        }
        if (realname.birthDate() == null) {
            throw new CredBusinessException(
                    ErrorCode.REALNAME_INCOMPLETE, "实名回传缺少出生日期，无法判定从业年龄（3001）");
        }
        if (isBlank(realname.name()) || isBlank(realname.idNo())) {
            throw new CredBusinessException(
                    ErrorCode.REALNAME_INCOMPLETE, "实名回传缺少姓名或身份证号，不能建立人员档案（3001）");
        }
        if (ageOn(realname.birthDate(), today) < MINIMUM_AGE) {
            throw new CredBusinessException(ErrorCode.MINOR_VIOLATION, "建档对象未满 16 周岁（3010）");
        }

        LocalDateTime now = LocalDateTime.now();
        long personId = idGenerator.nextId();
        Person person = new Person();
        person.setPersonId(personId);
        person.setAccountId(accountIdValue);
        // 姓名/证件号取实名回传原值；落库加密由 Mapper 的 EncryptedStringTypeHandler 统一承担（R-02/R-03）。
        person.setName(realname.name());
        person.setIdNo(realname.idNo());
        person.setOccupation(request.occupation().trim());
        person.setAuditStatus(AuditStatus.PENDING.code());
        person.setCreatedAt(now);
        person.setUpdatedAt(now);

        personDao.onboard(person, certificates(personId, request, now, today));
        return new PersonSubmitResult(BusinessNo.PERSON.format(personId), AuditStatus.PENDING.code());
    }

    /** 入参校验（1001 缺参 / 1003 超长）：全部在取号与查实名之前完成。 */
    private static void validate(PersonOnboardRequest request) {
        if (request == null) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING, "请求体不能为空（1001）");
        }
        String occupation = request.occupation();
        if (occupation == null || occupation.isBlank()) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING, "职业（occupation）不能为空（1001）");
        }
        if (occupation.trim().length() > OCCUPATION_MAX_LENGTH) {
            throw new CredBusinessException(
                    ErrorCode.PARAM_RANGE, "职业（occupation）长度不得超过 " + OCCUPATION_MAX_LENGTH + "（1003）");
        }
        requireNoBlankKey(request.healthCertKeys(), "healthCertKeys");
        requireNoBlankKey(request.skillCertKeys(), "skillCertKeys");
    }

    /** 证照对象键逐项非空（空键无法定位证照图像，属缺参）。 */
    private static void requireNoBlankKey(List<String> keys, String field) {
        if (keys == null) {
            return;
        }
        for (String key : keys) {
            if (isBlank(key)) {
                throw new CredBusinessException(ErrorCode.PARAM_MISSING, field + " 不能包含空对象键（1001）");
            }
        }
    }

    /** 账户号落库为 {@code person.account_id bigint}；非十进制即入参格式错误（1002）。 */
    private static long parseAccountId(String accountId) {
        if (isBlank(accountId)) {
            throw new CredBusinessException(ErrorCode.UNAUTHORIZED, "鉴权上下文缺少账户号（2001）");
        }
        try {
            return Long.parseLong(accountId.trim());
        } catch (NumberFormatException e) {
            throw new CredBusinessException(ErrorCode.PARAM_FORMAT, "账户号不是十进制数字（1002）：" + accountId);
        }
    }

    /** 周岁（以基准日计）：未到生日不计一岁。 */
    private static int ageOn(LocalDate birthDate, LocalDate today) {
        return Period.between(birthDate, today).getYears();
    }

    /** 健康证/技能证逐张一行；顺序固定「先健康证、后技能证」。 */
    private List<Certificate> certificates(long personId, PersonOnboardRequest request,
                                           LocalDateTime now, LocalDate today) {
        List<Certificate> certificates = new ArrayList<>();
        appendCertificates(certificates, personId, CertType.HEALTH_CERT, request.healthCertKeys(), now, today);
        appendCertificates(certificates, personId, CertType.SKILL_CERT, request.skillCertKeys(), now, today);
        return certificates;
    }

    private void appendCertificates(List<Certificate> target, long personId, CertType certType,
                                    List<String> imageKeys, LocalDateTime now, LocalDate today) {
        if (imageKeys == null) {
            return;
        }
        for (String imageKey : imageKeys) {
            submitOcr(imageKey, certType);
            Certificate certificate = new Certificate();
            certificate.setCertificateId(idGenerator.nextId());
            certificate.setSubjectType(SubjectType.PERSON.code());
            certificate.setSubjectId(personId);
            certificate.setCertType(certType.code());
            certificate.setFileUrl(imageKey.trim());
            certificate.setAuditStatus(AuditStatus.PENDING.code());
            certificate.setCertStatus(CertificatePolicy.statusOf(null, today).code());
            certificate.setCreatedAt(now);
            certificate.setUpdatedAt(now);
            target.add(certificate);
        }
    }

    /**
     * OCR 预审提交（K-01）：失败只记 WARN、不阻断建档（design D11「AI 只标记不决策」）。
     *
     * <p>任务号<b>不落库</b>：{@code certificate.ocr_result} 是 JSON 列，stub 返回的任务号不是 OCR 结果
     * JSON（R-13），落库只会在真实库触发 5001；真实 OCR 结果契约定档后再写入。</p>
     */
    private void submitOcr(String imageKey, CertType certType) {
        try {
            String taskId = aicorePort.submitOcr(imageKey, certType.code());
            log.debug("OCR 预审已提交（结果不入库）: certType={} taskId={}", certType.code(), taskId);
        } catch (RuntimeException e) {
            log.warn("OCR 预审提交失败，建档继续（人工核验兜底）: certType={} key={}",
                    certType.code(), imageKey, e);
        }
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}