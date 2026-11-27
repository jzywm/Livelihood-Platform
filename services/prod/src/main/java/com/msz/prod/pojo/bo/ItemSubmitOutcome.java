package com.msz.prod.pojo.bo;

/**
 * 上架受理结果（用例输出，契约 {@code ItemSubmitResult} 的可用字段）。
 *
 * <p>{@code status} 恒为 {@code REVIEWING}（契约枚举只有该值）；幂等重放同样固定输出
 * {@code REVIEWING}，不回读库内当前状态（否则已审核商品会输出契约外枚举）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record ItemSubmitOutcome(String itemId, String status) {
}