package com.msz.common.evidence;

/**
 * 存证哈希链校验失败异常：任一历史记录被篡改时抛出，并携带可定位的断链位置。
 */
public final class ChainVerificationException extends RuntimeException {

    private final int index;

    public ChainVerificationException(int index, String message) {
        super(message);
        this.index = index;
    }

    /** 断链位置（链中下标，0 起）。 */
    public int index() {
        return index;
    }
}
