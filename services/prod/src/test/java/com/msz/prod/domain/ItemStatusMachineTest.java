package com.msz.prod.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.prod.domain.support.ProdBusinessException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 7.1 验收：{@code ItemStatusMachine} 的允许迁移集合与 {@code 3007} 拒绝
 * （test-plan {@code UT-A01} / {@code UT-A02}）。
 *
 * <p>{@code UT-A01}：五条合法边全部通过，且允许边总数恰为 5（多一条即越权扩展状态机）；
 * {@code UT-A02}：其余 20 个有序对（含重复迁移 {@code X → X}）一律 {@code 3007}，
 * {@code FORCE_DELISTED} 无任何入边。另按 G-06 断言 {@code domain} 不 import {@code pojo}。</p>
 */
class ItemStatusMachineTest {

    @Test
    @DisplayName("UT-A01 合法迁移只有五条边")
    void legalTransitionsAreExactlyTheFiveEdges() {
        assertThat(ItemStatusMachine.transit(ItemStatus.DRAFT, ItemStatus.REVIEWING))
                .isEqualTo(ItemStatus.REVIEWING);
        assertThat(ItemStatusMachine.transit(ItemStatus.REVIEWING, ItemStatus.LISTED))
                .isEqualTo(ItemStatus.LISTED);
        assertThat(ItemStatusMachine.transit(ItemStatus.REVIEWING, ItemStatus.DRAFT))
                .isEqualTo(ItemStatus.DRAFT);
        assertThat(ItemStatusMachine.transit(ItemStatus.LISTED, ItemStatus.DELISTED))
                .isEqualTo(ItemStatus.DELISTED);
        assertThat(ItemStatusMachine.transit(ItemStatus.DELISTED, ItemStatus.LISTED))
                .isEqualTo(ItemStatus.LISTED);

        assertThat(ItemStatusMachine.allowedTargets(ItemStatus.DRAFT)).containsExactly(ItemStatus.REVIEWING);
        assertThat(ItemStatusMachine.allowedTargets(ItemStatus.REVIEWING))
                .containsExactlyInAnyOrder(ItemStatus.LISTED, ItemStatus.DRAFT);
        assertThat(ItemStatusMachine.allowedTargets(ItemStatus.LISTED)).containsExactly(ItemStatus.DELISTED);
        assertThat(ItemStatusMachine.allowedTargets(ItemStatus.DELISTED)).containsExactly(ItemStatus.LISTED);

        int edges = 0;
        for (ItemStatus from : ItemStatus.values()) {
            edges += ItemStatusMachine.allowedTargets(from).size();
        }
        assertThat(edges).as("允许边总数（多一条即状态机被越权扩展）").isEqualTo(5);
    }

    @Test
    @DisplayName("UT-A02 非法/重复迁移一律 3007 且不改状态")
    void illegalOrRepeatedTransitionsAreRejectedWith3007() {
        List<String> rejected = new ArrayList<>();
        for (ItemStatus from : ItemStatus.values()) {
            for (ItemStatus to : ItemStatus.values()) {
                if (ItemStatusMachine.allows(from, to)) {
                    continue;
                }
                ProdBusinessException failure = catchThrowableOfType(
                        () -> ItemStatusMachine.transit(from, to), ProdBusinessException.class);
                assertThat(failure).as("%s → %s 必须被拒绝", from, to).isNotNull();
                assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
                rejected.add(from + "→" + to);
            }
        }
        assertThat(rejected).hasSize(ItemStatus.values().length * ItemStatus.values().length - 5);
        assertThat(rejected).contains("LISTED→REVIEWING", "LISTED→LISTED", "DRAFT→DRAFT",
                "DRAFT→LISTED", "DELISTED→DELISTED", "FORCE_DELISTED→LISTED");
    }

    @Test
    @DisplayName("UT-A02 库内字面量版：未知源状态同样是 3007")
    void unknownStoredStatusIsRejectedWith3007() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> ItemStatusMachine.transit("REJECTED", "DRAFT"), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
    }

    @Test
    @DisplayName("FORCE_DELISTED 没有任何入边与出边")
    void forceDelistedIsCompletelyDisconnected() {
        for (ItemStatus from : ItemStatus.values()) {
            assertThat(ItemStatusMachine.allows(from, ItemStatus.FORCE_DELISTED))
                    .as("%s 不得迁移到 FORCE_DELISTED", from).isFalse();
        }
        assertThat(ItemStatusMachine.allowedTargets(ItemStatus.FORCE_DELISTED)).isEmpty();
        assertThat(ItemStatusMachine.allowedTargets(ItemStatus.LISTED))
                .doesNotContain(ItemStatus.FORCE_DELISTED);
    }

    @Test
    @DisplayName("G-06：domain 不 import pojo")
    void domainDoesNotImportPojo() throws IOException {
        for (String fileName : List.of("ItemStatus.java", "ItemStatusMachine.java", "ReviewAction.java")) {
            String source = Files.readString(source(fileName), StandardCharsets.UTF_8);
            assertThat(source)
                    .as("%s 不得 import com.msz.prod.pojo（G-06）", fileName)
                    .doesNotContain("import com.msz.prod.pojo");
        }
    }

    private static Path source(String fileName) {
        Path moduleRelative = Path.of("src/main/java/com/msz/prod/domain", fileName);
        return Files.exists(moduleRelative)
                ? moduleRelative
                : Path.of("services/prod/src/main/java/com/msz/prod/domain", fileName);
    }

    @Test
    @DisplayName("允许目标集合只读，调用方改不动迁移表")
    void allowedTargetsAreImmutable() {
        Set<ItemStatus> targets = ItemStatusMachine.allowedTargets(ItemStatus.DRAFT);
        assertThat(targets).isUnmodifiable();
    }
}