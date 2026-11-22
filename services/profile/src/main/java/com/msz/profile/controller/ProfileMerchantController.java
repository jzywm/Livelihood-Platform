package com.msz.profile.controller;

import com.msz.common.api.Envelope;
import com.msz.profile.application.merchant.MerchantProfileService;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.controller.support.ProfileRequests;
import com.msz.profile.pojo.vo.MerchantProfileView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商铺画像端点（任务 7.2，契约 {@code GET /profile/merchants/{merchantId}}）。
 *
 * <p><b>薄控制器</b>：① 经 {@link ProfileIdentity} 归一本人账户号（缺失 → 401 + 2001）；
 * ② 读 {@code X-User-Role}（可空）供转发 CRED；③ 调应用用例；④ 包 {@link Envelope}；
 * ⑤ traceId 只读不生成。不含特征聚合、不含阈值判断、不含 HTTP / SQL（07 号 G-04）。</p>
 *
 * <p><b>鉴权按契约</b>：{@code services/profile/docs/openapi.yaml} 该路径声明全局
 * {@code bearerAuth} 且列出 401，因此与其它前端 operation 一致要求网关注入的 {@code X-User-Id}；
 * 缺失即 fail-closed 401 + 2001，不落到「匿名查商铺画像」的降级路径。</p>
 *
 * <p><b>身份转发</b>：CRED 的两个被调 operation 是前端 operation（dev profile 下校验
 * {@code X-User-Id} / {@code X-User-Role}），故本控制器把这两个头原样交给应用层，由客户端转发；
 * 不新增角色枚举、不校验角色取值（与 {@link ProfileFeedController} 同口径）。</p>
 *
 * <p><b>错误出口</b>：未知商户 / CRED 不可用 / 商户号非法都由应用层抛
 * {@code ProfileBusinessException}，经 {@link GlobalExceptionHandler} 统一映射（3006 → 404，
 * 5002 → 500，1001 / 1002 → 400），本控制器不写任何错误分支。</p>
 */
@RestController
public class ProfileMerchantController {

    /** 网关写入的身份头（全仓同口径）。 */
    private static final String USER_ID_HEADER = ProfileIdentity.USER_ID_HEADER;

    /** 网关注入的角色头（平台六方角色；本服务只读不判）。 */
    private static final String ROLE_HEADER = "X-User-Role";

    private final MerchantProfileService merchantProfileService;

    public ProfileMerchantController(MerchantProfileService merchantProfileService) {
        this.merchantProfileService = merchantProfileService;
    }

    /**
     * 查询商铺画像（契约 {@code GET /profile/merchants/{merchantId}}）：特征 + CRED 信用分 +
     * 按阈值派生的风险等级；未知商户 → 404 + 3006。
     *
     * @param merchantId 商户编号（{@code m_} 前缀或裸十进制；格式非法 → 400 + 1002）
     * @param userId     网关注入的 {@code X-User-Id}（缺失 → 401 + 2001）
     * @param role       网关注入的 {@code X-User-Role}（可空，原样转发 CRED）
     * @param request    当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link MerchantProfileView}
     */
    @GetMapping("/profile/merchants/{merchantId}")
    public Envelope<MerchantProfileView> merchantProfile(
            @PathVariable("merchantId") String merchantId,
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            @RequestHeader(name = ROLE_HEADER, required = false) String role,
            HttpServletRequest request) {
        long self = ProfileIdentity.requireAccountId(userId);
        return Envelope.ok(merchantProfileService.view(merchantId, Long.toString(self), role),
                ProfileRequests.traceId(request));
    }
}