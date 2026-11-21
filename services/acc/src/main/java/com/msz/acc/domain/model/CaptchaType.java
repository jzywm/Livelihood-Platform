package com.msz.acc.domain.model;

/**
 * 人机验证类型（openapi CaptchaType）：契约枚举在实现侧的唯一落点，取代 {@code CaptchaController} 内的字符串判断。
 */
public enum CaptchaType {
    SLIDER,
    IMAGE
}
