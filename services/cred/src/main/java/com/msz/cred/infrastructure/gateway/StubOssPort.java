package com.msz.cred.infrastructure.gateway;

import com.msz.cred.application.port.OssPort;

/**
 * OSS 端口 stub：只做对象键非空校验与占位地址，不连接真实 OSS、不保存媒体原文。
 */
public final class StubOssPort implements OssPort {

    @Override
    public boolean exists(String objectKey) {
        return objectKey != null && !objectKey.isBlank();
    }

    @Override
    public String signedUrl(String objectKey) {
        return "stub://" + objectKey;
    }
}