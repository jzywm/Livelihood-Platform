package com.msz.common.idempotency;

import com.msz.common.api.ErrorCode;

/**
 * 幂等异常：携带平台业务码，供上层直接映射为统一包络（缺键 1001、幂等冲突 3008 等）。
 */
public class IdempotencyException extends RuntimeException {

    private final int code;

    public IdempotencyException(int code) {
        this(code, ErrorCode.message(code));
    }

    public IdempotencyException(int code, String message) {
        super(message);
        this.code = code;
    }

    /** 平台业务码。 */
    public int getCode() {
        return code;
    }
}
