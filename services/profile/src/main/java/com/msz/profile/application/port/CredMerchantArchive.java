package com.msz.profile.application.port;

import java.math.BigDecimal;
import java.util.List;

/**
 * CRED 一店一档档案的只读快照（{@code GET /cred/merchants/{merchantId}} 的 {@code data.archive}）。
 *
 * <p><b>字段只取 CRED 契约实际给的</b>（{@code services/cred/docs/openapi.yaml} 的
 * {@code MerchantArchive}）：{@code merchantId} / {@code name} / {@code category} /
 * {@code license.licenseNo}（CRED 已脱敏）/ {@code license.validTo} / {@code punishments} /
 * {@code inspections} / {@code complaintRate} / {@code reviewRate} / {@code anomalyTags}。</p>
 *
 * <p><b>不包含 CRED 档案里的 {@code creditScore}</b>：按 C-10 口径，按主体取分只走
 * {@code GET /cred/scores/{subjectId}} 的 {@code score}，两处字段不得混用；信用分由
 * {@link CredMerchantSnapshot#creditScore()} 单独承载，且读时不落库、不另算（design D7 / C8）。</p>
 *
 * <p><b>不臆造无源特征</b>：CRED 契约没有卫生状况、溯源、后厨等字段，本快照不提供，聚合时也不编造。</p>
 *
 * @param merchantId    商户业务号（CRED 原样返回，形如 {@code m_20260825001}）
 * @param name          商户名称（CRED 已脱敏，形如 {@code 张*饭馆}）
 * @param category      经营品类
 * @param licenseNo     营业执照号（CRED 已脱敏）
 * @param licenseValidTo 营业执照有效期至（{@code date} 文本）
 * @param punishments   处罚记录（脱敏公示；可空 = CRED 未给）
 * @param inspections   抽检结果（脱敏公示；可空 = CRED 未给）
 * @param complaintRate 投诉率 0~1（可空）
 * @param reviewRate    好评率 0~1（可空）
 * @param anomalyTags   异常标签（可空）
 */
public record CredMerchantArchive(
        String merchantId,
        String name,
        String category,
        String licenseNo,
        String licenseValidTo,
        List<String> punishments,
        List<String> inspections,
        BigDecimal complaintRate,
        BigDecimal reviewRate,
        List<String> anomalyTags) {
}