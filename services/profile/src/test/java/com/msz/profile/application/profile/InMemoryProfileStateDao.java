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
 * G4 用例的仓储替身：{@link ProfileDao} 的内存实现（不连 MySQL，design D10「无外部库也能绿」）。
 *
 * <p><b>与 G3 的 {@code InMemoryProfileDao} 分文件</b>：G3 的替身对
 * {@code updateAuthStatus} / {@code softDelete} 直接抛 {@link UnsupportedOperationException}
 * （「G3 用例未覆盖」），且它是 G3 已建文件、本组不得修改；因此本组新建本类，补齐四权两条写路径。</p>
 *
 * <p><b>事务语义</b>：{@link #inTransaction} 在进入工作体前对画像行做<b>快照</b>，工作体抛异常时
 * 恢复快照并截断本次追加的审计——用来断言「状态变更与审计同事务：审计写失败则状态不变」。
 * 这只模拟 {@code SqlSession} 未 {@code commit} 即关闭的回滚效果，不改变
 * {@link ProfileMappers} 的调用形状。</p>
 *
 * <p>未覆盖的语句（授权写入 / 来源快照刷新属 G5）保持抛
 * {@link UnsupportedOperationException}，避免用例悄悄依赖别组的写路径。</p>
 */
public class InMemoryProfileStateDao extends ProfileDao {

    private final Map<Long, Profile> profiles = new LinkedHashMap<>();
    private final Map<Long, Map<String, ProfileAuth>> auths = new LinkedHashMap<>();

    /** 习惯两张主表的替身（任务 4.3 联动：关闭个性化 → DISABLED、删除画像 → DELETED）。 */
    private final InMemoryHabitTables habitTables = new InMemoryHabitTables();

    /** 已写入的审计（按写入顺序）。 */
    public final List<ProfileAudit> audits = new ArrayList<>();

    /** 事务体执行次数（每个四权用例都应恰好 1 次）。 */
    public int transactions;

    /** 单语句读次数（内部读不走事务，用本计数断言「过滤器拦下时不读库」）。 */
    public int reads;

    /** 置 true 后审计插入抛 {@link PersistenceException}（模拟库写失败）。 */
    public boolean failAuditInsert;

    public InMemoryProfileStateDao() {
        super(Mockito.mock(SqlSessionFactory.class));
    }

    @Override
    public <T> T inTransaction(Function<ProfileMappers, T> work) {
        transactions++;
        Map<Long, Profile> snapshot = snapshotProfiles();
        InMemoryHabitTables.Snapshot habitSnapshot = habitTables.snapshot();
        int auditMark = audits.size();
        try {
            return work.apply(mappers());
        } catch (RuntimeException e) {
            restore(snapshot, auditMark);
            habitTables.restore(habitSnapshot);
            throw e;
        }
    }

    @Override
    public void runInTransaction(Consumer<ProfileMappers> work) {
        inTransaction(mappers -> {
            work.accept(mappers);
            return null;
        });
    }

    @Override
    public Profile selectByAccountId(long accountId) {
        reads++;
        return profiles.get(accountId);
    }

    /** 放入一行画像（覆盖同账户旧值）。 */
    public void seedProfile(Profile profile) {
        profiles.put(profile.getAccountId(), profile);
    }

    /** 放入一行授权记录（同一账户 × 来源覆盖旧值；G6 验收返修：授权过滤需要实时授权行）。 */
    public void seedAuth(ProfileAuth auth) {
        auths.computeIfAbsent(auth.getAccountId(), key -> new LinkedHashMap<>())
                .put(auth.getSourceType(), auth);
    }

    /** 按（账户 × 数据源）读取授权行（不存在返回 null）。 */
    public ProfileAuth authOf(long accountId, String sourceType) {
        Map<String, ProfileAuth> bySource = auths.get(accountId);
        return bySource == null ? null : bySource.get(sourceType);
    }

    /** 读取当前画像行（断言写入结果用）。 */
    public Profile profileOf(long accountId) {
        return profiles.get(accountId);
    }

    private ProfileMappers mappers() {
        return new ProfileMappers(new FakeProfileMapper(), new FakeAuthMapper(), new FakeAuditMapper(),
                habitTables.habitMapper(), habitTables.factorMapper());
    }

    /** 习惯表替身（任务 4.3 的联动断言用）。 */
    public InMemoryHabitTables habitTables() {
        return habitTables;
    }

    /** 深拷贝画像行（回滚用；12 列逐列复制，避免共享可变对象）。 */
    private static Profile copyOf(Profile source) {
        Profile copy = new Profile();
        copy.setAccountId(source.getAccountId());
        copy.setTags(source.getTags());
        copy.setSources(source.getSources());
        copy.setAuthStatus(source.getAuthStatus());
        copy.setInterests(source.getInterests());
        copy.setOccupation(source.getOccupation());
        copy.setCity(source.getCity());
        copy.setStatus(source.getStatus());
        copy.setDeletedAt(source.getDeletedAt());
        copy.setCleanupDeadline(source.getCleanupDeadline());
        copy.setCreatedAt(source.getCreatedAt());
        copy.setUpdatedAt(source.getUpdatedAt());
        return copy;
    }

    private Map<Long, Profile> snapshotProfiles() {
        Map<Long, Profile> snapshot = new LinkedHashMap<>();
        profiles.forEach((accountId, profile) -> snapshot.put(accountId, copyOf(profile)));
        return snapshot;
    }

    private void restore(Map<Long, Profile> snapshot, int auditMark) {
        profiles.clear();
        profiles.putAll(snapshot);
        while (audits.size() > auditMark) {
            audits.remove(audits.size() - 1);
        }
    }

    private final class FakeProfileMapper implements ProfileMapper {

        @Override
        public Profile selectByAccountId(long accountId) {
            return profiles.get(accountId);
        }

        @Override
        public int insert(Profile profile) {
            // 与 ProfileMapper.insert 的 ON DUPLICATE KEY UPDATE 同语义：已存在不覆盖
            profiles.putIfAbsent(profile.getAccountId(), profile);
            return 1;
        }

        @Override
        public int updateProfile(Profile profile) {
            Profile existing = profiles.get(profile.getAccountId());
            if (existing == null) {
                return 0;
            }
            existing.setTags(profile.getTags());
            existing.setInterests(profile.getInterests());
            existing.setOccupation(profile.getOccupation());
            existing.setCity(profile.getCity());
            existing.setUpdatedAt(profile.getUpdatedAt());
            return 1;
        }

        @Override
        public int updateSources(long accountId, String sources, LocalDateTime updatedAt) {
            throw new UnsupportedOperationException("G4 用例未覆盖 updateSources");
        }

        @Override
        public int updateAuthStatus(long accountId, String authStatus, LocalDateTime updatedAt) {
            Profile existing = profiles.get(accountId);
            if (existing == null) {
                return 0;
            }
            existing.setAuthStatus(authStatus);
            existing.setUpdatedAt(updatedAt);
            return 1;
        }

        @Override
        public int softDelete(long accountId, LocalDateTime deletedAt,
                              LocalDateTime cleanupDeadline, LocalDateTime updatedAt) {
            Profile existing = profiles.get(accountId);
            if (existing == null) {
                return 0;
            }
            existing.setStatus("DELETED");
            existing.setDeletedAt(deletedAt);
            existing.setCleanupDeadline(cleanupDeadline);
            existing.setUpdatedAt(updatedAt);
            return 1;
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
            throw new UnsupportedOperationException("G4 用例未覆盖授权写入");
        }

        @Override
        public int updateAuthorization(long accountId, String sourceType, boolean authorized,
                                       LocalDateTime revokedAt, LocalDateTime updatedAt) {
            throw new UnsupportedOperationException("G4 用例未覆盖授权切换");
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