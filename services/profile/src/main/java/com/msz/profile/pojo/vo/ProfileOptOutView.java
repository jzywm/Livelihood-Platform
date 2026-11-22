package com.msz.profile.pojo.vo;

/**
 * 关闭个性化的结果视图（{@code POST /profile/me/opt-out} 的 {@code Envelope.data}，任务 4.1）。
 *
 * <p><b>字段口径</b>：{@code openapi.yaml} 的 {@code OptOutResult} 只有 {@code status} 一个必填字段，
 * 枚举值只有 {@code DISABLED}。关闭后推荐回退通用规则、停止行为采集（design D5 的
 * {@code auth_status} 状态机 {@code ENABLED ↔ DISABLED}），本视图不内联画像内容。</p>
 *
 * <p>本视图不含任何账户标识与画像标签；重复调用（已关闭）返回同一结果，状态幂等。</p>
 *
 * @param status 个性化状态（恒为 {@code DISABLED}）
 */
public record ProfileOptOutView(String status) {
}