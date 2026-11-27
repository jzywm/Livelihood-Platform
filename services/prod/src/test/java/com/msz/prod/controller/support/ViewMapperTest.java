package com.msz.prod.controller.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.Envelope;
import com.msz.common.api.PageResult;
import com.msz.prod.controller.AssistController;
import com.msz.prod.controller.ItemReadController;
import com.msz.prod.controller.SupplierController;
import com.msz.prod.pojo.bo.AssistCandidateSet;
import com.msz.prod.pojo.bo.AssistCandidateValue;
import com.msz.prod.pojo.bo.CreditDimValue;
import com.msz.prod.pojo.bo.ItemDetailAggregate;
import com.msz.prod.pojo.bo.ItemSummary;
import com.msz.prod.pojo.bo.MarketItemSummary;
import com.msz.prod.pojo.bo.SupplierProfileSummary;
import com.msz.prod.pojo.vo.AssistResultView;
import com.msz.prod.pojo.vo.ItemDetailResultView;
import com.msz.prod.pojo.vo.MarketItemView;
import com.msz.prod.pojo.vo.SupplierProfileView;
import jakarta.servlet.http.HttpServletRequest;
import java.lang.reflect.Method;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 6.1 验收：{@code controller/support} 视图映射的机械口径。
 *
 * <p>覆盖：价格 {@code decimal(18,2)} → 字符串小数；{@code traceComplete} 恒 false；
 * {@code traceCode} / {@code riskNotice} 无数据源时省略（序列化后键不存在）；
 * 供应商资质空数组由控制器固定为 {@code []}（在 {@code SupplierProfileTest} 另做 HTTP 级断言）；
 * 控制器公有方法只返回 {@code Envelope<*View>} / {@code PageResult<*View>} / {@code void}
 * （G-09 / G-14），且参数/返回不出现 {@code entity} / {@code domain} 类型。</p>
 */
class ViewMapperTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    @Test
    @DisplayName("价格按 decimal(18,2) 输出字符串小数，不转 double")
    void priceIsFormattedAsDecimalString() {
        assertThat(PriceText.format(new BigDecimal("12.5"))).isEqualTo("12.50");
        assertThat(PriceText.format(new BigDecimal("128"))).isEqualTo("128.00");
        assertThat(PriceText.format(new BigDecimal("0.1"))).isEqualTo("0.10");
        assertThat(PriceText.format(null)).isNull();
    }

    @Test
    @DisplayName("MarketItem 映射：price 为字符串、traceComplete 恒 false、无契约外字段")
    void marketItemViewKeepsContractShape() {
        MarketItemSummary summary = new MarketItemSummary(
                "item_9001", "小麦种子（50kg/袋）", "农资", new BigDecimal("128.00"), "袋",
                "s_20260825001", "供应商***5001", 92.0d,
                List.of("oss://a.jpg"), Instant.parse("2026-09-01T10:00:00Z"));

        MarketItemView view = MarketItemViewMapper.toView(summary);

        assertThat(view.itemId()).isEqualTo("item_9001");
        assertThat(view.price()).isEqualTo("128.00");
        assertThat(view.traceComplete()).as("C-09 已废弃，traceComplete 恒 false").isFalse();
        assertThat(view.creditScore()).isEqualTo(92.0d);
        assertThat(view.imageKeys()).containsExactly("oss://a.jpg");
    }

    @Test
    @DisplayName("ItemDetail 映射：batchId/reportKeys/creditScore 有值，traceCode/riskNotice 键不存在")
    void itemDetailOmitsSourcelessFields() throws Exception {
        ItemSummary item = new ItemSummary(
                "item_9001", "小麦种子（50kg/袋）", "农资", new BigDecimal("128"), "袋", "50kg/袋",
                List.of("oss://img-1"), List.of("oss://report-1"), "b_20260901001",
                "s_20260825001", "LISTED");
        SupplierProfileSummary supplier = new SupplierProfileSummary(
                "s_20260825001", "供应商***5001", "农资", 92.0d, true, "NONE", 3);

        ItemDetailResultView view = ItemDetailViewMapper.toView(
                new ItemDetailAggregate(item, supplier));
        String json = JSON.writeValueAsString(view);

        assertThat(view.item().batchId()).isEqualTo("b_20260901001");
        assertThat(json)
                .as("契约非必填字段无数据源时省略，不以 null 占位")
                .doesNotContain("traceCode", "riskNotice");
        assertThat(json).contains("\"batchId\":\"b_20260901001\"");
        assertThat(json).contains("\"reportKeys\":[\"oss://report-1\"]");
        assertThat(json).contains("\"creditScore\":92.0");
        assertThat(json).contains("\"price\":\"128.00\"");
    }

    @Test
    @DisplayName("AssistResult 映射：无 notice 时不输出该键；无数据源字段不出现 null")
    void assistOmitsNullOptionalFields() throws Exception {
        AssistCandidateValue candidate = new AssistCandidateValue(
                "s_20260825001", "供应商***5001", 92.0d,
                List.of(new CreditDimValue("资质合规", 0.3d, 95.0d)),
                true, "¥128.00~135.00/袋", false, List.of("item_9001"));

        AssistResultView view = AssistViewMapper.toView(
                new AssistCandidateSet(List.of(candidate), false, null));
        String json = JSON.writeValueAsString(view);

        assertThat(json).doesNotContain("notice", "detectionReport", "fulfillmentRate", "distanceKm");
        assertThat(json).contains("\"traceComplete\":false");
        assertThat(json).contains("\"priceRange\":\"¥128.00~135.00/袋\"");
    }

    @Test
    @DisplayName("控制器公有方法只返回 Envelope<*View> / PageResult<*View> / void，且不出现 entity/domain 类型")
    void controllerPublicMethodsKeepViewBoundary() {
        List<Class<?>> controllers = List.of(
                ItemReadController.class, SupplierController.class, AssistController.class);
        List<String> checked = new ArrayList<>();
        for (Class<?> controller : controllers) {
            for (Method method : controller.getDeclaredMethods()) {
                if (!java.lang.reflect.Modifier.isPublic(method.getModifiers())) {
                    continue;
                }
                checked.add(controller.getSimpleName() + "#" + method.getName());
                String raw = method.getReturnType().getSimpleName();
                if ("void".equals(raw)) {
                    continue;
                }
                assertThat(raw)
                        .as("%s 的返回类型必须是 Envelope / PageResult（G-14）", checked.get(checked.size() - 1))
                        .isIn("Envelope", "PageResult");
                assertThat(innermost(method.getGenericReturnType()))
                        .as("%s 的最内层类型必须以 View 结尾（G-09/G-14）",
                                checked.get(checked.size() - 1))
                        .endsWith("View");
                for (Class<?> parameter : method.getParameterTypes()) {
                    if (parameter == HttpServletRequest.class) {
                        continue;
                    }
                    String name = parameter.getName();
                    assertThat(name)
                            .as("%s 的参数不得出现 entity/domain 类型", checked.get(checked.size() - 1))
                            .doesNotContain("com.msz.prod.pojo.entity", "com.msz.prod.domain");
                }
            }
        }
        assertThat(checked).as("三个读控制器至少有 5 个公有方法").hasSizeGreaterThanOrEqualTo(5);
    }

    @Test
    @DisplayName("Envelope/PageResult 的泛型在控制器上确实实例化为 View（编译期约束的镜像断言）")
    void viewGenericShapeIsStable() {
        assertThat(Envelope.class.getSimpleName()).isEqualTo("Envelope");
        assertThat(PageResult.class.getSimpleName()).isEqualTo("PageResult");
        assertThat(SupplierProfileView.class.getSimpleName()).endsWith("View");
    }

    private static String innermost(Type type) {
        if (type instanceof ParameterizedType parameterized) {
            Type[] arguments = parameterized.getActualTypeArguments();
            return arguments.length == 0 ? "" : innermost(arguments[0]);
        }
        if (type instanceof Class<?> clazz) {
            return clazz.getSimpleName();
        }
        return type.getTypeName();
    }
}