package com.msz.prod.application.port;

import java.util.List;

/**
 * 一次 CRED 信用读取的不可变结果：<b>{@code score} → {@code creditScore}、{@code dims} → {@code creditDims}
 * 的唯一映射实现</b>。
 *
 * <p>CRED 的权威字段名是 {@code score} / {@code dims}；PROD 对外契约的字段名是 {@code creditScore} /
 * {@code creditDims}（{@code services/prod/docs/openapi.yaml}）。两套名字只在
 * {@link #fromSource(double, List)} 一处转换，客户端（10.1）与读接口都不得再各写一份。</p>
 *
 * <p><b>边界</b>：本类型是「读一次、用一次」的值快照，<b>不写 CRED、不落权威数据副本</b>；
 * 信用分唯一权威仍在 CRED（R-05/C8）。{@code dims} 为空表示「主体存在但信用维度缺项」，
 * 与「主体无记录」（端口返回 {@link java.util.Optional#empty()}）是两件事。</p>
 *
 * @param creditScore 信用分（0~100，源字段 {@code score}）
 * @param creditDims  信用构成（源字段 {@code dims}），防御性复制为不可变列表
 */
public record CreditProfile(double creditScore, List<CreditDimension> creditDims) {

    /** 维度列表归一为不可变副本：调用方后续改动原列表不影响本快照。 */
    public CreditProfile {
        creditDims = creditDims == null ? List.of() : List.copyOf(creditDims);
    }

    /**
     * {@code score}/{@code dims} → {@code creditScore}/{@code creditDims} 的唯一映射入口。
     *
     * @param score CRED 源字段 {@code score}
     * @param dims  CRED 源字段 {@code dims}（允许 {@code null}，归一为空列表）
     * @return 不可变信用快照
     */
    public static CreditProfile fromSource(double score, List<CreditDimension> dims) {
        return new CreditProfile(score, dims);
    }
}