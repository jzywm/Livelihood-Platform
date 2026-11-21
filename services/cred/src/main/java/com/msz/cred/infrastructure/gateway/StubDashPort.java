package com.msz.cred.infrastructure.gateway;

import com.msz.cred.application.port.DashPort;
import java.util.List;

/**
 * DASH 端口 stub：只吞掉推送请求，不发起网络请求；真实实现由后续变更替换。
 */
public final class StubDashPort implements DashPort {

    @Override
    public void pushAlert(String alertId, List<String> targets) {
        // stub 不产生副作用；真实实现负责 MQ/HTTP 推送与失败重试。
    }
}