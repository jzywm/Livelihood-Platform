package com.msz.acc.infrastructure.auth;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 白名单**路径段边界**匹配的单元测试（任务 4.2）。
 *
 * <p>覆盖纵深防御要挡的两类绕过点：</p>
 * <ol>
 *   <li><b>前缀蹭白名单</b>——{@code /acc/auth/loginAny} 不得因 {@code startsWith} 命中 {@code /acc/auth/login}；</li>
 *   <li><b>路径混淆</b>——容器在路由前会解析 {@code ..}，而白名单判断用的是**原始** {@code getRequestURI()}，
 *       二者口径不一致时 {@code /acc/auth/login/../me} 会「按白名单放行、却路由到 /acc/me」。</li>
 * </ol>
 */
class AuthPathMatcherTest {

    private static final Set<String> WHITELIST =
            Set.of("/acc/auth/login", "/acc/auth/refresh", "/acc/captcha");

    @Test
    @DisplayName("命中白名单项本身及其段边界子路径")
    void ut_matchesSelfAndSubPath() {
        assertThat(AuthPathMatcher.matchesAny("/acc/auth/login", WHITELIST)).isTrue();
        assertThat(AuthPathMatcher.matchesAny("/acc/auth/login/token", WHITELIST)).isTrue();
        assertThat(AuthPathMatcher.matchesAny("/acc/captcha", WHITELIST)).isTrue();
    }

    @Test
    @DisplayName("前缀蹭白名单不被放行（/acc/auth/loginAny）")
    void ut_prefixCollisionRejected() {
        assertThat(AuthPathMatcher.matchesAny("/acc/auth/loginAny", WHITELIST)).isFalse();
        assertThat(AuthPathMatcher.matchesAny("/acc/captchaX", WHITELIST)).isFalse();
    }

    @Test
    @DisplayName("不在白名单内的路径不放行")
    void ut_notWhitelistedRejected() {
        assertThat(AuthPathMatcher.matchesAny("/acc/me", WHITELIST)).isFalse();
    }

    @Test
    @DisplayName("path 为 null 不放行；空白名单不放行")
    void ut_nullPathAndEmptyWhitelistRejected() {
        assertThat(AuthPathMatcher.matchesAny(null, WHITELIST)).isFalse();
        assertThat(AuthPathMatcher.matchesAny("/acc/auth/login", Set.of())).isFalse();
    }

    @Test
    @DisplayName("尾斜杠归一化：带尾斜杠的白名单项与请求路径等价")
    void ut_trailingSlashNormalised() {
        assertThat(AuthPathMatcher.matchesPrefix("/acc/me/", "/acc/me")).isTrue();
        assertThat(AuthPathMatcher.matchesPrefix("/acc/auth/login", "/acc/auth/login/")).isTrue();
    }

    @Test
    @DisplayName("matchesPrefix 守卫：null 路径 / null 或空前缀不命中；前缀 \"/\" 全命中")
    void ut_matchesPrefixGuards() {
        assertThat(AuthPathMatcher.matchesPrefix(null, "/acc/me")).isFalse();
        assertThat(AuthPathMatcher.matchesPrefix("/acc/me", null)).isFalse();
        assertThat(AuthPathMatcher.matchesPrefix("/acc/me", "")).isFalse();
        assertThat(AuthPathMatcher.matchesPrefix("/acc/me", "/")).isTrue();
    }

    @Test
    @DisplayName("路径混淆：点段 / 点点段 / 中间空段 / 反斜杠 均判为混淆")
    void ut_confusingPathsDetected() {
        assertThat(AuthPathMatcher.isConfusing("/acc/auth/login/../me")).isTrue();
        assertThat(AuthPathMatcher.isConfusing("/acc/./me")).isTrue();
        assertThat(AuthPathMatcher.isConfusing("/acc//me")).isTrue();
        assertThat(AuthPathMatcher.isConfusing("/acc\\me")).isTrue();
    }

    @Test
    @DisplayName("首/尾斜杠属归一化形态，不判为混淆")
    void ut_leadingTrailingSlashNotConfusing() {
        assertThat(AuthPathMatcher.isConfusing("/acc/me/")).isFalse();
        assertThat(AuthPathMatcher.isConfusing("/acc/me")).isFalse();
    }

    @Test
    @DisplayName("混淆路径即使落在白名单前缀下也被拒绝（纵深防御）")
    void ut_confusingPathRejectedEvenIfWhitelisted() {
        assertThat(AuthPathMatcher.matchesAny("/acc/auth/login/../me", WHITELIST)).isFalse();
        assertThat(AuthPathMatcher.matchesAny("/acc/auth//login", WHITELIST)).isFalse();
    }
}
