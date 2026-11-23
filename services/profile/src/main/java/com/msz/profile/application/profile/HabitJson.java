package com.msz.profile.application.profile;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.bo.HabitEvidenceItem;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 习惯链路的 JSON 列搬运（{@code profile_habit.evidence} / {@code behavior_daily_agg.factor_snapshot}）。
 *
 * <p><b>写什么就存什么</b>：{@code evidence} 只序列化 AICORE 下发的结构化证据
 * （{@code {summary, occurredAt}}），<b>不</b>塞人格标签、对话原文或本服务自造的说明
 * （spec「记录不含人格标签」）。</p>
 *
 * <p><b>读什么就传什么</b>：{@code factor_snapshot} 是日聚合的 JSON 列，习惯重算把它原样交给 AICORE
 * （M1 恒空）。<b>不解释、不换算</b>——它是聚合值，语义归写入方（{@code BehaviorEventService}）。</p>
 *
 * <p>本类无实例状态、不查库、不做脱敏（入库前已脱敏）。</p>
 */
final class HabitJson {

    /** 唯一 {@link ObjectMapper}：只做树模型读写，不注册任何自定义模块。 */
    private static final ObjectMapper JSON = new ObjectMapper();

    private HabitJson() {
    }

    /**
     * 序列化 {@code profile_habit.evidence} / {@code profile_habit_factor.evidence}。
     *
     * @param items 证据列表（可空）
     * @return JSON 数组文本；空列表返回 {@code null}（不写「空证据」这种无意义断言）
     */
    static String evidence(List<HabitEvidenceItem> items) {
        if (items == null || items.isEmpty()) {
            return null;
        }
        List<Map<String, Object>> rows = new ArrayList<>(items.size());
        for (HabitEvidenceItem item : items) {
            if (item == null || item.summary() == null || item.summary().isBlank()) {
                continue;
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("summary", item.summary());
            if (item.occurredAt() != null && !item.occurredAt().isBlank()) {
                row.put("occurredAt", item.occurredAt());
            }
            rows.add(row);
        }
        if (rows.isEmpty()) {
            return null;
        }
        try {
            return JSON.writeValueAsString(rows);
        } catch (JsonProcessingException e) {
            // 只由 String 组成，理论上不会发生；抛出去比静默写 null 更诚实（不伪造证据）
            throw new IllegalStateException("习惯证据 JSON 序列化失败", e);
        }
    }

    /**
     * 解析 {@code behavior_daily_agg.factor_snapshot}（JSON 列）为请求里的对象字段。
     *
     * @param json 明文 JSON（可空）
     * @return 解析后的对象；空值 / JSON {@code null} → {@code null}（请求里省略该字段）
     * @throws IllegalStateException 列内容不是 JSON 对象（数据损坏，明确失败而非静默丢弃）
     */
    static Map<String, Object> factorSnapshot(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        JsonNode root;
        try {
            root = JSON.readTree(json);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("behavior_daily_agg.factor_snapshot 不是合法 JSON", e);
        }
        if (root == null || root.isNull()) {
            return null;
        }
        if (!root.isObject()) {
            throw new IllegalStateException("behavior_daily_agg.factor_snapshot 不是 JSON 对象");
        }
        Map<String, Object> snapshot = new LinkedHashMap<>();
        root.fields().forEachRemaining(entry -> snapshot.put(entry.getKey(), plain(entry.getValue())));
        return Map.copyOf(snapshot);
    }

    /**
     * 解析 {@code profile_habit.evidence} / {@code profile_habit_factor.evidence}（读取侧，任务 4.1）。
     *
     * <p>与 {@link #evidence} 严格对称：写入只落 {@code {summary, occurredAt}}，读取只认这两个字段，
     * 其它键（若未来扩展）忽略——<b>不臆造证据</b>，也不把库内自由文本拼进输出。</p>
     *
     * @param json 明文 JSON（可空）
     * @return 证据列表（空值 / 空数组返回空列表）
     * @throws ProfileBusinessException 不是数组、元素不是对象或缺少 {@code summary}（5001，列损坏）
     */
    static List<HabitEvidenceItem> evidenceItems(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        JsonNode root;
        try {
            root = JSON.readTree(json);
        } catch (JsonProcessingException e) {
            throw new ProfileBusinessException(ErrorCode.DB_ERROR, "习惯证据列不是合法 JSON");
        }
        if (root == null || root.isNull()) {
            return List.of();
        }
        if (!root.isArray()) {
            throw new ProfileBusinessException(ErrorCode.DB_ERROR, "习惯证据列不是 JSON 数组");
        }
        List<HabitEvidenceItem> items = new ArrayList<>(root.size());
        for (JsonNode node : root) {
            if (!node.isObject()) {
                throw new ProfileBusinessException(ErrorCode.DB_ERROR, "习惯证据元素不是 JSON 对象");
            }
            String summary = text(node, "summary");
            if (summary == null || summary.isBlank()) {
                throw new ProfileBusinessException(ErrorCode.DB_ERROR, "习惯证据元素缺少 summary");
            }
            items.add(new HabitEvidenceItem(summary, text(node, "occurredAt")));
        }
        return List.copyOf(items);
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.path(field);
        return value.isMissingNode() || value.isNull() ? null : value.asText();
    }

    private static Object plain(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        if (node.isNumber()) {
            return node.decimalValue();
        }
        if (node.isBoolean()) {
            return node.booleanValue();
        }
        if (node.isTextual()) {
            return node.textValue();
        }
        return node.toString();
    }
}