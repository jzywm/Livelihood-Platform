package com.msz.prod.application.item;

import com.msz.common.api.ErrorCode;
import com.msz.prod.domain.support.ProdBusinessException;

/**
 * 商品号的「应用层拼装/解析」唯一落点：库内存 {@code bigint}，对外输出 {@code item_} 前缀串。
 *
 * <p><b>为什么不复用 {@code infrastructure/idgen/ProdIdGenerator.itemIdText}</b>：{@code application}
 * 不得 import {@code infrastructure}（07 号 G-05）。前缀是<b>契约口径</b>而非基础设施细节，
 * 因此把前缀常量与解析放在应用层；发号本身仍走 {@code IdGenerator} 端口，
 * {@code bizTag} 也由本类给出（与 {@code ProdIdGenerator} 的 {@code item} 标签逐字一致）。</p>
 */
public final class ItemIdText {

    /** 契约输出前缀（DB 不存前缀）。 */
    public static final String PREFIX = "item_";

    /** 发号器 bizTag（与 {@code ProdIdGenerator.ITEM_BIZ_TAG} 一致）。 */
    public static final String BIZ_TAG = "item";

    private ItemIdText() {
    }

    /** 雪花 {@code long} → 契约输出串 {@code item_<十进制>}。 */
    public static String of(long itemId) {
        return PREFIX + itemId;
    }

    /**
     * 解析路径参数（契约形态 {@code item_<雪花>}）。
     *
     * <p>形态非法与「查无此商品」对客户端同义（都不该暴露库内主键规律），统一按
     * {@code 404 + 3006} 拒绝；本方法只做形态校验，存在性由调用方查表。</p>
     *
     * @param raw 路径参数
     * @return 库内 {@code long} 主键
     * @throws ProdBusinessException {@code 3006}：空值、缺前缀或非数字
     */
    public static long parse(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new ProdBusinessException(ErrorCode.OBJECT_NOT_FOUND, "itemId 为空");
        }
        String value = raw.trim();
        if (value.startsWith(PREFIX)) {
            value = value.substring(PREFIX.length());
        }
        if (value.isEmpty()) {
            throw new ProdBusinessException(ErrorCode.OBJECT_NOT_FOUND, "itemId 形态非法：" + raw);
        }
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException e) {
            throw new ProdBusinessException(ErrorCode.OBJECT_NOT_FOUND, "itemId 形态非法：" + raw);
        }
    }
}