package com.msz.cred.pojo.dto;

import java.math.BigDecimal;
import java.util.List;

/**
 * 供应商信用分回写入参（CRED-15，契约 {@code x-external-interfaces} 的
 * {@code POST /cred/score/supplier} 报文，openapi.yaml:1217-1248）。
 *
 * <p><b>字段即契约</b>：{@code supplierId} / {@code score} / {@code dims} 为契约 {@code required}
 * （缺失 → 1001，校验在应用层 {@code SupplierScoreService}）；{@code trusted} 可选，缺省按
 * {@code false} 落库（契约「放心供应商标识（TRACE 动态授予/撤销）」+ er.md §6.7 默认 0）。</p>
 *
 * <p><b>dims 是四维构成</b>（资质/履约/口碑/贡献，契约描述逐字）。契约 {@code items} 引用
 * {@code ScoreDim}，故每维只取 {@code name}（必填）/ {@code weight}（可选，0~1）/ {@code score}（必填）。
 * 本服务<b>不</b>校验维数、<b>不</b>补默认维、<b>不</b>按维反推总分——供应商分由 TRACE 按 T-05 公式计算，CRED
 * 只做权威存储与公示（proposal「信用分权威」段、design D7 同口径）。</p>
 *
 * <p><b>为什么维度条目是嵌套 record</b>：契约把 {@code ScoreDim} 复用为数组元素类型，而 G-13 要求全模块
 * 简单类名唯一、POJO 又按 {@code pojo/dto} 分层；本变更写域只允许这一个 DTO 文件，故元素类型以内嵌
 * {@link Dim} 表达，不新增契约外字段、不复用应用层 {@code bo} 类型做入参载体。</p>
 */
public record SupplierScoreRequest(
        String supplierId,
        BigDecimal score,
        List<Dim> dims,
        Boolean trusted) {

    /**
     * 单个维度（契约 {@code ScoreDim}，openapi.yaml:1052-1072）。
     *
     * @param name   维度名（资质/履约/口碑/贡献，TRACE 给出；CRED 不改写）
     * @param weight 权重 0~1（契约非必填，可空）
     * @param score  维度分 0~100
     */
    public record Dim(
            String name,
            BigDecimal weight,
            BigDecimal score) {
    }
}