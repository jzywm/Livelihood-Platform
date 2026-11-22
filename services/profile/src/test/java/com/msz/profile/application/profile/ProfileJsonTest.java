package com.msz.profile.application.profile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.vo.ProfileTagView;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * JSON 列编解码用例（{@code profile.tags} / {@code sources} / {@code interests}）。
 *
 * <p>重点是「列内容不可信时一律 5001、不静默降级」：静默降级会把损坏的画像显示成空画像。</p>
 */
class ProfileJsonTest {

    @Test
    @DisplayName("空值 / 空串 / 空白 → 空集合（尚未写入是合法状态）")
    void blankInputsYieldEmptyCollections() {
        assertThat(ProfileJson.tags(null)).isEmpty();
        assertThat(ProfileJson.tags("  ")).isEmpty();
        assertThat(ProfileJson.sources(null)).isEmpty();
        assertThat(ProfileJson.interests(null)).isEmpty();
        assertThat(ProfileJson.interests(" ")).isEmpty();
    }

    @Test
    @DisplayName("tags：按契约三字段解析，缺 value 时为 null")
    void tagsAreParsedPerContract() {
        List<ProfileTagView> tags = ProfileJson.tags(
                "[{\"name\":\"职业\",\"value\":\"餐饮经营者\",\"source\":\"MANUAL\"},"
                        + "{\"name\":\"年龄段\",\"source\":\"REALNAME\"}]");

        assertThat(tags).hasSize(2);
        assertThat(tags.get(0)).isEqualTo(new ProfileTagView("职业", "餐饮经营者", "MANUAL"));
        assertThat(tags.get(1).value()).isNull();
    }

    @Test
    @DisplayName("tags 损坏 → 5001（不是数组 / 元素不是对象 / 非法 JSON）")
    void corruptTagsFailWithDbError() {
        for (String json : new String[] {"not-json", "{\"name\":\"x\"}", "[1]"}) {
            ProfileBusinessException error = catchThrowableOfType(
                    () -> ProfileJson.tags(json), ProfileBusinessException.class);
            assertThat(error).as("json=%s", json).isNotNull();
            assertThat(error.code()).isEqualTo(ErrorCode.DB_ERROR);
        }
    }

    @Test
    @DisplayName("sources：解析授权状态与采集时间；缺 source / 非数组 → 5001")
    void sourcesAreParsedPerContract() {
        Map<String, ProfileJson.SourceSnapshot> snapshot = ProfileJson.sources(
                "[{\"source\":\"BEHAVIOR\",\"authorized\":true,\"collectedAt\":\"2026-09-01T10:00:00Z\"},"
                        + "{\"source\":\"REVIEW\"}]");

        assertThat(snapshot.get("BEHAVIOR").authorized()).isTrue();
        assertThat(snapshot.get("BEHAVIOR").collectedAt()).isEqualTo("2026-09-01T10:00:00Z");
        assertThat(snapshot.get("REVIEW").authorized()).isNull();
        assertThat(snapshot.get("REVIEW").collectedAt()).isNull();

        for (String json : new String[] {"{}", "[{\"authorized\":true}]"}) {
            ProfileBusinessException error = catchThrowableOfType(
                    () -> ProfileJson.sources(json), ProfileBusinessException.class);
            assertThat(error).as("json=%s", json).isNotNull();
            assertThat(error.code()).isEqualTo(ErrorCode.DB_ERROR);
        }
    }

    @Test
    @DisplayName("interests：只保留非空文本；序列化往返一致；非数组 → 5001")
    void interestsRoundTripAndErrors() {
        assertThat(ProfileJson.interests("[\"有机食材\",\"\",null,\"茶饮\"]"))
                .containsExactly("有机食材", "茶饮");
        assertThat(ProfileJson.interestsJson(List.of("有机食材", "茶饮")))
                .isEqualTo("[\"有机食材\",\"茶饮\"]");
        assertThat(ProfileJson.interestsJson(List.of())).isEqualTo("[]");
        assertThat(ProfileJson.interests(ProfileJson.interestsJson(List.of("有机食材"))))
                .containsExactly("有机食材");

        ProfileBusinessException error = catchThrowableOfType(
                () -> ProfileJson.interests("{\"a\":1}"), ProfileBusinessException.class);
        assertThat(error).isNotNull();
        assertThat(error.code()).isEqualTo(ErrorCode.DB_ERROR);
    }
}