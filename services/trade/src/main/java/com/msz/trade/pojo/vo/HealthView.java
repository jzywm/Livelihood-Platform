package com.msz.trade.pojo.vo;

/**
 * 健康检查视图（{@code Envelope<HealthView>.data}）。
 *
 * <p>只承载服务名与就绪状态两个字段，不含任何敏感信息；字段名与既有骨架版的
 * {@code service} 标识保持一致，状态由字面量 {@code ok} 表达。</p>
 */
public record HealthView(String service, String status) {
}