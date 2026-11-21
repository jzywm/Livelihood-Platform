package com.msz.cred.pojo.vo;

/**
 * 建档响应（openapi {@code PersonSubmitResult}）：{@code p_} 前缀人员档案号 + 核验状态。
 *
 * <p>类型参数以 {@code View} 结尾（G-09/G-14），只由控制器装配，不含任何业务方法。</p>
 */
public record PersonSubmitView(String personId, String auditStatus) {
}