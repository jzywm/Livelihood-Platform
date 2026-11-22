package com.msz.profile.application.port;

import java.math.BigDecimal;

/**
 * 一次商铺画像读所需的 CRED 快照：档案（必有）+ 信用分（可缺失）。
 *
 * <p><b>信用分可缺失</b>：CRED {@code GET /cred/scores/{subjectId}} 返回 404（该主体没有信用分记录）
 * 时，端口返回 {@code creditScore=null}，由应用层如实派生 {@code riskLevel=UNKNOWN}；
 * <b>不得</b>回落到档案里的 {@code creditScore}、<b>不得</b>自行计算、<b>不得</b>默认 LOW（C8 / design D7）。</p>
 *
 * <p><b>不落库</b>：本快照只在一次请求内存在，画像侧没有存信用分的表（{@code er.md} 三表：
 * {@code profile} / {@code profile_auth} / {@code profile_audit}），也没有任何 Mapper 写它。</p>
 *
 * @param archive         CRED 一店一档档案（端口实现保证非空）
 * @param creditScore     CRED 信用分（{@code 0~100}；{@code null} = CRED 无该主体信用分记录）
 * @param scoreUpdatedAt  信用分更新时间（CRED {@code CreditScoreResult.updatedAt} 原文；可空）
 */
public record CredMerchantSnapshot(
        CredMerchantArchive archive,
        BigDecimal creditScore,
        String scoreUpdatedAt) {
}