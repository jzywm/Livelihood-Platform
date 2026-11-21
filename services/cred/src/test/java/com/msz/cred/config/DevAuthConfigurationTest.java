package com.msz.cred.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.cred.infrastructure.auth.TrustedHeaderAuthFilter;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;

class DevAuthConfigurationTest {

    @Test
    void registersFilterOnlyInDevProfile() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.getEnvironment().setActiveProfiles("dev");
            context.register(DevAuthConfiguration.class);
            context.refresh();

            assertThat(context.getBeansOfType(TrustedHeaderAuthFilter.class)).hasSize(1);
        }
    }

    @Test
    void doesNotRegisterFilterOutsideDevProfile() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.register(DevAuthConfiguration.class);
            context.refresh();

            assertThat(context.getBeansOfType(TrustedHeaderAuthFilter.class)).isEmpty();
        }
    }
}