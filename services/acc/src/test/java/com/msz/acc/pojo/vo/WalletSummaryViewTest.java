package com.msz.acc.pojo.vo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.acc.pojo.bo.WalletSummary;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 钱包汇总视图单元测试 · 对应 tasks.md 1.2：
 * 序列化键名与契约 {@code WalletSummary} 逐项一致（totalIn / totalOut / byType[].type|count|amount），
 * 且改造前的 {@code byType} 空/null 口径不变。
 */
class WalletSummaryViewTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    @DisplayName("UT-POJO-01: 空 byType 输出空数组，顶层键集合与契约一致")
    void emptyByTypeKeepsEmptyArray() throws Exception {
        WalletSummaryView view = WalletSummaryView.of(new WalletSummary("0.00", "0.00", List.of()));

        assertThat(view.byType()).isEmpty();
        JsonNode json = serialize(view);
        assertThat(fieldNames(json)).containsExactly("totalIn", "totalOut", "byType");
    }

    @Test
    @DisplayName("UT-POJO-02: null byType 原样保留 null，不擅自改为空数组")
    void nullByTypeStaysNull() throws Exception {
        WalletSummaryView view = WalletSummaryView.of(new WalletSummary("0.00", "0.00", null));

        assertThat(view.byType()).isNull();
        assertThat(serialize(view).get("byType").isNull()).isTrue();
    }

    @Test
    @DisplayName("UT-POJO-03: 多类型聚合逐项映射，金额保持两位小数原样传递")
    void multipleTypeTotalsAreMapped() throws Exception {
        WalletSummary summary = new WalletSummary("8200.00", "12.80", List.of(
                new WalletSummary.TypeSummary("PAYROLL", 3, "8200.00"),
                new WalletSummary.TypeSummary("SERVICE_FEE", 1, "12.80")));

        WalletSummaryView view = WalletSummaryView.of(summary);

        assertThat(view.totalIn()).isEqualTo("8200.00");
        assertThat(view.totalOut()).isEqualTo("12.80");
        assertThat(view.byType())
                .containsExactly(new WalletSummaryView.TypeTotalView("PAYROLL", 3, "8200.00"),
                        new WalletSummaryView.TypeTotalView("SERVICE_FEE", 1, "12.80"));

        JsonNode item = serialize(view).get("byType").get(0);
        assertThat(fieldNames(item)).containsExactly("type", "count", "amount");
        assertThat(item.get("amount").asText()).isEqualTo("8200.00");
    }

    private JsonNode serialize(WalletSummaryView view) throws Exception {
        return mapper.readTree(mapper.writeValueAsString(view));
    }

    private static List<String> fieldNames(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }
}
