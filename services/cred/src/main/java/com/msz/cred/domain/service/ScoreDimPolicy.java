package com.msz.cred.domain.service;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.support.CredBusinessException;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 信用分维度构成策略（M1 两维，{@code services/cred/docs/er.md} §6.7 + design D7）。
 *
 * <p><b>权威常量（本类唯一出处）</b>：M1 维度构成为「基础合规 {@code 0.6} + 经营行为 {@code 0.4}」
 * （2026-09-11 定档，openapi {@code ScoreDim} 描述逐字一致），两维权重和恒为 {@code 1}。此前该口径
 * 散落在各调用方字面量里（W1 验收 GAP-11），本类把它收敛为一处常量 + 校验；{@code application/score}
 * 与全部测试一律引用本类，<b>不得</b>再写字面量 {@code 0.6} / {@code 0.4}。</p>
 *
 * <p><b>JSON 口径（er.md §6.7 {@code dims} 列）</b>：库内 {@code dims} 是 JSON 文本
 * {@code [{name, weight, score}]}。本类提供「两维视图 ↔ JSON 文本」的纯函数：</p>
 * <ul>
 *   <li>{@link #defaultDimsJson} / {@link #twoDims}：首次建行按两维权重写入（design D7：{@code dims}
 *       不随评分事件重算，首次建行时按 0.6/0.4 两维写入，分数取当前总分）；</li>
 *   <li>{@link #parseDims} / {@link #toJson}：读库时把 JSON 还原为维度视图，写库时回填 JSON。
 *       解析失败按 <b>5001</b> 抛出（design 风险项「解析失败必须按 5001 处理而不是静默丢字段」）；
 *       {@code null} / 空文本 / 空数组属「未写入」而非解析失败，返回空列表由调用方决定兜底。</li>
 * </ul>
 *
 * <p><b>供应商口径</b>：{@code SUPPLIER} 的四维构成由 TRACE 回写（T-05：资质/履约/口碑/贡献），
 * 本类只负责解析任意维数的 JSON，不对四维做任何假设。</p>
 *
 * <p><b>纯度</b>：纯函数、无状态、无 IO、无框架依赖（G-06 域层边界）；只用 JDK 正则，
 * 不引 Jackson（域层不得依赖框架类型）。</p>
 */
public final class ScoreDimPolicy {

    /** 维度一：基础合规（openapi {@code ScoreDim.name} 示例逐字一致）。 */
    public static final String BASIC_COMPLIANCE = "基础合规";

    /** 维度二：经营行为（openapi {@code ScoreDim.name} 示例逐字一致）。 */
    public static final String BUSINESS_CONDUCT = "经营行为";

    /** 基础合规权重（2026-09-11 定档：60%）。 */
    public static final BigDecimal BASIC_COMPLIANCE_WEIGHT = new BigDecimal("0.6");

    /** 经营行为权重（2026-09-11 定档：40%）。 */
    public static final BigDecimal BUSINESS_CONDUCT_WEIGHT = new BigDecimal("0.4");

    /** 一个 JSON 对象块（不含嵌套对象的 {@code {name,weight,score}} 形态）。 */
    private static final Pattern JSON_OBJECT = Pattern.compile("\\{[^{}]*}");

    /** {@code "name": "..."} 取值。 */
    private static final Pattern JSON_NAME = Pattern.compile("\"name\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");

    /** {@code "weight": 0.6} 取值（小数/科学计数法，均可为负）。 */
    private static final Pattern JSON_WEIGHT =
            Pattern.compile("\"weight\"\\s*:\\s*(-?\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?)");

    /** {@code "score": 90} 取值。 */
    private static final Pattern JSON_SCORE =
            Pattern.compile("\"score\"\\s*:\\s*(-?\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?)");

    /** 空数组字面量（去掉空白后的比较值）。 */
    private static final String EMPTY_ARRAY = "[]";

    static {
        if (!isBalanced()) {
            throw new IllegalStateException("M1 两维权重和必须为 1："
                    + BASIC_COMPLIANCE_WEIGHT.toPlainString() + " + "
                    + BUSINESS_CONDUCT_WEIGHT.toPlainString() + " = " + weightSum().toPlainString());
        }
    }

    private ScoreDimPolicy() {
    }

    /**
     * 两维权重之和（{@code 0.6 + 0.4}）。
     *
     * @return 权重和；M1 恒等于 {@code 1}（类初始化已校验，见 {@link #isBalanced()}）
     */
    public static BigDecimal weightSum() {
        return BASIC_COMPLIANCE_WEIGHT.add(BUSINESS_CONDUCT_WEIGHT);
    }

    /**
     * 权重和是否为 1（按数值比较，{@code 1.0} 与 {@code 1} 等价）。
     *
     * @return {@code true} = 两维权重构成完整信用分
     */
    public static boolean isBalanced() {
        return weightSum().compareTo(BigDecimal.ONE) == 0;
    }

    /**
     * M1 两维视图：基础合规 {@code 0.6} + 经营行为 {@code 0.4}，两维分数均取当前总分。
     *
     * <p>design D7：事件如何映射到两个维度分数的公式未定档，首次建行只按权重写入两维且分数取总分，
     * 后续事件不改写 {@code dims}。</p>
     *
     * @param totalScore 当前信用分（不得为 null）
     * @return 恰好两项、权重和为 1 的维度列表（不可变）
     * @throws IllegalArgumentException 总分为 null
     */
    public static List<DimValue> twoDims(BigDecimal totalScore) {
        if (totalScore == null) {
            throw new IllegalArgumentException("totalScore 不得为 null");
        }
        return List.of(
                new DimValue(BASIC_COMPLIANCE, BASIC_COMPLIANCE_WEIGHT, totalScore),
                new DimValue(BUSINESS_CONDUCT, BUSINESS_CONDUCT_WEIGHT, totalScore));
    }

    /**
     * 首次建行的 {@code dims} JSON 文本（两维，见 {@link #twoDims}）。
     *
     * @param totalScore 当前信用分（不得为 null）
     * @return 可直接落库的 JSON 文本
     */
    public static String defaultDimsJson(BigDecimal totalScore) {
        return toJson(twoDims(totalScore));
    }

    /**
     * 维度视图 → {@code dims} JSON 文本；{@code weight} 为 null 时省略该键（契约里 weight 非必填）。
     *
     * @param dims 维度列表（不得为 null；空列表序列化为 {@code []}）
     * @return JSON 文本
     */
    public static String toJson(List<DimValue> dims) {
        if (dims == null) {
            throw new IllegalArgumentException("dims 不得为 null");
        }
        StringBuilder json = new StringBuilder(64);
        json.append('[');
        for (int i = 0; i < dims.size(); i++) {
            if (i > 0) {
                json.append(',');
            }
            DimValue dim = dims.get(i);
            json.append("{\"name\":\"").append(escape(dim.name())).append('"');
            if (dim.weight() != null) {
                json.append(",\"weight\":").append(dim.weight().toPlainString());
            }
            json.append(",\"score\":").append(dim.score().toPlainString()).append('}');
        }
        json.append(']');
        return json.toString();
    }

    /**
     * {@code dims} JSON 文本 → 维度视图（任意维数，供应商四维同样适用）。
     *
     * @param json 库内 {@code dims} 列文本（可空）
     * @return 解析出的维度列表；{@code null} / 空白 / {@code []} 返回空列表（未写入，由调用方兜底）
     * @throws CredBusinessException 文本不是 JSON 数组或对象缺 {@code name}/{@code score}（5001，
     *                              与「解析失败必须按 5001 处理」一致）
     */
    public static List<DimValue> parseDims(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        String text = json.trim();
        if (!text.startsWith("[")) {
            throw malformed(json);
        }
        List<DimValue> dims = new ArrayList<>();
        Matcher objects = JSON_OBJECT.matcher(text);
        while (objects.find()) {
            String block = objects.group();
            Matcher nameMatcher = JSON_NAME.matcher(block);
            Matcher scoreMatcher = JSON_SCORE.matcher(block);
            if (!nameMatcher.find() || !scoreMatcher.find()) {
                throw malformed(json);
            }
            Matcher weightMatcher = JSON_WEIGHT.matcher(block);
            BigDecimal weight = weightMatcher.find() ? new BigDecimal(weightMatcher.group(1)) : null;
            dims.add(new DimValue(unescape(nameMatcher.group(1)), weight,
                    new BigDecimal(scoreMatcher.group(1))));
        }
        if (dims.isEmpty() && !EMPTY_ARRAY.equals(text.replaceAll("\\s+", ""))) {
            throw malformed(json);
        }
        return List.copyOf(dims);
    }

    private static CredBusinessException malformed(String json) {
        return new CredBusinessException(ErrorCode.DB_ERROR,
                "信用分维度 JSON 解析失败（5001）：" + json);
    }

    /** JSON 字符串转义（只处理本列会出现的最小集合：反斜杠、双引号、换行/制表/回车）。 */
    private static String escape(String raw) {
        StringBuilder out = new StringBuilder(raw.length() + 8);
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            switch (c) {
                case '\\' -> out.append("\\\\");
                case '"' -> out.append("\\\"");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> out.append(c);
            }
        }
        return out.toString();
    }

    /** JSON 字符串反转义（与 {@link #escape} 对称；未知转义原样保留反斜杠后的字符）。 */
    private static String unescape(String raw) {
        StringBuilder out = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (c != '\\' || i + 1 >= raw.length()) {
                out.append(c);
                continue;
            }
            char next = raw.charAt(++i);
            switch (next) {
                case 'n' -> out.append('\n');
                case 'r' -> out.append('\r');
                case 't' -> out.append('\t');
                case 'b' -> out.append('\b');
                case 'f' -> out.append('\f');
                default -> out.append(next);
            }
        }
        return out.toString();
    }

    /**
     * 单个维度视图（{@code dims} JSON 的一个对象）。
     *
     * <p>{@code weight} 可空：契约 {@code ScoreDim} 只要求 {@code name} / {@code score}。</p>
     *
     * @param name   维度名
     * @param weight 权重（0~1，可空）
     * @param score  维度分（0~100）
     */
    public record DimValue(String name, BigDecimal weight, BigDecimal score) {
    }
}