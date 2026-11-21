package com.msz.cred.domain.support;

/**
 * CRED 领域业务异常：只承载平台统一业务码（design D13：不新增错误码）。
 *
 * <p><b>码值来源</b>：抛出方一律传 {@code com.msz.common.api.ErrorCode} 既有常量对应的整数值
 * （如 1002 {@code PARAM_FORMAT}、2002 {@code FORBIDDEN}、3006 {@code OBJECT_NOT_FOUND}），本类不自带
 * 任何码值语义、不定义枚举、不拼 HTTP 状态——HTTP 映射由 {@code controller/GlobalExceptionHandler}
 * 按码段统一完成（1xxx → 400、2001 → 401、2002/2003 → 403 …）。</p>
 *
 * <p>纯 Java、无 Spring / Servlet / JDBC 依赖（domain/support 包边界，G-06）。</p>
 */
public class CredBusinessException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final int code;

    /**
     * @param code    平台统一业务码（取 {@code ErrorCode} 常量）
     * @param message 面向调用方的中文说明（不含敏感明文）
     */
    public CredBusinessException(int code, String message) {
        super(message);
        this.code = code;
    }

    /** 平台统一业务码（抛出方传 {@code com.msz.common.api.ErrorCode} 常量对应的码值）。 */
    public int code() {
        return code;
    }
}