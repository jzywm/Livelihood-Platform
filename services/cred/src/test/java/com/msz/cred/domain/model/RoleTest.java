package com.msz.cred.domain.model;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class RoleTest {

    @Test
    void parsesAllSixRolesCaseInsensitively() {
        for (Role role : Role.values()) {
            assertThat(Role.from(role.name())).isEqualTo(role);
            assertThat(Role.from(role.name().toLowerCase())).isEqualTo(role);
        }
    }

    @Test
    void rejectsUnknownRole() {
        assertThatThrownBy(() -> Role.from("EMPLOYER"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("未知角色");
    }

    @Test
    void rejectsBlankRole() {
        assertThatThrownBy(() -> Role.from(" "))
                .isInstanceOf(IllegalArgumentException.class);
    }
}