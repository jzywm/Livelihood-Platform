package com.msz.delivery.pojo.vo;

/**
 * 健康检查响应（{@code GET /health} 的 {@code Envelope} 数据位）。
 *
 * <p>只承载字段：骨架阶段 {@code status} 恒为 {@code ok}；依赖（MySQL / Redis）是否可用由
 * 部署环境判定，本视图不在此处伪造。</p>
 *
 * @param service 服务名（固定 {@code delivery}）
 * @param status  运行状态（骨架阶段固定 {@code ok}）
 */
public record HealthView(String service, String status) {
}