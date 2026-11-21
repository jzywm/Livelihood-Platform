package com.msz.cred.pojo.vo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 供应商信用分回写响应（CRED-15，契约 {@code x-external-interfaces} 的
 * {@code POST /cred/score/supplier} 响应，openapi.yaml:1249-1255）。
 *
 * <p><b>契约边界</b>：契约只声明响应是公共 {@code Envelope}（受理成功「存储 + 公示更新」），未定义
 * {@code data} 结构。本视图是<b>落库回显</b>（同一事务写完即返回写入值），字段全部取自 {@code credit_score}
 * 的实际列值，<b>不</b>新增任何业务含义字段；调用方（TRACE）可据此核对回写是否成立，且与
 * {@code GET /cred/scores/{supplierId}} 的 {@code score} / {@code dims} 口径一致。</p>
 *
 * <p>{@code supplierId} 与 {@code GET} 路径参同形（裸十进制，SUPPLIER 不加前缀，er.md §6.7 /
 * {@code ScoreSubjects}）。</p>
 *
 * @param supplierId 供应商编号（裸十进制）
 * @param score      信用分（已落库值）
 * @param dims       四维构成（已落库值）
 * @param trusted    放心供应商标识
 * @param updatedAt  更新时间（ISO-8601 instant）
 */
public record SupplierScoreView(String supplierId, BigDecimal score, List<ScoreDimView> dims,
                                boolean trusted, String updatedAt) {
}