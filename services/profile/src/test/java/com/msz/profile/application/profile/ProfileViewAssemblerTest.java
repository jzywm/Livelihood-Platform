package com.msz.profile.application.profile;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.pojo.vo.ProfileMeView;
import com.msz.profile.pojo.vo.ProfileSourceView;
import com.msz.profile.pojo.vo.ProfileTagView;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 视图装配用例（任务 3.1 的脱敏与来源口径）：标签掩码、六类来源的优先级与默认值、开关与自述透出。
 *
 * <p>控制器用例覆盖「经 HTTP 的端到端」；这里补纯装配分支（快照兜底、未知来源丢弃、DISABLED 等），
 * 保证脱敏规则不被后续改动放宽。</p>
 */
class ProfileViewAssemblerTest {

    private static final long ACCOUNT = 20260825001L;
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-09-01T10:00:00");

    @Test
    @DisplayName("无画像行：空标签、六类来源默认口径、ENABLED、无自述、updatedAt 为 null")
    void absentProfileYieldsEmptyView() {
        ProfileMeView view = ProfileViewAssembler.assemble(null, List.of());

        assertThat(view.tags()).isEmpty();
        assertThat(view.sources()).extracting(ProfileSourceView::source)
                .containsExactly("REALNAME", "RESUME", "BEHAVIOR", "REVIEW", "PURCHASE", "MANUAL");
        assertThat(view.sources()).filteredOn(source -> source.authorized())
                .extracting(ProfileSourceView::source)
                .as("无授权行时只有按协议 / 自愿的来源视为已授权")
                .containsExactly("REALNAME", "MANUAL");
        assertThat(view.authStatus()).isEqualTo("ENABLED");
        assertThat(view.interests()).isEmpty();
        assertThat(view.occupation()).isNull();
        assertThat(view.city()).isNull();
        assertThat(view.updatedAt()).isNull();
    }

    @Test
    @DisplayName("标签脱敏：密文形态值置 null、空白值置 null、未知来源与缺名字段丢弃")
    void tagsAreMasked() {
        Profile profile = profile();
        profile.setTags("["
                + "{\"name\":\"年龄段\",\"value\":\"k1:AAAAAAAAAAAAAAAA:BBBBBBBBBBBBBBBB\",\"source\":\"REALNAME\"},"
                + "{\"name\":\"品类偏好\",\"value\":\"  \",\"source\":\"BEHAVIOR\"},"
                + "{\"name\":\" \",\"value\":\"x\",\"source\":\"BEHAVIOR\"},"
                + "{\"name\":\"学历带\",\"value\":\"本科\",\"source\":\"UNKNOWN\"},"
                + "{\"name\":\"职业\",\"value\":\" 餐饮经营者 \",\"source\":\"MANUAL\"}]");

        ProfileMeView view = ProfileViewAssembler.assemble(profile, List.of(auth("BEHAVIOR", true)));

        assertThat(view.tags()).containsExactly(
                new ProfileTagView("年龄段", null, "REALNAME"),
                new ProfileTagView("品类偏好", null, "BEHAVIOR"),
                new ProfileTagView("职业", "餐饮经营者", "MANUAL"));
    }

    @Test
    @DisplayName("B1 授权过滤：已撤回来源的标签不进视图；authorizedWeights 复用同一份过滤结果")
    void revokedSourceTagsAreDroppedAndWeightsFollowAuthorizedTags() {
        Profile profile = profile();
        profile.setTags("["
                + "{\"name\":\"品类偏好\",\"value\":\"农资/食材\",\"source\":\"BEHAVIOR\"},"
                + "{\"name\":\"职业\",\"value\":\"餐饮经营者\",\"source\":\"MANUAL\"}]");
        List<ProfileAuth> auths = List.of(auth("BEHAVIOR", false));

        ProfileMeView revoked = ProfileViewAssembler.assemble(profile, auths);

        assertThat(revoked.tags()).extracting(ProfileTagView::source).containsExactly("MANUAL");
        assertThat(ProfileViewAssembler.authorizedWeights(revoked))
                .extracting(weight -> weight.factorCode()).containsExactly("职业");

        // 重新授权 → 标签与权重同时恢复（同一份过滤实现，不会一边恢复一边不恢复）
        ProfileMeView reauthorized = ProfileViewAssembler.assemble(
                profile, List.of(auth("BEHAVIOR", true)));
        assertThat(reauthorized.tags()).extracting(ProfileTagView::source)
                .containsExactly("BEHAVIOR", "MANUAL");
        assertThat(ProfileViewAssembler.authorizedWeights(reauthorized))
                .extracting(weight -> weight.factorCode()).containsExactly("品类偏好", "职业");
    }

    @Test
    @DisplayName("六类来源：实时授权行 > 快照 > 协议默认；collectedAt 只取快照")
    void sourceAuthorizationPreferences() {
        Profile profile = profile();
        profile.setSources("[{\"source\":\"BEHAVIOR\",\"authorized\":true,"
                + "\"collectedAt\":\"2026-09-01T10:00:00Z\"},"
                + "{\"source\":\"RESUME\",\"authorized\":true}]");
        // 实时授权行把 BEHAVIOR 撤回（应压过快照里的 true）
        List<ProfileAuth> auths = List.of(auth("BEHAVIOR", false), auth("REVIEW", true));

        List<ProfileSourceView> sources = ProfileViewAssembler.assemble(profile, auths).sources();

        ProfileSourceView behavior = sourceOf(sources, "BEHAVIOR");
        assertThat(behavior.authorized()).isFalse();
        assertThat(behavior.collectedAt()).isEqualTo("2026-09-01T10:00:00Z");
        assertThat(sourceOf(sources, "REVIEW").authorized()).isTrue();
        assertThat(sourceOf(sources, "RESUME").authorized()).isTrue();
        assertThat(sourceOf(sources, "PURCHASE").authorized()).isFalse();
    }

    @Test
    @DisplayName("DISABLED 画像开关原样输出；自述与更新时间透出")
    void disabledAuthStatusIsExposed() {
        Profile profile = profile();
        profile.setAuthStatus("DISABLED");
        profile.setInterests("[\"有机食材\"]");
        profile.setOccupation("餐饮经营者");
        profile.setCity("石家庄");

        ProfileMeView view = ProfileViewAssembler.assemble(profile, List.of());

        assertThat(view.authStatus()).isEqualTo("DISABLED");
        assertThat(view.interests()).containsExactly("有机食材");
        assertThat(view.occupation()).isEqualTo("餐饮经营者");
        assertThat(view.city()).isEqualTo("石家庄");
        assertThat(view.updatedAt()).isEqualTo("2026-09-01T10:00:00Z");
    }

    private static ProfileSourceView sourceOf(List<ProfileSourceView> sources, String source) {
        return sources.stream().filter(view -> view.source().equals(source)).findFirst().orElseThrow();
    }

    private static Profile profile() {
        Profile profile = new Profile();
        profile.setAccountId(ACCOUNT);
        profile.setAuthStatus("ENABLED");
        profile.setStatus("ACTIVE");
        profile.setCreatedAt(T0);
        profile.setUpdatedAt(T0);
        return profile;
    }

    private static ProfileAuth auth(String sourceType, boolean authorized) {
        ProfileAuth auth = new ProfileAuth();
        auth.setAccountId(ACCOUNT);
        auth.setSourceType(sourceType);
        auth.setAuthorized(authorized);
        return auth;
    }
}