package com.msz.prod.pojo.bo;

/**
 * 供应商画像（用例输出）：对应契约 {@code SupplierProfile}。
 *
 * <p><b>{@code trusted} 的派生口径</b>（design D6 第 2 条）：{@code creditScore >= 85} → {@code true}；
 * 60~84、&lt;60、无信用分记录 → {@code false}。派生只在应用层做一次，视图层不再比较阈值。</p>
 *
 * <p><b>无信用分的表示</b>：契约 {@code SupplierProfile.creditScore} 是必填 number、没有 {@code null}
 * 位置，CRED 明确 404（主体无信用分记录）时本服务按 {@link com.msz.prod.application.support.CreditScores#NO_CREDIT_SCORE}
 * 的保守值 {@code 0.0} 输出并令 {@code trusted=false}，不阻断列表与详情（task 6.4 的「无信用分」降级）；
 * 该值不是伪造的信用分，Javadoc 与返回口径在同处说明。</p>
 *
 * <p>{@code name} 无权威源（TRACE 已随 C-09 裁剪、{@code supplier_binding} 不存名称）：
 * 由 {@code application/support/SupplierNames} 按 {@code supplierId} 派生脱敏展示名，
 * 不伪造具体商户名。{@code category} 取该供应商在售商品的首个品类（无在售时为空串）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 *
 * @param supplierId    供应商编号（{@code s_} 前缀）
 * @param name          脱敏展示名（无权威源时按编号派生）
 * @param category      品类（取自在售商品；无在售为空串）
 * @param creditScore   信用分（CRED {@code score}；无记录为 0.0）
 * @param trusted       放心供应商标识（{@code creditScore >= 85}）
 * @param redblackStatus 红黑榜状态（{@code NONE} / {@code RED} / {@code BLACK}）
 * @param itemCount     在售商品数（{@code item} 表 {@code status=LISTED} 计数）
 */
public record SupplierProfileSummary(
        String supplierId,
        String name,
        String category,
        double creditScore,
        boolean trusted,
        String redblackStatus,
        int itemCount) {
}