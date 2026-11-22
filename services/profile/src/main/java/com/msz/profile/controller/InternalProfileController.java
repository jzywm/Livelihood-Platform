package com.msz.profile.controller;

import com.msz.common.api.Envelope;
import com.msz.profile.application.profile.ProfileInternalService;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.controller.support.ProfileRequests;
import com.msz.profile.pojo.dto.InternalProfileRequest;
import com.msz.profile.pojo.vo.InternalMinorView;
import com.msz.profile.pojo.vo.InternalProfileView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 画像内部读端点（任务 6.1 / 6.2 / 6.3；契约 {@code x-external-interfaces} 的
 * {@code GET|POST /profile/internal/profile}，design D4「一个路径，两个方法」）。
 *
 * <p><b>两个方法同路径</b>：ASSIST 的 {@code _build_profile_port} 只注入 {@code path}，
 * {@code weights_path} 缺省等于它——GET（未成年标识 + 年龄段）与 POST（权重 + 开关）必须共用
 * {@code /profile/internal/profile}，换路径就要改 ASSIST 适配器与 {@code deps.py}。</p>
 *
 * <p><b>鉴权</b>：服务端间凭据 {@code X-Internal-Token}，由
 * {@code infrastructure/web/InternalTokenFilter} 在 {@code /profile/internal/**} 前缀上校验
 * （注册在 {@code config/ProfileFilterConfiguration}，本类不重复实现）；缺失/无效 → 401 + 2001，
 * 请求不会进入本控制器。网关命中 {@code /api/v1/profile/internal/**} 直接 {@code 404 + 3006}，
 * 前端永远不调用本端点（网关拦截由 P3 落地，本组只做服务级断言）。</p>
 *
 * <p><b>入参</b>：GET 用 query {@code accountId}（兼容 {@code account_id}），POST 用同名 body 字段
 * （{@link InternalProfileRequest}）；字段名一律 camelCase，兼容字段只在入参侧存在。</p>
 *
 * <p><b>薄控制器</b>：冲突/缺失/格式/越权判定全部在 {@link ProfileInternalService}，本类只转发与包
 * {@link Envelope}；不 import {@code repository} / {@code infrastructure}（G-04）。</p>
 */
@RestController
public class InternalProfileController {

    /** 规范入参名（camelCase；服务端间调用方传入，不接受客户端自报）。 */
    private static final String ACCOUNT_ID_PARAM = "accountId";

    /** 兼容入参名（ASSIST 现状，C-14 兼容期口径）。 */
    private static final String ACCOUNT_ID_LEGACY_PARAM = "account_id";

    /** 网关写入的身份头：仅用于「请求误带用户身份」时的越权自检。 */
    private static final String USER_ID_HEADER = ProfileIdentity.USER_ID_HEADER;

    private final ProfileInternalService profileInternalService;

    public InternalProfileController(ProfileInternalService profileInternalService) {
        this.profileInternalService = profileInternalService;
    }

    /**
     * 内部读之一（GET）：只返回未成年标识与年龄段（design D4 的两个字段；权重只由 POST 返回）。
     *
     * @param accountId      规范入参 {@code accountId}（可空，与 {@code account_id} 二选一）
     * @param accountIdSnake 兼容入参 {@code account_id}（可空）
     * @param userId         {@code X-User-Id}（服务端间调用不应携带；若带且指向他人 → 2002）
     * @param request        当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link InternalMinorView}
     */
    @GetMapping("/profile/internal/profile")
    public Envelope<InternalMinorView> get(
            @RequestParam(name = ACCOUNT_ID_PARAM, required = false) String accountId,
            @RequestParam(name = ACCOUNT_ID_LEGACY_PARAM, required = false) String accountIdSnake,
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            HttpServletRequest request) {
        return Envelope.ok(
                profileInternalService.readMinor(accountId, accountIdSnake, userId),
                ProfileRequests.traceId(request));
    }

    /**
     * 内部读之二（POST）：返回未成年标识、年龄段、画像权重与个性化开关。
     *
     * @param body    内部读报文（{@code accountId} / 兼容 {@code account_id}）
     * @param userId  {@code X-User-Id}（服务端间调用不应携带；若带且指向他人 → 2002）
     * @param request 当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link InternalProfileView}
     */
    @PostMapping("/profile/internal/profile")
    public Envelope<InternalProfileView> post(
            @RequestBody(required = false) InternalProfileRequest body,
            @RequestHeader(name = USER_ID_HEADER, required = false) String userId,
            HttpServletRequest request) {
        String accountId = body == null ? null : body.accountId();
        String accountIdSnake = body == null ? null : body.accountIdSnake();
        return Envelope.ok(
                profileInternalService.readWeights(accountId, accountIdSnake, userId),
                ProfileRequests.traceId(request));
    }
}