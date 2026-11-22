package com.msz.profile.controller;

import com.msz.common.api.Envelope;
import com.msz.profile.application.profile.ProfileFeedService;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.controller.support.ProfileRequests;
import com.msz.profile.pojo.vo.FeedView;
import com.msz.profile.pojo.vo.GuidanceView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 个性化信息流与使用引导端点（任务 7.1，契约 {@code GET /profile/feeds} 与
 * {@code GET /profile/guidance}）。
 *
 * <p><b>薄控制器</b>：① {@link ProfileIdentity} 归一本人账户号（缺失 → 401 + 2001）；② 读角色头；
 * ③ 调应用用例；④ 包 {@link Envelope}；⑤ traceId 只读不生成。不含排序、不含分页夹紧、不含 SQL
 * （07 号 G-04）。</p>
 *
 * <p><b>角色来源（本组唯一的口径落点）</b>：读网关注入的 {@code X-User-Role}（平台六方角色，
 * 与 ACC {@code TrustedHeaderAuthFilter} / GATEWAY {@code JwtAuthFilter} / ASSIST 完全同口径），
 * <b>不新建角色体系</b>：不定义 Java 枚举、不校验取值合法性、缺失或未知值一律按「无角色信息」处理
 * （排序退化为按画像维度与模板声明顺序），不返回业务错误。若契约后续把角色改成 query 参数，
 * 只需改本控制器这一处（应用层只接收 {@code String role}）。</p>
 *
 * <p><b>为什么不给 guidances 加分页参数</b>：契约 {@code /profile/guidance} 未声明
 * {@code page/pageSize}，响应也没有 {@code total/page/pageSize}；按「契约未定不自拟」的口径，
 * 本端点不分页（见交付的 NEEDS）。{@code /profile/feeds} 的 {@code page/pageSize} 来自
 * {@code _common} 分页组件，超上限由平台 {@code PageResult} 夹紧。</p>
 */
@RestController
public class ProfileFeedController {

    /** 网关写入的身份头（全仓同口径）。 */
    private static final String USER_ID_HEADER = ProfileIdentity.USER_ID_HEADER;

    /** 网关注入的角色头（平台六方角色；本服务只读不判）。 */
    private static final String ROLE_HEADER = "X-User-Role";

    /** 分页参数名（取自 {@code _common} 分页组件）。 */
    private static final String PAGE_PARAM = "page";

    /** 每页条数参数名（取自 {@code _common} 分页组件）。 */
    private static final String PAGE_SIZE_PARAM = "pageSize";

    private final ProfileFeedService profileFeedService;

    public ProfileFeedController(ProfileFeedService profileFeedService) {
        this.profileFeedService = profileFeedService;
    }

    /**
     * 个性化信息流（{@code GET /profile/feeds}）：按「角色 + 画像权重」排序；
     * 关闭个性化 / 画像已删除 / 无可用权重 / 未成年守卫 → 通用信息流且 {@code personalized=false}。
     *
     * @param userId   网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param role     网关注入的 {@code X-User-Role}（可空）
     * @param page     页码（可空 → 默认 1）
     * @param pageSize 每页条数（可空 → 默认 20；超 100 夹紧为 100）
     * @param request  当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link FeedView}
     */
    @GetMapping("/profile/feeds")
    public Envelope<FeedView> feeds(
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestHeader(name = ROLE_HEADER, required = false) String role,
            @RequestParam(name = PAGE_PARAM, required = false) Integer page,
            @RequestParam(name = PAGE_SIZE_PARAM, required = false) Integer pageSize,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        return Envelope.ok(profileFeedService.feeds(self, role, page, pageSize),
                ProfileRequests.traceId(request));
    }

    /**
     * 个性化使用引导（{@code GET /profile/guidance}）：排序与降级口径同信息流；
     * 契约未定义分页，故不分页。
     *
     * @param userId  网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param role    网关注入的 {@code X-User-Role}（可空）
     * @param request 当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link GuidanceView}
     */
    @GetMapping("/profile/guidance")
    public Envelope<GuidanceView> guidance(
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestHeader(name = ROLE_HEADER, required = false) String role,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        return Envelope.ok(profileFeedService.guidance(self, role), ProfileRequests.traceId(request));
    }
}