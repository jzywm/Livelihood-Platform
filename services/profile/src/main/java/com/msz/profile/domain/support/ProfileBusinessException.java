package com.msz.profile.domain.support;

/**
 * 画像领域业务异常：只承载平台统一业务码（不新增错误码）。
 *
 * <p><b>码值来源</b>：抛出方一律传 {@code com.msz.common.api.ErrorCode} 既有常量对应的整数值
 * （2001 未登录 / 2002 越权 / 3006 对象不存在 / 3007 状态不允许 …）；本类不自带码值语义、
 * 不定义枚举、不拼 HTTP 状态——HTTP 状态由 {@code controller/GlobalExceptionHandler} 按码段统一映射。</p>
 *
 * <p>纯 Java、无 Spring / Servlet / JDBC 依赖（{@code domain/support} 包边界，G-06）。</p>
 */
public class ProfileBusinessException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final int code;

    /**
     * @param code    平台统一业务码（取 {@code ErrorCode} 常量）
     * @param message 面向调用方的中文说明（不含敏感明文）
     */
    public ProfileBusinessException(int code, String message) {
        super(message);
        this.code = code;
    }

    /** 平台统一业务码。 */
    public int code() {
        return code;
    }
}