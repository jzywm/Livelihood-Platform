package com.msz.prod.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.prod.domain.support.ProdBusinessException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 核心域（{@code com.msz.prod.domain.*}）的空值与字面量防线（任务 13.4 的覆盖率子项）。
 *
 * <p>补足 {@link ItemStatusMachineTest} 未触达的分支：</p>
 * <ul>
 *   <li>{@link ItemStatus#parseStored(String)} 的 {@code null} / 纯空白两条入参；</li>
 *   <li>{@link ItemStatusMachine#allowedTargets(ItemStatus)} 的空源状态；</li>
 *   <li>{@link ItemStatusMachine#allows(ItemStatus, ItemStatus)} 的任一侧为空；</li>
 *   <li>{@link ItemStatusMachine#transit(ItemStatus, ItemStatus)} 空值的错误文案（{@code "null"}）；</li>
 *   <li>{@link ReviewAction#parse(String)} 的纯空白入参。</li>
 * </ul>
 *
 * <p>断言对象是业务码与错误文案，不是「不抛异常」这类空断言：空值必须按
 * {@code 3007}（迁移不可执行）或 {@code 1002}（请求体缺字段）拒绝，不能被静默当成某个默认状态。</p>
 */
class DomainGuardsTest {

    @Test
    @DisplayName("ItemStatus.parseStored：null 与纯空白都按 3007 拒绝，不落到默认态")
    void parseStoredRejectsNullAndBlank() {
        ProdBusinessException nullRaw = catchThrowableOfType(
                () -> ItemStatus.parseStored(null), ProdBusinessException.class);
        assertThat(nullRaw).isNotNull();
        assertThat(nullRaw.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(nullRaw.getMessage()).contains("商品状态为空");

        ProdBusinessException blankRaw = catchThrowableOfType(
                () -> ItemStatus.parseStored("   "), ProdBusinessException.class);
        assertThat(blankRaw).isNotNull();
        assertThat(blankRaw.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
    }

    @Test
    @DisplayName("ItemStatus.parseStored：去首尾空白后仍按五值严格解析")
    void parseStoredTrimsLiteral() {
        assertThat(ItemStatus.parseStored("  LISTED  ")).isEqualTo(ItemStatus.LISTED);
        assertThat(ItemStatus.parseStored("DELISTED")).isEqualTo(ItemStatus.DELISTED);
    }

    @Test
    @DisplayName("ItemStatusMachine.allowedTargets：空源状态按 3007 拒绝")
    void allowedTargetsRejectsNull() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> ItemStatusMachine.allowedTargets(null), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(failure.getMessage()).contains("源状态为空");
    }

    @Test
    @DisplayName("ItemStatusMachine.allows：任一侧为空一律 false（不抛异常，交给 transit 判 3007）")
    void allowsIsFalseWhenEitherSideIsNull() {
        assertThat(ItemStatusMachine.allows(null, ItemStatus.LISTED)).isFalse();
        assertThat(ItemStatusMachine.allows(ItemStatus.DRAFT, null)).isFalse();
        assertThat(ItemStatusMachine.allows(null, null)).isFalse();
    }

    @Test
    @DisplayName("ItemStatusMachine.transit：空值迁移的拒绝文案把 null 写成字面量，便于排障")
    void transitFormatsNullStatusesInMessage() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> ItemStatusMachine.transit(null, ItemStatus.DRAFT), ProdBusinessException.class);
        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(failure.getMessage()).contains("null").contains("DRAFT");

        ProdBusinessException targetNull = catchThrowableOfType(
                () -> ItemStatusMachine.transit(ItemStatus.LISTED, null), ProdBusinessException.class);
        assertThat(targetNull).isNotNull();
        assertThat(targetNull.getMessage()).contains("LISTED").contains("null");
    }

    @Test
    @DisplayName("ReviewAction.parse：null / 纯空白 / 枚举外取值都按 1002 拒绝")
    void reviewActionParseRejectsMissingOrUnknown() {
        ProdBusinessException nullRaw = catchThrowableOfType(
                () -> ReviewAction.parse(null), ProdBusinessException.class);
        assertThat(nullRaw).isNotNull();
        assertThat(nullRaw.code()).isEqualTo(ErrorCode.PARAM_FORMAT);

        ProdBusinessException blankRaw = catchThrowableOfType(
                () -> ReviewAction.parse("  "), ProdBusinessException.class);
        assertThat(blankRaw).isNotNull();
        assertThat(blankRaw.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(blankRaw.getMessage()).contains("缺少审核动作");

        ProdBusinessException unknown = catchThrowableOfType(
                () -> ReviewAction.parse("approve"), ProdBusinessException.class);
        assertThat(unknown).isNotNull();
        assertThat(unknown.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(unknown.getMessage()).contains("审核动作非法");
    }

    @Test
    @DisplayName("ReviewAction：大小写敏感解析，动作映射到契约目标状态")
    void reviewActionMapsToTargetStatus() {
        assertThat(ReviewAction.parse(" APPROVE ")).isEqualTo(ReviewAction.APPROVE);
        assertThat(ReviewAction.APPROVE.target()).isEqualTo(ItemStatus.LISTED);
        assertThat(ReviewAction.REJECT.target()).isEqualTo(ItemStatus.DRAFT);
    }

    @Test
    @DisplayName("ItemStatusMachine.transit(String, String)：库内字面量版先解析再走同一状态机")
    void literalTransitParsesStoredValues() {
        assertThat(ItemStatusMachine.transit("DRAFT", "REVIEWING")).isEqualTo(ItemStatus.REVIEWING);
        assertThat(ItemStatusMachine.transit(" REVIEWING ", "LISTED")).isEqualTo(ItemStatus.LISTED);

        ProdBusinessException illegal = catchThrowableOfType(
                () -> ItemStatusMachine.transit("LISTED", "DRAFT"), ProdBusinessException.class);
        assertThat(illegal).isNotNull();
        assertThat(illegal.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);

        ProdBusinessException unknown = catchThrowableOfType(
                () -> ItemStatusMachine.transit("ARCHIVED", "LISTED"), ProdBusinessException.class);
        assertThat(unknown).isNotNull();
        assertThat(unknown.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
    }
}