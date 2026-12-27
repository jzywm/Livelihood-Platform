package com.msz.cred.application.score;

import com.msz.common.idgen.IdGenerator;
import com.msz.cred.domain.service.ScoreDimPolicy;
import com.msz.cred.pojo.bo.RedBlackPageRow;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.Person;
import com.msz.cred.pojo.entity.RedBlack;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PersonDao;
import com.msz.cred.repository.RedBlackDao;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;

/**
 * G9 用例测试夹具：内存版 DAO 替身 + 实体构造。
 *
 * <p>测试不得依赖真实 MySQL / Redis（spec「质量门禁与契约只读」）：所有 DAO 替身只覆写数据访问方法，
 * 不打开会话；父类构造需要 {@link SqlSessionFactory}，这里给一个不含数据源的 MyBatis 配置（永不使用）。
 * 红黑榜替身按 {@code uk(subject_type, subject_id)} 语义模拟 upsert / 删除，从而可直接断言
 * 「重复刷新行数不增、同主体至多 1 行」。</p>
 */
public final class ScoreTestSupport {

    /** 不含数据源的 MyBatis 工厂：仅用于满足 DAO 父类构造，任何真实查询都会失败（替身不调用）。 */
    private static final SqlSessionFactory UNUSED_SESSION_FACTORY =
            new SqlSessionFactoryBuilder().build(new Configuration());

    private ScoreTestSupport() {
    }

    /** 测试数据的固定时间（不依赖机器时钟）。 */
    public static final LocalDateTime FIXED_TIME = LocalDateTime.of(2026, 11, 20, 10, 30);

    public static SqlSessionFactory unusedSessionFactory() {
        return UNUSED_SESSION_FACTORY;
    }

    public static CreditScore scoreRow(String subjectType, long subjectId, String score) {
        return scoreRow(subjectType, subjectId, score, null);
    }

    public static CreditScore scoreRow(String subjectType, long subjectId, String score, String dims) {
        CreditScore row = new CreditScore();
        row.setSubjectType(subjectType);
        row.setSubjectId(subjectId);
        row.setScore(new BigDecimal(score));
        row.setDims(dims == null ? ScoreDimPolicy.defaultDimsJson(new BigDecimal(score)) : dims);
        row.setDeductions("[]");
        row.setVersion(1);
        row.setUpdatedSource("TICKET");
        row.setUpdatedAt(FIXED_TIME);
        return row;
    }

    public static Merchant merchant(long merchantId, long accountId, String name, String category) {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(merchantId);
        merchant.setAccountId(accountId);
        merchant.setName(name);
        merchant.setCategory(category);
        merchant.setAuditStatus("APPROVED");
        merchant.setUpdatedAt(FIXED_TIME);
        return merchant;
    }

    public static Person person(long personId, long accountId, String name) {
        Person person = new Person();
        person.setPersonId(personId);
        person.setAccountId(accountId);
        person.setName(name);
        person.setAuditStatus("APPROVED");
        person.setUpdatedAt(FIXED_TIME);
        return person;
    }

    public static RedBlack redBlack(String subjectType, long subjectId, String listType,
                                    String score, String category) {
        RedBlack row = new RedBlack();
        row.setRedblackId(subjectId * 10 + 1);
        row.setSubjectType(subjectType);
        row.setSubjectId(subjectId);
        row.setName("旧*名称");
        row.setListType(listType);
        row.setScore(new BigDecimal(score));
        row.setReason("旧原因");
        row.setCategory(category);
        row.setEffectiveAt(FIXED_TIME);
        row.setUpdatedAt(FIXED_TIME);
        return row;
    }

    private static String key(String subjectType, long subjectId) {
        return subjectType + "#" + subjectId;
    }

    /** {@code credit_score} 替身：按联合主键存取，按阈值扫描。 */
    public static final class FakeCreditScoreDao extends CreditScoreDao {

        private final Map<String, CreditScore> rows = new LinkedHashMap<>();

        public FakeCreditScoreDao() {
            super(UNUSED_SESSION_FACTORY);
        }

        public FakeCreditScoreDao put(CreditScore row) {
            rows.put(key(row.getSubjectType(), row.getSubjectId()), row);
            return this;
        }

        public int rowCount() {
            return rows.size();
        }

        @Override
        public CreditScore select(String subjectType, long subjectId) {
            return rows.get(key(subjectType, subjectId));
        }

        @Override
        public List<CreditScore> selectByScoreBands(BigDecimal redThreshold, BigDecimal blackThreshold) {
            List<CreditScore> matched = new ArrayList<>();
            for (CreditScore row : rows.values()) {
                if (row.getScore() == null) {
                    continue;
                }
                if (row.getScore().compareTo(redThreshold) >= 0
                        || row.getScore().compareTo(blackThreshold) < 0) {
                    matched.add(row);
                }
            }
            return matched;
        }
    }

    /** {@code merchant} 替身：按主键与 {@code account_id} 点查。 */
    public static final class FakeMerchantDao extends MerchantDao {

        private final Map<Long, Merchant> byId = new LinkedHashMap<>();
        private final Map<Long, Merchant> byAccountId = new LinkedHashMap<>();

        public FakeMerchantDao() {
            super(UNUSED_SESSION_FACTORY);
        }

        public FakeMerchantDao put(Merchant merchant) {
            byId.put(merchant.getMerchantId(), merchant);
            byAccountId.put(merchant.getAccountId(), merchant);
            return this;
        }

        @Override
        public Merchant selectById(long merchantId) {
            return byId.get(merchantId);
        }

        @Override
        public Merchant selectByAccountId(long accountId) {
            return byAccountId.get(accountId);
        }
    }

    /** {@code person} 替身：按主键与 {@code account_id} 点查。 */
    public static final class FakePersonDao extends PersonDao {

        private final Map<Long, Person> byId = new LinkedHashMap<>();
        private final Map<Long, Person> byAccountId = new LinkedHashMap<>();

        public FakePersonDao() {
            super(UNUSED_SESSION_FACTORY);
        }

        public FakePersonDao put(Person person) {
            byId.put(person.getPersonId(), person);
            byAccountId.put(person.getAccountId(), person);
            return this;
        }

        @Override
        public Person selectById(long personId) {
            return byId.get(personId);
        }

        @Override
        public Person selectByAccountId(long accountId) {
            return byAccountId.get(accountId);
        }
    }

    /**
     * {@code redblack} 替身：{@code uk(subject_type, subject_id)} 语义的 upsert + 删除 + 筛选分页。
     *
     * <p>行数只由唯一键决定：重复刷新对同一主体只覆盖，不新增——可直接断言「行数不增」。</p>
     */
    public static final class FakeRedBlackDao extends RedBlackDao {

        private final Map<String, RedBlack> rows = new LinkedHashMap<>();
        private int refreshCalls;
        private int lastUpsertCount;
        private int lastRemovalCount;

        public FakeRedBlackDao() {
            super(UNUSED_SESSION_FACTORY);
        }

        public FakeRedBlackDao seed(RedBlack row) {
            rows.put(key(row.getSubjectType(), row.getSubjectId()), row);
            return this;
        }

        public int rowCount() {
            return rows.size();
        }

        public Collection<RedBlack> rows() {
            return List.copyOf(rows.values());
        }

        public RedBlack bySubject(String subjectType, long subjectId) {
            return rows.get(key(subjectType, subjectId));
        }

        public int refreshCalls() {
            return refreshCalls;
        }

        public int lastUpsertCount() {
            return lastUpsertCount;
        }

        public int lastRemovalCount() {
            return lastRemovalCount;
        }

        @Override
        public List<RedBlack> selectPage(String subjectType, String listType, String category,
                                         int offset, int limit) {
            List<RedBlack> filtered = filter(subjectType, listType, category);
            return filtered.stream().skip(Math.max(offset, 0)).limit(Math.max(limit, 0)).toList();
        }

        @Override
        public List<RedBlackPageRow> selectPageWithTotal(String subjectType, String listType, String category,
                                                         int offset, int limit) {
            List<RedBlack> filtered = filter(subjectType, listType, category);
            int total = filtered.size();
            return filtered.stream().skip(Math.max(offset, 0)).limit(Math.max(limit, 0))
                    .map(row -> toPageRow(row, total))
                    .toList();
        }

        private static RedBlackPageRow toPageRow(RedBlack row, long total) {
            RedBlackPageRow pageRow = new RedBlackPageRow();
            pageRow.setRedblackId(row.getRedblackId());
            pageRow.setSubjectType(row.getSubjectType());
            pageRow.setSubjectId(row.getSubjectId());
            pageRow.setName(row.getName());
            pageRow.setListType(row.getListType());
            pageRow.setScore(row.getScore());
            pageRow.setReason(row.getReason());
            pageRow.setCategory(row.getCategory());
            pageRow.setEffectiveAt(row.getEffectiveAt());
            pageRow.setUpdatedAt(row.getUpdatedAt());
            pageRow.setTotalCount(total);
            return pageRow;
        }

        @Override
        public long count(String subjectType, String listType, String category) {
            return filter(subjectType, listType, category).size();
        }

        @Override
        public void refresh(List<RedBlack> upserts, List<RedBlack> removals) {
            Objects.requireNonNull(upserts, "upserts");
            Objects.requireNonNull(removals, "removals");
            refreshCalls++;
            lastUpsertCount = upserts.size();
            lastRemovalCount = removals.size();
            for (RedBlack removal : removals) {
                rows.remove(key(removal.getSubjectType(), removal.getSubjectId()));
            }
            for (RedBlack upsert : upserts) {
                rows.put(key(upsert.getSubjectType(), upsert.getSubjectId()), upsert);
            }
        }

        private List<RedBlack> filter(String subjectType, String listType, String category) {
            List<RedBlack> matched = new ArrayList<>();
            for (RedBlack row : rows.values()) {
                if (subjectType != null && !subjectType.equals(row.getSubjectType())) {
                    continue;
                }
                if (listType != null && !listType.equals(row.getListType())) {
                    continue;
                }
                if (category != null && !category.equals(row.getCategory())) {
                    continue;
                }
                matched.add(row);
            }
            return matched;
        }
    }

    /** 雪花发号替身：自增，保证同一批刷新内 id 唯一。 */
    public static final class FakeIdGenerator implements IdGenerator {

        private long next = 1000L;

        @Override
        public long nextId() {
            next += 1;
            return next;
        }

        @Override
        public long nextId(String bizTag) {
            return nextId();
        }

        @Override
        public String mode() {
            return "fake";
        }
    }
}
