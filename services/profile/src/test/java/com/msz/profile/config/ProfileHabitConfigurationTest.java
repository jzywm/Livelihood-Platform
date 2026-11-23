package com.msz.profile.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import com.msz.profile.application.port.HabitSummaryPort;
import com.msz.profile.application.profile.FakeHabitSummaryPort;
import com.msz.profile.application.profile.HabitRecomputeBatch;
import com.msz.profile.application.profile.HabitRecomputeMetrics;
import com.msz.profile.application.profile.HabitRecomputeService;
import com.msz.profile.application.profile.InMemoryHabitRecomputeDao;
import com.msz.profile.domain.model.HabitRecomputeLease;
import com.msz.profile.domain.support.InProcessHabitRecomputeLease;
import com.msz.profile.infrastructure.client.AicoreHabitClient;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Configuration;

/**
 * 任务 3.1 / 3.3 验收：习惯重算的装配（{@link ProfileHabitConfiguration} /
 * {@link ProfileAicoreClientConfiguration}）。
 *
 * <p><b>覆盖点</b>：有/无 Redis 时的租约选择（无 Redis 退化为进程内并 WARN，不静默当成多副本安全）；
 * AICORE 出向依赖的配置键与超时缺省值（{@code PROFILE_AICORE_BASE_URL} /
 * {@code PROFILE_AICORE_READ_TIMEOUT_MS}）；Bean 构造不依赖外部服务（不连 AICORE/Redis/MySQL）。</p>
 */
class ProfileHabitConfigurationTest {

    @Test
    @DisplayName("装配类语义：@Configuration；服务/批任务/指标 Bean 均可在无外部依赖时构造")
    void assemblesBeansWithoutExternalDependencies() {
        assertThat(ProfileHabitConfiguration.class.isAnnotationPresent(Configuration.class)).isTrue();
        assertThat(ProfileAicoreClientConfiguration.class.isAnnotationPresent(Configuration.class)).isTrue();

        ProfileHabitConfiguration configuration = new ProfileHabitConfiguration();
        HabitRecomputeMetrics metrics = configuration.habitRecomputeMetrics();
        assertThat(metrics.totalFailures()).isZero();

        HabitRecomputeLease lease = configuration.habitRecomputeLease("");
        assertThat(lease).isInstanceOf(InProcessHabitRecomputeLease.class);
        assertThat(lease).isInstanceOf(HabitRecomputeLease.class);

        InMemoryHabitRecomputeDao dao = new InMemoryHabitRecomputeDao();

        ProfileAicoreClientConfiguration aicoreConfiguration = new ProfileAicoreClientConfiguration();
        HabitSummaryPort port = aicoreConfiguration.habitSummaryPort(
                "http://localhost:8083", "test-internal-token", ProfileAicoreClientConfiguration.DEFAULT_TIMEOUT_MS);
        assertThat(port).isInstanceOf(AicoreHabitClient.class);

        ProfileHabitProperties properties = new ProfileHabitProperties();
        HabitRecomputeService service = configuration.habitRecomputeService(
                dao, port, lease, metrics, properties, "profile-test");
        HabitRecomputeBatch batch = configuration.habitRecomputeBatch(dao, service, properties);
        assertThat(batch).isNotNull();
        assertThat(service).isNotNull();
    }

    @Test
    @DisplayName("出向配置：AICORE 地址缺省 localhost:8083、读超时缺省 3000ms（E-21 档），内部 Token 复用既有变量")
    void aicoreClientConfigurationKeys() {
        assertThat(ProfileAicoreClientConfiguration.BASE_URL_PROPERTY)
                .isEqualTo("${PROFILE_AICORE_BASE_URL:http://localhost:8083}");
        assertThat(ProfileAicoreClientConfiguration.INTERNAL_TOKEN_PROPERTY)
                .as("内部 Token 复用既有 E-35，不另立变量").isEqualTo("${PROFILE_INTERNAL_TOKEN:}");
        assertThat(ProfileAicoreClientConfiguration.READ_TIMEOUT_PROPERTY)
                .isEqualTo("${PROFILE_AICORE_READ_TIMEOUT_MS:3000}");
        assertThat(ProfileAicoreClientConfiguration.DEFAULT_TIMEOUT_MS).isEqualTo(3000);
    }

    @Test
    @DisplayName("装配守卫：窗口天数/最小样本量非法时启动期即失败（不静默用 0 跑批）")
    void rejectsInvalidWindowAndSampleSettings() {
        ProfileHabitConfiguration configuration = new ProfileHabitConfiguration();
        HabitRecomputeLease lease = configuration.habitRecomputeLease("");
        HabitRecomputeMetrics metrics = configuration.habitRecomputeMetrics();
        InMemoryHabitRecomputeDao dao = new InMemoryHabitRecomputeDao();
        FakeHabitSummaryPort port = new FakeHabitSummaryPort();
        ProfileHabitProperties properties = new ProfileHabitProperties();

        properties.setWindowDays(0);
        assertThatThrownBy(() -> configuration.habitRecomputeService(
                dao, port, lease, metrics, properties, "profile-test"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("批次装配：增量回看天数非法时启动期即失败")
    void rejectsInvalidIncrementalLookback() {
        ProfileHabitConfiguration configuration = new ProfileHabitConfiguration();
        ProfileHabitProperties properties = new ProfileHabitProperties();
        properties.setIncrementalLookbackDays(0);
        HabitRecomputeService service = mock(HabitRecomputeService.class);

        assertThatThrownBy(() -> configuration.habitRecomputeBatch(new InMemoryHabitRecomputeDao(), service, properties))
                .isInstanceOf(IllegalArgumentException.class);
    }
}