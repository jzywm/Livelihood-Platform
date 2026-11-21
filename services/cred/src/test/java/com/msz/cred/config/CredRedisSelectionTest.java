package com.msz.cred.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.redis.StringRedisOps;
import com.msz.cred.infrastructure.redis.InMemoryStringRedisOps;
import org.junit.jupiter.api.Test;

class CredRedisSelectionTest {

    private final CredConfiguration configuration = new CredConfiguration();

    @Test
    void emptyUriWithTestSwitchUsesInMemory() {
        CredProperties properties = new CredProperties();
        properties.setRedisUri("");
        properties.setAllowInMemoryRedis(true);

        StringRedisOps ops = configuration.stringRedisOps(properties);

        assertThat(ops).isInstanceOf(InMemoryStringRedisOps.class);
    }

    @Test
    void emptyUriWithoutSwitchFailsFast() {
        CredProperties properties = new CredProperties();
        properties.setRedisUri("");
        properties.setAllowInMemoryRedis(false);

        assertThatThrownBy(() -> configuration.stringRedisOps(properties))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("CRED_REDIS_URI");
    }
}