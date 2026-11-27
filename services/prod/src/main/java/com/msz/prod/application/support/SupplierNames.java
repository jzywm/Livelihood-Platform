package com.msz.prod.application.support;

/**
 * 供应商展示名的唯一派生落点：{@code supplier_binding} 只存 {@code supplier_id}、不存名称
 * （TRACE 名称随 C-09 裁剪），故按编号派生一个<b>脱敏</b>展示名，不伪造具体商户名。
 *
 * <p>形态：{@code 供应商***<编号后 4 位>}，例如 {@code s_20260825001} → {@code 供应商***0001}。
 * 前端按契约「供应商名称（脱敏展示）」直接渲染，不做二次加工；口径集中在
 * {@code services/prod/docs/er.md} §7.4 的「供应商名脱敏展示」与前端 {@code trustedSuppliers}
 * 的「以 * 占位」约定。</p>
 *
 * <p>本类为无状态工具，不含业务判断；空编号返回空串（由调用方按缺失处理）。</p>
 */
public final class SupplierNames {

    /** 脱敏占位片段（与前端「以 * 占位」的口径一致）。 */
    private static final String MASK = "***";

    /** 展示名固定前缀（表明这是供应商主体，不冒充具体品牌）。 */
    private static final String PREFIX = "供应商";

    private SupplierNames() {
    }

    /**
     * 按供应商编号派生脱敏展示名。
     *
     * @param supplierId 供应商编号（{@code s_} 前缀），允许 {@code null}/空白
     * @return 脱敏展示名；编号为空时返回空串
     */
    public static String masked(String supplierId) {
        if (supplierId == null) {
            return "";
        }
        String trimmed = supplierId.trim();
        if (trimmed.isEmpty()) {
            return "";
        }
        String tail = trimmed.length() <= 4 ? trimmed : trimmed.substring(trimmed.length() - 4);
        return PREFIX + MASK + tail;
    }
}