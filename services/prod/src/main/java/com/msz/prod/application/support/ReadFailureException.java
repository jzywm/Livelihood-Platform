package com.msz.prod.application.support;

import com.msz.common.api.ErrorCode;

/**
 * 读接口的业务拒绝：只携带平台业务码，由 {@code controller/GlobalExceptionHandler} 翻译成
 * 「HTTP 状态 + 业务码」双轨响应（design D14，全服务唯一错误出口）。
 *
 * <p><b>为什么需要它</b>：{@code controller/GlobalExceptionHandler} 已覆盖参数、鉴权、
 * 依赖超时与兜底五类，但商品读接口特有的「商品/供应商不存在 → 404 + 3006」「无绑定或
 * 伪造他人 {@code supplierId} → 403 + 2002」需要抛出去才能落到统一包络。本类不新造码值，
 * 一律取 {@link ErrorCode} 常量。</p>
 *
 * <p><b>语义边界</b>：只用于<b>读路径</b>的前置判定（对象不存在、归属不符、参数范围/格式）。
 * 写路径的状态机冲突（3007）、报告过期（3003）等由后续写用例自己的异常承担，不复用本类。</p>
 *
 * <p>本类只被 {@code application/} 抛出、{@code controller/} 捕获，不反向 import Web 类型，
 * 因此 {@code application} 仍然可以脱离 Servlet 环境单测。</p>
 */
public final class ReadFailureException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final int code;

    /**
     * @param code 平台业务码（{@link ErrorCode} 常量），默认文案取 {@link ErrorCode#message(int)}
     */
    public ReadFailureException(int code) {
        this(code, ErrorCode.message(code));
    }

    /**
     * @param code    平台业务码
     * @param message 日志用说明（响应体的 {@code message} 仍取 {@link ErrorCode#message(int)}）
     */
    public ReadFailureException(int code, String message) {
        super(message);
        this.code = code;
    }

    /** 平台业务码（控制器侧据此映射 HTTP 状态，映射表只有 {@code GlobalExceptionHandler.statusOf}）。 */
    public int code() {
        return code;
    }

    /** 目标不存在：{@code 404 + 3006}（商品详情、供应商主页）。 */
    public static ReadFailureException notFound(String detail) {
        return new ReadFailureException(ErrorCode.OBJECT_NOT_FOUND, detail);
    }

    /** 无绑定或归属不符：{@code 403 + 2002}（我的商品）。 */
    public static ReadFailureException forbidden(String detail) {
        return new ReadFailureException(ErrorCode.FORBIDDEN, detail);
    }

    /** 参数格式非法：{@code 400 + 1002}（价格小数无法解析等）。 */
    public static ReadFailureException paramFormat(String detail) {
        return new ReadFailureException(ErrorCode.PARAM_FORMAT, detail);
    }

    /** 参数范围/枚举非法：{@code 400 + 1003}（{@code sortBy} / {@code status} 白名单之外）。 */
    public static ReadFailureException paramRange(String detail) {
        return new ReadFailureException(ErrorCode.PARAM_RANGE, detail);
    }

    /** 未携带有效登录态：{@code 401 + 2001}（缺 {@code X-User-Id}）。 */
    public static ReadFailureException unauthorized(String detail) {
        return new ReadFailureException(ErrorCode.UNAUTHORIZED, detail);
    }
}