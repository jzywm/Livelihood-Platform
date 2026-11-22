package com.msz.profile.application.profile;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.vo.ProfileTagView;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 画像 JSON 列编解码（{@code er.md} §6.1：{@code tags} / {@code sources} / {@code interests} 都是
 * JSON 列，MyBatis 侧按字符串往返；加解密在
 * {@code infrastructure/crypto/EncryptedStringTypeHandler}，本类只看明文 JSON）。
 *
 * <p><b>列内结构</b>（与 {@code openapi.yaml} 的两个 schema 同形，不做二次包装）：</p>
 * <ul>
 *   <li>{@code tags}：{@code ProfileTag[]}，元素 {@code {name, value?, source}}；</li>
 *   <li>{@code sources}：{@code ProfileSource[]}，元素 {@code {source, authorized?, collectedAt?}}；</li>
 *   <li>{@code interests}：字符串数组（{@code ProfileUpdateRequest.interests}）。</li>
 * </ul>
 *
 * <p><b>解析失败一律 5001</b>（{@code ErrorCode.DB_ERROR}，与 CRED 的 {@code MerchantJson}
 * 同口径）：列内容不可信时不得静默丢弃或臆造空画像，否则前端会看到「画像被清空」的假象。
 * 空值 / 空串 / JSON {@code null} 是合法的「尚未写入」→ 返回空集合。</p>
 *
 * <p>本类无实例状态、不做脱敏（脱敏在 {@link ProfileViewAssembler}），不查库。</p>
 */
final class ProfileJson {

    /** 唯一 {@link ObjectMapper}：只做树模型读写，不注册任何自定义模块（列格式由本类显式控制）。 */
    private static final ObjectMapper JSON = new ObjectMapper();

    private static final String PARSE_FAILED = "画像 JSON 列解析失败";

    private ProfileJson() {
    }

    /**
     * 解析 {@code profile.tags}：只做结构校验与拆分，<b>不做</b>脱敏。
     *
     * @param json 明文 JSON（可空）
     * @return 标签列表（保持库内顺序；空值返回空列表）
     * @throws ProfileBusinessException 不是数组或元素结构非法（5001）
     */
    static List<ProfileTagView> tags(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        JsonNode root = read(json);
        if (!root.isArray()) {
            throw new ProfileBusinessException(ErrorCode.DB_ERROR, PARSE_FAILED + "：tags 不是数组");
        }
        List<ProfileTagView> tags = new ArrayList<>(root.size());
        for (JsonNode item : root) {
            if (!item.isObject()) {
                throw new ProfileBusinessException(ErrorCode.DB_ERROR, PARSE_FAILED + "：tags 元素不是对象");
            }
            tags.add(new ProfileTagView(
                    text(item, "name"),
                    text(item, "value"),
                    text(item, "source")));
        }
        return List.copyOf(tags);
    }

    /**
     * 解析 {@code profile.sources} 快照（只取授权状态与最近采集时间，来源顺序由装配处固定）。
     *
     * @param json 明文 JSON（可空）
     * @return source → 快照，保持首次出现顺序；空值返回空表
     * @throws ProfileBusinessException 不是数组或元素结构非法（5001）
     */
    static Map<String, SourceSnapshot> sources(String json) {
        if (json == null || json.isBlank()) {
            return Map.of();
        }
        JsonNode root = read(json);
        if (!root.isArray()) {
            throw new ProfileBusinessException(ErrorCode.DB_ERROR, PARSE_FAILED + "：sources 不是数组");
        }
        Map<String, SourceSnapshot> snapshot = new LinkedHashMap<>();
        for (JsonNode item : root) {
            if (!item.isObject()) {
                throw new ProfileBusinessException(ErrorCode.DB_ERROR, PARSE_FAILED + "：sources 元素不是对象");
            }
            String source = text(item, "source");
            if (source == null || source.isBlank()) {
                throw new ProfileBusinessException(ErrorCode.DB_ERROR, PARSE_FAILED + "：sources 元素缺 source");
            }
            JsonNode authorized = item.path("authorized");
            Boolean authorizedFlag = authorized.isBoolean() ? authorized.asBoolean() : null;
            snapshot.putIfAbsent(source, new SourceSnapshot(authorizedFlag, text(item, "collectedAt")));
        }
        return Map.copyOf(snapshot);
    }

    /**
     * 解析 {@code profile.interests}（主动完善的自述数组，明文 JSON）。
     *
     * @param json 明文 JSON（可空）
     * @return 兴趣列表（空值返回空列表）
     * @throws ProfileBusinessException 不是数组（5001）
     */
    static List<String> interests(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        JsonNode root = read(json);
        if (!root.isArray()) {
            throw new ProfileBusinessException(ErrorCode.DB_ERROR, PARSE_FAILED + "：interests 不是数组");
        }
        List<String> values = new ArrayList<>(root.size());
        for (JsonNode item : root) {
            if (item.isTextual() && !item.asText().isBlank()) {
                values.add(item.asText());
            }
        }
        return List.copyOf(values);
    }

    /**
     * 序列化 {@code profile.interests}（写入侧；空列表写成 {@code []}，语义是「清空」）。
     *
     * @param values 兴趣列表（非空）
     * @return JSON 数组文本
     * @throws ProfileBusinessException 序列化失败（5001，理论上不会发生）
     */
    static String interestsJson(List<String> values) {
        try {
            return JSON.writeValueAsString(values == null ? List.of() : values);
        } catch (JsonProcessingException e) {
            throw new ProfileBusinessException(ErrorCode.DB_ERROR, "画像 interests 列序列化失败");
        }
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.path(field);
        return value.isMissingNode() || value.isNull() ? null : value.asText();
    }

    private static JsonNode read(String json) {
        try {
            JsonNode root = JSON.readTree(json);
            return root == null ? JSON.createArrayNode() : root;
        } catch (JsonProcessingException e) {
            throw new ProfileBusinessException(ErrorCode.DB_ERROR, PARSE_FAILED);
        }
    }

    /**
     * {@code profile.sources} 快照的一条（只保留装配需要的两列）。
     *
     * @param authorized  授权状态（快照里缺失为 {@code null}）
     * @param collectedAt 最近采集时间（ISO-8601 文本，缺失为 {@code null}）
     */
    record SourceSnapshot(Boolean authorized, String collectedAt) {
    }
}