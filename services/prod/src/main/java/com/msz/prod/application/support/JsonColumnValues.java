package com.msz.prod.application.support;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;

/**
 * {@code item.image_keys} / {@code item.report_keys}（MySQL JSON 列）的读取工具：
 * 实体按 JSON 文本承载，读接口需要的却是字符串数组。
 *
 * <p>两种元素形态都兼容：</p>
 * <ul>
 *   <li>纯字符串（现状种子/上架写入的 OSS 对象键）→ 原样输出；</li>
 *   <li>对象（design D6 第 5 条允许 {@code report_keys} 元素为 {@code {"key","expiredAt"}}）
 *       → 取 {@code key} 字段；缺失/空串的元素丢弃。</li>
 * </ul>
 *
 * <p>解析失败（脏数据、非数组）一律返回空列表：读接口不因单列 JSON 不合法而整页失败，
 * 也不把原始文本回显给客户端。本类无状态、无副作用。</p>
 */
public final class JsonColumnValues {

    private static final ObjectMapper JSON = new ObjectMapper();

    private JsonColumnValues() {
    }

    /**
     * 图片键列 → 字符串列表。
     *
     * @param json {@code image_keys} 的 JSON 文本，允许 {@code null}/空白
     * @return 不可变字符串列表；无值/非法时为空列表
     */
    public static List<String> imageKeys(String json) {
        return textElements(json, false);
    }

    /**
     * 报告键列 → 字符串列表。
     *
     * <p>{@code report_keys} 的元素允许是对象（{@code key} + {@code expiredAt}）；契约
     * {@code ItemDetail.reportKeys} 只声明字符串数组，故这里统一降为对象键字符串，
     * 有效期元数据不对外输出（3003 判定只在上架写路径用）。</p>
     *
     * @param json {@code report_keys} 的 JSON 文本，允许 {@code null}/空白
     * @return 不可变字符串列表；无值/非法时为空列表
     */
    public static List<String> reportKeys(String json) {
        return textElements(json, true);
    }

    private static List<String> textElements(String json, boolean allowObjectKey) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            JsonNode root = JSON.readTree(json);
            if (root == null || !root.isArray()) {
                return List.of();
            }
            List<String> values = new ArrayList<>(root.size());
            for (JsonNode element : root) {
                String value = allowObjectKey && element.isObject()
                        ? element.path("key").asText(null)
                        : (element.isTextual() ? element.asText() : null);
                if (value != null && !value.isBlank()) {
                    values.add(value);
                }
            }
            return List.copyOf(values);
        } catch (Exception ignored) {
            return List.of();
        }
    }
}