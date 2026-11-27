package com.msz.prod.application.port;

/**
 * 红黑榜状态（PROD 侧派生口径，对应契约 {@code SupplierProfile.redblackStatus} 的 {@code NONE}/{@code RED}/{@code BLACK}）。
 *
 * <p><b>映射唯一实现</b>：CRED 的源字段是 {@code RedBlackItem.listType}（enum {@code RED}/{@code BLACK}），
 * PROD 侧映射为 {@link #RED} / {@link #BLACK}；<b>无记录（或取值不在枚举内）一律映射 {@link #NONE}</b>，
 * 不臆造榜单状态、不把「无记录」写成 {@code null}（契约该字段非必填，省略与 {@code NONE} 同义）。
 * 映射只在本枚举的 {@link #fromListType(String)} 一处实现，客户端与读接口不得各写一份。</p>
 *
 * <p>本类型只承载只读展示口径：不写 CRED、不落权威数据副本（R-05/C8）。</p>
 */
public enum RedBlackStatus {

    /** 红榜。 */
    RED,

    /** 黑榜。 */
    BLACK,

    /** 无榜单记录（含无法识别的取值）。 */
    NONE;

    /**
     * {@code RedBlackItem.listType} → {@code redblackStatus} 的唯一映射入口。
     *
     * @param listType CRED 源字段（{@code RED}/{@code BLACK}），允许 {@code null} 或空白
     * @return 对应状态；{@code null}、空白与非枚举取值均返回 {@link #NONE}
     */
    public static RedBlackStatus fromListType(String listType) {
        if (listType == null) {
            return NONE;
        }
        String normalized = listType.trim();
        if ("RED".equals(normalized)) {
            return RED;
        }
        if ("BLACK".equals(normalized)) {
            return BLACK;
        }
        return NONE;
    }
}