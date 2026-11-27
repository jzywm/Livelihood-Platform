package com.msz.prod.pojo.dto;

import jakarta.validation.constraints.Size;

/**
 * 采购决策辅助的请求体（契约 {@code AssistRequest}；G-10 要求类型名以 Body/Request 结尾）。
 *
 * <p>所有字段都可空（契约逐条如此）：{@code category} 用于圈定品类，其余是采购需求描述。
 * 只做契约声明的长度上限校验（超长 → {@code MethodArgumentNotValidException} → 1002/400）；
 * <b>不做预算/用量的语义加工</b>——平台只做撮合辅助，不代定价、不代下单（R-08）。</p>
 *
 * <p>{@code lng} / {@code lat} 是契约既有字段，但本服务没有供应商坐标数据源，
 * 候选里的 {@code distanceKm} 不输出（不伪造距离）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 *
 * @param category  品类（可选，≤50）
 * @param purpose   经营用途（可选，≤500）
 * @param quantity  预计用量（可选，≤100）
 * @param budget    预算（可选，≤100）
 * @param trustOnly 只看放心供应商（{@code trusted}，即信用分 ≥85）
 * @param lng       当前经度（可选，本组不参与筛选）
 * @param lat       当前纬度（可选，本组不参与筛选）
 */
public record AssistRequestBody(
        @Size(max = 50, message = "category 长度不得超过 50")
        String category,
        @Size(max = 500, message = "purpose 长度不得超过 500")
        String purpose,
        @Size(max = 100, message = "quantity 长度不得超过 100")
        String quantity,
        @Size(max = 100, message = "budget 长度不得超过 100")
        String budget,
        Boolean trustOnly,
        Double lng,
        Double lat) {
}