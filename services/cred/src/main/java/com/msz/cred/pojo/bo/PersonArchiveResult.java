package com.msz.cred.pojo.bo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 人员档案聚合结果（openapi {@code PersonDetail}，CRED-11）。
 *
 * <p>{@code name} <b>已是脱敏形态</b>（{@code MaskingPolicy.maskName}，如 {@code 李*华}）：脱敏在应用层
 * 完成，控制器只做字段投影，避免同一口径出现两处实现。本结果<b>不含</b> {@code idNo}：身份证号不得
 * 出现在任何响应中（R-03）。</p>
 *
 * <p>集合字段一律<b>非 null</b>（无数据时为空列表）：{@code employmentHistory} 由 {@code EmpPort}
 * 只读聚合，stub 返回空列表时响应即 {@code []}。</p>
 */
public record PersonArchiveResult(
        String personId,
        String name,
        String occupation,
        PersonHealthCertResult healthCert,
        List<PersonSkillCertResult> skillCerts,
        List<PersonEmploymentResult> employmentHistory,
        BigDecimal creditScore) {
}