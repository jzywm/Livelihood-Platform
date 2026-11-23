package com.msz.profile.application.profile;

import com.msz.common.api.ErrorCode;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import com.msz.profile.pojo.vo.InternalMinorView;
import com.msz.profile.pojo.vo.InternalProfileView;
import com.msz.profile.pojo.vo.ProfileMeView;
import com.msz.profile.pojo.vo.ProfileWeightView;
import com.msz.profile.repository.ProfileDao;
import java.util.List;
import org.springframework.stereotype.Service;

/**
 * 画像内部读用例（任务 6.1 / 6.2 / 6.3 / 4.3；契约 {@code GET|POST /profile/internal/profile}，
 * design D4「一个路径，两个方法」）。
 *
 * <p><b>只读、无审计</b>：内部读是服务端间调用（ASSIST），不是用户四权操作，design D5 的审计写入点
 * 不含本端点；因此不写 {@code VIEW} 审计。POST 需要在同一 session 内读 {@code profile} 与
 * {@code profile_auth}（授权过滤的输入），所以走 {@link ProfileDao#inTransaction} 的只读事务；
 * 这也保证推荐链路高频调用不会把审计表写爆。</p>
 *
 * <p><b>降级口径（R3 / R4，spec「画像不可用时的推荐降级」「画像内部读取契约」）</b>：</p>
 * <ul>
 *   <li>无画像行 → 没有 {@code PROFILE_TAG} 权重（该账户若有 {@code ACTIVE} 习惯/因素仍按来源返回，
 *       个性化并未被关闭）；{@code status=DELETED} / {@code auth_status=DISABLED} → <b>三个来源一律空</b>，
 *       {@code personalized=false}，<b>仍返回 200</b>，不抛 4xx/5xx；</li>
 *   <li>{@code minorFlag=false}、{@code ageBand=null} 恒定（未知；ACC 无出生日期，不臆造）；</li>
 *   <li>未授权 / 已撤回来源的标签不进权重：授权状态按 {@code profile_auth} 实时行 &gt;
 *       {@code profile.sources} 快照 &gt; 协议默认解析，过滤与派生<b>只有一份实现</b>
 *       （{@link ProfileViewAssembler#assemble} + {@link ProfileViewAssembler#authorizedWeights}）；
 *       {@code tags} 解析失败按列损坏 5001，与 G3 同口径。</li>
 * </ul>
 *
 * <p><b>权重来源（任务 5.1；design D6；父 agent 裁决 R1 / R2 / R4）</b>：{@code weights[]} 由
 * {@code PROFILE_TAG}（授权过滤后的 {@code profile.tags} 派生中性权重）、{@code HABIT}
 * （{@code profile_habit} 的 {@code ACTIVE} 行）与 {@code HABIT_FACTOR}
 * （{@code profile_habit_factor} 的 {@code ACTIVE} 行）三类来源合并而成，按 {@code weight} 降序、
 * 总数上限 20 条；<b>不按来源分组</b>、<b>同一 {@code factorCode} 不重复叠加</b>全部由
 * {@link InternalWeightProjection} 一处实现（投影逻辑不散落在本用例里）。</p>
 *
 * <p><b>关闭个性化 → 空权重（R3）</b>：个性化开关复用 4.x 的唯一判据
 * {@link PersonalizationPolicy#isPersonalized}（关闭 / 已删除 → {@code false}），此时
 * <b>三个来源一律不返回</b>（含 {@code PROFILE_TAG}），响应仍为 {@code 200} +
 * {@code weights: []} + {@code personalized: false}。{@code DISABLED} / {@code DELETED} 的习惯与因素行
 * 另由投影层再滤一次（R4 纵深防御）。</p>
 *
 * <p><b>入参兼容（R2 / C-14）</b>：同时接受 {@code accountId}（规范）与 {@code account_id}
 * （ASSIST 现状）；两者同时出现且值不同 → 400 + 1002；都缺 → 400 + 1001。账户号允许带 API 口径的
 * {@code acc_} 前缀（{@code er.md} §6.1「API 输出 acc_ 前缀字符串」），解析为库内 bigint。</p>
 */
@Service
public class ProfileInternalService {

    /** 契约上限：{@code weights} 最多 20 条（openapi 内部附录 / design D6，唯一常量在投影层）。 */
    static final int MAX_WEIGHTS = InternalWeightProjection.MAX_WEIGHTS;

    /** API 账户号前缀（{@code er.md} §6.1：内部 bigint ↔ 对外 {@code acc_} 前缀字符串）。 */
    private static final String ACCOUNT_PREFIX = "acc_";

    private final ProfileDao profileDao;

    public ProfileInternalService(ProfileDao profileDao) {
        this.profileDao = profileDao;
    }

    /**
     * 内部读之一（GET）：只返回未成年标识与年龄段（design D4；不读库、不返回权重）。
     *
     * <p>两个字段首版恒为 {@code false} / {@code null}（design D8 / R3），因此本方法<b>不需要</b>
     * 访问 {@code profile} 表：无画像、已删除、关闭个性化在这两个字段上同值，契约要求一律
     * {@code 200}。保留入参校验是为了守住「服务端间调用方必须显式给账户号」与兼容期口径（R2）。</p>
     *
     * @param accountId      规范入参 {@code accountId}（可空）
     * @param accountIdSnake 兼容入参 {@code account_id}（可空，与上一个等价）
     * @param userIdHeader   请求若带 {@code X-User-Id}（前端上下文误入）则做越权自检；服务端间调用不带
     * @return 未成年标识 + 年龄段（永不为 null）
     * @throws ProfileBusinessException 入参缺失（1001）/格式或冲突（1002）/越权（2002）
     */
    public InternalMinorView readMinor(String accountId, String accountIdSnake, String userIdHeader) {
        resolveTarget(accountId, accountIdSnake, userIdHeader);
        // 首版未成年标识与年龄段恒为未知（design D8 / R3）：不臆造年龄、不改 ACC 契约
        return new InternalMinorView(false, null);
    }

    /**
     * 内部读之二（POST）：返回未成年标识、年龄段、画像权重与个性化开关。
     *
     * @param accountId      规范入参 {@code accountId}（可空）
     * @param accountIdSnake 兼容入参 {@code account_id}（可空，与上一个等价）
     * @param userIdHeader   请求若带 {@code X-User-Id}（前端上下文误入）则做越权自检；服务端间调用不带
     * @return 内部读视图（永不为 null；空画像也是 200 + 空权重）
     * @throws ProfileBusinessException 入参缺失（1001）/格式或冲突（1002）/越权（2002）
     */
    public InternalProfileView readWeights(String accountId, String accountIdSnake, String userIdHeader) {
        long account = resolveTarget(accountId, accountIdSnake, userIdHeader);
        return profileDao.inTransaction(mappers -> {
            Profile profile = mappers.profile().selectByAccountId(account);
            List<ProfileAuth> auths = mappers.auth().selectByAccountId(account);
            // 与 GET /profile/me 同一份装配：实时授权过滤标签，未授权（含已撤回）来源不进权重
            ProfileMeView me = ProfileViewAssembler.assemble(profile, auths);
            // 个性化判据复用 4.x 的唯一实现（R3）：关闭 / 已删除 → 三个来源一律不返回
            boolean personalized = PersonalizationPolicy.isPersonalized(profile);
            List<ProfileWeightView> weights = List.of();
            if (personalized) {
                // 习惯与因素只取 ACTIVE 行（R4 纵深防御；非 ACTIVE 在 Mapper 与投影层各滤一次）
                List<ProfileHabit> habits = mappers.habit().selectActiveByAccount(account);
                List<ProfileHabitFactor> factors = mappers.factor().selectActiveByAccount(account);
                weights = InternalWeightProjection.project(
                        ProfileViewAssembler.authorizedWeights(me), habits, factors);
            }
            return new InternalProfileView(false, null, weights,
                    personalized && !weights.isEmpty());
        });
    }

    /**
     * 解析并校验调用目标：入参归一（R2） + 越权自检。
     *
     * <p>内部调用方是服务身份；若请求意外带入用户身份头且指向他人 → 2002（契约「越权账号访问 →
     * 2002」在内部契约里没有别的载体，这是唯一可判的形态）。</p>
     */
    private static long resolveTarget(String accountId, String accountIdSnake, String userIdHeader) {
        long account = resolveAccountId(accountId, accountIdSnake);
        ProfileIdentity.requireSelf(account, trimToNull(userIdHeader));
        return account;
    }

    /**
     * 归一账户号：两个入参名二选一，冲突即 400；并允许 API 口径的 {@code acc_} 前缀。
     *
     * @throws ProfileBusinessException 均缺失（1001）/冲突或非十进制正数（1002）
     */
    private static long resolveAccountId(String accountId, String accountIdSnake) {
        String canonical = trimToNull(accountId);
        String legacy = trimToNull(accountIdSnake);
        if (canonical == null && legacy == null) {
            throw new ProfileBusinessException(ErrorCode.PARAM_MISSING,
                    "缺少 accountId（或兼容字段 account_id）");
        }
        if (canonical != null && legacy != null && !canonical.equals(legacy)) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT,
                    "accountId 与 account_id 同时出现且值不同");
        }
        return parseAccountId(canonical != null ? canonical : legacy);
    }

    /** {@code acc_20260825001} / {@code 20260825001} → 库内 bigint（正数）。 */
    private static long parseAccountId(String raw) {
        String text = raw.trim();
        if (text.regionMatches(true, 0, ACCOUNT_PREFIX, 0, ACCOUNT_PREFIX.length())) {
            text = text.substring(ACCOUNT_PREFIX.length());
        }
        long accountId;
        try {
            accountId = Long.parseLong(text);
        } catch (NumberFormatException e) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT,
                    "accountId 不是十进制账户号");
        }
        if (accountId <= 0L) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT,
                    "accountId 必须是正数账户号");
        }
        return accountId;
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String text = value.trim();
        return text.isEmpty() ? null : text;
    }
}