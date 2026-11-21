package com.msz.acc.domain.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 契约枚举一致性测试 · 对应 tasks.md 1.4–1.11：
 * 每个枚举的取值必须与 `services/acc/docs/openapi.yaml` 的 {@code enum} 列表逐项全等，
 * 数量与取值任一不符即失败（新增/删除枚举值必须先改契约）。
 */
class ContractEnumTest {

    @Test
    @DisplayName("UT-POJO-07: Role 与契约 6 值全等")
    void roleMatchesContract() {
        assertThat(names(Role.values()))
                .containsExactly("CONSUMER", "MERCHANT", "SUPPLIER", "WORKER", "REGULATOR", "OPERATOR");
    }

    @Test
    @DisplayName("UT-POJO-08: WalletStatus 与契约 2 值全等")
    void walletStatusMatchesContract() {
        assertThat(names(WalletStatus.values())).containsExactly("ACTIVE", "FROZEN");
    }

    @Test
    @DisplayName("UT-POJO-09: FlowType 与契约 5 值全等")
    void flowTypeMatchesContract() {
        assertThat(names(FlowType.values()))
                .containsExactly("PAYROLL", "SERVICE_FEE", "SPLIT", "REFUND", "OTHER");
    }

    @Test
    @DisplayName("UT-POJO-10: FlowDirection 与契约 2 值全等")
    void flowDirectionMatchesContract() {
        assertThat(names(FlowDirection.values())).containsExactly("IN", "OUT");
    }

    @Test
    @DisplayName("UT-POJO-11: FlowStatus 与契约 3 值全等")
    void flowStatusMatchesContract() {
        assertThat(names(FlowStatus.values())).containsExactly("SUCCEEDED", "PENDING", "FAILED");
    }

    @Test
    @DisplayName("UT-POJO-12: Channel 与契约 2 值全等")
    void channelMatchesContract() {
        assertThat(names(Channel.values())).containsExactly("WECHAT", "ALIPAY");
    }

    @Test
    @DisplayName("UT-POJO-13: CaptchaType 与契约 2 值全等")
    void captchaTypeMatchesContract() {
        assertThat(names(CaptchaType.values())).containsExactly("SLIDER", "IMAGE");
    }

    @Test
    @DisplayName("UT-POJO-14: ReconcileMatchStatus 与契约内联枚举 3 值全等，且与 ReconcileStatus 不重叠")
    void reconcileMatchStatusMatchesContract() {
        assertThat(names(ReconcileMatchStatus.values())).containsExactly("PENDING", "RECONCILED", "DIFF");

        // 任务状态与单笔匹配状态是两套语义，DIFF 同名但不得互相替代
        assertThat(names(ReconcileStatus.values())).containsExactly("RUNNING", "DONE", "DIFF");
        assertThat(ReconcileMatchStatus.class).isNotEqualTo(ReconcileStatus.class);
    }

    private static List<String> names(Enum<?>[] values) {
        return Arrays.stream(values).map(Enum::name).toList();
    }
}
