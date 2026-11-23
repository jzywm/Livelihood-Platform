package com.msz.profile.application.profile;

import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAudit;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.repository.ProfileAuditMapper;
import com.msz.profile.repository.ProfileAuthMapper;
import com.msz.profile.repository.ProfileDao;
import com.msz.profile.repository.ProfileMapper;
import com.msz.profile.repository.ProfileMappers;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Function;
import org.apache.ibatis.exceptions.PersistenceException;
import org.apache.ibatis.session.SqlSessionFactory;
import org.mockito.Mockito;

/**
 * G3 用例的仓储替身：{@link ProfileDao} 的内存实现（不连 MySQL，design D10「无外部库也能绿」）。
 *
 * <p>只替换事务边界与三张表的 Mapper 调用，<b>不</b>改变 {@link ProfileMappers} 的事务语义：
 * {@link #inTransaction} / {@link #runInTransaction} 把工作体直接跑在内存 Mapper 上，因此用例仍然
 * 走「同一个 {@code inTransaction} 里读 + 写审计」的真实调用形状。计数 {@link #transactions} 用来
 * 断言「读与审计在同一事务」，{@link #failAuditInsert} 用来断言「审计失败则整体失败」。</p>
 *
 * <p>未覆盖的语句（授权切换 / 软删等属 G4/G5）直接抛 {@link UnsupportedOperationException}，
 * 避免用例悄悄依赖别的组的写路径。</p>
 */
public class InMemoryProfileDao extends ProfileDao {

    private final Map<Long, Profile> profiles = new LinkedHashMap<>();
    private final Map<Long, Map<String, ProfileAuth>> auths = new LinkedHashMap<>();

    /** 习惯两张主表的替身（任务 4.x 的联动写入会用到，如 PUT personalized=false）。 */
    private final InMemoryHabitTables habitTables = new InMemoryHabitTables();

    /** 已写入的审计（按写入顺序）。 */
    public final List<ProfileAudit> audits = new ArrayList<>();

    /** 事务体执行次数（GET / PUT 都应恰好 1 次）。 */
    public int transactions;

    /** 置 true 后审计插入抛 {@link PersistenceException}（模拟库写失败）。 */
    public boolean failAuditInsert;

    public InMemoryProfileDao() {
        super(Mockito.mock(SqlSessionFactory.class));
    }

    @Override
    public <T> T inTransaction(Function<ProfileMappers, T> work) {
        transactions++;
        return work.apply(mappers());
    }

    @Override
    public void runInTransaction(Consumer<ProfileMappers> work) {
        transactions++;
        work.accept(mappers());
    }

    /** 放入一行画像（覆盖同账户旧值）。 */
    public void seedProfile(Profile profile) {
        profiles.put(profile.getAccountId(), profile);
    }

    /** 放入一行授权记录（同一账户 × 来源覆盖旧值）。 */
    public void seedAuth(ProfileAuth auth) {
        auths.computeIfAbsent(auth.getAccountId(), key -> new LinkedHashMap<>())
                .put(auth.getSourceType(), auth);
    }

    /** 读取当前画像行（断言写入结果用）。 */
    public Profile profileOf(long accountId) {
        return profiles.get(accountId);
    }

    private ProfileMappers mappers() {
        return new ProfileMappers(new FakeProfileMapper(), new FakeAuthMapper(), new FakeAuditMapper(),
                habitTables.habitMapper(), habitTables.factorMapper());
    }

    /** 习惯表替身（断言联动写入用）。 */
    public InMemoryHabitTables habitTables() {
        return habitTables;
    }

    private final class FakeProfileMapper implements ProfileMapper {

        @Override
        public Profile selectByAccountId(long accountId) {
            return profiles.get(accountId);
        }

        @Override
        public int insert(Profile profile) {
            profiles.putIfAbsent(profile.getAccountId(), profile);
            return 1;
        }

        @Override
        public int updateProfile(Profile profile) {
            Profile existing = profiles.get(profile.getAccountId());
            if (existing == null) {
                return 0;
            }
            // 与 ProfileMapper.updateProfile 的 SET 列严格一致：tags / interests / occupation /
            // city / updated_at；未列出的列（auth_status、status 等）在库里保持不变。
            existing.setTags(profile.getTags());
            existing.setInterests(profile.getInterests());
            existing.setOccupation(profile.getOccupation());
            existing.setCity(profile.getCity());
            existing.setUpdatedAt(profile.getUpdatedAt());
            return 1;
        }

        @Override
        public int updateSources(long accountId, String sources, LocalDateTime updatedAt) {
            throw new UnsupportedOperationException("G3 用例未覆盖 updateSources");
        }

        @Override
        public int updateAuthStatus(long accountId, String authStatus, LocalDateTime updatedAt) {
            throw new UnsupportedOperationException("G3 用例未覆盖 updateAuthStatus");
        }

        @Override
        public int softDelete(long accountId, LocalDateTime deletedAt,
                              LocalDateTime cleanupDeadline, LocalDateTime updatedAt) {
            throw new UnsupportedOperationException("G3 用例未覆盖 softDelete");
        }
    }

    private final class FakeAuthMapper implements ProfileAuthMapper {

        @Override
        public ProfileAuth selectByAccountAndSource(long accountId, String sourceType) {
            Map<String, ProfileAuth> bySource = auths.get(accountId);
            return bySource == null ? null : bySource.get(sourceType);
        }

        @Override
        public List<ProfileAuth> selectByAccountId(long accountId) {
            Map<String, ProfileAuth> bySource = auths.get(accountId);
            return bySource == null ? List.of() : List.copyOf(bySource.values());
        }

        @Override
        public int insert(ProfileAuth profileAuth) {
            throw new UnsupportedOperationException("G3 用例未覆盖授权写入");
        }

        @Override
        public int updateAuthorization(long accountId, String sourceType, boolean authorized,
                                       LocalDateTime revokedAt, LocalDateTime updatedAt) {
            throw new UnsupportedOperationException("G3 用例未覆盖授权切换");
        }
    }

    private final class FakeAuditMapper implements ProfileAuditMapper {

        @Override
        public int insert(ProfileAudit profileAudit) {
            if (failAuditInsert) {
                throw new PersistenceException("模拟审计写入失败");
            }
            audits.add(profileAudit);
            return 1;
        }

        @Override
        public List<ProfileAudit> selectPage(long accountId, long offset, int limit) {
            return List.copyOf(audits);
        }

        @Override
        public long countByAccountId(long accountId) {
            return audits.size();
        }
    }
}