package com.msz.profile.application.profile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.dto.ProfileUpdateRequest;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.pojo.vo.ProfileMeView;
import com.msz.profile.pojo.vo.ProfileUpdateView;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.exceptions.PersistenceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.1 / 3.2 的应用层用例（不经过 HTTP，直接验证编排与事务口径）。
 *
 * <p>与 {@code ProfileMeControllerTest} 互补：这里断言「首次主动完善自动建档」「空数组清空兴趣」
 * 「列损坏 5001」「审计失败上抛」「审计 ID 来自唯一发号源」等控制器用例不便表达的分支。</p>
 */
class ProfileMeServiceTest {

    private static final long ACCOUNT = 20260825001L;
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-09-01T10:00:00");

    private InMemoryProfileDao store;
    private ProfileMeService service;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileDao();
        service = new ProfileMeService(store, new ProfileAuditIdSource());
    }

    @Test
    @DisplayName("3.2 尚无画像时主动完善自动建档（回读确认存在），并写一条 UPDATE 审计")
    void updateCreatesProfileRowWhenAbsent() {
        ProfileUpdateView view = service.update(ACCOUNT,
                new ProfileUpdateRequest(List.of("茶饮"), "茶馆老板", "保定", null));

        assertThat(view.status()).isEqualTo(ProfileMeService.STATUS_UPDATED);
        assertThat(view.updatedAt()).isNotNull();

        Profile created = store.profileOf(ACCOUNT);
        assertThat(created).isNotNull();
        assertThat(created.getAccountId()).isEqualTo(ACCOUNT);
        assertThat(created.getOccupation()).isEqualTo("茶馆老板");
        assertThat(created.getCity()).isEqualTo("保定");
        assertThat(created.getInterests()).isEqualTo("[\"茶饮\"]");
        assertThat(created.getAuthStatus()).isEqualTo("ENABLED");
        assertThat(created.getStatus()).isEqualTo("ACTIVE");
        assertThat(created.getUpdatedAt()).isNotNull();
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo(ProfileMeService.ACTION_UPDATE);
        assertThat(store.transactions).isEqualTo(1);
    }

    @Test
    @DisplayName("3.2 空数组 = 清空兴趣，其余自述沿用原值")
    void emptyInterestsClearsTheList() {
        store.seedProfile(profile("[\"有机食材\"]", "餐饮经营者", "石家庄"));

        service.update(ACCOUNT, new ProfileUpdateRequest(List.of(), null, null, null));

        assertThat(store.profileOf(ACCOUNT).getInterests()).isEqualTo("[]");
        assertThat(store.profileOf(ACCOUNT).getOccupation()).isEqualTo("餐饮经营者");
        assertThat(store.profileOf(ACCOUNT).getCity()).isEqualTo("石家庄");
    }

    @Test
    @DisplayName("3.2 空白职业/城市视为未提供：不清空既有值，其余字段照常写入")
    void blankTextTreatedAsAbsent() {
        store.seedProfile(profile("[]", "餐饮经营者", "石家庄"));

        service.update(ACCOUNT, new ProfileUpdateRequest(List.of("茶饮"), "   ", "  ", null));

        assertThat(store.profileOf(ACCOUNT).getOccupation()).isEqualTo("餐饮经营者");
        assertThat(store.profileOf(ACCOUNT).getCity()).isEqualTo("石家庄");
        assertThat(store.profileOf(ACCOUNT).getInterests()).isEqualTo("[\"茶饮\"]");
    }

    @Test
    @DisplayName("3.1 标签列损坏 → 5001（不静默返回空画像）")
    void viewFailsFastOnCorruptTagsColumn() {
        Profile broken = profile("[]", null, null);
        broken.setTags("not-a-json");
        store.seedProfile(broken);

        ProfileBusinessException error = catchThrowableOfType(() -> service.view(ACCOUNT),
                ProfileBusinessException.class);

        assertThat(error).isNotNull();
        assertThat(error.code()).isEqualTo(ErrorCode.DB_ERROR);
        assertThat(store.audits).as("解析失败发生在审计写入前，不落半条审计").isEmpty();
    }

    @Test
    @DisplayName("3.1 审计写入失败 → 异常上抛（读事务整体失败，不吞异常）")
    void viewPropagatesAuditFailure() {
        store.seedProfile(profile("[]", null, null));
        store.failAuditInsert = true;

        PersistenceException error = catchThrowableOfType(() -> service.view(ACCOUNT),
                PersistenceException.class);

        assertThat(error).isNotNull();
        assertThat(store.audits).isEmpty();
    }

    @Test
    @DisplayName("3.1 审计 ID 来自唯一发号源：连续两次查看得到两个不同的雪花 ID")
    void auditIdsComeFromSingleIdSource() {
        store.seedProfile(profile("[]", null, null));

        service.view(ACCOUNT);
        service.view(ACCOUNT);

        assertThat(store.audits).hasSize(2);
        assertThat(store.audits.get(0).getAuditId()).isPositive();
        assertThat(store.audits.get(1).getAuditId())
                .isGreaterThan(store.audits.get(0).getAuditId());
        assertThat(store.transactions).isEqualTo(2);
    }

    @Test
    @DisplayName("3.1 视图按契约口径组装：脱敏标签 + 六类来源 + 开关 + 自述 + 更新时间")
    void viewAssemblesContractShape() {
        store.seedProfile(profile("[\"有机食材\"]", "餐饮经营者", "石家庄"));
        store.seedAuth(auth("BEHAVIOR", true));

        ProfileMeView view = service.view(ACCOUNT);

        assertThat(view.tags()).hasSize(1);
        assertThat(view.tags().get(0).name()).isEqualTo("品类偏好");
        assertThat(view.tags().get(0).value()).isEqualTo("农资/食材");
        assertThat(view.sources()).hasSize(6);
        assertThat(view.authStatus()).isEqualTo("ENABLED");
        assertThat(view.interests()).containsExactly("有机食材");
        assertThat(view.occupation()).isEqualTo("餐饮经营者");
        assertThat(view.city()).isEqualTo("石家庄");
        assertThat(view.updatedAt()).isEqualTo("2026-09-01T10:00:00Z");
    }

    private static Profile profile(String interests, String occupation, String city) {
        Profile profile = new Profile();
        profile.setAccountId(ACCOUNT);
        profile.setTags("[{\"name\":\"品类偏好\",\"value\":\"农资/食材\",\"source\":\"BEHAVIOR\"}]");
        profile.setAuthStatus("ENABLED");
        profile.setInterests(interests);
        profile.setOccupation(occupation);
        profile.setCity(city);
        profile.setStatus("ACTIVE");
        profile.setCreatedAt(T0);
        profile.setUpdatedAt(T0);
        return profile;
    }

    private static ProfileAuth auth(String sourceType, boolean authorized) {
        ProfileAuth auth = new ProfileAuth();
        auth.setAuthId(1L);
        auth.setAccountId(ACCOUNT);
        auth.setSourceType(sourceType);
        auth.setAuthorized(authorized);
        return auth;
    }
}