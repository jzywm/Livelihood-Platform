package com.msz.cred.application.port;

import java.util.List;

/**
 * DASH 预警推送端口（A-08 聚合）。本阶段 stub 只做空实现，
 * 不发起真实网络请求；真实实现由后续实现变更替换。
 */
public interface DashPort {

    /** 推送一条预警线索到 DASH（监管端/商户端）。 */
    void pushAlert(String alertId, List<String> targets);
}