package com.msz.profile.pojo.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import java.util.Map;
import java.util.Set;

/**
 * 内部行为事件写入报文（{@code POST /profile/internal/events}，任务 2.2 / 2.3；design D2）。
 *
 * <p><b>字段白名单（R2 / R-06）</b>：只允许契约声明的 6 个字段
 * {@code accountId} / {@code eventId} / {@code eventType} / {@code topicKey} / {@code objectId} / {@code ts}，
 * <b>没有任何自由文本字段</b>（无 {@code message} / {@code text} / {@code content}）。字段名严格
 * camelCase，不接受 snake_case 变体。</p>
 *
 * <p><b>未声明字段一律拒绝（不静默剥离）</b>：契约的 {@code additionalProperties: false} 要求在报文
 * 携带自由文本（如对话原文）时<b>失败</b>，而不是悄悄丢弃后照常入库。Spring Boot 的
 * {@code ObjectMapper} 默认关闭 {@code FAIL_ON_UNKNOWN_PROPERTIES}，因此本 DTO 用
 * {@link JsonCreator.Mode#DELEGATING} 的静态工厂<b>自己改名检查</b>：未知字段 → 抛
 * {@link IllegalArgumentException}（Jackson 包成 {@code ValueInstantiationException}，Spring 转
 * {@code HttpMessageNotReadableException}，统一出口映射 {@code 400 + 1002}）。</p>
 *
 * <p><b>必填与格式校验在应用层</b>（{@code BehaviorEventService}）：缺字段 → {@code 1001}，
 * 超长 / 控制字符 / 非 ISO-8601 → {@code 1002}。DTO 只做「键集合」与「取标量文本」两件事，
 * 不做业务判断（record 无实例方法，符合 pojo/dto 的 G-08 口径）。</p>
 *
 * @param accountId 用户账号（服务端间调用方传入，不接受客户端自报；可为 {@code acc_} 前缀）
 * @param eventId   幂等键（调用方生成，全局唯一，≤64）
 * @param eventType 行为类型（脱敏，≤32；取值体系待 P-29 收口，本服务不设 enum）
 * @param topicKey  品类码（聚合键第四段，≤32；无可归属品类时不得上报）
 * @param objectId  标的编号（商品 / 供应商 / 内容，可选，≤64）
 * @param ts        事件发生时间（UTC ISO-8601；按 UTC 日历日归集 {@code stat_date}）
 */
public record BehaviorEventBody(
        String accountId,
        String eventId,
        String eventType,
        String topicKey,
        String objectId,
        String ts) {

    /** 契约声明的全部字段（{@code additionalProperties: false} 的白名单）。 */
    static final Set<String> ALLOWED_FIELDS =
            Set.of("accountId", "eventId", "eventType", "topicKey", "objectId", "ts");

    /**
     * 反序列化入口：整个 JSON 对象以 {@code Map} 交付，先做键集合校验再取标量文本。
     *
     * @param raw 原始报文键值（Jackson 传入，可为 null）
     * @return 报文 DTO（字段可能为 null，必填校验在应用层）
     * @throws IllegalArgumentException 出现未声明字段或字段值不是标量（→ 400 + 1002）
     */
    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    public static BehaviorEventBody of(Map<String, Object> raw) {
        Map<String, Object> fields = raw == null ? Map.of() : raw;
        for (String name : fields.keySet()) {
            if (!ALLOWED_FIELDS.contains(name)) {
                // 对话原文（message/text/content）等未声明字段必须让整条事件失败，不静默剥离（R-06）
                throw new IllegalArgumentException("未声明的字段一律拒绝（400 + 1002）：" + name);
            }
        }
        return new BehaviorEventBody(
                scalar(fields, "accountId"),
                scalar(fields, "eventId"),
                scalar(fields, "eventType"),
                scalar(fields, "topicKey"),
                scalar(fields, "objectId"),
                scalar(fields, "ts"));
    }

    /** 取标量文本：缺失 / JSON null → null；字符串原样；数字 / 布尔转文本；对象 / 数组拒绝。 */
    private static String scalar(Map<String, Object> fields, String name) {
        Object value = fields.get(name);
        if (value == null) {
            return null;
        }
        if (value instanceof String text) {
            return text;
        }
        if (value instanceof Number || value instanceof Boolean) {
            return value.toString();
        }
        throw new IllegalArgumentException(name + " 必须是标量（400 + 1002）");
    }
}