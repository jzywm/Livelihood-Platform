package com.msz.prod.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.prod.domain.support.ProdBusinessException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 7.6 验收：{@code FORCE_DELISTED}「只保留枚举、无写入路径」的显式交付。
 *
 * <p>本测试在实现前<b>为红</b>（{@code ItemStatus} / {@code ItemStatusMachine} 均不存在），
 * 落地后钉死四件事：</p>
 * <ol>
 *   <li>{@code ItemStatus} 仍保留五值中的 {@code FORCE_DELISTED}（库表 {@code ENUM} 约束不变）；</li>
 *   <li>{@code ItemStatusMachine} 的迁移表<b>不含以该状态为目标</b>的边，也不提供离开它的边；</li>
 *   <li>任何源状态尝试进入该状态一律 {@code 3007}；</li>
 *   <li>写用例（上架/审核/下架）源码不出现该状态——即没有写入路径；本变更不实现
 *       {@code prod.force_delist} 消费与 TRACE 客户端。</li>
 * </ol>
 */
class ForceDelistedAbsenceTest {

    @Test
    @DisplayName("枚举保留 FORCE_DELISTED（五值不变）")
    void enumKeepsForceDelistedValue() {
        assertThat(ItemStatus.values()).hasSize(5);
        assertThat(ItemStatus.valueOf("FORCE_DELISTED")).isEqualTo(ItemStatus.FORCE_DELISTED);
    }

    @Test
    @DisplayName("迁移表不含以 FORCE_DELISTED 为目标的边")
    void transitionTableHasNoTargetForForceDelisted() {
        for (ItemStatus from : ItemStatus.values()) {
            assertThat(ItemStatusMachine.allowedTargets(from))
                    .as("%s 的允许目标集合不得包含 FORCE_DELISTED", from)
                    .doesNotContain(ItemStatus.FORCE_DELISTED);
        }
        assertThat(ItemStatusMachine.allows(ItemStatus.LISTED, ItemStatus.FORCE_DELISTED)).isFalse();
        assertThat(ItemStatusMachine.allows(ItemStatus.REVIEWING, ItemStatus.FORCE_DELISTED)).isFalse();
    }

    @Test
    @DisplayName("没有任何合法入口/出口：进入即 3007")
    void enteringForceDelistedIsRejectedWith3007() {
        for (ItemStatus from : ItemStatus.values()) {
            if (from == ItemStatus.FORCE_DELISTED) {
                continue;
            }
            ProdBusinessException failure = catchThrowableOfType(
                    () -> ItemStatusMachine.transit(from, ItemStatus.FORCE_DELISTED),
                    ProdBusinessException.class);
            assertThat(failure).as("%s → FORCE_DELISTED 必须 3007", from).isNotNull();
            assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        }
        assertThat(ItemStatusMachine.allowedTargets(ItemStatus.FORCE_DELISTED)).isEmpty();
    }

    @Test
    @DisplayName("写用例源码没有写入 FORCE_DELISTED 的路径")
    void writeFlowsNeverWriteForceDelisted() throws IOException {
        List<String> writeSources = List.of(
                "application/item/ItemSubmitFlow.java",
                "application/review/ItemReviewFlow.java",
                "application/review/ItemDelistFlow.java",
                "controller/ItemController.java");
        for (String relative : writeSources) {
            String source = Files.readString(source(relative), StandardCharsets.UTF_8);
            assertThat(source)
                    .as("%s 不得写入 FORCE_DELISTED（C-12 已废弃，无写入路径）", relative)
                    .doesNotContain("FORCE_DELISTED");
        }
    }

    @Test
    @DisplayName("库表列约束不变：DDL 与 er.md 仍列出 FORCE_DELISTED")
    void schemaStillAllowsTheValue() throws IOException {
        String ddl = Files.readString(source("db/migration/V1__prod_schema.sql"), StandardCharsets.UTF_8);
        assertThat(ddl).contains("FORCE_DELISTED");

        Path erModuleRelative = Path.of("docs/er.md");
        Path er = Files.exists(erModuleRelative)
                ? erModuleRelative
                : Path.of("services/prod/docs/er.md");
        assertThat(Files.readString(er, StandardCharsets.UTF_8)).contains("FORCE_DELISTED");
    }

    private static Path source(String relative) {
        Path moduleRelative = Path.of("src/main", relative.startsWith("db/")
                ? "resources/" + relative
                : "java/com/msz/prod/" + relative);
        if (Files.exists(moduleRelative)) {
            return moduleRelative;
        }
        return Path.of("services/prod/src/main", relative.startsWith("db/")
                ? "resources/" + relative
                : "java/com/msz/prod/" + relative);
    }
}