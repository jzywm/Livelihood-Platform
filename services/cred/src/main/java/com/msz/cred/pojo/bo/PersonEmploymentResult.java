package com.msz.cred.pojo.bo;

/**
 * 雇佣履历聚合结果（openapi {@code EmploymentHistoryItem}）：雇主名称 + 起止日期。
 *
 * <p><b>不落库</b>：履历权威在 EMP {@code employment} 表，本服务只经 {@code EmpPort} 只读聚合
 * （{@code er.md} §6.5 表后说明、§7.5）。EMP 端口目前只回传摘要字符串，故 {@code startDate} /
 * {@code endDate} 暂为 {@code null}；真实接口定档后由端口返回结构化条目，本结果形状不变。</p>
 */
public record PersonEmploymentResult(String employerName, String startDate, String endDate) {
}