package com.msz.prod.pojo.bo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 推荐快照的一行（design D8）：写入 Redis 的 JSON 元素，也是读路径重建
 * {@link MarketItemSummary} 的唯一来源。
 *
 * <p><b>为什么单独一个类型而不直接存 {@code MarketItemSummary}</b>：快照只承载「渲染一张推荐卡片」
 * 需要的字段，{@code createdAt} 对推荐没有语义，存进去只会让快照格式随选品广场的内部字段变化
 * （例如 {@code createdAt} 是 {@code Instant}，需要额外注册时间模块才能反序列化）。本类型<b>不含
 * 契约外字段</b>：字段与 {@code MarketItemView} 一一对应（{@code supplierId} 只用于重建
 * {@link MarketItemSummary}，不进入响应）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；{@code imageKeys} 做不可变复制，避免调用方改原列表。</p>
 *
 * @param itemId       商品号（{@code item_} 前缀，视图层原样输出）
 * @param name         商品名
 * @param category     品类
 * @param price        价格（{@code decimal(18,2)}，字符串化在视图映射层完成）
 * @param unit         单位（可空）
 * @param supplierId   供应商编号（内部字段，不直接进响应）
 * @param supplierName 供应商脱敏展示名
 * @param creditScore  供应商信用分（CRED 权威存储，快照只读副本；超时不会写出本行）
 * @param imageKeys    图片对象键
 */
public record RecommendItem(
        String itemId,
        String name,
        String category,
        BigDecimal price,
        String unit,
        String supplierId,
        String supplierName,
        double creditScore,
        List<String> imageKeys) {

    /** 图片键列表归一为不可变副本（{@code null} → 空列表）。 */
    public RecommendItem {
        imageKeys = imageKeys == null ? List.of() : List.copyOf(imageKeys);
    }
}