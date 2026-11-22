package com.msz.profile.application.profile;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

/**
 * 信息流与使用引导的<b>代码内模板</b>（任务 7.1；design D6「feeds / guidance 用模板而非新表」）。
 *
 * <p><b>为什么不建表</b>：J-10 / J-11 的内容源尚未定义（TICKET / DASH 已裁），新增内容表会造第二份
 * 真相；模板是常量，可测、可降级，运营化（配置中心 / 内容审核）留给后续变更（design D6 的
 * Open Questions）。</p>
 *
 * <p><b>排序口径「角色 + 画像权重」</b>：先按角色匹配（模板 {@code role} 等于请求角色者优先；
 * {@code role=null} 为角色通用模板，排在同角色的具体模板之后），再按画像权重（模板声明的
 * {@code dimensions} 命中的维度个数；每个维度权重为 1.0 中性，来自
 * {@link ProfileFeedService} 的标签派生），最后按<b>声明顺序</b>兜底——排序是稳定的，
 * 同一输入永远得到同一顺序（可测、可复现、可解释）。</p>
 *
 * <p><b>内容边界</b>：模板只描述平台服务与公开信息，<b>不含</b>人格推断标签、不含用户行为结论、
 * 不含价格信息（spec「画像标签加密与不杀熟」「画像权重不进入定价链路」）；文案为代码常量
 * （design D6 允许），契约未定义文案，见交付的 DEVIATION。维度名取契约
 * {@code ProfileTag.name} 已列出的维度（职业 / 品类偏好 / 年龄段），不自造维度体系；角色名取平台
 * 六方角色（{@code X-User-Role}，与 ACC / GATEWAY 同口径），不自造角色体系。</p>
 *
 * <p>本类无实例状态、不查库、不写库；纯函数便于单测。</p>
 */
final class ProfileFeedTemplates {

    /** 角色通用模板的匹配分（低于任何角色精确匹配）。 */
    private static final double ROLE_SCORE_EXACT = 1.0;

    /** 模板声明的画像维度每命中一个的权重（中性 1.0，与内部读口径一致）。 */
    private static final double DIMENSION_WEIGHT = 1.0;

    private ProfileFeedTemplates() {
    }

    /**
     * 信息流模板（{@code FeedItem} 的代码内来源）。
     *
     * @param feedId     条目号（稳定常量，契约 {@code FeedItem.feedId}）
     * @param type       类型（契约 {@code FeedType} 六枚举之一）
     * @param title      标题
     * @param summary    摘要
     * @param role       适用角色（{@code null} = 角色通用）
     * @param dimensions 命中的画像维度名（{@code profile.tags} 的 {@code name}）
     */
    record FeedTemplate(String feedId, String type, String title, String summary,
                        String role, List<String> dimensions) {
    }

    /**
     * 使用引导模板（{@code GuidanceItem} 的代码内来源）。
     *
     * @param guidanceId  引导号（稳定常量，契约 {@code GuidanceItem.guidanceId}）
     * @param title       引导主题
     * @param steps       步骤（按顺序）
     * @param targetRoute 目标前端路由（可空）
     * @param role        适用角色（{@code null} = 角色通用）
     * @param dimensions  命中的画像维度名
     */
    record GuidanceTemplate(String guidanceId, String title, List<String> steps,
                            String targetRoute, String role, List<String> dimensions) {
    }

    /** 信息流模板常量（声明顺序即排序兜底顺序）。 */
    static final List<FeedTemplate> FEEDS = List.of(
            new FeedTemplate("feed_merchant_policy", "POLICY",
                    "监管新政速递：餐饮明厨亮灶与进货查验要求",
                    "查看与经营品类相关的最新监管要求与办理入口",
                    "MERCHANT", List.of("职业")),
            new FeedTemplate("feed_merchant_health_cert", "SERVICE",
                    "健康证到期提醒：请及时办理换证",
                    "从业人员健康证到期前提醒，可在线预约体检",
                    "MERCHANT", List.of("职业")),
            new FeedTemplate("feed_merchant_inspection", "INDUSTRY",
                    "行业抽检结果公示：本季度餐饮抽检情况",
                    "查看本行业抽检结果与常见不合格项",
                    "MERCHANT", List.of("品类偏好")),
            new FeedTemplate("feed_worker_job", "JOB",
                    "本地招工：餐饮后厨与配送岗位",
                    "按城市与工种浏览本地招工信息",
                    "WORKER", List.of("职业")),
            new FeedTemplate("feed_worker_training", "TRAINING",
                    "免费技能培训：食品安全与后厨规范",
                    "报名参加本地免费技能培训并获取证书",
                    "WORKER", List.of("职业")),
            new FeedTemplate("feed_consumer_age_care", "AGE_CARE",
                    "适龄服务：社区养老与育儿支持",
                    "查看与年龄段相关的社区服务与补贴",
                    "CONSUMER", List.of("年龄段")),
            new FeedTemplate("feed_consumer_rights", "TRAINING",
                    "消费者权益与维权指引",
                    "了解退换货、投诉与溯源查询的正确用法",
                    "CONSUMER", List.of("年龄段")),
            new FeedTemplate("feed_supplier_qualification", "POLICY",
                    "供应商资质与检验报告提醒",
                    "查看资质临期与检验报告有效期提醒",
                    "SUPPLIER", List.of("品类偏好")),
            new FeedTemplate("feed_generic_platform", "SERVICE",
                    "平台服务指南：实名、结算与个人画像管理",
                    "了解平台基础服务与个人数据授权管理入口",
                    null, List.of()));

    /** 使用引导模板常量（声明顺序即排序兜底顺序）。 */
    static final List<GuidanceTemplate> GUIDANCES = List.of(
            new GuidanceTemplate("gd_merchant_onboarding", "新手开店三步走",
                    List.of("第一步：完成营业执照与许可证核验",
                            "第二步：完成实名与结算账户绑定",
                            "第三步：发布首个商品并设置履约方式"),
                    "/manage/shop", "MERCHANT", List.of("职业")),
            new GuidanceTemplate("gd_merchant_high_freq", "熟手直达：今日订单与待办",
                    List.of("查看今日订单", "处理待发货与售后"),
                    "/manage/orders", "MERCHANT", List.of()),
            new GuidanceTemplate("gd_merchant_arrears", "异常行为提醒：连续欠薪风险",
                    List.of("查看劳务结算记录", "核实欠薪提示并按期结算"),
                    "/manage/settlement", "MERCHANT", List.of()),
            new GuidanceTemplate("gd_worker_job", "找工三步走",
                    List.of("完善履历与技能标签", "浏览本地招工", "投递并电话确认"),
                    "/jobs", "WORKER", List.of("职业")),
            new GuidanceTemplate("gd_consumer_guide", "下单与维权指南",
                    List.of("按溯源信息挑选商品", "下单并保留交易凭证", "异常时发起投诉"),
                    "/market", "CONSUMER", List.of("年龄段")),
            new GuidanceTemplate("gd_generic", "平台通用引导",
                    List.of("完善个人资料（自愿填写）", "在个人中心管理画像与数据授权"),
                    "/profile", null, List.of()));

    /**
     * 信息流模板排序：角色匹配 → 画像维度命中 → 声明顺序（稳定）。
     *
     * @param role    请求角色（可空；空 = 无角色信息，只按维度与声明顺序）
     * @param weights 维度 → 权重（空表 = 个性化关闭 / 无画像 → 纯角色排序）
     * @return 排好序的不可变模板列表
     */
    static List<FeedTemplate> orderFeeds(String role, Map<String, Double> weights) {
        List<Scored<FeedTemplate>> scored = new ArrayList<>(FEEDS.size());
        for (FeedTemplate template : FEEDS) {
            scored.add(new Scored<>(template,
                    roleScore(template.role(), role),
                    dimensionScore(template.dimensions(), weights)));
        }
        return sorted(scored);
    }

    /**
     * 使用引导模板排序：口径与 {@link #orderFeeds} 一致。
     *
     * @param role    请求角色（可空）
     * @param weights 维度 → 权重（空表 = 个性化关闭 / 无画像 → 纯角色排序）
     * @return 排好序的不可变模板列表
     */
    static List<GuidanceTemplate> orderGuidance(String role, Map<String, Double> weights) {
        List<Scored<GuidanceTemplate>> scored = new ArrayList<>(GUIDANCES.size());
        for (GuidanceTemplate template : GUIDANCES) {
            scored.add(new Scored<>(template,
                    roleScore(template.role(), role),
                    dimensionScore(template.dimensions(), weights)));
        }
        return sorted(scored);
    }

    /** 角色匹配分：精确匹配 1.0；角色通用（{@code null}）0.0；请求无角色时全员同分。 */
    private static double roleScore(String templateRole, String role) {
        if (templateRole == null) {
            return 0.0;
        }
        return templateRole.equalsIgnoreCase(role == null ? "" : role) ? ROLE_SCORE_EXACT : 0.0;
    }

    /** 维度命中分：模板声明的每个维度若在画像权重里，累加其权重（中性 1.0）。 */
    private static double dimensionScore(List<String> dimensions, Map<String, Double> weights) {
        if (dimensions == null || dimensions.isEmpty() || weights == null || weights.isEmpty()) {
            return 0.0;
        }
        double score = 0.0;
        for (String dimension : dimensions) {
            score += weights.getOrDefault(dimension, 0.0) * DIMENSION_WEIGHT;
        }
        return score;
    }

    /** 排序：角色分降序 → 维度分降序 → 保持声明顺序（List.sort 稳定）。 */
    private static <T> List<T> sorted(List<Scored<T>> scored) {
        Comparator<Scored<T>> order = Comparator
                .<Scored<T>>comparingDouble(Scored::roleScore).reversed()
                .thenComparing(Comparator.<Scored<T>>comparingDouble(Scored::dimensionScore).reversed());
        scored.sort(order);
        List<T> ordered = new ArrayList<>(scored.size());
        for (Scored<T> item : scored) {
            ordered.add(item.template());
        }
        return List.copyOf(ordered);
    }

    /** 排序中间态：模板 + 两个排序键。 */
    private record Scored<T>(T template, double roleScore, double dimensionScore) {
    }
}