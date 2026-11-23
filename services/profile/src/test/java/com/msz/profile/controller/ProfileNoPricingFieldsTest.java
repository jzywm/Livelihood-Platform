package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.pojo.vo.FeedItemView;
import com.msz.profile.pojo.vo.FeedView;
import com.msz.profile.pojo.vo.GuidanceItemView;
import com.msz.profile.pojo.vo.GuidanceView;
import com.msz.profile.pojo.vo.HabitFactorView;
import com.msz.profile.pojo.vo.HabitItemView;
import com.msz.profile.pojo.vo.HabitResultView;
import com.msz.profile.pojo.vo.MerchantFeatureView;
import com.msz.profile.pojo.vo.MerchantProfileView;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 7.2 的结构断言（G6 验收返修 N5）：画像 / 信息流 / 使用引导的<b>响应对象不含价格字段</b>，
 * 对应 spec「画像权重不进入定价链路」。
 *
 * <p><b>为什么用反射而不是字段快照</b>：只要将来有人给这些视图加 {@code price} / {@code amount} /
 * {@code discount} 等字段（哪怕暂时不填值），本用例就会失败——价格只能来自 PROD 的定价口径，
 * 画像与个性化排序<b>不得</b>携带价格信号，否则「画像权重不进入定价链路」在接口层就破了。</p>
 */
class ProfileNoPricingFieldsTest {

    /** 价格语义字段名（大小写不敏感；含复数/派生词一律拒绝）。 */
    private static final Pattern PRICING_FIELD =
            Pattern.compile(".*(price|amount|discount).*", Pattern.CASE_INSENSITIVE);

    /** 必须检查的响应对象：商铺画像 + 信息流 + 使用引导 + 习惯四权（含其嵌套条目视图）。 */
    private static final List<Class<?>> RESPONSE_TYPES = List.of(
            MerchantProfileView.class, MerchantFeatureView.class,
            FeedView.class, FeedItemView.class,
            GuidanceView.class, GuidanceItemView.class,
            HabitResultView.class, HabitItemView.class, HabitFactorView.class);

    @Test
    @DisplayName("N5 商铺画像 / feeds / guidance / 习惯四权响应对象无 price / amount / discount 字段")
    void responseViewsCarryNoPricingFields() {
        List<String> violations = new ArrayList<>();
        for (Class<?> type : RESPONSE_TYPES) {
            for (String fieldName : fieldNames(type)) {
                if (PRICING_FIELD.matcher(fieldName).matches()) {
                    violations.add(type.getSimpleName() + "." + fieldName);
                }
            }
        }

        assertThat(violations)
                .as("画像权重不得携带价格信号（价格由 PROD 定价口径唯一提供）")
                .isEmpty();
    }

    @Test
    @DisplayName("N5 反射确有字段可查：每个响应对象都至少声明一个字段（防止空集合假绿）")
    void responseViewsAreActuallyReflected() {
        for (Class<?> type : RESPONSE_TYPES) {
            assertThat(fieldNames(type))
                    .as("%s 必须能被反射出字段，否则上一条断言会变成空集合自证", type.getSimpleName())
                    .isNotEmpty();
        }
    }

    /** 递归收集视图类型（含嵌套的 vo 记录组件）的字段名。 */
    private static Set<String> fieldNames(Class<?> root) {
        Set<String> names = new LinkedHashSet<>();
        collect(root, names, new LinkedHashSet<>());
        return names;
    }

    private static void collect(Class<?> type, Set<String> names, Set<Class<?>> visited) {
        if (type == null || !visited.add(type) || !type.getName().startsWith("com.msz.profile.pojo")) {
            return;
        }
        if (type.isRecord()) {
            for (var component : type.getRecordComponents()) {
                names.add(component.getName());
                collect(component.getType(), names, visited);
            }
            return;
        }
        for (Field field : type.getDeclaredFields()) {
            names.add(field.getName());
            collect(field.getType(), names, visited);
        }
    }
}