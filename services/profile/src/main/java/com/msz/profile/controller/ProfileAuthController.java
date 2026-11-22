package com.msz.profile.controller;

import com.msz.common.api.Envelope;
import com.msz.profile.application.profile.ProfileAuthService;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.controller.support.ProfileRequests;
import com.msz.profile.pojo.dto.AuthUpdateRequest;
import com.msz.profile.pojo.vo.AuthUpdateView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * 数据源授权管理端点（任务 5.1，契约 {@code PUT /profile/auth}）。
 *
 * <p><b>薄控制器</b>：只做四件事——① 从 {@code X-User-Id} 取本人账户号
 * （{@link ProfileIdentity}：缺失 → 401 + 2001，非十进制 → 400 + 1002）；② 调应用用例；
 * ③ 包统一 {@link Envelope}；④ traceId 只读不生成（{@link ProfileRequests}）。不含校验分支、
 * 不含 SQL、不含事务（07 号 G-04：{@code controller} 不 import {@code repository} /
 * {@code infrastructure}）。</p>
 *
 * <p><b>为什么没有 {@code accountId} 自检参数</b>：契约的 {@code AuthUpdateRequest} 不接受身份字段，
 * 本端点只改 {@code X-User-Id} 本人的授权行，没有「指向他人」的入参面，因此不引入契约外参数
 * （与 G3/G4 端点的越权自检参数不同——那两处有 query {@code accountId} 可以被指向他人）。</p>
 *
 * <p><b>错误码</b>：来源不可切换 / 非法 → 契约 {@code 400} 段的 {@code 1003}；字段缺失 → {@code 1001}；
 * 未登录 → {@code 401 + 2001}。不新增码值（{@code ErrorCode} 是码值权威源）。</p>
 */
@RestController
public class ProfileAuthController {

    /** 网关写入的身份头（与 ACC / CRED / GATEWAY 全仓同口径）。 */
    private static final String USER_ID_HEADER = ProfileIdentity.USER_ID_HEADER;

    private final ProfileAuthService profileAuthService;

    public ProfileAuthController(ProfileAuthService profileAuthService) {
        this.profileAuthService = profileAuthService;
    }

    /**
     * 授权 / 撤回某类数据源（{@code PUT /profile/auth}）：六类来源落库，仅
     * {@code RESUME} / {@code BEHAVIOR} / {@code REVIEW} 可切换；重复提交复用原记录并写一条
     * {@code AUTH} 审计。
     *
     * @param userId  网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param body    授权入参（{@code source} + {@code authorized}，均必填）
     * @param request 当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link AuthUpdateView}
     */
    @PutMapping("/profile/auth")
    public Envelope<AuthUpdateView> update(
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestBody AuthUpdateRequest body,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        return Envelope.ok(profileAuthService.update(self, body), ProfileRequests.traceId(request));
    }
}