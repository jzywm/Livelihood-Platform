package com.msz.cred.pojo.vo;

import java.math.BigDecimal;
import java.util.List;

/**
 * 人员档案视图（openapi {@code PersonDetail}，CRED-11）：响应投影，字段名与契约逐字对齐。
 *
 * <p><b>脱敏</b>：{@code name} 已是 {@code MaskingPolicy.maskName} 产物（如 {@code 李*华}）；
 * 本类型<b>没有</b> {@code idNo} 组件，身份证号在结构上就不可能出现于响应（R-03）。</p>
 *
 * <p><b>空集合不为 null</b>：{@code skillCerts} / {@code employmentHistory} 一律为数组
 * （无数据时 {@code []}），契约声明为数组而非可空对象。</p>
 */
public record PersonDetailView(
        String personId,
        String name,
        String occupation,
        HealthCertView healthCert,
        List<SkillCertView> skillCerts,
        List<EmploymentHistoryView> employmentHistory,
        BigDecimal creditScore) {
}