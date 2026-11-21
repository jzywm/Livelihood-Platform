package com.msz.acc.pojo.vo;

import com.msz.acc.pojo.entity.RealnameRecord;
import com.msz.acc.domain.service.MaskingPolicy;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 实名状态视图单元测试 · 对应 tasks.md 1.3：
 * 字段集合与契约 {@code RealnameStatusResult} 的 4 项一致，realName/idNo 出口脱敏，
 * 建户前 accountId 为空时不拼 {@code acc_} 前缀。
 */
class RealnameStatusViewTest {

    private final MaskingPolicy maskingPolicy = new MaskingPolicy();

    @Test
    @DisplayName("UT-POJO-04: 字段与契约 4 项一致，姓名与证件号脱敏")
    void fieldsMatchContractAndPiiMasked() {
        RealnameRecord record = new RealnameRecord();
        record.setAccountId(1001L);
        record.setStatus("REALNAMED");
        record.setName("张三丰");
        record.setIdNo("130123199001011234");

        RealnameStatusView view = RealnameStatusView.of(record, maskingPolicy);

        assertThat(view.accountId()).isEqualTo("acc_1001");
        assertThat(view.realNameStatus()).isEqualTo("REALNAMED");
        assertThat(view.realName()).isEqualTo("张*丰");
        assertThat(view.idNo()).isEqualTo("1301**********1234");
        assertThat(RealnameStatusView.class.getRecordComponents()).hasSize(4);
    }

    @Test
    @DisplayName("UT-POJO-05: 建户前 accountId 为空，视图保持 null 不拼前缀")
    void nullAccountIdStaysNull() {
        RealnameRecord record = new RealnameRecord();
        record.setStatus("REALNAMING");
        record.setName("张*三");
        record.setIdNo("1301**********1234");

        RealnameStatusView view = RealnameStatusView.of(record, maskingPolicy);

        assertThat(view.accountId()).isNull();
        assertThat(view.realNameStatus()).isEqualTo("REALNAMING");
    }

    @Test
    @DisplayName("UT-POJO-06: 敏感字段为 null 时不抛异常（脱敏策略原样返回 null）")
    void nullPiiDoesNotThrow() {
        RealnameRecord record = new RealnameRecord();
        record.setStatus("UNREALNAMED");

        RealnameStatusView view = RealnameStatusView.of(record, maskingPolicy);

        assertThat(view.realName()).isNull();
        assertThat(view.idNo()).isNull();
    }
}
