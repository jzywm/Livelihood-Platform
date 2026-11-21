package com.msz.cred.infrastructure.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.cred.application.port.AccPort;
import com.msz.cred.application.port.AccPort.RealnameProfile;
import com.msz.cred.application.port.AccPort.RealnameState;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;

class StubAccPortTest {

    private final StubAccPort port = new StubAccPort();

    @Test
    void anyAccountReturnsVerifiedWithFixedBirthDateNameAndIdNo() {
        RealnameProfile profile = port.realnameProfile("acc_1");

        assertThat(profile.state()).isEqualTo(RealnameState.VERIFIED);
        assertThat(profile.verified()).isTrue();
        assertThat(profile.birthDate()).isEqualTo(LocalDate.of(1990, 1, 1));
        assertThat(profile.name()).isNotBlank();
        assertThat(profile.idNo()).isNotBlank().matches("\\d{18}");
    }

    @Test
    void blankAndNullAccountDoNotThrowAndReturnSameProfile() {
        RealnameProfile blank = port.realnameProfile("");
        RealnameProfile nul = port.realnameProfile(null);
        RealnameProfile other = port.realnameProfile("acc_other");

        assertThat(blank).isEqualTo(other);
        assertThat(nul).isEqualTo(other);
        assertThat(blank.verified()).isTrue();
    }

    /**
     * 3001 闸门分支的单测注入形态：实现方返回 INCOMPLETE 时 {@code verified()} 必须为 false，
     * 闸门据此拒绝入驻（真实 ACC 接口未定档，只能在单测覆盖该分支）。
     */
    @Test
    void incompleteInjectionIsNotVerified() {
        AccPort incomplete = accountId ->
                new RealnameProfile(RealnameState.INCOMPLETE, null, null, null);

        RealnameProfile profile = incomplete.realnameProfile("acc_1");

        assertThat(profile.state()).isEqualTo(RealnameState.INCOMPLETE);
        assertThat(profile.verified()).isFalse();
        assertThat(profile.birthDate()).isNull();
    }

    @Test
    void unknownStateIsNotVerified() {
        assertThat(new RealnameProfile(RealnameState.UNKNOWN, null, null, null).verified()).isFalse();
    }

    /** 不合法入参（state 为 null）的行为固定：不抛异常，{@code verified()} 为 false。 */
    @Test
    void nullStateProfileIsNotVerifiedAndKeepsNullFields() {
        RealnameProfile profile = new RealnameProfile(null, null, null, null);

        assertThat(profile.verified()).isFalse();
        assertThat(profile.state()).isNull();
        assertThat(profile.birthDate()).isNull();
        assertThat(profile.name()).isNull();
        assertThat(profile.idNo()).isNull();
    }
}