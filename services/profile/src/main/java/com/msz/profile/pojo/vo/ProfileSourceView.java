package com.msz.profile.pojo.vo;

/**
 * 画像数据来源与授权状态视图（{@code ProfileMeResult.sources[]}，契约 {@code openapi.yaml}
 * {@code ProfileSource}：必填 {@code source} / {@code authorized}，{@code collectedAt} 可选）。
 *
 * <p><b>六类固定输出</b>：{@code REALNAME} / {@code RESUME} / {@code BEHAVIOR} / {@code REVIEW} /
 * {@code PURCHASE} / {@code MANUAL} 恒按该顺序各一行，与 {@code er.md} §6.2 的
 * {@code source_type} 枚举逐字一致；某类没有授权行时也输出一行（{@code authorized} 取默认口径），
 * 前端因此不需要自己补齐缺失来源。</p>
 *
 * <p><b>授权状态权威在 {@code profile_auth}</b>（可撤回的三类），{@code profile.sources} 快照只用于
 * {@code collectedAt}；两者都没有时按契约与 {@code er.md} §6.2 的「按协议」语义给出默认值，
 * 见 {@code ProfileViewAssembler} 的类注释。</p>
 *
 * @param source      数据来源类型（六类枚举名）
 * @param authorized  授权状态（true 授权 / false 未授权或已撤回）
 * @param collectedAt 最近采集时间（ISO-8601 文本；未知为 {@code null}）
 */
public record ProfileSourceView(String source, boolean authorized, String collectedAt) {
}