package com.msz.cred.controller.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.support.CredBusinessException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/**
 * {@link CredRequests#requireRegulator} 监管校验（design D6）：仅 {@code REGULATOR} 通过，
 * 其它角色 2002，上下文缺失 2001。
 */
class CredRequestsRoleTest {

    @Test
    void merchantRoleIsRejectedWith2002() {
        MockHttpServletRequest request = requestWith(new AuthContext("acc_1001", Role.MERCHANT, false, null));

        assertThatThrownBy(() -> CredRequests.requireRegulator(request))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.FORBIDDEN));
    }

    @Test
    void everyNonRegulatorRoleIsRejectedWith2002() {
        for (Role role : Role.values()) {
            if (role == Role.REGULATOR) {
                continue;
            }
            MockHttpServletRequest request = requestWith(new AuthContext("acc_1001", role, false, null));

            assertThatThrownBy(() -> CredRequests.requireRegulator(request))
                    .as("角色 %s 必须 2002", role)
                    .isInstanceOfSatisfying(CredBusinessException.class,
                            e -> assertThat(e.code()).isEqualTo(ErrorCode.FORBIDDEN));
        }
    }

    @Test
    void regulatorPassesAndContextIsReturned() {
        AuthContext context = new AuthContext("acc_9001", Role.REGULATOR, true, "jti-9");
        MockHttpServletRequest request = requestWith(context);

        assertThatCode(() -> CredRequests.requireRegulator(request)).doesNotThrowAnyException();
        assertThat(CredRequests.requireRegulator(request)).isSameAs(context);
    }

    @Test
    void missingAuthContextThrows2001() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants/audit");

        assertThatThrownBy(() -> CredRequests.requireRegulator(request))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.UNAUTHORIZED));
    }

    @Test
    void blankAccountIdWithRegulatorRoleThrows2001() {
        MockHttpServletRequest request = requestWith(new AuthContext("  ", Role.REGULATOR, false, null));

        assertThatThrownBy(() -> CredRequests.requireRegulator(request))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.UNAUTHORIZED));
    }

    @Test
    void nullRoleIsRejectedWith2002() {
        MockHttpServletRequest request = requestWith(new AuthContext("acc_1001", null, false, null));

        assertThatThrownBy(() -> CredRequests.requireRegulator(request))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.FORBIDDEN));
    }

    @Test
    void regulatorLiteralMatchesDomainRoleName() {
        // controller 层按 07 号 §2.1 不 import domain/model，故用字面量比对；此处断言逐字一致。
        assertThat(CredRequests.REGULATOR_ROLE).isEqualTo(Role.REGULATOR.name());
    }

    private static MockHttpServletRequest requestWith(AuthContext context) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/cred/merchants/audit");
        request.setAttribute(CredRequests.ATTR_AUTH_CONTEXT, context);
        return request;
    }
}