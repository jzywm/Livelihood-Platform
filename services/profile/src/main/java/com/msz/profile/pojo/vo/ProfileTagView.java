package com.msz.profile.pojo.vo;

/**
 * 画像维度标签视图（{@code ProfileMeResult.tags[]}，契约 {@code openapi.yaml}
 * {@code ProfileTag}：必填 {@code name} / {@code source}，{@code value} 可选）。
 *
 * <p><b>脱敏口径（任务 3.1 / spec「画像标签加密与不杀熟」）</b></p>
 * <ul>
 *   <li>标签维度名（{@code name}）与来源（{@code source}）原样输出——它们是对外可解释的维度，
 *       不含个人信息；</li>
 *   <li>标签值（{@code value}）在装配处经 {@code ProfileViewAssembler} 的掩码规则处理：
 *       空白 → {@code null}；<b>形如密文 {@code keyId:iv:ct}</b> 的值一律置 {@code null}，
 *       绝不把库内密文形态回显给前端（{@code er.md} §6.1「密文，脱敏输出」）；</li>
 *   <li>本视图<b>不含</b> {@code accountId} 等任何他人标识，也不含明文证件号 / 姓名。</li>
 * </ul>
 *
 * <p>纯出参记录（{@code pojo/vo}），无业务方法（07 号 G-08）。</p>
 *
 * @param name   标签维度（如 职业 / 品类偏好；主动完善派生标签为 职业 / 城市 / 兴趣）
 * @param value  标签值（脱敏展示；不可展示时为 {@code null}）
 * @param source 数据来源（六类之一：REALNAME / RESUME / BEHAVIOR / REVIEW / PURCHASE / MANUAL）
 */
public record ProfileTagView(String name, String value, String source) {
}