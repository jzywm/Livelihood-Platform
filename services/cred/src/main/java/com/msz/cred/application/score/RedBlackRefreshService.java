package com.msz.cred.application.score;

import com.msz.common.idgen.IdGenerator;
import com.msz.cred.domain.model.ListType;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.service.CreditScorePolicy;
import com.msz.cred.domain.service.MaskingPolicy;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.Person;
import com.msz.cred.pojo.entity.RedBlack;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PersonDao;
import com.msz.cred.repository.RedBlackDao;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/**
 * 红黑榜每日刷新用例（design D8：{@code 0 0 2 * * * Asia/Shanghai}，由
 * {@code config/CredScheduleConfiguration} 触发）。
 *
 * <p><b>阈值口径</b>（已定档 2026-09-11，唯一出处 {@link CreditScorePolicy#listTypeOf}）：</p>
 * <ul>
 *   <li>{@code score >= 85} → {@code RED}，{@code reason = 信用分≥85 入红榜}；</li>
 *   <li>{@code score < 60} → {@code BLACK}，{@code reason = 信用分<60 入黑榜}；</li>
 *   <li>其余（{@code [60, 85)}）→ <b>落榜</b>：删除该主体既有的榜单行（ER 表 uk 同主体唯一）。</li>
 * </ul>
 *
 * <p><b>幂等</b>：上榜按 {@code uk(subject_type, subject_id)} upsert（已上榜主体只改榜/改分/改原因，
 * 不新增行）；落榜按同键删除。因此重复刷新不会增加行数，同一主体至多 1 行。整批写由
 * {@link RedBlackDao#refresh} 在一个 session 内先删后写、一次 commit（半成品不落库）。</p>
 *
 * <p><b>脱敏（R-03）</b>：{@code name} 取商户/人员档案名的 {@link MaskingPolicy#maskName} 脱敏值；
 * 无档案（或供应商无名称权威来源）时退化为主体编号的脱敏串，绝不写 L1/L2 明文。
 * 供应商名称的权威在 TRACE，本服务不臆造供应商名称（见 NEEDS/G9.log）。</p>
 *
 * <p>本类不写错误码、不做 IO、不含 Web 类型（G-05）；时间取 {@link LocalDateTime#now()}。</p>
 */
public class RedBlackRefreshService {

    /** 红榜原因文案（design D8 逐字）。 */
    static final String RED_REASON = "信用分≥85 入红榜";

    /** 黑榜原因文案（design D8 逐字）。 */
    static final String BLACK_REASON = "信用分<60 入黑榜";

    /** 现有榜单行的扫描页大小（复用公共分页上限 100，避免一次取全表）。 */
    private static final int SCAN_PAGE_SIZE = 100;

    private final CreditScoreDao creditScoreDao;
    private final RedBlackDao redBlackDao;
    private final MerchantDao merchantDao;
    private final PersonDao personDao;
    private final IdGenerator idGenerator;

    public RedBlackRefreshService(CreditScoreDao creditScoreDao, RedBlackDao redBlackDao,
                                  MerchantDao merchantDao, PersonDao personDao,
                                  IdGenerator idGenerator) {
        this.creditScoreDao = Objects.requireNonNull(creditScoreDao, "creditScoreDao");
        this.redBlackDao = Objects.requireNonNull(redBlackDao, "redBlackDao");
        this.merchantDao = Objects.requireNonNull(merchantDao, "merchantDao");
        this.personDao = Objects.requireNonNull(personDao, "personDao");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
    }

    /**
     * 执行一次全量刷新：算上榜/改榜集合与落榜集合，再一次性落库。
     *
     * @return 本次写入（新增或覆盖）的榜单条数；{@code 0} 表示无主体满足上榜阈值
     */
    public int refresh() {
        LocalDateTime now = LocalDateTime.now();
        List<CreditScore> candidates = creditScoreDao.selectByScoreBands(
                CreditScorePolicy.RED_THRESHOLD, CreditScorePolicy.BLACK_THRESHOLD);

        List<RedBlack> upserts = new ArrayList<>();
        Set<String> qualified = new HashSet<>();
        for (CreditScore candidate : candidates) {
            Optional<ListType> listType = CreditScorePolicy.listTypeOf(candidate.getScore());
            if (listType.isEmpty()) {
                continue;
            }
            upserts.add(toRedBlack(candidate, listType.get(), now));
            qualified.add(ScoreSubjects.key(candidate.getSubjectType(), candidate.getSubjectId()));
        }

        List<RedBlack> removals = new ArrayList<>();
        for (RedBlack existing : loadAll()) {
            if (!qualified.contains(
                    ScoreSubjects.key(existing.getSubjectType(), existing.getSubjectId()))) {
                removals.add(existing);
            }
        }

        if (!upserts.isEmpty() || !removals.isEmpty()) {
            redBlackDao.refresh(upserts, removals);
        }
        return upserts.size();
    }

    /** 分页读取现有榜单行（总数有限：同主体至多一条，见 er.md §6.8）。 */
    private List<RedBlack> loadAll() {
        List<RedBlack> all = new ArrayList<>();
        int offset = 0;
        while (true) {
            List<RedBlack> page = redBlackDao.selectPage(null, null, null, offset, SCAN_PAGE_SIZE);
            all.addAll(page);
            if (page.size() < SCAN_PAGE_SIZE) {
                return all;
            }
            offset += SCAN_PAGE_SIZE;
        }
    }

    /** 信用分行 → 目标榜单行（含脱敏 name 与品类）。 */
    private RedBlack toRedBlack(CreditScore score, ListType listType, LocalDateTime now) {
        SubjectType type = SubjectType.from(score.getSubjectType()).orElse(null);
        Merchant merchant = type == SubjectType.MERCHANT
                ? merchantDao.selectById(score.getSubjectId()) : null;
        Person person = type == SubjectType.PERSON
                ? personDao.selectById(score.getSubjectId()) : null;

        RedBlack row = new RedBlack();
        row.setRedblackId(idGenerator.nextId());
        row.setSubjectType(score.getSubjectType());
        row.setSubjectId(score.getSubjectId());
        row.setName(maskedName(type, score.getSubjectId(), merchant, person));
        row.setListType(listType.code());
        row.setScore(score.getScore());
        row.setReason(listType == ListType.RED ? RED_REASON : BLACK_REASON);
        row.setCategory(merchant == null ? null : merchant.getCategory());
        row.setEffectiveAt(now);
        row.setUpdatedAt(now);
        return row;
    }

    /**
     * 脱敏名称：商户/人员取档案名脱敏；无档案或供应商（名称权威在 TRACE）退化为主体编号脱敏串。
     *
     * <p>退化分支只含十进制编号与星号，不引入任何 L1/L2 明文。</p>
     */
    private static String maskedName(SubjectType type, long subjectId,
                                     Merchant merchant, Person person) {
        String raw;
        if (type == SubjectType.MERCHANT && merchant != null) {
            raw = merchant.getName();
        } else if (type == SubjectType.PERSON && person != null) {
            raw = person.getName();
        } else {
            raw = Long.toString(subjectId);
        }
        return MaskingPolicy.maskName(raw);
    }
}