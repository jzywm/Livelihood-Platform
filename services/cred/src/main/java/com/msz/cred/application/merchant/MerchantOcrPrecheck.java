package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AicorePort;
import com.msz.cred.application.port.OssPort;
import com.msz.cred.domain.support.CredBusinessException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 证照 OCR 预审闸门（CRED-01：OCR 预审失败 → 3003 且不落库；design D11）。
 *
 * <p><b>判定口径（本类唯一出处）</b></p>
 * <ul>
 *   <li><b>图像对象键不可解析</b>（{@link OssPort#exists} 为 false）→ 3003：证照图像不存在时 OCR
 *       无从预审，「退回补传」是唯一正确结果，且此时不落库。</li>
 *   <li><b>AICORE 未返回任务号</b>（{@code submitOcr} 返回 {@code null}/空白）→ 3003：调用被受理但
 *       没有预审结论，属「预审失败」；单测以「返回空任务号」的桩覆盖该分支。</li>
 *   <li><b>AICORE 调用抛异常</b> → 只记 WARN 并放行（design D11：OCR 是「预审 + 人工兜底」，
 *       依赖不可用不得把 AI 变成阻断决策；3003 只表达「预审结论为不通过」，不表达「依赖挂了」）。</li>
 * </ul>
 *
 * <p><b>{@code certificate.ocr_result} 留 NULL</b>（裁决 R-13）：{@code AicorePort.submitOcr} 的
 * stub 返回的是任务号字符串而非 JSON，写入 JSON 列会让真实 MySQL 冒烟 5001，故任务号只记日志。</p>
 */
@Service
public class MerchantOcrPrecheck {

    private static final Logger log = LoggerFactory.getLogger(MerchantOcrPrecheck.class);

    /** 营业执照的 {@code docType}（与 {@code CertType.LICENSE.code()} 同值，避免应用层写死大小写）。 */
    static final String LICENSE_DOC_TYPE = "LICENSE";

    private final OssPort ossPort;
    private final AicorePort aicorePort;

    public MerchantOcrPrecheck(OssPort ossPort, AicorePort aicorePort) {
        this.ossPort = ossPort;
        this.aicorePort = aicorePort;
    }

    /**
     * 预审一张营业执照图像。
     *
     * @param merchantId 商户号（仅用于日志关联，不含敏感数据）
     * @param imageKey   营业执照 OSS 对象键
     * @return AICORE 预审任务号（调用失败时为空串，仅用于日志；调用方不得把它写进 JSON 列）
     * @throws CredBusinessException 预审失败（3003 {@code LICENSE_FAILED}，不落库）
     */
    public String precheckLicense(long merchantId, String imageKey) {
        if (!ossPort.exists(imageKey)) {
            throw new CredBusinessException(ErrorCode.LICENSE_FAILED, "证照图像不存在，OCR 预审无法通过");
        }
        String taskId;
        try {
            taskId = aicorePort.submitOcr(imageKey, LICENSE_DOC_TYPE);
        } catch (RuntimeException e) {
            log.warn("AICORE OCR 预审调用失败，按 design D11 不阻断建档 [merchantId={}] type={}",
                    merchantId, e.getClass().getName());
            return "";
        }
        if (taskId == null || taskId.isBlank()) {
            throw new CredBusinessException(ErrorCode.LICENSE_FAILED, "OCR 预审未返回结论，请退回补传证照");
        }
        return taskId;
    }
}