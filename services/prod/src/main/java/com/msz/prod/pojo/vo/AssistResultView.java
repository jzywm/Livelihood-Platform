package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 决策辅助响应（契约 {@code AssistResult}）：{@code candidates} + {@code insufficient} +
 * 可选 {@code notice}。
 *
 * <p>{@code notice} 只在候选不足时有值；充足时为 {@code null} 且不输出（契约非必填），
 * 不返回空串占位。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record AssistResultView(
        List<AssistCandidateView> candidates,
        boolean insufficient,
        String notice) {
}