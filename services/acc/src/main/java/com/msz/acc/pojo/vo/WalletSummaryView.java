package com.msz.acc.pojo.vo;

import com.msz.acc.pojo.bo.WalletSummary;

import java.util.List;

/**
 * 钱包汇总视图（openapi WalletSummary）：应用结果 {@link WalletSummary} 的对外投影。
 *
 * <p>字段与契约逐项一致（{@code totalIn} / {@code totalOut} / {@code byType[].type|count|amount}），
 * 不含任何应用层内部字段——应用结果直接作响应体会让日后新增的内部字段静默泄露进契约。</p>
 *
 * <p>序列化口径保持改造前不变：{@code byType} 为 {@code null} 时仍输出 {@code null}，
 * 不擅自改成空数组（那是对外结构变更）。</p>
 */
public record WalletSummaryView(String totalIn, String totalOut, List<TypeTotalView> byType) {

    /** 按类型聚合项（openapi WalletSummary.byType.items，契约内联 schema、无命名）。 */
    public record TypeTotalView(String type, long count, String amount) {
    }

    /** 应用结果 → 视图。{@code byType} 为空集合或 {@code null} 时原样传递。 */
    public static WalletSummaryView of(WalletSummary summary) {
        List<TypeTotalView> byType = summary.byType() == null ? null
                : summary.byType().stream()
                        .map(item -> new TypeTotalView(item.type(), item.count(), item.amount()))
                        .toList();
        return new WalletSummaryView(summary.totalIn(), summary.totalOut(), byType);
    }
}
