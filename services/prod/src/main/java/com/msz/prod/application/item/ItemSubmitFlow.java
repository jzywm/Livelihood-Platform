package com.msz.prod.application.item;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.redis.StringRedisOps;
import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.application.port.VisionReviewSubmission;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.application.support.SupplierOwnership;
import com.msz.prod.domain.ItemStatus;
import com.msz.prod.domain.ItemStatusMachine;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.ItemSubmitOutcome;
import com.msz.prod.pojo.dto.ItemCreateBody;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * 上架受理用例（{@code POST /prod/items}，契约 {@code ItemCreateRequest → ItemSubmitResult}）。
 *
 * <p><b>执行顺序</b>（design D3 / D6 / D13）：</p>
 * <ol>
 *   <li>归属解析：{@link SupplierBindingResolver#checkOwnership(long, String)} 覆盖
 *       {@code 422 + 3005}（{@code supplier_binding} 查无）与 {@code 403 + 2002}（无绑定/归属不符），
 *       解析出的 {@code supplierId} 是幂等 scene 与落库值的<b>唯一来源</b>；</li>
 *   <li>{@link IdempotencyExecutor} 包裹「校验 → 落库 → 发号」：槽位键
 *       {@code prod:item:create:{客户端键}}、scene {@code prod:item:create:{supplierId}}、TTL 24h；
 *       重放直接回放首次 {@code itemId}（固定 {@code status=REVIEWING}），不新增行；</li>
 *   <li>校验链：批号格式（{@code b_} + 8 位日期 + 序号）非法 → {@code 1002}；{@code report_keys}
 *       内 {@code expiredAt} 已过期 → {@code 3003}；必填/长度/价格格式 → {@code 1002}。</li>
 * </ol>
 *
 * <p><b>{@code batchId} 不校验存在性</b>：C-09 裁剪后 PROD 无批次权威源，{@code 3006}
 * 在本 operation 不可达（只保留码值），请求存量值原样落库。</p>
 *
 * <p><b>失败不落库</b>：所有校验都在 insert 之前完成；insert 失败即抛异常，事务不提交。</p>
 */
@Service
public class ItemSubmitFlow {

    private static final Logger log = LoggerFactory.getLogger(ItemSubmitFlow.class);

    /** 幂等键前缀（design D3：与 scene 前缀同源）。 */
    public static final String SLOT_PREFIX = "prod:item:create:";

    /** AICORE 任务号键前缀：{@code prod:aicore:task:{itemId}}（design D6 的 AICORE 行）。 */
    public static final String AI_TASK_KEY_PREFIX = "prod:aicore:task:";

    /** AICORE 任务号 TTL：24h（与审核时长一致，任务号只做审计追溯，不参与状态判定）。 */
    public static final long AI_TASK_TTL_SECONDS = 86_400L;

    /** 商品图片审核的 AICORE {@code bizType}（{@code VisionBizType.RAW_MATERIAL}，农产品/食材图片）。 */
    public static final String AI_BIZ_TYPE = "RAW_MATERIAL";

    /** 契约 {@code VisionReviewSubmitRequest.images} 的张数上限（1~9；超出只取前 9 张）。 */
    private static final int MAX_REVIEW_IMAGES = 9;

    /** 契约 {@code Idempotency-Key} 的 maxLength。 */
    private static final int MAX_KEY_LENGTH = 128;

    /** 批号：{@code b_} + 8 位日期 + 序号（1~10 位数字）。 */
    private static final Pattern BATCH_PATTERN = Pattern.compile("^b_(\\d{8})(\\d{1,10})$");

    private static final ObjectMapper JSON = new ObjectMapper();

    private final SqlSessionFactory sessionFactory;

    private final SupplierBindingResolver ownershipResolver;

    private final IdGenerator idGenerator;

    private final IdempotencyExecutor idempotencyExecutor;

    private final ObjectProvider<AiReviewPort> aiReviewPorts;

    private final ObjectProvider<StringRedisOps> redisOpsProvider;

    /**
     * @param sessionFactory      6 表共享的 MyBatis 工厂
     * @param ownershipResolver   归属解析链（唯一落点）
     * @param idGenerator         公共发号端口（生产 Bean 为 {@code infrastructure/idgen/ProdIdGenerator}）
     * @param idempotencyExecutor {@code config/ProdConfiguration} 装配的幂等执行器
     * @param aiReviewPorts       AICORE 端口（可缺省：未装配或 stub profile 下不提交图片审核）
     * @param redisOpsProvider    Redis 原语（写 {@code prod:aicore:task:{itemId}}；缺省则跳过该键）
     */
    public ItemSubmitFlow(SqlSessionFactory sessionFactory,
                          SupplierBindingResolver ownershipResolver,
                          IdGenerator idGenerator,
                          IdempotencyExecutor idempotencyExecutor,
                          ObjectProvider<AiReviewPort> aiReviewPorts,
                          ObjectProvider<StringRedisOps> redisOpsProvider) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
        this.ownershipResolver = Objects.requireNonNull(ownershipResolver, "ownershipResolver");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
        this.idempotencyExecutor = Objects.requireNonNull(idempotencyExecutor, "idempotencyExecutor");
        this.aiReviewPorts = aiReviewPorts;
        this.redisOpsProvider = redisOpsProvider;
    }

    /**
     * 上架受理。
     *
     * @param accountId      ACC 账户号（控制器从 {@code X-User-Id} 取出）
     * @param idempotencyKey 客户端 {@code Idempotency-Key}（缺失 → {@code 1001}）
     * @param body           请求体
     * @return {@code itemId}（{@code item_} 前缀）+ {@code status=REVIEWING}
     * @throws ProdBusinessException 归属 3005/2002、批号 1002、报告过期 3003、参数 1001/1002
     */
    public ItemSubmitOutcome submit(long accountId, String idempotencyKey, ItemCreateBody body) {
        if (body == null) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "请求体为空");
        }
        SupplierOwnership ownership = ownershipResolver.checkOwnership(accountId, body.supplierId());
        if (!ownership.allowed()) {
            throw new ProdBusinessException(ownership.errorCode(),
                    "上架归属校验未通过：" + ownership.verdict());
        }
        String supplierId = ownership.supplierId();
        String slotKey = SLOT_PREFIX + requireKey(idempotencyKey);
        String scene = SLOT_PREFIX + supplierId;

        String itemId = idempotencyExecutor.execute(scene, slotKey,
                () -> createItem(supplierId, body));
        return new ItemSubmitOutcome(itemId, ItemStatus.REVIEWING.name());
    }

    /** 首次执行段：校验 → 发号 → 落库；任何一步失败都不留下行。 */
    private String createItem(String supplierId, ItemCreateBody body) {
        Instant now = Instant.now();
        String batchId = requireBatch(body.batchId());
        requireReportsNotExpired(body.reportKeys(), now);
        String category = requireText(body.category(), "category", 50);
        String name = requireText(body.name(), "name", 100);
        String spec = optionalText(body.spec(), "spec", 100);
        String unit = optionalText(body.unit(), "unit", 20);
        BigDecimal price = requirePrice(body.price());

        long itemId = idGenerator.nextId(ItemIdText.BIZ_TAG);
        // 受理即「草稿 → 待审核」：迁移合法性只由 domain 状态机判定，用例不自行假设
        ItemStatus acceptedStatus = ItemStatusMachine.transit(ItemStatus.DRAFT, ItemStatus.REVIEWING);
        ItemEntity row = new ItemEntity();
        row.setItemId(itemId);
        row.setSupplierId(supplierId);
        row.setCategory(category);
        row.setBatchId(batchId);
        row.setName(name);
        row.setSpec(spec);
        row.setPrice(price);
        row.setUnit(unit);
        row.setImageKeys(jsonArray(body.imageKeys()));
        row.setReportKeys(jsonArray(body.reportKeys()));
        row.setStatus(acceptedStatus.name());
        row.setCreatedAt(now);
        row.setUpdatedAt(now);

        try (SqlSession session = sessionFactory.openSession()) {
            int inserted = session.getMapper(ItemMapper.class).insert(row);
            if (inserted != 1) {
                throw new ProdBusinessException(ErrorCode.INTERNAL_ERROR, "上架落库未生效：itemId=" + itemId);
            }
            session.commit();
        }
        String createdItemId = ItemIdText.of(itemId);
        submitImageReview(createdItemId, body.imageKeys());
        return createdItemId;
    }

    /**
     * 上架受理后的商品图片合规审核提交（design D6 的 AICORE 行 / 任务收口修复 2）。
     *
     * <p><b>只在两件事同时成立时提交</b>：拿得到 {@link AiReviewPort}（生产 profile 装配了真实客户端，
     * {@code stub} profile 或未装配时 {@link ObjectProvider#getIfAvailable()} 返回 {@code null}）且
     * 图片键列表非空。提交只等「受理」，任务号写 {@code prod:aicore:task:{itemId}}（TTL 24h，
     * {@code item} 表无任务列）。</p>
     *
     * <p><b>不阻断受理</b>：AICORE 通道失败/超时/Redis 不可用一律记 <b>WARN</b> 后继续——上架受理的成功
     * 条件只有归属校验、校验链与落库；图片审核是异步旁路（转人工复核由运营侧兜底）。</p>
     *
     * <p><b>只标记不决策（R-05 / C8）</b>：本方法不接收也不读取 AI 结果，更不改写 {@code item.status}
     * ——提交返回到此为止，商品仍停在 {@code REVIEWING}。</p>
     *
     * @param itemIdText 契约形态商品号（{@code item_} 前缀，任务号键的 {@code {itemId}} 位）
     * @param imageKeys  请求体里的 OSS 对象键（可能为空/含空白元素）
     */
    private void submitImageReview(String itemIdText, List<String> imageKeys) {
        List<String> keys = reviewImageKeys(imageKeys);
        if (keys.isEmpty()) {
            return;
        }
        AiReviewPort port = aiReviewPorts == null ? null : aiReviewPorts.getIfAvailable();
        if (port == null) {
            log.debug("未装配 AICORE 端口（stub / 未配置），跳过图片审核提交 itemId={}", itemIdText);
            return;
        }
        String taskKey = AI_TASK_KEY_PREFIX + itemIdText;
        String taskId;
        try {
            taskId = port.submitVisionReview(new VisionReviewSubmission(keys, AI_BIZ_TYPE));
        } catch (RuntimeException e) {
            log.warn("AICORE 图片审核提交失败（不阻断上架受理，转人工复核）itemId={} images={}",
                    itemIdText, keys.size(), e);
            return;
        }
        try {
            StringRedisOps redisOps = redisOpsProvider == null ? null : redisOpsProvider.getIfAvailable();
            if (redisOps == null) {
                log.warn("未装配 Redis，AICORE 任务号未落 {}{}（taskId={}）",
                        AI_TASK_KEY_PREFIX, itemIdText, taskId);
                return;
            }
            redisOps.setNx(taskKey, taskId, AI_TASK_TTL_SECONDS);
            log.info("AICORE 图片审核已受理 itemId={} taskId={} key={} ttl={}s",
                    itemIdText, taskId, taskKey, AI_TASK_TTL_SECONDS);
        } catch (RuntimeException e) {
            log.warn("AICORE 任务号写入 Redis 失败（不阻断上架受理）itemId={} taskId={}",
                    itemIdText, taskId, e);
        }
    }

    /** 图片键归一：只保留非空白字符串，最多 9 张（契约 {@code images[1..9]}）。 */
    private static List<String> reviewImageKeys(List<String> imageKeys) {
        if (imageKeys == null || imageKeys.isEmpty()) {
            return List.of();
        }
        List<String> keys = new ArrayList<>(Math.min(imageKeys.size(), MAX_REVIEW_IMAGES));
        for (String element : imageKeys) {
            if (keys.size() >= MAX_REVIEW_IMAGES) {
                break;
            }
            if (element == null) {
                continue;
            }
            String value = element.trim();
            if (!value.isEmpty()) {
                keys.add(value);
            }
        }
        return keys;
    }

    /** 幂等键：缺失 → {@code 1001}；超契约 maxLength → {@code 1002}。 */
    private static String requireKey(String raw) {
        String key = raw == null ? "" : raw.trim();
        if (key.isEmpty()) {
            throw new ProdBusinessException(ErrorCode.PARAM_MISSING, "缺少 Idempotency-Key 请求头");
        }
        if (key.length() > MAX_KEY_LENGTH) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT,
                    "Idempotency-Key 超过 " + MAX_KEY_LENGTH + " 字符");
        }
        return key;
    }

    /** 批号格式：{@code b_} + 8 位日期（真实日历日）+ 序号；非法 → {@code 1002}。 */
    static String requireBatch(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "缺少批号 batchId");
        }
        Matcher matcher = BATCH_PATTERN.matcher(value);
        if (!matcher.matches()) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT,
                    "批号格式非法（应为 b_ + 8 位日期 + 序号）：" + raw);
        }
        try {
            LocalDate.parse(matcher.group(1), DateTimeFormatter.BASIC_ISO_DATE);
        } catch (DateTimeParseException e) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "批号中的日期非法：" + raw);
        }
        return value;
    }

    /**
     * 检测报告有效期：元素为对象且带 {@code expiredAt} 且已过期（含等于当前时刻）→ {@code 3003}；
     * 纯字符串元素视为未声明有效期，不据此拒绝（design D6 第 5 条）。
     */
    static void requireReportsNotExpired(List<Object> reportKeys, Instant now) {
        if (reportKeys == null) {
            return;
        }
        for (Object element : reportKeys) {
            Instant expiredAt = expiredAtOf(element);
            if (expiredAt != null && !expiredAt.isAfter(now)) {
                throw new ProdBusinessException(ErrorCode.LICENSE_FAILED,
                        "检测报告已过期（expiredAt=" + expiredAt + "），拒绝上架");
            }
        }
    }

    private static Instant expiredAtOf(Object element) {
        if (!(element instanceof Map<?, ?> map)) {
            return null;
        }
        Object raw = map.get("expiredAt");
        if (raw == null) {
            return null;
        }
        String text = String.valueOf(raw).trim();
        if (text.isEmpty()) {
            return null;
        }
        try {
            return Instant.parse(text);
        } catch (DateTimeParseException ignored) {
            // 继续尝试带偏移的时间与纯日期两种写法
        }
        try {
            return OffsetDateTime.parse(text).toInstant();
        } catch (DateTimeParseException ignored) {
            // 继续尝试纯日期
        }
        try {
            return LocalDate.parse(text, DateTimeFormatter.ISO_LOCAL_DATE)
                    .atStartOfDay(java.time.ZoneOffset.UTC).toInstant();
        } catch (DateTimeParseException e) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT,
                    "reportKeys 的 expiredAt 无法解析（支持 ISO-8601 时间或日期）：" + text);
        }
    }

    private static String requireText(String raw, String field, int maxLength) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "缺少必填字段 " + field);
        }
        if (value.length() > maxLength) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT,
                    field + " 长度超过 " + maxLength + "（实际 " + value.length() + "）");
        }
        return value;
    }

    private static String optionalText(String raw, String field, int maxLength) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String value = raw.trim();
        if (value.length() > maxLength) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT,
                    field + " 长度超过 " + maxLength + "（实际 " + value.length() + "）");
        }
        return value;
    }

    /** 价格按契约以字符串小数传输；缺失/非数字/负数 → {@code 1002}（平台不代定价，R-08）。 */
    private static BigDecimal requirePrice(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "缺少必填字段 price");
        }
        BigDecimal price;
        try {
            price = new BigDecimal(value);
        } catch (NumberFormatException e) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "price 不是合法小数：" + raw);
        }
        if (price.signum() < 0) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "price 不得为负数：" + raw);
        }
        return price;
    }

    /** 列存 JSON 文本；空列表写 {@code NULL}（读侧按空数组输出）。 */
    private static String jsonArray(List<?> values) {
        if (values == null || values.isEmpty()) {
            return null;
        }
        try {
            return JSON.writeValueAsString(values);
        } catch (JsonProcessingException e) {
            throw new ProdBusinessException(ErrorCode.INTERNAL_ERROR, "JSON 列序列化失败：" + e.getMessage());
        }
    }
}