package com.msz.cred.infrastructure.gateway;

import com.msz.cred.application.port.TracePort;
import java.util.Optional;

/**
 * TRACE 端口 stub：不返回放心标识，不发起网络请求；真实实现由后续变更替换。
 */
public final class StubTracePort implements TracePort {

    @Override
    public Optional<Boolean> trusted(String supplierId) {
        return Optional.empty();
    }
}