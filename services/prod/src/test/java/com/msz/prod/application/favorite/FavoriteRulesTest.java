package com.msz.prod.application.favorite;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.domain.support.ProdBusinessException;
import java.time.Instant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 收藏规则（{@link FavoriteRules}）的边界分支：目标类型白名单、编号列宽、名称快照裁剪、
 * 当月/上月的 UTC 月初窗口。
 *
 * <p>跨月去重依赖 {@link FavoriteRules#hotMonths(Instant)} 的月初计算，算错一天就会漏掉
 * 「上个月的最后一天」这条重复收藏，因此这里按 UTC 月末/月初两个方向各断言一次。</p>
 */
class FavoriteRulesTest {

    @Test
    @DisplayName("targetType：必填，空白与枚举外一律 1002")
    void targetTypeWhitelist() {
        ProdBusinessException nullRaw = catchThrowableOfType(
                () -> FavoriteRules.requireTargetType(null), ProdBusinessException.class);
        assertThat(nullRaw).isNotNull();
        assertThat(nullRaw.code()).isEqualTo(ErrorCode.PARAM_FORMAT);

        ProdBusinessException blankRaw = catchThrowableOfType(
                () -> FavoriteRules.requireTargetType("   "), ProdBusinessException.class);
        assertThat(blankRaw).isNotNull();
        assertThat(blankRaw.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(blankRaw.getMessage()).contains("targetType 必填");

        ProdBusinessException unknown = catchThrowableOfType(
                () -> FavoriteRules.requireTargetType("SHOP"), ProdBusinessException.class);
        assertThat(unknown).isNotNull();
        assertThat(unknown.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(unknown.getMessage()).contains("targetType 只接受");
    }

    @Test
    @DisplayName("targetType：大小写不敏感，只归一为 ITEM / SUPPLIER")
    void targetTypeNormalisation() {
        assertThat(FavoriteRules.requireTargetType(" item ")).isEqualTo(FavoriteRules.TARGET_ITEM);
        assertThat(FavoriteRules.requireTargetType("supplier")).isEqualTo(FavoriteRules.TARGET_SUPPLIER);
    }

    @Test
    @DisplayName("targetId：必填，超过 64 字按 1003 拒绝")
    void targetIdRequiredAndCapped() {
        ProdBusinessException nullRaw = catchThrowableOfType(
                () -> FavoriteRules.requireTargetId(null), ProdBusinessException.class);
        assertThat(nullRaw).isNotNull();
        assertThat(nullRaw.code()).isEqualTo(ErrorCode.PARAM_FORMAT);

        ProdBusinessException blankRaw = catchThrowableOfType(
                () -> FavoriteRules.requireTargetId("  "), ProdBusinessException.class);
        assertThat(blankRaw).isNotNull();
        assertThat(blankRaw.code()).isEqualTo(ErrorCode.PARAM_FORMAT);

        String tooLong = "s".repeat(FavoriteRules.MAX_TARGET_ID_LENGTH + 1);
        ProdBusinessException overflow = catchThrowableOfType(
                () -> FavoriteRules.requireTargetId(tooLong), ProdBusinessException.class);
        assertThat(overflow).isNotNull();
        assertThat(overflow.code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(overflow.getMessage()).contains("targetId 超过 64 字");

        assertThat(FavoriteRules.requireTargetId(" item_9401 ")).isEqualTo("item_9401");
    }

    @Test
    @DisplayName("列表筛选：空白不过滤，枚举外按 1003 拒绝（不静默忽略）")
    void typeFilterNormalisation() {
        assertThat(FavoriteRules.normalizeTypeFilter(null)).isNull();
        assertThat(FavoriteRules.normalizeTypeFilter("   ")).isNull();
        assertThat(FavoriteRules.normalizeTypeFilter("supplier")).isEqualTo(FavoriteRules.TARGET_SUPPLIER);

        ReadFailureException failure = catchThrowableOfType(
                () -> FavoriteRules.normalizeTypeFilter("SHOP"), ReadFailureException.class);
        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_RANGE);
    }

    @Test
    @DisplayName("名称快照：null 原样为 null，超 100 字按列宽截断（不截半个字符）")
    void nameSnapshotFitting() {
        assertThat(FavoriteRules.fitName(null)).isNull();
        assertThat(FavoriteRules.fitName("小麦种子")).isEqualTo("小麦种子");

        String longName = "稻".repeat(FavoriteRules.MAX_NAME_LENGTH + 5);
        String fitted = FavoriteRules.fitName(longName);
        assertThat(fitted).hasSize(FavoriteRules.MAX_NAME_LENGTH);
        assertThat(fitted).isEqualTo(longName.substring(0, FavoriteRules.MAX_NAME_LENGTH));
    }

    @Test
    @DisplayName("SUPPLIER 名称快照取编号本身（无名称权威源，不二次查表）")
    void supplierNameSnapshotIsTargetId() {
        assertThat(FavoriteRules.supplierNameSnapshot("s_1")).isEqualTo("s_1");
    }

    @Test
    @DisplayName("hotMonths：跨年与月末都按 UTC 月初计算（上个月的最后一天仍落在本月窗口外）")
    void hotMonthsUsesUtcMonthStart() {
        FavoriteRules.MonthWindow january = FavoriteRules.hotMonths(
                Instant.parse("2026-01-31T23:59:59Z"));
        assertThat(january.currentMonthStart()).isEqualTo(Instant.parse("2026-01-01T00:00:00Z"));
        assertThat(january.previousMonthStart()).isEqualTo(Instant.parse("2025-12-01T00:00:00Z"));

        FavoriteRules.MonthWindow march = FavoriteRules.hotMonths(
                Instant.parse("2026-03-01T00:00:00Z"));
        assertThat(march.currentMonthStart()).isEqualTo(Instant.parse("2026-03-01T00:00:00Z"));
        assertThat(march.previousMonthStart()).isEqualTo(Instant.parse("2026-02-01T00:00:00Z"));
    }
}