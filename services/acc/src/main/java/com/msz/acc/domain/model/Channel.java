package com.msz.acc.domain.model;

/**
 * 收款通道（openapi Channel）：契约枚举在实现侧的唯一落点；取值校验统一经 {@code ControllerSupport.requireChannel}。
 */
public enum Channel {
    WECHAT,
    ALIPAY
}
