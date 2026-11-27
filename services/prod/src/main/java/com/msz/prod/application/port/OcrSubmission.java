package com.msz.prod.application.port;

/**
 * OCR 提交内容（AICORE {@code POST /aicore/ocr} 的 {@code OcrRequest} 子集）。
 *
 * <p>{@code imageKey} 是单个 OSS 对象键，{@code docType} 是证照/报告类型；本类型只承载一次提交，
 * <b>不落媒体原文、不写对方库</b>（R-05/C8）。</p>
 *
 * @param imageKey 图片对象键
 * @param docType  文档类型（如检测报告、营业执照）
 */
public record OcrSubmission(String imageKey, String docType) {

    /** 字段归一：{@code null} 视为空串，不抛异常（合法性由实现按 AICORE 契约判定）。 */
    public OcrSubmission {
        imageKey = imageKey == null ? "" : imageKey.trim();
        docType = docType == null ? "" : docType.trim();
    }
}