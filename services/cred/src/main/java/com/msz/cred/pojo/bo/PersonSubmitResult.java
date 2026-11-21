package com.msz.cred.pojo.bo;

/**
 * 建档应用结果（openapi {@code PersonSubmitResult}）：{@code p_} 前缀档案号 + 核验状态。
 *
 * <p>只在应用层方法之间流转，由控制器转成 {@code pojo/vo/PersonSubmitView}；
 * {@code auditStatus} 取自 {@code domain/model/AuditStatus}，建档固定 {@code PENDING}。</p>
 */
public record PersonSubmitResult(String personId, String auditStatus) {
}