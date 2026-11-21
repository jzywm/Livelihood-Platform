package com.msz.cred.pojo.vo;

/**
 * 雇佣履历视图（openapi {@code EmploymentHistoryItem}）：雇主名称 + 起止日期。
 *
 * <p>权威在 EMP，本服务只读聚合、不落库；无履历时以空数组输出。</p>
 */
public record EmploymentHistoryView(String employerName, String startDate, String endDate) {
}