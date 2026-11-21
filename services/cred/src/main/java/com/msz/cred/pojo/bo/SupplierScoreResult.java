package com.msz.cred.pojo.bo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 供应商信用分回写结果（应用层结果，CRED-15）。
 *
 * <p><b>口径</b>：各字段是<b>已落库值</b>的原样回显——{@code score} 与 {@code dims} 都由 TRACE 报文直接写入，
 * 本服务不重算、不夹紧（proposal「信用分权威」：供应商分公式在 TRACE、经接口回写，CRED 不自算）。</p>
 *
 * <p>{@code supplierId} 是格式化后的对外主体号：{@code SUPPLIER} 引用 TRACE {@code supplier_id}，本服务不重新
 * 发号也不加前缀，原样十进制输出（er.md §6.7、{@code ScoreSubjects#format}）。</p>
 *
 * @param supplierId 供应商编号（裸十进制，与 TRACE {@code supplier_id} 一致）
 * @param score      信用分（已落库值）
 * @param dims       四维构成（已落库值，逐维原样）
 * @param trusted    放心供应商标识（缺省 false）
 * @param updatedAt  更新时间（ISO-8601 instant 文本）
 */
public record SupplierScoreResult(String supplierId, BigDecimal score, List<ScoreDimItem> dims,
                                  boolean trusted, String updatedAt) {
}