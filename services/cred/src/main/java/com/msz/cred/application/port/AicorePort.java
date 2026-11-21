package com.msz.cred.application.port;

/**
 * AICORE 证照 OCR 端口（K-01）。本阶段只有 stub：返回结构合法的占位结果，
 * 不发起真实网络请求；真实实现由后续实现变更替换。
 */
public interface AicorePort {

    /**
     * 提交证照 OCR 预审。
     *
     * @param imageKey OSS 对象键
     * @param docType  证照类型（LICENSE / PERMIT / HEALTH_CERT / SKILL_CERT）
     * @return 预审任务标识（stub 为可识别的占位串）
     */
    String submitOcr(String imageKey, String docType);
}