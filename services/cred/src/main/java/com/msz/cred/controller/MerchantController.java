package com.msz.cred.controller;

import com.msz.common.api.Envelope;
import com.msz.cred.application.merchant.MerchantAgeGateService;
import com.msz.cred.application.merchant.MerchantArchiveQueryService;
import com.msz.cred.application.merchant.MerchantAuditService;
import com.msz.cred.application.merchant.MerchantCommitmentService;
import com.msz.cred.application.merchant.MerchantDirectoryService;
import com.msz.cred.application.merchant.MerchantOnboardService;
import com.msz.cred.application.merchant.MerchantPriceService;
import com.msz.cred.application.merchant.MerchantProfileUpdateService;
import com.msz.cred.application.merchant.MerchantReviewService;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.controller.support.CredRequests;
import com.msz.cred.pojo.bo.AgeGateResult;
import com.msz.cred.pojo.bo.CommitmentResult;
import com.msz.cred.pojo.bo.MerchantArchiveResult;
import com.msz.cred.pojo.bo.MerchantAuditItemResult;
import com.msz.cred.pojo.bo.MerchantAuditPageResult;
import com.msz.cred.pojo.bo.MerchantDetailResult;
import com.msz.cred.pojo.bo.MerchantPageResult;
import com.msz.cred.pojo.bo.MerchantReviewResult;
import com.msz.cred.pojo.bo.MerchantSubmitResult;
import com.msz.cred.pojo.bo.MerchantSummaryResult;
import com.msz.cred.pojo.bo.MerchantUpdateResult;
import com.msz.cred.pojo.bo.PriceHistoryItemResult;
import com.msz.cred.pojo.bo.PriceItemResult;
import com.msz.cred.pojo.bo.PriceListQueryResult;
import com.msz.cred.pojo.bo.PriceListResult;
import com.msz.cred.pojo.dto.AgeGateRequest;
import com.msz.cred.pojo.dto.CommitmentUpdateRequest;
import com.msz.cred.pojo.dto.MerchantOnboardRequest;
import com.msz.cred.pojo.dto.MerchantReviewRequest;
import com.msz.cred.pojo.dto.MerchantUpdateRequest;
import com.msz.cred.pojo.dto.PriceListUpdateRequest;
import com.msz.cred.pojo.vo.AgeGateView;
import com.msz.cred.pojo.vo.CommitmentView;
import com.msz.cred.pojo.vo.MerchantArchiveView;
import com.msz.cred.pojo.vo.MerchantAuditItemView;
import com.msz.cred.pojo.vo.MerchantAuditPageView;
import com.msz.cred.pojo.vo.MerchantDetailView;
import com.msz.cred.pojo.vo.MerchantLicenseView;
import com.msz.cred.pojo.vo.MerchantListItemView;
import com.msz.cred.pojo.vo.MerchantPageView;
import com.msz.cred.pojo.vo.MerchantReviewView;
import com.msz.cred.pojo.vo.MerchantSubmitView;
import com.msz.cred.pojo.vo.MerchantUpdateView;
import com.msz.cred.pojo.vo.PriceHistoryItemView;
import com.msz.cred.pojo.vo.PriceItemView;
import com.msz.cred.pojo.vo.PriceListQueryView;
import com.msz.cred.pojo.vo.PriceListView;
import jakarta.servlet.http.HttpServletRequest;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商户档案端点（CRED-01~09，契约 {@code merchant}/{@code price}/{@code commitment}/{@code agegate}
 * 共 8 个 operation）。
 *
 * <p><b>薄控制器</b>：只做四件事——① 经 {@link CredRequests} 取鉴权上下文 / 业务号 / 分页归一 /
 * 监管校验 / traceId（不自写第二套口径）；② 调应用用例；③ 把 {@code *Result} 映射成 {@code *View}；
 * ④ 包进 {@link Envelope} 返回。不含校验分支、不含 SQL、不含事务（G-04：{@code controller} 不得
 * import {@code repository}/{@code infrastructure}/{@code domain/model}）。</p>
 *
 * <p><b>分页</b>：{@code page}/{@code pageSize} 的夹紧只发生在 {@link CredRequests#normalizePage}
 * （内部即 {@code PageResult} 构造器），本类不出现任何本地 min/max（design D10）。</p>
 *
 * <p><b>P-18 / P-20 口径（design D12）</b>：找好店不实现商品卡/位置/{@code sort}，一店一档不做本人
 * 视图分叉与入口标识——响应里没有这些字段是<b>按口径不实现</b>，不是漏实现。</p>
 */
@RestController
public class MerchantController {

    private final MerchantOnboardService onboardService;
    private final MerchantDirectoryService directoryService;
    private final MerchantAuditService auditService;
    private final MerchantArchiveQueryService archiveQueryService;
    private final MerchantProfileUpdateService profileUpdateService;
    private final MerchantPriceService priceService;
    private final MerchantCommitmentService commitmentService;
    private final MerchantAgeGateService ageGateService;
    private final MerchantReviewService reviewService;

    public MerchantController(MerchantOnboardService onboardService,
                              MerchantDirectoryService directoryService,
                              MerchantAuditService auditService,
                              MerchantArchiveQueryService archiveQueryService,
                              MerchantProfileUpdateService profileUpdateService,
                              MerchantPriceService priceService,
                              MerchantCommitmentService commitmentService,
                              MerchantAgeGateService ageGateService,
                              MerchantReviewService reviewService) {
        this.onboardService = onboardService;
        this.directoryService = directoryService;
        this.auditService = auditService;
        this.archiveQueryService = archiveQueryService;
        this.profileUpdateService = profileUpdateService;
        this.priceService = priceService;
        this.commitmentService = commitmentService;
        this.ageGateService = ageGateService;
        this.reviewService = reviewService;
    }

    /** CRED-01 商户入驻（{@code POST /cred/merchant}）：返回 {@code m_} 前缀商户号 + {@code PENDING}。 */
    @PostMapping("/cred/merchant")
    public Envelope<MerchantSubmitView> onboard(@RequestBody MerchantOnboardRequest request,
                                                HttpServletRequest http) {
        AuthContext auth = CredRequests.authContext(http);
        MerchantSubmitResult result = onboardService.onboard(auth, request, LocalDateTime.now());
        return Envelope.ok(
                new MerchantSubmitView(result.merchantId(), result.auditStatus()),
                CredRequests.traceId(http));
    }

    /** CRED-02 找好店列表（{@code GET /cred/merchants}）：品类/关键词/信用分下限 + 信用分降序分页。 */
    @GetMapping("/cred/merchants")
    public Envelope<MerchantPageView> list(@RequestParam(required = false) Integer page,
                                           @RequestParam(required = false) Integer pageSize,
                                           @RequestParam(required = false) String category,
                                           @RequestParam(required = false) String keyword,
                                           @RequestParam(required = false) BigDecimal minScore,
                                           HttpServletRequest http) {
        CredRequests.authContext(http);
        CredRequests.Paging paging = CredRequests.normalizePage(page, pageSize);
        MerchantPageResult result = directoryService.list(
                category, keyword, minScore, paging.page(), paging.pageSize());
        return Envelope.ok(
                new MerchantPageView(
                        result.list().stream().map(MerchantController::toListItem).toList(),
                        result.total(), result.page(), result.pageSize()),
                CredRequests.traceId(http));
    }

    /** CRED-03 监管核验列表（{@code GET /cred/merchants/audit}）：仅 REGULATOR（否则 2002）。 */
    @GetMapping("/cred/merchants/audit")
    public Envelope<MerchantAuditPageView> audit(@RequestParam(required = false) Integer page,
                                                 @RequestParam(required = false) Integer pageSize,
                                                 @RequestParam(required = false) String industry,
                                                 @RequestParam(required = false) String certStatus,
                                                 @RequestParam(required = false) String auditStatus,
                                                 @RequestParam(required = false) String keyword,
                                                 HttpServletRequest http) {
        CredRequests.requireRegulator(http);
        CredRequests.Paging paging = CredRequests.normalizePage(page, pageSize);
        MerchantAuditPageResult result = auditService.audit(
                industry, certStatus, auditStatus, keyword,
                paging.page(), paging.pageSize(), LocalDate.now());
        return Envelope.ok(
                new MerchantAuditPageView(
                        result.list().stream().map(MerchantController::toAuditItem).toList(),
                        result.total(), result.page(), result.pageSize()),
                CredRequests.traceId(http));
    }

    /**
     * CRED-10 商户核验审核（{@code POST /cred/merchants/{merchantId}/review}）。
     *
     * <p>仅 REGULATOR（非监管/审核角色 → 403+2002，{@link CredRequests#requireRegulator}）。
     * 状态迁移 PENDING → APPROVED/REJECTED 由 {@link MerchantReviewService} 条件更新完成；
     * 并发两请求只生效一次（后到者 3007）。</p>
     */
    @PostMapping("/cred/merchants/{merchantId}/review")
    public Envelope<MerchantReviewView> review(@PathVariable String merchantId,
                                               @RequestBody MerchantReviewRequest request,
                                               HttpServletRequest http) {
        CredRequests.requireRegulator(http);
        MerchantReviewResult result = reviewService.review(
                CredRequests.merchantId(merchantId), request, LocalDateTime.now());
        return Envelope.ok(
                new MerchantReviewView(result.merchantId(), result.auditStatus(), result.reviewedAt()),
                CredRequests.traceId(http));
    }

    /** CRED-04 一店一档聚合（{@code GET /cred/merchants/{merchantId}}）：archive+priceList+commitment+ageGate。 */
    @GetMapping("/cred/merchants/{merchantId}")
    public Envelope<MerchantDetailView> detail(@PathVariable String merchantId,
                                               HttpServletRequest http) {
        CredRequests.authContext(http);
        MerchantDetailResult result = archiveQueryService.detail(CredRequests.merchantId(merchantId));
        return Envelope.ok(toDetail(result), CredRequests.traceId(http));
    }

    /** CRED-05 商户档案维护（{@code PUT /cred/merchants/{merchantId}}）：仅本人（否则 2002）。 */
    @PutMapping("/cred/merchants/{merchantId}")
    public Envelope<MerchantUpdateView> update(@PathVariable String merchantId,
                                               @RequestBody MerchantUpdateRequest request,
                                               HttpServletRequest http) {
        AuthContext auth = CredRequests.authContext(http);
        MerchantUpdateResult result = profileUpdateService.update(
                auth, CredRequests.merchantId(merchantId), request, LocalDateTime.now());
        return Envelope.ok(
                new MerchantUpdateView(result.merchantId(), result.updatedAt()),
                CredRequests.traceId(http));
    }

    /** CRED-06 价目表查询（{@code GET /cred/merchants/{merchantId}/price}）：当前版本 + 历史。 */
    @GetMapping("/cred/merchants/{merchantId}/price")
    public Envelope<PriceListQueryView> price(@PathVariable String merchantId,
                                              HttpServletRequest http) {
        CredRequests.authContext(http);
        PriceListQueryResult result = priceService.query(CredRequests.merchantId(merchantId));
        return Envelope.ok(
                new PriceListQueryView(
                        result.items().stream().map(MerchantController::toPriceItem).toList(),
                        result.version(), result.updatedAt(),
                        result.history().stream().map(MerchantController::toPriceHistory).toList()),
                CredRequests.traceId(http));
    }

    /** CRED-07 价目表维护（{@code PUT /cred/merchants/{merchantId}/price}）：版本乐观锁。 */
    @PutMapping("/cred/merchants/{merchantId}/price")
    public Envelope<PriceListView> publishPrice(@PathVariable String merchantId,
                                                @RequestBody PriceListUpdateRequest request,
                                                HttpServletRequest http) {
        AuthContext auth = CredRequests.authContext(http);
        PriceListResult result = priceService.publish(
                auth, CredRequests.merchantId(merchantId), request, LocalDateTime.now());
        return Envelope.ok(toPriceList(result), CredRequests.traceId(http));
    }

    /** CRED-08 未成年人禁入承诺（{@code PUT /cred/merchants/{merchantId}/commitment}）。 */
    @PutMapping("/cred/merchants/{merchantId}/commitment")
    public Envelope<CommitmentView> commitment(@PathVariable String merchantId,
                                               @RequestBody CommitmentUpdateRequest request,
                                               HttpServletRequest http) {
        AuthContext auth = CredRequests.authContext(http);
        CommitmentResult result = commitmentService.update(
                auth, CredRequests.merchantId(merchantId), request, LocalDateTime.now());
        return Envelope.ok(toCommitment(result), CredRequests.traceId(http));
    }

    /** CRED-09 未成年人禁购标记（{@code PUT /cred/merchants/{merchantId}/age-gate}）。 */
    @PutMapping("/cred/merchants/{merchantId}/age-gate")
    public Envelope<AgeGateView> ageGate(@PathVariable String merchantId,
                                         @RequestBody AgeGateRequest request,
                                         HttpServletRequest http) {
        AuthContext auth = CredRequests.authContext(http);
        AgeGateResult result = ageGateService.update(
                auth, CredRequests.merchantId(merchantId), request, LocalDateTime.now());
        return Envelope.ok(toAgeGate(result), CredRequests.traceId(http));
    }

    // ---------- 结果 → 视图（只做字段投影，不含业务判断） ----------

    private static MerchantListItemView toListItem(MerchantSummaryResult result) {
        return new MerchantListItemView(result.merchantId(), result.name(), result.category(),
                result.creditScore(), result.reviewRate(), result.complaintRate());
    }

    private static MerchantAuditItemView toAuditItem(MerchantAuditItemResult result) {
        return new MerchantAuditItemView(result.merchantId(), result.name(), result.industry(),
                result.certStatus(), result.creditScore(), result.anomalyTags(), result.updatedAt(),
                result.auditStatus(), result.licenseNo(), result.legalPerson(), result.submittedAt());
    }

    private static MerchantDetailView toDetail(MerchantDetailResult result) {
        return new MerchantDetailView(
                toArchive(result.archive()),
                toPriceList(result.priceList()),
                toCommitment(result.commitment()),
                toAgeGate(result.ageGate()));
    }

    private static MerchantArchiveView toArchive(MerchantArchiveResult result) {
        return new MerchantArchiveView(result.merchantId(), result.name(), result.category(),
                new MerchantLicenseView(
                        result.license() == null ? null : result.license().licenseNo(),
                        result.license() == null ? null : result.license().validTo()),
                result.punishments(), result.inspections(), result.complaintRate(),
                result.reviewRate(), result.creditScore(), result.anomalyTags());
    }

    private static PriceListView toPriceList(PriceListResult result) {
        return new PriceListView(
                result.items() == null
                        ? List.of()
                        : result.items().stream().map(MerchantController::toPriceItem).toList(),
                result.version(), result.updatedAt());
    }

    private static PriceItemView toPriceItem(PriceItemResult result) {
        return new PriceItemView(result.name(), result.spec(), result.unit(), result.price());
    }

    private static PriceHistoryItemView toPriceHistory(PriceHistoryItemResult result) {
        return new PriceHistoryItemView(result.version(), result.updatedAt());
    }

    private static CommitmentView toCommitment(CommitmentResult result) {
        return result == null ? null : new CommitmentView(result.status(), result.updatedAt());
    }

    private static AgeGateView toAgeGate(AgeGateResult result) {
        return new AgeGateView(result.restricted(), result.updatedAt());
    }
}
