package com.msz.profile.application.profile;

import com.msz.common.api.ApiConventions;
import com.msz.common.api.PageResult;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.pojo.vo.FeedItemView;
import com.msz.profile.pojo.vo.FeedView;
import com.msz.profile.pojo.vo.GuidanceItemView;
import com.msz.profile.pojo.vo.GuidanceView;
import com.msz.profile.pojo.vo.ProfileMeView;
import com.msz.profile.pojo.vo.ProfileWeightView;
import com.msz.profile.repository.ProfileDao;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * 个性化信息流与使用引导用例（任务 7.1；契约 {@code GET /profile/feeds}、{@code GET /profile/guidance}）。
 *
 * <p><b>模板来自代码常量</b>（design D6）：{@link ProfileFeedTemplates} 持有信息流 / 引导模板与排序，
 * 本类只负责「取画像与授权 → 派生权重 → 决定是否个性化 → 分页与装配」。不新建内容表、不写审计
 * （design D5 的审计写入点不含这两个端点）。</p>
 *
 * <p><b>画像权重（复用 G4 口径）</b>：{@code profile.tags} 每个维度一条中性权重 {@code 1.0}
 * （与内部读 {@code POST /profile/internal/profile} 的派生口径一致：{@code factorCode=维度},
 * {@code weight=1.0}）。维度名与来源取自 G3 的读路径装配
 * {@link ProfileViewAssembler#assemble} 的输出（已脱敏、已丢弃非法来源），因此不与
 * {@code GET /profile/me} 出现两套标签口径。</p>
 *
 * <p><b>未授权字段不得进入画像（spec「数据源授权可撤回」）</b>：授权过滤<b>不在本类实现</b>——
 * {@link ProfileViewAssembler#assemble} 已按实时授权来源（授权行 &gt; {@code profile.sources}
 * 快照 &gt; 协议默认）丢弃未授权（含已撤回）来源的标签，
 * {@link ProfileViewAssembler#authorizedWeights} 再派生中性权重；内部读
 * （{@code POST /profile/internal/profile}）复用同一对方法，因此两条链路不会出现两套口径。</p>
 *
 * <p><b>降级（如实标记 {@code personalized}）</b>：以下任一成立 → 不使用画像权重、返回角色通用内容、
 * {@code personalized=false}：来源为空（无标签）、个性化关闭（{@code auth_status=DISABLED}）、
 * 画像已删除（{@code status=DELETED}）、未成年守卫生效。</p>
 *
 * <p><b>未成年守卫（spec「未成年人 MUST NOT 因行为数据获得差异化内容」）</b>：首版未成年标识恒为
 * {@code false}（design D8：ACC 内部实名不提供出生日期，不臆造年龄），但守卫在代码路径上
 * <b>真实存在</b>——{@link #personalizationAllowed} 一旦收到 {@code minorFlag=true} 就关闭个性化，
 * 无论有没有画像权重。</p>
 */
@Service
public class ProfileFeedService {

    /** {@code profile.status} 的正常值（已删除 → 通用内容）。 */
    static final String STATUS_ACTIVE = "ACTIVE";

    /** {@code profile.auth_status} 的开启值（关闭 → 通用内容）。 */
    static final String AUTH_ENABLED = "ENABLED";

    private final ProfileDao profileDao;

    private final ProfileInternalService internalService;

    public ProfileFeedService(ProfileDao profileDao, ProfileInternalService internalService) {
        this.profileDao = profileDao;
        this.internalService = internalService;
    }

    /**
     * 个性化信息流（{@code GET /profile/feeds}）：按「角色 + 画像权重」排序，分页夹紧上限。
     *
     * @param accountId 本人账户号（由 {@code X-User-Id} 归一，越权已由接入层拒绝）
     * @param role      请求角色（{@code X-User-Role}，可空；空 = 无角色信息，只按维度与声明顺序）
     * @param page      页码（可空 → 默认 1，&lt;1 夹紧为 1）
     * @param pageSize  每页条数（可空 → 默认 20，超平台上限夹紧为上限，<b>不报错、不超量</b>）
     * @return 契约 {@code FeedResult} 视图
     */
    public FeedView feeds(long accountId, String role, Integer page, Integer pageSize) {
        Snapshot snapshot = snapshot(accountId);
        List<ProfileFeedTemplates.FeedTemplate> ordered =
                ProfileFeedTemplates.orderFeeds(role, snapshot.weights());

        // 夹紧先于取页：超上限的 pageSize 不会导致「先取超量再截断」
        PageResult<FeedItemView> normalized = new PageResult<>(
                List.of(),
                ordered.size(),
                page == null ? ApiConventions.DEFAULT_PAGE : page,
                pageSize == null ? ApiConventions.DEFAULT_PAGE_SIZE : pageSize);
        int currentPage = normalized.page();
        int currentSize = normalized.pageSize();
        long offset = (long) (currentPage - 1) * currentSize;

        List<FeedItemView> items;
        if (offset >= ordered.size()) {
            items = List.of();
        } else {
            int from = (int) offset;
            int to = Math.min(from + currentSize, ordered.size());
            items = ordered.subList(from, to).stream().map(ProfileFeedService::toView).toList();
        }
        return new FeedView(items, ordered.size(), currentPage, currentSize, snapshot.personalized());
    }

    /**
     * 个性化使用引导（{@code GET /profile/guidance}）：排序口径与信息流一致。
     *
     * <p>契约未给本端点分页参数与 {@code total/page/pageSize} 字段，因此这里不分页、不自拟分页字段
     * （见交付的 NEEDS）；模板总数固定且远小于平台分页上限。</p>
     *
     * @param accountId 本人账户号
     * @param role      请求角色（{@code X-User-Role}，可空）
     * @return 契约 {@code GuidanceResult} 视图
     */
    public GuidanceView guidance(long accountId, String role) {
        Snapshot snapshot = snapshot(accountId);
        List<GuidanceItemView> items = ProfileFeedTemplates.orderGuidance(role, snapshot.weights())
                .stream()
                .map(template -> new GuidanceItemView(
                        template.guidanceId(), template.title(), template.steps(), template.targetRoute()))
                .toList();
        return new GuidanceView(items, snapshot.personalized());
    }

    /**
     * 是否允许用画像做个性化（未成年守卫的<b>唯一判定点</b>）。
     *
     * <p>首版 {@code minorFlag} 恒 {@code false}（design D8），但本方法必须对 {@code true} 返回
     * {@code false}：未成年人不得因行为数据获得差异化内容（spec「个性化信息流与使用引导」）。</p>
     *
     * @param minorFlag   未成年标识（来自内部读口径 {@code minorFlag}）
     * @param profile     画像行（可空 = 尚无画像）
     * @param weightCount 可用画像权重条数（已按授权过滤）
     * @return {@code true} 才允许个性化排序，否则走角色通用内容且 {@code personalized=false}
     */
    static boolean personalizationAllowed(boolean minorFlag, Profile profile, int weightCount) {
        return !minorFlag
                && profile != null
                && STATUS_ACTIVE.equals(profile.getStatus())
                && AUTH_ENABLED.equals(profile.getAuthStatus())
                && weightCount > 0;
    }

    /** 读取画像 + 授权 + 派生权重，并给出本次是否个性化。 */
    private Snapshot snapshot(long accountId) {
        // 未成年标识的唯一口径来自内部读（design D8 首版恒 false）；读它不查库、不写审计
        boolean minorFlag = internalService
                .readMinor(Long.toString(accountId), null, null)
                .minorFlag();
        return profileDao.inTransaction(mappers -> {
            Profile profile = mappers.profile().selectByAccountId(accountId);
            List<ProfileAuth> auths = mappers.auth().selectByAccountId(accountId);
            // 复用 G3 的读路径装配：脱敏标签 + 六类来源与实时授权状态（授权行 > 快照 > 协议默认）
            ProfileMeView me = ProfileViewAssembler.assemble(profile, auths);
            Map<String, Double> weights = weightMap(me);
            boolean personalized = personalizationAllowed(minorFlag, profile, weights.size());
            return new Snapshot(personalized, personalized ? weights : Map.of());
        });
    }

    /**
     * 从读路径装配结果派生「维度 → 中性权重」；授权过滤已由
     * {@link ProfileViewAssembler#assemble} / {@link ProfileViewAssembler#authorizedWeights}
     * 统一完成，本类不复制一份过滤逻辑。
     *
     * @param me 读路径装配结果（{@code tags} 已按实时授权过滤、{@code sources} 为实时授权状态）
     * @return 维度 → 权重（同一维度只保留一条；空前 = 无可用画像）
     */
    private static Map<String, Double> weightMap(ProfileMeView me) {
        Map<String, Double> weights = new LinkedHashMap<>();
        for (ProfileWeightView weight : ProfileViewAssembler.authorizedWeights(me)) {
            weights.putIfAbsent(weight.factorCode(), weight.weight());
        }
        return weights;
    }

    /** 模板 → 契约信息流条目（{@code publishedAt} 本期为 {@code null}：模板没有真实发布时刻）。 */
    private static FeedItemView toView(ProfileFeedTemplates.FeedTemplate template) {
        return new FeedItemView(template.feedId(), template.type(), template.title(),
                template.summary(), null);
    }

    /**
     * 一次请求内的画像快照。
     *
     * @param personalized 本次是否使用画像权重（如实对外）
     * @param weights      生效的维度权重（未个性化时为空表 → 纯角色排序）
     */
    private record Snapshot(boolean personalized, Map<String, Double> weights) {
    }
}