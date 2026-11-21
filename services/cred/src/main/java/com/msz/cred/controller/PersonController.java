package com.msz.cred.controller;

import com.msz.common.api.Envelope;
import com.msz.cred.application.person.PersonArchiveService;
import com.msz.cred.application.person.PersonOnboardService;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.controller.support.CredRequests;
import com.msz.cred.pojo.bo.PersonArchiveResult;
import com.msz.cred.pojo.bo.PersonEmploymentResult;
import com.msz.cred.pojo.bo.PersonSkillCertResult;
import com.msz.cred.pojo.bo.PersonSubmitResult;
import com.msz.cred.pojo.dto.PersonOnboardRequest;
import com.msz.cred.pojo.vo.EmploymentHistoryView;
import com.msz.cred.pojo.vo.HealthCertView;
import com.msz.cred.pojo.vo.PersonDetailView;
import com.msz.cred.pojo.vo.PersonSubmitView;
import com.msz.cred.pojo.vo.SkillCertView;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 人员一人一档接入层（CRED-10 建档 / CRED-11 点查，openapi {@code /cred/persons}）。
 *
 * <p><b>职责</b>：绑定入参 → 取鉴权上下文/业务号/traceId（一律经 {@link CredRequests}）→ 调
 * {@code application/person} 用例 → 把应用结果投影成 {@code *View} 并装 {@link Envelope} 返回。不含业务
 * 判断、不碰库、不做脱敏（脱敏唯一出处 {@code MaskingPolicy}，在应用层完成）。</p>
 *
 * <p><b>分层</b>：不 import {@code repository}/{@code infrastructure}/{@code domain/model}/
 * {@code domain/service}（G-04 / 07 号 §2.1）；错误一律以 {@code CredBusinessException} 抛出，由
 * {@code GlobalExceptionHandler} 统一映射（3001/3010 → 422、3006 → 404、2002 → 403）。
 * {@code @RequestBody} 类型以 {@code Request} 结尾（G-10 + §6.1 C-3），方法返回 {@code Envelope<*View>}（G-14）。</p>
 */
@RestController
@RequestMapping("/cred/persons")
public class PersonController {

    private final PersonOnboardService personOnboardService;
    private final PersonArchiveService personArchiveService;

    public PersonController(PersonOnboardService personOnboardService,
                            PersonArchiveService personArchiveService) {
        this.personOnboardService = personOnboardService;
        this.personArchiveService = personArchiveService;
    }

    /**
     * 一人一档建档（CRED-10）：成功返回 {@code p_} 前缀档案号与 {@code PENDING}。
     *
     * @param request 建档入参（openapi {@code PersonOnboardRequest}）
     * @return 统一信封，{@code data = PersonSubmitView}
     */
    @PostMapping
    public Envelope<PersonSubmitView> onboard(@RequestBody PersonOnboardRequest request,
                                              HttpServletRequest httpRequest) {
        AuthContext auth = CredRequests.authContext(httpRequest);
        PersonSubmitResult result = personOnboardService.onboard(auth.accountId(), request);
        return Envelope.ok(new PersonSubmitView(result.personId(), result.auditStatus()),
                CredRequests.traceId(httpRequest));
    }

    /**
     * 人员档案点查（CRED-11）：仅本人或 {@code REGULATOR} 可读（design D14），不存在 → 3006。
     *
     * @param personId 人员档案号（{@code p_} 前缀或裸数字，由 {@link CredRequests#personId} 解析）
     * @return 统一信封，{@code data = PersonDetailView}（{@code name} 脱敏、无 {@code id_no}）
     */
    @GetMapping("/{personId}")
    public Envelope<PersonDetailView> detail(@PathVariable String personId,
                                             HttpServletRequest httpRequest) {
        AuthContext auth = CredRequests.authContext(httpRequest);
        PersonArchiveResult result = personArchiveService.detail(CredRequests.personId(personId), auth);
        return Envelope.ok(toView(result), CredRequests.traceId(httpRequest));
    }

    /** 应用结果 → 响应视图（纯投影，无业务判断；G-14 的 {@code Envelope<*View>} 由本方法提供类型）。 */
    private static PersonDetailView toView(PersonArchiveResult result) {
        HealthCertView healthCert = result.healthCert() == null
                ? null
                : new HealthCertView(result.healthCert().status(), result.healthCert().validTo());
        return new PersonDetailView(
                result.personId(),
                result.name(),
                result.occupation(),
                healthCert,
                toSkillCertViews(result.skillCerts()),
                toEmploymentViews(result.employmentHistory()),
                result.creditScore());
    }

    private static List<SkillCertView> toSkillCertViews(List<PersonSkillCertResult> results) {
        return results.stream()
                .map(item -> new SkillCertView(item.name(), item.status()))
                .toList();
    }

    private static List<EmploymentHistoryView> toEmploymentViews(List<PersonEmploymentResult> results) {
        return results.stream()
                .map(item -> new EmploymentHistoryView(item.employerName(), item.startDate(), item.endDate()))
                .toList();
    }
}