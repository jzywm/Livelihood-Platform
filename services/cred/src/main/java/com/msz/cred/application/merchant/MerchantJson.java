package com.msz.cred.application.merchant;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.MerchantLicenseInfo;
import com.msz.cred.pojo.bo.PriceItemResult;
import com.msz.cred.pojo.dto.PriceItemRequest;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * JSON 列编解码（design「JSON 列在 MyBatis 中按字符串往返」）。
 *
 * <p>JSON 列的唯一编解码处：{@code merchant_archive.license_json}、{@code merchant_archive.anomaly_tags}
 * / {@code punishments} / {@code inspections}、{@code price_list.items}。解析失败按 5001 处理
 * （design 风险项：不得静默丢字段）。</p>
 *
 * <p><b>{@code certificate.ocr_result} 不在本类</b>（裁决 R-13）：{@code AicorePort.submitOcr} 的
 * stub 返回任务号字符串而非 JSON，本变更一律不写该列（留 NULL，任务号只进日志），避免把非 JSON
 * 文本塞进 JSON 列导致真实 MySQL 写入失败。</p>
 *
 * <p><b>价格精度</b>：{@code items[].price} 写入时以 {@code BigDecimal.toPlainString()} 落字符串
 * （`er.md` §6：金额 API 输出字符串小数、防浮点误差），读取时兼容字符串与数字两种形态。</p>
 */
final class MerchantJson {

    /** 单例 {@link ObjectMapper}：只做树模型读写，不注册任何自定义模块（列格式由本类显式控制）。 */
    private static final ObjectMapper JSON = new ObjectMapper();

    private MerchantJson() {
    }

    /** 营业执照公示 JSON：{@code {licenseNo(脱敏), validTo}}（`er.md` §6.2 {@code license_json}）。 */
    static String licenseJson(String maskedLicenseNo, LocalDate validTo) {
        Map<String, Object> node = new LinkedHashMap<>();
        node.put("licenseNo", maskedLicenseNo);
        node.put("validTo", validTo == null ? null : validTo.toString());
        return write(node);
    }

    /** 解析 {@code license_json}；空值/空串/无字段时返回 {@code null}（调用方自行降级，不臆造证照号）。 */
    static MerchantLicenseInfo parseLicense(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        JsonNode node = read(json);
        String licenseNo = node.path("licenseNo").isMissingNode() ? null : node.path("licenseNo").asText(null);
        String validToText = node.path("validTo").isMissingNode() ? null : node.path("validTo").asText(null);
        LocalDate validTo = null;
        if (validToText != null && !validToText.isBlank()) {
            try {
                validTo = LocalDate.parse(validToText);
            } catch (DateTimeParseException e) {
                throw new CredBusinessException(ErrorCode.DB_ERROR, "license_json.validTo 不是合法日期");
            }
        }
        return new MerchantLicenseInfo(licenseNo, validTo);
    }

    /** 字符串数组列（{@code punishments} / {@code inspections} / {@code anomaly_tags}）：空值 → 空列表。 */
    static List<String> parseTags(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        JsonNode node = read(json);
        if (!node.isArray()) {
            throw new CredBusinessException(ErrorCode.DB_ERROR, "JSON 列不是数组");
        }
        List<String> values = new ArrayList<>(node.size());
        for (JsonNode item : node) {
            values.add(item.asText());
        }
        return List.copyOf(values);
    }

    /** 字符串数组列写入。 */
    static String tagsJson(List<String> values) {
        return write(values == null ? List.of() : values);
    }

    /** 价目条目 JSON：{@code [{name, spec, unit, price(字符串小数)}]}（`er.md` §6.3 {@code items}）。 */
    static String itemsJson(List<PriceItemRequest> items) {
        List<Map<String, Object>> nodes = new ArrayList<>(items.size());
        for (PriceItemRequest item : items) {
            Map<String, Object> node = new LinkedHashMap<>();
            node.put("name", item.name());
            node.put("spec", item.spec());
            node.put("unit", item.unit());
            node.put("price", item.price() == null ? null : item.price().toPlainString());
            nodes.add(node);
        }
        return write(nodes);
    }

    /** 价目条目读取：{@code price} 兼容字符串小数与 JSON number 两种历史形态。 */
    static List<PriceItemResult> parseItems(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        JsonNode node = read(json);
        if (!node.isArray()) {
            throw new CredBusinessException(ErrorCode.DB_ERROR, "price_list.items 不是数组");
        }
        List<PriceItemResult> items = new ArrayList<>(node.size());
        for (JsonNode item : node) {
            JsonNode price = item.path("price");
            items.add(new PriceItemResult(
                    textOrNull(item, "name"),
                    textOrNull(item, "spec"),
                    textOrNull(item, "unit"),
                    price.isNumber() ? price.decimalValue().toPlainString()
                            : (price.isMissingNode() || price.isNull() ? null : price.asText())));
        }
        return List.copyOf(items);
    }

    private static String textOrNull(JsonNode node, String field) {
        JsonNode value = node.path(field);
        return value.isMissingNode() || value.isNull() ? null : value.asText();
    }

    private static String write(Object value) {
        try {
            return JSON.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new CredBusinessException(ErrorCode.DB_ERROR, "JSON 列序列化失败");
        }
    }

    private static JsonNode read(String json) {
        try {
            return JSON.readTree(json);
        } catch (JsonProcessingException e) {
            throw new CredBusinessException(ErrorCode.DB_ERROR, "JSON 列解析失败");
        }
    }
}