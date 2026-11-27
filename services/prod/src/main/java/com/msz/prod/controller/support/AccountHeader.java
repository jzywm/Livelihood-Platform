package com.msz.prod.controller.support;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.support.ReadFailureException;
import jakarta.servlet.http.HttpServletRequest;

/**
 * {@code X-User-Id} 的读取与解析（网关只注入该头，全仓无 {@code X-Supplier-Id}）。
 *
 * <p>控制器不把原始头值往下传：解析成 {@code long} 账户号后再交给
 * {@code SupplierBindingResolver}。缺失 → {@code 401 + 2001}；非数字 → {@code 400 + 1002}。
 * 本类不生成账户号、不信任客户端传入的供应商号。</p>
 */
public final class AccountHeader {

    /** 网关注入的账户号头（与 ACC / TRACE 口径一致）。 */
    public static final String HEADER_NAME = "X-User-Id";

    private AccountHeader() {
    }

    /**
     * 取当前账户号。
     *
     * @param request 当前请求
     * @return 账户号（ACC 权威，本服务不发号）
     * @throws ReadFailureException 缺失（2001）或非数字（1002）
     */
    public static long accountId(HttpServletRequest request) {
        String raw = request == null ? null : request.getHeader(HEADER_NAME);
        if (raw == null || raw.isBlank()) {
            throw ReadFailureException.unauthorized("缺少 " + HEADER_NAME + " 请求头");
        }
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException e) {
            throw new ReadFailureException(ErrorCode.PARAM_FORMAT,
                    HEADER_NAME + " 不是合法账户号：" + raw);
        }
    }
}