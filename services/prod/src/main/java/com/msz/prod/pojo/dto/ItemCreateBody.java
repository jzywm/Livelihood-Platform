package com.msz.prod.pojo.dto;

import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * 上架受理请求体（契约 {@code ItemCreateRequest}；G-10 要求类型名以 {@code Body} 结尾）。
 *
 * <p><b>字段口径</b>：{@code supplierId} 只用于归属一致性自检，落库的 {@code supplier_id}
 * 一律取 {@code supplier_binding} 的解析结果（D13）；{@code batchId} 只做格式校验、
 * 不做存在性校验（C-09 裁剪后无批次权威源，{@code 3006} 在本 operation 不可达）；
 * {@code reportKeys} 元素兼容两种形态——纯字符串（未声明有效期）与 {@code {"key","expiredAt"}}
 * 对象（{@code expiredAt} 已过期 → {@code 3003}）。{@code price} 按契约以字符串小数传输，
 * 由用例解析为 {@code BigDecimal}（平台不代定价，R-08）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；长度上限与契约 {@code maxLength} 对齐，
 * 超长由 Bean Validation 转成 {@code 1002}。</p>
 */
public record ItemCreateBody(
        String supplierId,
        @Size(max = 50, message = "category 长度不得超过 50")
        String category,
        String batchId,
        List<Object> reportKeys,
        @Size(max = 100, message = "name 长度不得超过 100")
        String name,
        @Size(max = 100, message = "spec 长度不得超过 100")
        String spec,
        String price,
        @Size(max = 20, message = "unit 长度不得超过 20")
        String unit,
        List<String> imageKeys) {
}