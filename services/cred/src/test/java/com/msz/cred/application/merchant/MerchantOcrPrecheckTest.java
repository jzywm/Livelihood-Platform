package com.msz.cred.application.merchant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AicorePort;
import com.msz.cred.application.port.OssPort;
import com.msz.cred.domain.support.CredBusinessException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * OCR 预审闸门（{@link MerchantOcrPrecheck}）单测：
 * 3003 两条触发条件（图像不可解析 / 无预审结论）与 design D11「AICORE 调用异常只 WARN 不阻断」。
 */
class MerchantOcrPrecheckTest {

    private static final String IMAGE_KEY = "cert/oss/2026/01/license001.jpg";

    private OssPort ossPort;
    private AicorePort aicorePort;
    private MerchantOcrPrecheck precheck;

    @BeforeEach
    void setUp() {
        ossPort = mock(OssPort.class);
        aicorePort = mock(AicorePort.class);
        precheck = new MerchantOcrPrecheck(ossPort, aicorePort);
    }

    @Test
    @DisplayName("证照图像对象键不存在 → 3003（不落库由调用方保证）")
    void missingImageKeyRejectedWith3003() {
        when(ossPort.exists(IMAGE_KEY)).thenReturn(false);

        assertThatThrownBy(() -> precheck.precheckLicense(9001L, IMAGE_KEY))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.LICENSE_FAILED);
    }

    @Test
    @DisplayName("AICORE 未返回预审任务号 → 3003（预审无结论 = 不通过）")
    void blankOcrTaskIdRejectedWith3003() {
        when(ossPort.exists(IMAGE_KEY)).thenReturn(true);
        when(aicorePort.submitOcr(IMAGE_KEY, MerchantOcrPrecheck.LICENSE_DOC_TYPE)).thenReturn("  ");

        assertThatThrownBy(() -> precheck.precheckLicense(9001L, IMAGE_KEY))
                .isInstanceOf(CredBusinessException.class)
                .extracting(e -> ((CredBusinessException) e).code())
                .isEqualTo(ErrorCode.LICENSE_FAILED);
    }

    @Test
    @DisplayName("design D11：AICORE 调用异常只记 WARN，返回空任务号且不阻断建档")
    void aicoreFailureDoesNotBlockOnboarding() {
        when(ossPort.exists(IMAGE_KEY)).thenReturn(true);
        when(aicorePort.submitOcr(IMAGE_KEY, MerchantOcrPrecheck.LICENSE_DOC_TYPE))
                .thenThrow(new IllegalStateException("AICORE 不可用"));

        assertThat(precheck.precheckLicense(9001L, IMAGE_KEY)).isEmpty();
    }

    @Test
    @DisplayName("预审成功 → 返回 AICORE 任务号（只用于日志，不写 ocr_result）")
    void succeededPrecheckReturnsTaskId() {
        when(ossPort.exists(IMAGE_KEY)).thenReturn(true);
        when(aicorePort.submitOcr(IMAGE_KEY, MerchantOcrPrecheck.LICENSE_DOC_TYPE))
                .thenReturn("stub-ocr:LICENSE:" + IMAGE_KEY);

        assertThat(precheck.precheckLicense(9001L, IMAGE_KEY))
                .isEqualTo("stub-ocr:LICENSE:" + IMAGE_KEY);
    }
}