package com.msz.profile.controller;

import com.msz.common.api.Envelope;
import com.msz.profile.application.profile.BehaviorEventService;
import com.msz.profile.application.profile.ProfileInternalService;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.controller.support.ProfileRequests;
import com.msz.profile.pojo.dto.BehaviorEventBody;
import com.msz.profile.pojo.dto.InternalProfileRequest;
import com.msz.profile.pojo.vo.EventIngestView;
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
 * 画像内部端点（任务 6.1 / 6.2 / 6.3 的内部读 + 任务 2.2 / 2.3 的内部行为事件写）。
 *
 * <p><b>两个端点、三个方法</b>：内部读 {@code GET|POST /profile/internal/profile}（契约
 * {@code x-external-interfaces}，design D4「一个路径，两个方法」）+ 内部写
 * {@code POST /profile/internal/events}（design D2「行为事件走服务端内部入口，不开前端上报」）。
 * 两者同属 {@code /profile/internal/**} 前缀，共用同一套服务端间鉴权与统一信封。</p>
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
 * <p><b>入参</b>：内部读 GET 用 query {@code accountId}（兼容 {@code account_id}）、POST 用同名 body 字段
 * （{@link InternalProfileRequest}）；内部写用 {@link BehaviorEventBody}（契约白名单 6 字段，无自由文本）。
 * 字段名一律 camelCase，兼容字段只在内部读入参侧存在。</p>
 *
 * <p><b>薄控制器</b>：冲突/缺失/格式/越权/授权/幂等判定全部在应用层
 * （{@link ProfileInternalService} / {@link BehaviorEventService}），本类只转发与包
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

    private final BehaviorEventService behaviorEventService;

    public InternalProfileController(ProfileInternalService profileInternalService,
                                     BehaviorEventService behaviorEventService) {
        this.profileInternalService = profileInternalService;
        this.behaviorEventService = behaviorEventService;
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

    /**
     * 内部写：行为事件写入 + 按 账户 × 日 × 类型 × 品类 幂等聚合（任务 2.2 / 2.3；契约
     * {@code POST /profile/internal/events}，design D2）。
     *
     * <p><b>鉴权</b>：与内部读同款——{@code InternalTokenFilter} 守卫 {@code /profile/internal/**}
     * 前缀，缺/错 {@code X-Internal-Token} → 401 + 2001，请求不会进入本方法（R4：不新写一套）。
     * 网关侧命中 {@code /api/v1/profile/internal/**} 直接 {@code 404 + 3006}（既有行为，本服务不实现）。</p>
     *
     * <p><b>请求体</b>：{@link BehaviorEventBody} 只收契约白名单字段（无自由文本）；未声明字段在反序列化阶段
     * 即被拒绝（400 + 1002）。{@code body == null}（没有请求体）走应用层的 1001。</p>
     *
     * <p><b>响应</b>：{@code data.received} / {@code data.deduplicated}；同一 {@code eventId} 重试返回
     * {@code received=0, deduplicated=1}，不新增行为行、不累加聚合计数（R1，幂等落 DB）。</p>
     *
     * @param body    内部事件报文（{@code accountId} / {@code eventId} / {@code eventType} / {@code topicKey} / {@code objectId} / {@code ts}）
     * @param request 当前请求（只取 traceId）
     * @return 统一信封包裹的 {@link EventIngestView}
     */
    @PostMapping("/profile/internal/events")
    public Envelope<EventIngestView> events(
            @RequestBody(required = false) BehaviorEventBody body,
            HttpServletRequest request) {
        return Envelope.ok(behaviorEventService.ingest(body),
                ProfileRequests.traceId(request));
    }
}