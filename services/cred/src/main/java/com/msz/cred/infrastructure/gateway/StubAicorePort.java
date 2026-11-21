package com.msz.cred.infrastructure.gateway;

import com.msz.cred.application.port.AicorePort;

/**
 * AICORE OCR 端口 stub：只返回可识别的占位任务号，不发起网络请求。
 * 真实实现由后续实现变更替换，替换时保持端口签名不变。
 */
public final class StubAicorePort implements AicorePort {

    @Override
    public String submitOcr(String imageKey, String docType) {
        return "stub-ocr:" + docType + ":" + imageKey;
    }
}