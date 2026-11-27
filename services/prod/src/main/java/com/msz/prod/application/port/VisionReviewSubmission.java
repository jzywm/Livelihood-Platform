package com.msz.prod.application.port;

import java.util.List;

/**
 * 视觉审核提交内容（AICORE {@code POST /aicore/vision/reviews} 的 {@code VisionReviewSubmitRequest} 子集）。
 *
 * <p>{@code images} 是 OSS 对象键（1~9 张），不含二进制；{@code bizType} 取 AICORE 的
 * {@code VisionBizType}（{@code RAW_MATERIAL}/{@code CERTIFICATE}/{@code INSPECTION_SAMPLE}/{@code KITCHEN}）。
 * 本类型只承载一次提交，<b>不落媒体原文、不写对方库</b>。</p>
 *
 * @param imageKeys 图片对象键（不可变副本）
 * @param bizType   业务类型（AICORE 枚举字面量）
 */
public record VisionReviewSubmission(List<String> imageKeys, String bizType) {

    /** 列表防御性复制；{@code null} 归一为空列表（由实现/调用方判定 1~9 张的合法性）。 */
    public VisionReviewSubmission {
        imageKeys = imageKeys == null ? List.of() : List.copyOf(imageKeys);
        bizType = bizType == null ? "" : bizType.trim();
    }
}