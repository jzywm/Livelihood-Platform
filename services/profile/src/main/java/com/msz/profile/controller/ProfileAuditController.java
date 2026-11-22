package com.msz.profile.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.PageResult;
import com.msz.profile.application.profile.ProfileAuditQueryService;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.controller.support.ProfileRequests;
import com.msz.profile.pojo.vo.AuditItemView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 画像操作审计查询端点（任务 5.2，契约 {@code GET /profile/audit}）。
 *
 * <p><b>薄控制器</b>：① {@link ProfileIdentity} 归一本人账户号（缺失 → 401 + 2001）并做跨账号自检；
 * ② 调应用用例；③ 包 {@link Envelope}；④ traceId 只读不生成。不含分页逻辑（夹紧在平台
 * {@link PageResult} 与应用层），不含 SQL，不含事务（07 号 G-04）。</p>
 *
 * <p><b>契约外自检参数 {@code accountId}</b>：与 G3 的 {@code /profile/me} 同口径——
 * {@code openapi.yaml} 的 {@code /profile/audit} 只声明了 {@code page} / {@code pageSize}，但 spec
 * Scenario「他人读取审计被拒绝」要求真实端点能拒绝「以他人身份读取审计」。因此本端点接受<b>可选</b>
 * query 参数 {@code accountId}：出现且 ≠ {@code X-User-Id} → {@code 403 + 2002}；不出现 = 本人。
 * 该参数只用于越权自检，<b>不改变查询目标</b>（查询永远按 {@code X-User-Id}）、不进响应体；
 * 契约登记（openapi）由父侧同步（见交付的 DEVIATION / NEEDS）。</p>
 */
@RestController
public class ProfileAuditController {

    /** 网关写入的身份头（全仓同口径）。 */
    private static final String USER_ID_HEADER = ProfileIdentity.USER_ID_HEADER;

    /** 契约外越权自检参数名（与 G3 / G4 同口径）。 */
    private static final String ACCOUNT_ID_PARAM = "accountId";

    /** 分页参数名（取自 {@code _common} 分页组件）。 */
    private static final String PAGE_PARAM = "page";

    /** 每页条数参数名（取自 {@code _common} 分页组件）。 */
    private static final String PAGE_SIZE_PARAM = "pageSize";

    private final ProfileAuditQueryService profileAuditQueryService;

    public ProfileAuditController(ProfileAuditQueryService profileAuditQueryService) {
        this.profileAuditQueryService = profileAuditQueryService;
    }

    /**
     * 分页查询本人审计记录（{@code GET /profile/audit}）：{@code created_at} 倒序，仅本人可读，
     * {@code pageSize} 超上限由平台 {@link PageResult} 夹紧。
     *
     * @param userId    网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param accountId 契约外越权自检参数（可空；指向他人 → 403 + 2002）
     * @param page      页码（可空 → 默认 1）
     * @param pageSize  每页条数（可空 → 默认 20；超 100 夹紧为 100，不报错）
     * @param request   当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link PageResult}（元素 {@link AuditItemView}）
     */
    @GetMapping("/profile/audit")
    public Envelope<PageResult<AuditItemView>> list(
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestParam(name = ACCOUNT_ID_PARAM, required = false) String accountId,
            @RequestParam(name = PAGE_PARAM, required = false) Integer page,
            @RequestParam(name = PAGE_SIZE_PARAM, required = false) Integer pageSize,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        ProfileIdentity.requireSelf(self, accountId);
        return Envelope.ok(profileAuditQueryService.page(self, page, pageSize),
                ProfileRequests.traceId(request));
    }
}