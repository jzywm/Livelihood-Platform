package com.msz.profile.controller;

import com.msz.common.api.Envelope;
import com.msz.profile.application.profile.HabitRightsService;
import com.msz.profile.application.profile.ProfileMeService;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.controller.support.ProfileRequests;
import com.msz.profile.pojo.dto.ProfileUpdateRequest;
import com.msz.profile.pojo.vo.HabitPurgeResultView;
import com.msz.profile.pojo.vo.HabitResultView;
import com.msz.profile.pojo.vo.ProfileMeView;
import com.msz.profile.pojo.vo.ProfileUpdateView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 个人画像四权之「查看 / 修改（主动完善）」端点（任务 3.1~3.3，契约 {@code /profile/me} 的 GET + PUT）。
 *
 * <p><b>薄控制器</b>：只做四件事——① 从请求头 {@code X-User-Id} 取本人账户号并做跨账号自检
 * （{@link ProfileIdentity}：缺失 → 2001，指向他人 → 2002）；② 调应用用例；③ 包进统一
 * {@link Envelope}；④ traceId 只读不生成（{@link ProfileRequests}）。不含校验分支、不含 SQL、
 * 不含事务（07 号 G-04：{@code controller} 不得 import {@code repository} / {@code infrastructure}）。</p>
 *
 * <p><b>身份唯一来源</b>：网关注入的 {@code X-User-Id}（ACC 账户号，字符串）。本服务没有独立身份
 * 过滤器（{@code config/} 不在本组写域内），因此请求头在控制器入口读取；缺失即 fail-closed
 * 401 + 2001，不落到「匿名查画像」的降级路径。</p>
 *
 * <p><b>契约外自检参数 {@code accountId}</b>（父 agent 裁决）：{@code openapi.yaml} 的
 * {@code /profile/me} 没有 {@code accountId} 入参，但 spec Scenario「跨账号查看被拒绝」要求真实
 * 端点能拒绝「以他人身份读取」。因此 GET / PUT 接受<b>可选</b> query 参数 {@code accountId}：
 * 出现且 ≠ {@code X-User-Id} → 403 + 2002；不出现 = 本人。该参数<b>仅用于越权自检</b>，不改变
 * 查询目标、不进请求体、不进响应体；<b>契约登记（openapi / 接口文档）由父侧补充</b>。</p>
 *
 * <p><b>响应结构</b>：GET 返回 {@link ProfileMeView}（脱敏标签 + 六类来源与授权状态 + 个性化开关 +
 * 主动完善自述 + 更新时间）；PUT 返回契约的 {@code ProfileUpdateResult}（{@code status} /
 * {@code updatedAt}），最新内容由随后 GET 查得（spec「修改主动完善后立即可查」）。</p>
 *
 * <p><b>习惯四权（任务 4.1 / 4.2）</b>：本类另承载 {@code GET|DELETE /profile/me/habits}，只做同一套
 * 身份自检与信封包装后转调 {@link HabitRightsService}；既有 {@code GET|PUT /profile/me} 的行为不变。</p>
 */
@RestController
public class ProfileMeController {

    /** 网关写入的身份头（与 ACC / CRED / GATEWAY 全仓同口径，值同 {@link ProfileIdentity#USER_ID_HEADER}）。 */
    private static final String USER_ID_HEADER = ProfileIdentity.USER_ID_HEADER;

    /** 契约外越权自检参数名（见类注释：openapi 待父侧登记）。 */
    private static final String ACCOUNT_ID_PARAM = "accountId";

    private final ProfileMeService profileMeService;

    private final HabitRightsService habitRightsService;

    public ProfileMeController(ProfileMeService profileMeService, HabitRightsService habitRightsService) {
        this.profileMeService = profileMeService;
        this.habitRightsService = habitRightsService;
    }

    /**
     * 查看画像（四权之查看，{@code GET /profile/me}）：返回脱敏标签、六类来源与授权状态、个性化开关、
     * 主动完善自述与最近更新时间，并写一条 {@code VIEW} 审计。
     *
     * @param userId    网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param accountId 契约外越权自检参数（可空；指向他人 → 403 + 2002）
     * @param request   当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link ProfileMeView}
     */
    @GetMapping("/profile/me")
    public Envelope<ProfileMeView> view(
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestParam(name = ACCOUNT_ID_PARAM, required = false) String accountId,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        ProfileIdentity.requireSelf(self, accountId);
        return Envelope.ok(profileMeService.view(self), ProfileRequests.traceId(request));
    }

    /**
     * 主动完善画像 / 开关个性化（四权之修改，{@code PUT /profile/me}）：接受兴趣 / 职业 / 城市与<b>可选</b>
     * {@code personalized}，写入后按语义写一条 {@code UPDATE} / {@code OPT_OUT} 审计，
     * 返回 {@code {status: UPDATED, updatedAt}}。
     *
     * @param userId    网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param accountId 契约外越权自检参数（可空；指向他人 → 403 + 2002）
     * @param body      入参（三项自述与 {@code personalized} 均可选；全部缺省 → 400 + 1001）
     * @param request   当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link ProfileUpdateView}
     */
    @PutMapping("/profile/me")
    public Envelope<ProfileUpdateView> update(
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestParam(name = ACCOUNT_ID_PARAM, required = false) String accountId,
            @RequestBody ProfileUpdateRequest body,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        ProfileIdentity.requireSelf(self, accountId);
        return Envelope.ok(profileMeService.update(self, body), ProfileRequests.traceId(request));
    }

    /**
     * 查看我的习惯与购买影响因素（四权之查看，{@code GET /profile/me/habits}）。
     *
     * <p>返回契约 {@code HabitResult} 的五类内容（{@code habits} / {@code factors} /
     * {@code personalized} / {@code sampleSource} / {@code updatedAt}），并写一条 {@code VIEW} 审计。
     * 关闭个性化后返回上次结论且 {@code personalized=false}；未成年人返回空列表且不报错。</p>
     *
     * @param userId    网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param accountId 契约外越权自检参数（可空；指向他人 → 403 + 2002，与 {@code GET /profile/me} 同口径）
     * @param request   当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link HabitResultView}
     */
    @GetMapping("/profile/me/habits")
    public Envelope<HabitResultView> habits(
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestParam(name = ACCOUNT_ID_PARAM, required = false) String accountId,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        ProfileIdentity.requireSelf(self, accountId);
        return Envelope.ok(habitRightsService.view(self), ProfileRequests.traceId(request));
    }

    /**
     * 清除我的习惯与购买影响因素（四权之删除，{@code DELETE /profile/me/habits}）。
     *
     * <p>同一事务内把习惯与因素整批置 {@code DELETED} + {@code cleanup_deadline = now + 30 天}，
     * 写一条 {@code DELETE} 审计，返回 {@code {status: PURGED, cleanupDays: 30}}（重复调用幂等）。</p>
     *
     * @param userId    网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param accountId 契约外越权自检参数（可空；指向他人 → 403 + 2002，与 {@code DELETE /profile/me} 同口径）
     * @param request   当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link HabitPurgeResultView}
     */
    @DeleteMapping("/profile/me/habits")
    public Envelope<HabitPurgeResultView> purgeHabits(
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestParam(name = ACCOUNT_ID_PARAM, required = false) String accountId,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        ProfileIdentity.requireSelf(self, accountId);
        return Envelope.ok(habitRightsService.purge(self), ProfileRequests.traceId(request));
    }
}