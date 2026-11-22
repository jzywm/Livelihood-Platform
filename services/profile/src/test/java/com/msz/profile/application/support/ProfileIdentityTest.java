package com.msz.profile.application.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.profile.domain.support.ProfileBusinessException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.3 的身份口径用例：{@code X-User-Id} 归一（2001 / 1002）与跨账号自检（2002）。
 *
 * <p>控制器用例已覆盖「经过 HTTP 的 401/403」；这里补纯函数分支，保证错误码分段与拒绝口径不被
 * 后续改动悄悄放宽。</p>
 */
class ProfileIdentityTest {

    @Test
    @DisplayName("缺失或空白 X-User-Id → 2001（fail-closed）")
    void missingUserIdIsUnauthorized() {
        for (String header : new String[] {null, "", "   "}) {
            ProfileBusinessException error = catchThrowableOfType(
                    () -> ProfileIdentity.requireAccountId(header), ProfileBusinessException.class);
            assertThat(error).isNotNull();
            assertThat(error.code()).isEqualTo(ErrorCode.UNAUTHORIZED);
        }
    }

    @Test
    @DisplayName("非十进制 / 非正数账户号 → 1002")
    void malformedUserIdIsParamFormat() {
        for (String header : new String[] {"acc_20260825001", "1.5", "0", "-3"}) {
            ProfileBusinessException error = catchThrowableOfType(
                    () -> ProfileIdentity.requireAccountId(header), ProfileBusinessException.class);
            assertThat(error).isNotNull();
            assertThat(error.code()).as("header=%s", header).isEqualTo(ErrorCode.PARAM_FORMAT);
        }
    }

    @Test
    @DisplayName("合法账户号：去首尾空白后返回 long")
    void validUserIdIsParsed() {
        assertThat(ProfileIdentity.requireAccountId("  20260825001 ")).isEqualTo(20260825001L);
    }

    @Test
    @DisplayName("跨账号自检：不携带或等于本人 → 通过；他人 → 2002；非法 → 1002")
    void selfCheckRules() {
        assertThatCode(() -> ProfileIdentity.requireSelf(1L, null)).doesNotThrowAnyException();
        assertThatCode(() -> ProfileIdentity.requireSelf(1L, "  ")).doesNotThrowAnyException();
        assertThatCode(() -> ProfileIdentity.requireSelf(1L, "1")).doesNotThrowAnyException();

        ProfileBusinessException foreign = catchThrowableOfType(
                () -> ProfileIdentity.requireSelf(1L, "2"), ProfileBusinessException.class);
        assertThat(foreign).isNotNull();
        assertThat(foreign.code()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(foreign.getMessage()).doesNotContain("2");

        ProfileBusinessException malformed = catchThrowableOfType(
                () -> ProfileIdentity.requireSelf(1L, "acc_2"), ProfileBusinessException.class);
        assertThat(malformed).isNotNull();
        assertThat(malformed.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
    }
}