package com.msz.profile.application.profile;

import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.pojo.vo.ProfileMeView;
import com.msz.profile.pojo.vo.ProfileSourceView;
import com.msz.profile.pojo.vo.ProfileTagView;
import com.msz.profile.pojo.vo.ProfileWeightView;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 画像实体 → 视图装配（{@code GET /profile/me} 的唯一出口）：脱敏标签、六类来源与授权状态、
 * 个性化开关、主动完善自述、更新时间。
 *
 * <p><b>脱敏规则（任务 3.1；spec「画像标签加密与不杀熟」）</b></p>
 * <ul>
 *   <li>标签维度名 / 来源原样输出（它们是对外可解释的维度，不含个人信息）；</li>
 *   <li>标签值只做两件事：空白归一为 {@code null}；<b>形如密文 {@code keyId:iv:ct}</b> 的值
 *       一律置 {@code null}——即使库内出现未解密/二次加密的异常数据，也绝不把密文回显给前端；</li>
 *   <li>来源不在契约六类枚举内的标签直接丢弃（无法映射到 {@code ProfileSourceType}，
 *       不臆造来源）；<b>来源当前未授权（含已撤回）的标签同样丢弃</b>（spec「数据源授权可撤回」：
 *       撤回后未授权字段不得进入任何读路径，{@code GET /profile/me}、内部读、feeds 同口径）；</li>
 *   <li>视图不含 {@code accountId} —— 跨账号标识不出现在响应里。</li>
 * </ul>
 *
 * <p><b>授权过滤的唯一实现</b>：{@link #assemble} 按实时授权来源过滤标签，{@link #authorizedWeights}
 * 只用过滤后的标签派生中性权重；{@code ProfileInternalService}（内部读）与 {@code ProfileFeedService}
 * （信息流 / 引导）都必须复用 {@link #authorizedWeights}，不得各写一份过滤逻辑——否则「撤回后权重
 * 仍存在」会在两条链路上出现不一致。</p>
 *
 * <p><b>六类来源的授权状态口径</b>：以 {@code profile_auth} 的实时行为权威（撤回即生效）；
 * 没有授权行时退回 {@code profile.sources} 快照里的 {@code authorized}；两者都没有时按
 * {@code er.md} §6.2 的「按协议 / 自愿自述」语义：{@code REALNAME}（按注册协议）与
 * {@code MANUAL}（用户自愿填写）视为已授权，{@code RESUME} / {@code BEHAVIOR} / {@code REVIEW}
 * （可撤回，未授权前不入画像）与 {@code PURCHASE}（M2 起按交易协议）视为未授权。
 * {@code collectedAt} 只来自快照（授权表不存采集时间，不用授权时间冒充）。</p>
 *
 * <p>纯静态装配，不查库、不写库、无实例状态。</p>
 */
final class ProfileViewAssembler {

    /** 契约六类来源（{@code ProfileSourceType} 枚举名），输出顺序固定为声明顺序。 */
    private static final List<String> SOURCE_ORDER =
            List.of("REALNAME", "RESUME", "BEHAVIOR", "REVIEW", "PURCHASE", "MANUAL");

    /** 无授权行时按协议 / 自愿语义视为已授权的来源（{@code er.md} §6.2）。 */
    private static final Set<String> AGREEMENT_AUTHORIZED = Set.of("REALNAME", "MANUAL");

    /** 密文形态 {@code keyId:base64(iv):base64(ct)}（{@code AesGcmCipher} 的输出形状）。 */
    private static final Pattern CIPHERTEXT_SHAPE =
            Pattern.compile("^[A-Za-z0-9_-]{1,32}:[A-Za-z0-9+/=]{8,}:[A-Za-z0-9+/=]{8,}$");

    private static final String AUTH_ENABLED = "ENABLED";
    private static final String AUTH_DISABLED = "DISABLED";

    /** 权重来源枚举：画像标签（内部读契约 {@code source} 三枚举之一）。 */
    static final String WEIGHT_SOURCE_PROFILE_TAG = "PROFILE_TAG";

    /** 中性权重（1 = 不改变 ASSIST / 信息流规则排序的相对次序；不臆造分数）。 */
    static final double NEUTRAL_WEIGHT = 1.0;

    /** 权重证据前缀（内部读契约示例：{@code evidence="主动完善：<维度名>"}）。 */
    static final String WEIGHT_EVIDENCE_PREFIX = "主动完善：";

    private ProfileViewAssembler() {
    }

    /**
     * 装配本人画像视图。
     *
     * @param profile 画像行（{@code null} = 尚无画像：空标签、六类来源按默认口径、ENABLED、无自述）
     * @param auths   该账户的授权行（可空，可缺来源）
     * @return 契约视图 {@link ProfileMeView}
     * @throws com.msz.profile.domain.support.ProfileBusinessException JSON 列损坏（5001）
     */
    static ProfileMeView assemble(Profile profile, List<ProfileAuth> auths) {
        List<ProfileSourceView> sources = sources(profile, auths);
        List<ProfileTagView> tags = profile == null
                ? List.of() : maskedTags(profile.getTags(), authorizedSourceNames(sources));
        String authStatus = profile != null && AUTH_DISABLED.equals(profile.getAuthStatus())
                ? AUTH_DISABLED : AUTH_ENABLED;
        List<String> interests = profile == null
                ? List.of() : ProfileJson.interests(profile.getInterests());
        String occupation = profile == null ? null : profile.getOccupation();
        String city = profile == null ? null : profile.getCity();
        String updatedAt = utcText(profile == null ? null : profile.getUpdatedAt());
        return new ProfileMeView(tags, sources, authStatus, interests, occupation, city, updatedAt);
    }

    /**
     * 从已按实时授权过滤的读路径视图派生中性权重（内部读 / feeds / guidance 的唯一派生口径）。
     *
     * <p><b>只接受 {@link #assemble} 的输出</b>：{@code tags} 已经丢弃「来源非法」与「来源未授权
     * （含已撤回）」的标签，因此未授权字段不会进入任何下游排序或权重响应。同名维度只保留第一条。</p>
     *
     * @param me 读路径装配结果（可空 → 空权重）
     * @return 不可变权重列表：每个标签维度一条 {@code 1.0} 中性权重，顺序同标签顺序
     */
    static List<ProfileWeightView> authorizedWeights(ProfileMeView me) {
        if (me == null) {
            return List.of();
        }
        Set<String> seen = new LinkedHashSet<>();
        List<ProfileWeightView> weights = new ArrayList<>();
        for (ProfileTagView tag : me.tags()) {
            if (tag == null) {
                continue;
            }
            String dimension = trimToNull(tag.name());
            if (dimension == null || !seen.add(dimension)) {
                continue;
            }
            weights.add(new ProfileWeightView(dimension, NEUTRAL_WEIGHT,
                    WEIGHT_SOURCE_PROFILE_TAG, null, null, WEIGHT_EVIDENCE_PREFIX + dimension));
        }
        return List.copyOf(weights);
    }

    /**
     * 时间列 → 契约的 {@code date-time} 文本：库内按 UTC 语义存放（{@code er.md} §6），
     * 输出为 ISO-8601 瞬时文本（{@code 2026-09-01T10:00:00Z}，与 {@code openapi.yaml} 示例同形）。
     *
     * @param time 库内时间（可空）
     * @return ISO-8601 UTC 文本；{@code null} 透传
     */
    static String utcText(LocalDateTime time) {
        return time == null ? null : time.toInstant(ZoneOffset.UTC).toString();
    }

    /**
     * 脱敏标签：丢无效来源、丢未授权（含已撤回）来源、空白归一、密文形态置 {@code null}。
     *
     * @param tagsJson          标签快照 JSON（可空）
     * @param authorizedSources 当前已授权的来源集合（来自实时授权行 &gt; 快照 &gt; 协议默认）
     */
    private static List<ProfileTagView> maskedTags(String tagsJson, Set<String> authorizedSources) {
        List<ProfileTagView> tags = new ArrayList<>();
        for (ProfileTagView raw : ProfileJson.tags(tagsJson)) {
            String name = trimToNull(raw.name());
            String source = trimToNull(raw.source());
            if (name == null || source == null || !SOURCE_ORDER.contains(source)) {
                continue;
            }
            if (!authorizedSources.contains(source)) {
                // 未授权（含已撤回）来源的字段不得进入画像读路径
                continue;
            }
            tags.add(new ProfileTagView(name, maskedValue(raw.value()), source));
        }
        return List.copyOf(tags);
    }

    /** 六类来源视图里当前已授权的来源名（授权过滤的唯一定义点）。 */
    private static Set<String> authorizedSourceNames(List<ProfileSourceView> sources) {
        Set<String> authorized = new LinkedHashSet<>();
        for (ProfileSourceView source : sources) {
            if (source != null && source.authorized() && source.source() != null) {
                authorized.add(source.source());
            }
        }
        return authorized;
    }

    /** 标签值脱敏：空白 → {@code null}；密文形态 → {@code null}（绝不回显密文原文）。 */
    private static String maskedValue(String value) {
        String text = trimToNull(value);
        if (text == null || CIPHERTEXT_SHAPE.matcher(text).matches()) {
            return null;
        }
        return text;
    }

    /** 六类来源恒输出：实时授权行 > 快照 > 协议默认。 */
    private static List<ProfileSourceView> sources(Profile profile, List<ProfileAuth> auths) {
        Map<String, ProfileJson.SourceSnapshot> snapshot = profile == null
                ? Map.of() : ProfileJson.sources(profile.getSources());
        Map<String, Boolean> live = new HashMap<>();
        if (auths != null) {
            for (ProfileAuth auth : auths) {
                if (auth == null || auth.getSourceType() == null) {
                    continue;
                }
                String sourceType = auth.getSourceType().trim();
                if (!sourceType.isEmpty()) {
                    live.put(sourceType, auth.isAuthorized());
                }
            }
        }
        List<ProfileSourceView> sources = new ArrayList<>(SOURCE_ORDER.size());
        for (String sourceType : SOURCE_ORDER) {
            ProfileJson.SourceSnapshot snap = snapshot.get(sourceType);
            Boolean authorized = live.get(sourceType);
            if (authorized == null && snap != null && snap.authorized() != null) {
                authorized = snap.authorized();
            }
            if (authorized == null) {
                authorized = AGREEMENT_AUTHORIZED.contains(sourceType);
            }
            sources.add(new ProfileSourceView(
                    sourceType, authorized, snap == null ? null : snap.collectedAt()));
        }
        return List.copyOf(sources);
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String text = value.trim();
        return text.isEmpty() ? null : text;
    }
}