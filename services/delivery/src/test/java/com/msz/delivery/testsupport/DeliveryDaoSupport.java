package com.msz.delivery.testsupport;

import com.msz.delivery.repository.DeliveryOrderEventMapper;
import com.msz.delivery.repository.DeliveryOrderMapper;
import com.msz.delivery.repository.DeliveryTrackAnchorMapper;
import com.msz.delivery.repository.DeliveryTrackMapper;
import java.util.Objects;
import javax.sql.DataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;

/**
 * DELIVERY 数据层测试用手工装配（对齐 TRADE 的 {@code TradeDaoSupport}）：拼 {@link Configuration}
 * 并产出 {@link SqlSessionFactory}，四张表的 Mapper 共用一个工厂。
 *
 * <p><b>为什么不装月表拦截器</b>（design D5 / er.md §5.2、§5.3）：本期四张表是<b>单表</b>
 * （{@code delivery_order} 等，不带 {@code _YYYYMM} 后缀），运行期<b>不注册</b>
 * {@code MonthlyShardingInterceptor}；{@code @ShardingKey} 只是声明预留。本类刻意<b>不</b>
 * {@code addInterceptor}，真库用例因此直接命中单表——若有人误以为已启用按月路由，用例会立刻失败
 * （表名不存在），这条用例本身就是「未启用路由」的守护。</p>
 *
 * <p><b>与生产装配的关系</b>：生产侧 Mapper 是 {@code @Mapper} 接口，由 MyBatis-Plus starter 自动装配
 * （{@code DeliveryApplicationMysqlTest} 起真 Spring 上下文验证）；本类只服务 Mapper 级真库用例，
 * 不建连接池、不做事务管理。</p>
 */
public final class DeliveryDaoSupport {

    /** MyBatis 环境标识：只用于日志/诊断，无业务含义。 */
    public static final String ENVIRONMENT_ID = "delivery";

    /**
     * 构建四表共享的 {@link SqlSessionFactory}（不打开数据库连接；连接在首次执行语句时取）。
     *
     * @param dataSource DELIVERY 真实数据源
     * @return 已注册四个 Mapper、<b>不含</b>月表拦截器的工厂
     */
    public SqlSessionFactory factory(DataSource dataSource) {
        Objects.requireNonNull(dataSource, "dataSource");
        Configuration configuration = new Configuration(
                new Environment(ENVIRONMENT_ID, new JdbcTransactionFactory(), dataSource));
        // 列名 snake_case ↔ 属性 camelCase（delivery_order.order_id ↔ orderId）
        configuration.setMapUnderscoreToCamelCase(true);
        // 关闭会话级一级缓存：轨迹/事件「写后立即读」不得读到旧快照
        configuration.setLocalCacheScope(LocalCacheScope.STATEMENT);
        // 刻意不 addInterceptor(MonthlyShardingInterceptor)：本期单表，不启用按月路由（D5）
        configuration.addMapper(DeliveryOrderMapper.class);
        configuration.addMapper(DeliveryOrderEventMapper.class);
        configuration.addMapper(DeliveryTrackMapper.class);
        configuration.addMapper(DeliveryTrackAnchorMapper.class);
        return new SqlSessionFactoryBuilder().build(configuration);
    }
}