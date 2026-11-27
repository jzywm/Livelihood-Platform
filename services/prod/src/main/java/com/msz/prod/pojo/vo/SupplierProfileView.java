package com.msz.prod.pojo.vo;

/**
 * 供应商画像响应（契约 {@code SupplierProfile}）。
 *
 * <p>{@code creditScore} 必填 number：CRED 无记录时按应用层的保守值 {@code 0.0} 输出
 * （见 {@code application/support/CreditScores}），{@code trusted} 必定为 {@code false}。
 * {@code reviewRate} 无数据源（CRED 端口只给分数/维度），不构造字段、不输出 null。
 * {@code itemCount} 为在售商品数。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record SupplierProfileView(
        String supplierId,
        String name,
        String category,
        double creditScore,
        boolean trusted,
        String redblackStatus,
        int itemCount) {
}