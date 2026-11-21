package com.msz.acc.domain.model;

/**
 * 流水类型（openapi FlowType）：契约枚举在实现侧的唯一落点；取值校验统一经 {@code ControllerSupport.requireFlowType}。
 */
public enum FlowType {
    PAYROLL,
    SERVICE_FEE,
    SPLIT,
    REFUND,
    OTHER
}
