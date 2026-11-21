package com.msz.cred.application.port;

/**
 * OSS 对象键端口。CRED 只校验/回传对象键，不保存媒体原文；
 * 本阶段 stub 不连接真实 OSS。
 */
public interface OssPort {

    /** 对象键是否存在（stub 只做非空校验）。 */
    boolean exists(String objectKey);

    /** 生成预览地址（stub 返回可识别的占位地址）。 */
    String signedUrl(String objectKey);
}