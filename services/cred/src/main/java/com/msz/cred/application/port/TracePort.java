package com.msz.cred.application.port;

import java.util.Optional;

/**
 * TRACE 供应商放心标识只读端口。供应商信用分由 TRACE 计算后回写 CRED，
 * 本端口只读 {@code trusted} 标识；本阶段 stub 返回空。
 */
public interface TracePort {

    /** 查询供应商是否被 TRACE 授予放心供应商标识。 */
    Optional<Boolean> trusted(String supplierId);
}