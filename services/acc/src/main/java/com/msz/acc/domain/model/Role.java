package com.msz.acc.domain.model;

/**
 * 六方角色（openapi Role）：契约枚举在实现侧的唯一落点；取值校验统一经 {@code ControllerSupport.requireRole}。
 */
public enum Role {
    CONSUMER,
    MERCHANT,
    SUPPLIER,
    WORKER,
    REGULATOR,
    OPERATOR
}
