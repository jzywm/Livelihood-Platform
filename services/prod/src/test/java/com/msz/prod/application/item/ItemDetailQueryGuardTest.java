package com.msz.prod.application.item;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.pojo.bo.ItemDetailAggregate;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.support.ReadFixture;
import java.math.BigDecimal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 商品详情（{@link ItemDetailQuery}）的两类边界：编号形态非法，以及与供应商无关的存量行。
 *
 * <p><b>为什么「供应商为空」要单独覆盖</b>：{@code item.supplier_id} 在存量数据里可能是
 * {@code NULL}（列可空）。详情页不得因此 404 或抛 NPE，也不得去 CRED 查一个空主体——
 * 信用分按 {@code 0} 降级、红黑榜按 {@code NONE}，商品本体照常返回。</p>
 */
class ItemDetailQueryGuardTest {

    @Test
    @DisplayName("供应商为空：仍返回商品本体，信用分降级 0、红黑榜 NONE，且不查 CRED")
    void detailToleratesNullSupplier() {
        ReadFixture fixture = new ReadFixture();
        fixture.items.add(nullSupplierItem());

        ItemDetailAggregate detail = fixture.itemDetail().detail("item_9501");

        assertThat(detail.item().itemId()).isEqualTo("item_9501");
        assertThat(detail.item().name()).isEqualTo("无供应商存量商品");
        assertThat(detail.item().price()).isEqualByComparingTo(new BigDecimal("12.30"));
        assertThat(detail.item().supplierId()).isEmpty();
        assertThat(detail.supplierProfile().supplierId()).isEmpty();
        assertThat(detail.supplierProfile().creditScore()).isZero();
        assertThat(detail.supplierProfile().trusted()).isFalse();
        assertThat(detail.supplierProfile().redblackStatus()).isEqualTo("NONE");
        assertThat(fixture.credit.profileReads()).as("供应商为空时不查 CRED").isZero();
        assertThat(fixture.credit.redBlackReads()).isZero();
    }

    @Test
    @DisplayName("编号为空或只有前缀：按 404 + 3006 拒绝，不透出解析异常")
    void detailRejectsMalformedId() {
        ReadFixture fixture = new ReadFixture();

        ReadFailureException nullId = catchThrowableOfType(
                () -> fixture.itemDetail().detail(null), ReadFailureException.class);
        assertThat(nullId).isNotNull();
        assertThat(nullId.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(nullId.getMessage()).contains("itemId 为空");

        ReadFailureException blankId = catchThrowableOfType(
                () -> fixture.itemDetail().detail("   "), ReadFailureException.class);
        assertThat(blankId).isNotNull();
        assertThat(blankId.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);

        ReadFailureException prefixOnly = catchThrowableOfType(
                () -> fixture.itemDetail().detail("item_"), ReadFailureException.class);
        assertThat(prefixOnly).isNotNull();
        assertThat(prefixOnly.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(prefixOnly.getMessage()).contains("itemId 形态非法");

        ReadFailureException nonNumeric = catchThrowableOfType(
                () -> fixture.itemDetail().detail("item_abc"), ReadFailureException.class);
        assertThat(nonNumeric).isNotNull();
        assertThat(nonNumeric.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
    }

    @Test
    @DisplayName("商品不存在：404 + 3006（与编号形态非法同码，不暴露库内主键规律）")
    void detailRejectsUnknownItem() {
        ReadFixture fixture = new ReadFixture();

        ReadFailureException failure = catchThrowableOfType(
                () -> fixture.itemDetail().detail("item_999999"), ReadFailureException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(failure.getMessage()).contains("item 不存在");
    }

    private static ItemEntity nullSupplierItem() {
        ItemEntity row = new ItemEntity();
        row.setItemId(9501L);
        row.setName("无供应商存量商品");
        row.setCategory("农资");
        row.setPrice(new BigDecimal("12.30"));
        row.setUnit("袋");
        row.setStatus("LISTED");
        return row;
    }
}