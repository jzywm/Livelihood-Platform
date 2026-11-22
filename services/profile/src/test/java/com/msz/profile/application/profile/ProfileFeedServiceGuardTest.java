package com.msz.profile.application.profile;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.pojo.entity.Profile;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 7.1 的应用层单元用例：未成年守卫与模板排序口径（不经过 HTTP，不连库）。
 *
 * <p><b>为什么单独一个类</b>：未成年标识首版恒 {@code false}（design D8：ACC 内部实名不提供出生日期，
 * 不臆造年龄），因此 <b>端到端用例（{@link com.msz.profile.controller.ProfileFeedControllerTest}）
 * 无法构造 {@code minorFlag=true}</b>。spec「未成年人 MUST NOT 因行为数据获得差异化内容」要求代码路径
 * 上存在该守卫，所以这里直接对守卫方法本身断言：{@code minorFlag=true} → 一律不许个性化。</p>
 */
class ProfileFeedServiceGuardTest {

    @Test
    @DisplayName("7.1 未成年守卫：minorFlag=true 时一律关闭个性化（即使有画像权重），当前首版恒 false")
    void minorFlagDisablesPersonalization() {
        Profile profile = enabledActiveProfile();

        // 当前实现 minorFlag 恒 false（design D8），但守卫必须在代码路径上：
        // 一旦内部读返回 true，行为/画像权重不得造成差异化内容
        assertThat(ProfileFeedService.personalizationAllowed(true, profile, 2)).isFalse();
        assertThat(ProfileFeedService.personalizationAllowed(false, profile, 2))
                .as("非未成年且有个性化权重：允许个性化").isTrue();
    }

    @Test
    @DisplayName("7.1 关闭个性化 / 画像已删除 / 无可用权重 → 不许个性化（返回通用内容）")
    void otherDegradationsDisablePersonalization() {
        Profile disabled = enabledActiveProfile();
        disabled.setAuthStatus("DISABLED");
        assertThat(ProfileFeedService.personalizationAllowed(false, disabled, 2)).isFalse();

        Profile deleted = enabledActiveProfile();
        deleted.setStatus("DELETED");
        assertThat(ProfileFeedService.personalizationAllowed(false, deleted, 2)).isFalse();

        assertThat(ProfileFeedService.personalizationAllowed(false, null, 2))
                .as("无画像行 → 通用内容").isFalse();
        assertThat(ProfileFeedService.personalizationAllowed(false, enabledActiveProfile(), 0))
                .as("空权重 → 通用内容（与纯规则排序一致）").isFalse();
    }

    @Test
    @DisplayName("7.1 模板排序：角色匹配优先，其后按画像维度命中数，最后按声明顺序（稳定）")
    void templatesOrderByRoleThenDimensions() {
        // 无权重：纯角色顺序，商户口径按声明顺序
        List<String> generic = ProfileFeedTemplates.orderFeeds("MERCHANT", Map.of()).stream()
                .map(ProfileFeedTemplates.FeedTemplate::feedId).toList();
        assertThat(generic.subList(0, 3)).containsExactly(
                "feed_merchant_policy", "feed_merchant_health_cert", "feed_merchant_inspection");

        // 有「品类偏好」权重：同角色内命中该维度的模板提前，但角色分仍压过跨角色模板
        List<String> weighted = ProfileFeedTemplates.orderFeeds(
                        "MERCHANT", Map.of("品类偏好", 1.0)).stream()
                .map(ProfileFeedTemplates.FeedTemplate::feedId).toList();
        assertThat(weighted.get(0)).isEqualTo("feed_merchant_inspection");
        assertThat(weighted.indexOf("feed_merchant_inspection"))
                .as("跨角色模板（供应商）即使命中维度也不越过本角色模板")
                .isLessThan(weighted.indexOf("feed_supplier_qualification"));
        assertThat(weighted).hasSameSizeAs(generic);
        assertThat(weighted).containsExactlyInAnyOrderElementsOf(generic);

        // 同一输入重复排序结果稳定（可复现）
        assertThat(ProfileFeedTemplates.orderFeeds("MERCHANT", Map.of("品类偏好", 1.0)).stream()
                .map(ProfileFeedTemplates.FeedTemplate::feedId).toList()).isEqualTo(weighted);
    }

    private static Profile enabledActiveProfile() {
        Profile profile = new Profile();
        profile.setAccountId(20260825001L);
        profile.setAuthStatus("ENABLED");
        profile.setStatus("ACTIVE");
        return profile;
    }
}