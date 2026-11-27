package com.msz.prod.pojo.dto;

import jakarta.validation.constraints.Size;

/**
 * 审核动作请求体（契约 {@code ReviewActionRequest}；G-10 要求类型名以 {@code Body} 结尾）。
 *
 * <p>{@code action} 取契约枚举 {@code APPROVE} / {@code REJECT}；{@code reason} 只在
 * {@code REJECT} 时必填且 ≤255（与 {@code item.delist_reason} 列宽一致），通过时忽略。
 * 缺失/超长由用例翻成 {@code 1002}（与契约「reason 缺失 → 1002」一致），本类不承载业务判定。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record ReviewActionBody(
        String action,
        @Size(max = 255, message = "reason 长度不得超过 255")
        String reason) {
}