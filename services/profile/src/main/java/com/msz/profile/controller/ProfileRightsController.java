package com.msz.profile.controller;

import com.msz.common.api.Envelope;
import com.msz.profile.application.profile.ProfileRightsService;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.controller.support.ProfileRequests;
import com.msz.profile.pojo.vo.ProfileDeleteView;
import com.msz.profile.pojo.vo.ProfileOptOutView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 个人画像四权之「关闭个性化 / 删除画像」端点（任务 4.1 / 4.2，契约
 * {@code POST /profile/me/opt-out} 与 {@code DELETE /profile/me}）。
 *
 * <p><b>薄控制器</b>：只做四件事——① 从 {@code X-User-Id} 取本人账户号并做跨账号自检
 * （{@link ProfileIdentity}：缺失 → 2001，指向他人 → 2002）；② 调应用用例；③ 包统一
 * {@link Envelope}；④ traceId 只读不生成。不含校验分支、不含 SQL、不含事务
 * （07 号 G-04：{@code controller} 不 import {@code repository} / {@code infrastructure}）。</p>
 *
 * <p><b>与审计同事务</b>：状态变更与 {@code OPT_OUT} / {@code DELETE} 审计都在
 * {@link ProfileRightsService} 的同一个 {@code inTransaction} 内完成，审计写失败整体失败。</p>
 *
 * <p><b>契约外自检参数 {@code accountId}</b>：与 G3 的 {@code /profile/me} 同口径，两个端点接受<b>可选</b>
 * query 参数 {@code accountId}：出现且 ≠ {@code X-User-Id} → 403 + 2002；不出现 = 本人。该参数只用于
 * 越权自检（spec「跨账号查看被拒绝」的同类断言），不改变操作目标、不进请求体与响应体。</p>
 */
@RestController
public class ProfileRightsController {

    /** 网关写入的身份头（全仓同口径）。 */
    private static final String USER_ID_HEADER = ProfileIdentity.USER_ID_HEADER;

    /** 契约外越权自检参数名（与 G3 同口径）。 */
    private static final String ACCOUNT_ID_PARAM = "accountId";

    private final ProfileRightsService profileRightsService;

    public ProfileRightsController(ProfileRightsService profileRightsService) {
        this.profileRightsService = profileRightsService;
    }

    /**
     * 关闭个性化（四权之关闭，{@code POST /profile/me/opt-out}）：{@code auth_status} 切
     * {@code DISABLED}，写一条 {@code OPT_OUT} 审计，返回 {@code {status: DISABLED}}。
     *
     * @param userId    网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param accountId 契约外越权自检参数（可空；指向他人 → 403 + 2002）
     * @param request   当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link ProfileOptOutView}
     */
    @PostMapping("/profile/me/opt-out")
    public Envelope<ProfileOptOutView> optOut(
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestParam(name = ACCOUNT_ID_PARAM, required = false) String accountId,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        ProfileIdentity.requireSelf(self, accountId);
        return Envelope.ok(profileRightsService.optOut(self), ProfileRequests.traceId(request));
    }

    /**
     * 删除画像（四权之删除，{@code DELETE /profile/me}）：软删 {@code status=DELETED}、写
     * {@code deleted_at} 与 {@code cleanup_deadline=deleted_at+30 天}，写一条 {@code DELETE} 审计，
     * 返回 {@code {status: DELETED, cleanupDays: 30}}（+ 附加的 {@code cleanupDeadline}）。
     *
     * @param userId    网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param accountId 契约外越权自检参数（可空；指向他人 → 403 + 2002）
     * @param request   当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link ProfileDeleteView}
     */
    @DeleteMapping("/profile/me")
    public Envelope<ProfileDeleteView> delete(
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestParam(name = ACCOUNT_ID_PARAM, required = false) String accountId,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        ProfileIdentity.requireSelf(self, accountId);
        return Envelope.ok(profileRightsService.delete(self), ProfileRequests.traceId(request));
    }
}